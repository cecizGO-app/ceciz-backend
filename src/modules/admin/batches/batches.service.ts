import type { Prisma } from "@/generated/prisma/client";
import {
	AuditAction,
	BatchStatus,
	CountryCode,
	InvoiceStatus,
	NotificationChannel,
	NotificationType,
	OrderStatus,
	Role,
	TrackingStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { recordAuditLog } from "@/services/audit.service";
import type {
	BatchItemInput,
	CreateBatchInput,
	GetAdminUsersQueryInput,
	GetBatchQueryInput,
	ReassignSlotInput,
	UpdateBatchInput,
} from "./batches.schema.js";

const DEFAULT_DAILY_RATE: Record<string, number> = {
	CH: 2250,
	KR: 11.8,
	TH: 450,
	JP: 108,
	INA: 1,
};

interface FeeRekapTier {
	min_pcs: number;
	max_pcs: number | null;
	fee: number;
	label?: string;
}

const DEFAULT_FEE_REKAP_TIERS: FeeRekapTier[] = [
	{ min_pcs: 1, max_pcs: 1, fee: 2000, label: "Tier 1 pc" },
	{ min_pcs: 2, max_pcs: 5, fee: 4000, label: "Tier 2-5 pcs" },
	{ min_pcs: 6, max_pcs: 10, fee: 6000, label: "Tier 6-10 pcs" },
	{ min_pcs: 11, max_pcs: 15, fee: 8000, label: "Tier 11-15 pcs" },
	{ min_pcs: 16, max_pcs: 20, fee: 11000, label: "Tier 16-20 pcs" },
	{ min_pcs: 21, max_pcs: 25, fee: 14000, label: "Tier 21-25 pcs" },
	{ min_pcs: 26, max_pcs: 30, fee: 17000, label: "Tier 26-30 pcs" },
	{ min_pcs: 31, max_pcs: 35, fee: 21000, label: "Tier 31-35 pcs" },
	{ min_pcs: 36, max_pcs: 40, fee: 25000, label: "Tier 36-40 pcs" },
	{ min_pcs: 41, max_pcs: 45, fee: 29000, label: "Tier 41-45 pcs" },
	{ min_pcs: 46, max_pcs: 50, fee: 33000, label: "Tier 46-50 pcs" },
	{ min_pcs: 51, max_pcs: 55, fee: 37000, label: "Tier 51-55 pcs" },
	{ min_pcs: 56, max_pcs: 60, fee: 41000, label: "Tier 56-60 pcs" },
];

export function calculateTieredFeeRekap(
	totalPcs: number,
	customTiers?: FeeRekapTier[],
): number {
	if (totalPcs <= 0) return 0;
	const tiers =
		customTiers && customTiers.length > 0
			? customTiers
			: DEFAULT_FEE_REKAP_TIERS;
	const matched = tiers.find(
		(tier) =>
			totalPcs >= tier.min_pcs &&
			(tier.max_pcs === null || totalPcs <= tier.max_pcs),
	);
	if (matched) return matched.fee;
	if (customTiers && customTiers.length > 0) {
		return tiers[tiers.length - 1]?.fee ?? 0;
	}
	// Untuk > 60 pcs pada default tier, gunakan kelipatan +Rp4.000 tiap 5 pcs di atas 60
	const extraBlocks = Math.ceil((totalPcs - 60) / 5);
	return 41000 + extraBlocks * 4000;
}

async function getBatchSettingDefaults() {
	const setting = await prisma.setting.findUnique({
		where: { id: "singleton" },
		select: { dailyRate: true, feeRekapTiers: true },
	});
	const dailyRate =
		setting?.dailyRate && typeof setting.dailyRate === "object"
			? (setting.dailyRate as Record<string, number>)
			: DEFAULT_DAILY_RATE;
	const feeRekapTiers = Array.isArray(setting?.feeRekapTiers)
		? (setting.feeRekapTiers as unknown as FeeRekapTier[])
		: undefined;
	return { dailyRate, feeRekapTiers };
}

function computeBatchCalculations(params: {
	countryCode: CountryCode;
	rateHarian?: number | null | undefined;
	rateSeller?: number | null | undefined;
	shippingFee?: number | null | undefined;
	feeWh?: number | null | undefined;
	feeProxy?: number | null | undefined;
	feeGo: number;
	feeRekap: number;
	feeNyelem: number;
	tagihanFreebies?: number;
	items: BatchItemInput[];
	dailyRateConfig?: Record<string, number>;
	feeRekapTiersConfig?: FeeRekapTier[];
}) {
	const {
		countryCode,
		rateHarian,
		rateSeller,
		shippingFee,
		feeWh,
		feeProxy,
		feeGo,
		feeRekap,
		feeNyelem,
		tagihanFreebies = 0,
		items,
		dailyRateConfig,
		feeRekapTiersConfig,
	} = params;

	const totalPcs = items.reduce((sum, item) => sum + (item.pcs || 1), 0);
	const resolvedFeeRekap =
		feeRekap > 0
			? feeRekap
			: calculateTieredFeeRekap(totalPcs, feeRekapTiersConfig);

	const fallbackRate =
		dailyRateConfig?.[countryCode] ?? DEFAULT_DAILY_RATE[countryCode] ?? 1;
	const rate =
		countryCode === CountryCode.INA ? 1 : (rateHarian ?? fallbackRate);
	const sellerRate =
		countryCode === CountryCode.INA
			? 1
			: (rateSeller ?? rateHarian ?? fallbackRate);

	// Khusus Korea (KR): format input harga dibagi 10.000 (misal 0.2 = 2.000 Won)
	const krMultiplier = countryCode === CountryCode.KR ? 10000 : 1;

	const totalHargaAsli = items.reduce(
		(sum, item) => sum + item.hargaAsli * (item.pcs || 1),
		0,
	);

	// 1. Konversi Barang & Ongkir ke IDR (dengan sellerRate untuk modal TF Seller)
	const baseSellerIdr = totalHargaAsli * krMultiplier * sellerRate;
	const whAndProxyIdr = (feeWh ?? 0) + (feeProxy ?? 0);

	// Untuk INA, shippingFee / feeWh / feeProxy merepresentasikan "Harga CO Shopee dari Seller"
	const shippingIdr =
		countryCode === CountryCode.INA
			? (shippingFee ?? 0)
			: (shippingFee ?? 0) * krMultiplier * rate;
	const shippingSellerIdr =
		countryCode === CountryCode.INA
			? (shippingFee ?? 0)
			: (shippingFee ?? 0) * krMultiplier * sellerRate;

	// 2. Subtotal TF Seller (Modal Riil Keluar)
	const computedHargaTfSeller =
		baseSellerIdr + shippingSellerIdr + whAndProxyIdr;

	// 3. Perhitungan Harga Bersih per Buyer & Ringkasan Finansial per Negara
	if (countryCode === CountryCode.JP) {
		// Kasus 4: Jepang (JP) -> Harga jual manual oleh admin, Fee Nyelem flat total 1 batch
		const computedItems = items.map((item) => {
			const pcs = item.pcs || 1;
			const manualPrice = item.hargaJualPerBuyer ?? item.hargaPerBuyer ?? null;
			return {
				...item,
				pcs,
				feeNyelem: item.feeNyelem ?? null,
				hargaPerBuyer: item.hargaPerBuyer ?? manualPrice,
				hargaJualPerBuyer: manualPrice,
			};
		});

		const computedHargaTotal = computedItems.reduce(
			(sum, item) =>
				sum + (item.hargaJualPerBuyer ?? item.hargaPerBuyer ?? 0) * item.pcs,
			0,
		);
		const computedSelisihHarga = computedHargaTotal - computedHargaTfSeller;
		const computedLabaBersih =
			computedSelisihHarga - feeNyelem - resolvedFeeRekap - tagihanFreebies;

		return {
			resolvedFeeRekap,
			computedItems,
			computedHargaTotal: items.length > 0 ? computedHargaTotal : null,
			computedHargaTfSeller: items.length > 0 ? computedHargaTfSeller : null,
			computedSelisihHarga: items.length > 0 ? computedSelisihHarga : null,
			computedLabaBersih: items.length > 0 ? computedLabaBersih : null,
		};
	}

	if (countryCode === CountryCode.INA) {
		// Kasus 5: Indonesia (INA) -> Tagihan Buyer = Harga Asli + Fee GO per pc
		const resolvedFeeGoTotal = feeGo > 0 ? feeGo : 2000 * totalPcs;
		const feeGoPerPc = totalPcs > 0 ? resolvedFeeGoTotal / totalPcs : 2000;

		const computedItems = items.map((item) => {
			const pcs = item.pcs || 1;
			const defaultUnitBuyerIdr = Math.round(item.hargaAsli + feeGoPerPc);
			return {
				...item,
				pcs,
				feeNyelem: item.feeNyelem ?? null,
				hargaPerBuyer: item.hargaPerBuyer ?? defaultUnitBuyerIdr,
				hargaJualPerBuyer: item.hargaJualPerBuyer ?? null,
			};
		});

		const computedHargaTotal = computedItems.reduce(
			(sum, item) => sum + (item.hargaPerBuyer ?? 0) * item.pcs,
			0,
		);
		const computedSelisihHarga = computedHargaTotal - computedHargaTfSeller;
		const computedLabaBersih =
			computedSelisihHarga - feeNyelem - resolvedFeeRekap - tagihanFreebies;

		return {
			resolvedFeeRekap,
			computedItems,
			computedHargaTotal: items.length > 0 ? computedHargaTotal : null,
			computedHargaTfSeller: items.length > 0 ? computedHargaTfSeller : null,
			computedSelisihHarga: items.length > 0 ? computedSelisihHarga : null,
			computedLabaBersih: items.length > 0 ? computedLabaBersih : null,
		};
	}

	// Kasus 1, 2, 3: China (CH), Korea (KR), Thailand (TH)
	// Fee Keseluruhan Batch = Fee WH + Fee Proxy + Fee GO + Fee Rekap
	// Overhead per Pc = (Ongkir IDR + Fee Keseluruhan) / Total Qty + Fee Nyelem per pc
	const feeKeseluruhanBatch = whAndProxyIdr + feeGo + resolvedFeeRekap;
	const sharedOverheadPerPc =
		totalPcs > 0 ? (shippingIdr + feeKeseluruhanBatch) / totalPcs : 0;
	const feeNyelemTotal = items.reduce(
		(sum, item) => sum + (item.feeNyelem ?? feeNyelem) * (item.pcs || 1),
		0,
	);

	const computedItems = items.map((item) => {
		const pcs = item.pcs || 1;
		const itemFeeNyelemPerPc = item.feeNyelem ?? feeNyelem;
		const defaultUnitBuyerIdr = Math.round(
			item.hargaAsli * krMultiplier * rate +
				sharedOverheadPerPc +
				itemFeeNyelemPerPc,
		);
		return {
			...item,
			pcs,
			feeNyelem: item.feeNyelem ?? null,
			hargaPerBuyer: item.hargaPerBuyer ?? defaultUnitBuyerIdr,
			hargaJualPerBuyer: item.hargaJualPerBuyer ?? null,
		};
	});

	const computedHargaTotal = computedItems.reduce(
		(sum, item) => sum + (item.hargaPerBuyer ?? 0) * item.pcs,
		0,
	);
	const computedSelisihHarga = computedHargaTotal - computedHargaTfSeller;
	const computedLabaBersih =
		computedSelisihHarga - resolvedFeeRekap - feeNyelemTotal - tagihanFreebies;

	return {
		resolvedFeeRekap,
		computedItems,
		computedHargaTotal: items.length > 0 ? computedHargaTotal : null,
		computedHargaTfSeller: items.length > 0 ? computedHargaTfSeller : null,
		computedSelisihHarga: items.length > 0 ? computedSelisihHarga : null,
		computedLabaBersih: items.length > 0 ? computedLabaBersih : null,
	};
}

async function resolveAdminNyelemId(
	tx: Prisma.TransactionClient,
	adminNyelemId?: string | null,
): Promise<string | null> {
	if (!adminNyelemId?.trim()) return null;
	const trimmed = adminNyelemId.trim();
	const existing = await tx.user.findUnique({
		where: { id: trimmed },
		select: { id: true },
	});
	return existing ? existing.id : null;
}

async function ensureBuyersExist(
	tx: Prisma.TransactionClient,
	items: Array<{ buyerId: string; buyerName?: string | undefined }>,
) {
	const uniqueBuyers = new Map<string, string>();
	for (const item of items) {
		if (item.buyerId) {
			uniqueBuyers.set(item.buyerId, item.buyerName || item.buyerId);
		}
	}

	for (const [buyerId, buyerName] of uniqueBuyers.entries()) {
		const existing = await tx.user.findUnique({
			where: { id: buyerId },
			select: { id: true },
		});
		if (!existing) {
			const safeSlug = buyerId
				.toLowerCase()
				.replace(/[^a-z0-9._-]/g, "_")
				.slice(0, 40);
			await tx.user.create({
				data: {
					id: buyerId,
					name: buyerName,
					email: `${safeSlug}_${Date.now()}@buyer.ceciz.local`,
					role: Role.BUYER,
					isOnboarded: true,
					isActive: true,
					approvalStatus: VerificationStatus.APPROVED,
					approvedAt: new Date(),
				},
			});
		}
	}
}

async function syncOrdersForBatch(
	tx: Prisma.TransactionClient,
	batch: {
		id: string;
		countryCode: CountryCode;
		batchNumber?: number;
		title?: string;
	},
	items: Array<{
		buyerId: string;
		description: string;
		pcs: number;
		hargaPerBuyer?: number | null | undefined;
		hargaJualPerBuyer?: number | null | undefined;
	}>,
) {
	const isJp = batch.countryCode === CountryCode.JP;
	const setting =
		typeof tx.setting?.findUnique === "function"
			? await tx.setting.findUnique({
					where: { id: "singleton" },
					select: { deadlineBatchHours: true },
				})
			: null;
	const deadlineHours = setting?.deadlineBatchHours ?? 24;
	const now = new Date();
	const defaultDeadline = new Date(
		now.getTime() + deadlineHours * 60 * 60 * 1000,
	);
	const batchCode = batch.batchNumber
		? `${batch.countryCode}-${String(batch.batchNumber).padStart(3, "0")}`
		: batch.countryCode;

	// Group items by buyerId
	const itemsByBuyer = new Map<string, typeof items>();
	for (const item of items) {
		const list = itemsByBuyer.get(item.buyerId) ?? [];
		list.push(item);
		itemsByBuyer.set(item.buyerId, list);
	}

	for (const [buyerId, buyerItems] of itemsByBuyer.entries()) {
		const totalQty = buyerItems.reduce((sum, i) => sum + (i.pcs || 1), 0);

		const existingOrder = await tx.order.findFirst({
			where: { batchId: batch.id, buyerId },
		});

		if (existingOrder) {
			await tx.order.update({
				where: { id: existingOrder.id },
				data: {
					itemQty: totalQty,
					...(existingOrder.orderStatus === OrderStatus.CANCELLED && {
						orderStatus: OrderStatus.CONFIRMED,
					}),
				},
			});
		} else {
			await tx.order.create({
				data: {
					batchId: batch.id,
					buyerId,
					itemQty: totalQty,
					orderStatus: OrderStatus.CONFIRMED,
				},
			});
		}

		// Compute buyer item details & total for Rekapan Jajan (auto-invoice on batch upload, PRD v1.4)
		let missingPrice = false;
		const itemDetail = buyerItems.map((i) => {
			const rawPrice = isJp ? i.hargaJualPerBuyer : i.hargaPerBuyer;
			if (rawPrice === null || rawPrice === undefined) missingPrice = true;
			return {
				item_name: i.description,
				qty: i.pcs || 1,
				harga_per_buyer: Math.round(Number(rawPrice ?? 0)),
			};
		});
		const computedTotal = missingPrice
			? 0
			: itemDetail.reduce((sum, d) => sum + d.harga_per_buyer * d.qty, 0);

		// Sync or auto-create invoice for this buyer & batch
		const existingInvoice = await tx.invoice.findFirst({
			where: { batchId: batch.id, buyerId },
			include: {
				payments: {
					where: {
						verificationStatus: {
							in: [VerificationStatus.PENDING, VerificationStatus.APPROVED],
						},
					},
					select: { id: true },
				},
			},
		});

		if (!existingInvoice && typeof tx.invoice?.create === "function") {
			const createdInvoice = await tx.invoice.create({
				data: {
					buyerId,
					batchId: batch.id,
					totalAmount: computedTotal,
					itemDetail: itemDetail as unknown as Prisma.InputJsonValue,
					jpHargaJual: isJp && !missingPrice ? computedTotal : null,
					invoiceStatus: InvoiceStatus.UNPAID,
					deadlinePayment: defaultDeadline,
				},
			});

			// Send 1x INVOICE_NEW notification immediately (for JP: only when harga_jual_per_buyer is filled)
			if (!missingPrice && typeof tx.notification?.create === "function") {
				await tx.notification.create({
					data: {
						buyerId,
						channel: NotificationChannel.IN_APP,
						type: NotificationType.INVOICE_NEW,
						title: `Tagihan Baru ${batchCode}`,
						body: `Tagihan batch ${batchCode}${batch.title ? ` (${batch.title})` : ""} sebesar Rp${computedTotal.toLocaleString("id-ID")} — deadline ${deadlineHours} jam.`,
						triggeredByEvent: "invoice.created",
						referenceId: createdInvoice.id,
					},
				});
			}
		} else if (
			existingInvoice &&
			existingInvoice.invoiceStatus !== InvoiceStatus.PAID &&
			existingInvoice.invoiceStatus !== InvoiceStatus.AWAITING_VERIFICATION &&
			existingInvoice.payments.length === 0
		) {
			if (!missingPrice) {
				const jpJustPriced =
					isJp &&
					existingInvoice.jpHargaJual === null &&
					Number(existingInvoice.totalAmount) <= 0;

				await tx.invoice.update({
					where: { id: existingInvoice.id },
					data: {
						itemDetail: itemDetail as unknown as Prisma.InputJsonValue,
						totalAmount: computedTotal,
						...(isJp && { jpHargaJual: computedTotal }),
						...(jpJustPriced && { deadlinePayment: defaultDeadline }),
					},
				});

				if (jpJustPriced && typeof tx.notification?.create === "function") {
					await tx.notification.create({
						data: {
							buyerId,
							channel: NotificationChannel.IN_APP,
							type: NotificationType.INVOICE_NEW,
							title: `Tagihan Baru ${batchCode}`,
							body: `Tagihan batch ${batchCode}${batch.title ? ` (${batch.title})` : ""} sebesar Rp${computedTotal.toLocaleString("id-ID")} — deadline ${deadlineHours} jam.`,
							triggeredByEvent: "invoice.created",
							referenceId: existingInvoice.id,
						},
					});
				}
			}
		}
	}

	// Cancel orders & clean unpaid 0-payment invoices for buyers removed from batch (e.g. Oper Slot)
	const activeBuyerIds = [...itemsByBuyer.keys()];
	const removedOrders = await tx.order.findMany({
		where: {
			batchId: batch.id,
			...(activeBuyerIds.length > 0 && {
				buyerId: { notIn: activeBuyerIds },
			}),
			orderStatus: { not: OrderStatus.CANCELLED },
		},
		select: { id: true, buyerId: true },
	});

	for (const ord of removedOrders) {
		const inv = await tx.invoice.findFirst({
			where: { batchId: batch.id, buyerId: ord.buyerId },
			include: {
				payments: {
					select: { id: true, verificationStatus: true },
				},
			},
		});

		const hasActivePayments =
			inv?.payments.some(
				(p) =>
					p.verificationStatus === VerificationStatus.PENDING ||
					p.verificationStatus === VerificationStatus.APPROVED,
			) ?? false;

		if (
			!inv ||
			(inv.invoiceStatus !== InvoiceStatus.PAID && !hasActivePayments)
		) {
			await tx.order.update({
				where: { id: ord.id },
				data: { orderStatus: OrderStatus.CANCELLED },
			});
			if (inv && inv.payments.length === 0) {
				await tx.invoice.delete({ where: { id: inv.id } });
			}
		}
	}
}

export async function createBatch(input: CreateBatchInput) {
	const duplicate = await prisma.batch.findUnique({
		where: {
			countryCode_batchNumber: {
				countryCode: input.countryCode,
				batchNumber: input.batchNumber,
			},
		},
		select: { id: true },
	});

	if (duplicate) {
		throw AppError.conflict(
			"CONFLICT",
			`Batch ${input.countryCode}-${String(input.batchNumber).padStart(3, "0")} sudah terdaftar`,
		);
	}

	const { dailyRate, feeRekapTiers } = await getBatchSettingDefaults();

	const {
		resolvedFeeRekap,
		computedItems,
		computedHargaTotal,
		computedHargaTfSeller,
		computedSelisihHarga,
		computedLabaBersih,
	} = computeBatchCalculations({
		countryCode: input.countryCode,
		rateHarian: input.rateHarian,
		rateSeller: input.rateSeller,
		shippingFee: input.shippingFee,
		feeWh: input.feeWh,
		feeProxy: input.feeProxy,
		feeGo: input.feeGo,
		feeRekap: input.feeRekap,
		feeNyelem: input.feeNyelem,
		tagihanFreebies: input.tagihanFreebies ?? 0,
		items: input.items ?? [],
		dailyRateConfig: dailyRate,
		...(feeRekapTiers && { feeRekapTiersConfig: feeRekapTiers }),
	});

	return prisma.$transaction(async (tx) => {
		const validAdminNyelemId = await resolveAdminNyelemId(
			tx,
			input.adminNyelemId,
		);

		if (computedItems.length > 0) {
			await ensureBuyersExist(tx, computedItems);
		}

		const newBatch = await tx.batch.create({
			data: {
				countryCode: input.countryCode,
				batchNumber: input.batchNumber,
				batchDate: new Date(input.batchDate),
				title: input.title,
				description: input.description ?? null,
				shippingFee: input.shippingFee ?? null,
				feeGo: input.feeGo,
				feeRekap: resolvedFeeRekap,
				feeNyelem: input.feeNyelem,
				rateHarian: input.rateHarian ?? null,
				rateSeller: input.rateSeller ?? null,
				feeWh: input.feeWh ?? null,
				feeProxy: input.feeProxy ?? null,
				tagihanFreebies: input.tagihanFreebies ?? 0,
				adminNyelemId: validAdminNyelemId,
				proxyCoName: input.proxyCoName ?? null,
				status: input.status ?? BatchStatus.OPEN,
				hargaTotal: input.hargaTotal ?? computedHargaTotal,
				hargaTfSeller: input.hargaTfSeller ?? computedHargaTfSeller,
				selisihHarga: input.selisihHarga ?? computedSelisihHarga,
				labaBersih: input.labaBersih ?? computedLabaBersih,
				tracking: {
					create: {
						countryCode: input.countryCode,
						trackingStatus: TrackingStatus.PO,
						whName: input.whName ?? null,
						resiNumber: [],
					},
				},
				...(computedItems.length > 0 && {
					items: {
						create: computedItems.map((item) => ({
							buyerId: item.buyerId,
							buyerName: item.buyerName ?? null,
							description: item.description,
							hargaAsli: item.hargaAsli,
							pcs: item.pcs,
							feeNyelem: item.feeNyelem ?? null,
							hargaPerBuyer: item.hargaPerBuyer ?? null,
							hargaJualPerBuyer: item.hargaJualPerBuyer ?? null,
						})),
					},
				}),
			},
			include: {
				adminNyelem: {
					select: {
						id: true,
						name: true,
					},
				},
				items: true,
				tracking: true,
			},
		});

		if (computedItems.length > 0) {
			await syncOrdersForBatch(tx, newBatch, computedItems);
		}

		return newBatch;
	});
}

export async function updateBatch(id: string, input: UpdateBatchInput) {
	const existingBatch = await prisma.batch.findUnique({
		where: { id },
		include: { items: true, tracking: true },
	});

	if (!existingBatch) {
		throw AppError.notFound("Batch tidak ditemukan");
	}

	const nextCountryCode = input.countryCode ?? existingBatch.countryCode;
	const nextBatchNumber = input.batchNumber ?? existingBatch.batchNumber;

	if (
		nextCountryCode !== existingBatch.countryCode ||
		nextBatchNumber !== existingBatch.batchNumber
	) {
		const duplicate = await prisma.batch.findUnique({
			where: {
				countryCode_batchNumber: {
					countryCode: nextCountryCode,
					batchNumber: nextBatchNumber,
				},
			},
			select: { id: true },
		});
		if (duplicate && duplicate.id !== id) {
			throw AppError.conflict(
				"CONFLICT",
				`Batch ${nextCountryCode}-${String(nextBatchNumber).padStart(3, "0")} sudah terdaftar`,
			);
		}
	}

	const { dailyRate, feeRekapTiers } = await getBatchSettingDefaults();

	const hasFinancialChange =
		input.countryCode !== undefined ||
		input.rateHarian !== undefined ||
		input.rateSeller !== undefined ||
		input.shippingFee !== undefined ||
		input.feeWh !== undefined ||
		input.feeProxy !== undefined ||
		input.feeGo !== undefined ||
		input.feeRekap !== undefined ||
		input.feeNyelem !== undefined;

	return prisma.$transaction(async (tx) => {
		const validAdminNyelemId =
			input.adminNyelemId !== undefined
				? await resolveAdminNyelemId(tx, input.adminNyelemId)
				: undefined;

		let computedFields: ReturnType<typeof computeBatchCalculations> | null =
			null;

		const itemsForCalculation: BatchItemInput[] | null =
			input.items !== undefined
				? input.items
				: hasFinancialChange && existingBatch.items.length > 0
					? existingBatch.items.map((item) => ({
							buyerId: item.buyerId,
							...(item.buyerName !== null && { buyerName: item.buyerName }),
							description: item.description,
							hargaAsli: Number(item.hargaAsli),
							pcs: item.pcs,
							feeNyelem:
								item.feeNyelem !== null ? Number(item.feeNyelem) : null,
							hargaPerBuyer: null,
							hargaJualPerBuyer:
								item.hargaJualPerBuyer !== null
									? Number(item.hargaJualPerBuyer)
									: null,
						}))
					: null;

		if (itemsForCalculation !== null) {
			computedFields = computeBatchCalculations({
				countryCode: nextCountryCode,
				rateHarian:
					input.rateHarian !== undefined
						? input.rateHarian
						: existingBatch.rateHarian !== null
							? Number(existingBatch.rateHarian)
							: null,
				rateSeller:
					input.rateSeller !== undefined
						? input.rateSeller
						: existingBatch.rateSeller !== null
							? Number(existingBatch.rateSeller)
							: null,
				shippingFee:
					input.shippingFee !== undefined
						? input.shippingFee
						: existingBatch.shippingFee !== null
							? Number(existingBatch.shippingFee)
							: null,
				feeWh:
					input.feeWh !== undefined
						? input.feeWh
						: existingBatch.feeWh !== null
							? Number(existingBatch.feeWh)
							: null,
				feeProxy:
					input.feeProxy !== undefined
						? input.feeProxy
						: existingBatch.feeProxy !== null
							? Number(existingBatch.feeProxy)
							: null,
				feeGo:
					input.feeGo !== undefined ? input.feeGo : Number(existingBatch.feeGo),
				feeRekap:
					input.feeRekap !== undefined
						? input.feeRekap
						: Number(existingBatch.feeRekap),
				feeNyelem:
					input.feeNyelem !== undefined
						? input.feeNyelem
						: Number(existingBatch.feeNyelem),
				tagihanFreebies:
					input.tagihanFreebies !== undefined
						? input.tagihanFreebies
						: Number(existingBatch.tagihanFreebies ?? 0),
				items: itemsForCalculation,
				dailyRateConfig: dailyRate,
				...(feeRekapTiers && { feeRekapTiersConfig: feeRekapTiers }),
			});

			if (computedFields.computedItems.length > 0) {
				await ensureBuyersExist(tx, computedFields.computedItems);
			}

			await tx.batchItem.deleteMany({ where: { batchId: id } });
			if (computedFields.computedItems.length > 0) {
				await tx.batchItem.createMany({
					data: computedFields.computedItems.map((item) => ({
						batchId: id,
						buyerId: item.buyerId,
						buyerName: item.buyerName ?? null,
						description: item.description,
						hargaAsli: item.hargaAsli,
						pcs: item.pcs,
						feeNyelem: item.feeNyelem ?? null,
						hargaPerBuyer: item.hargaPerBuyer ?? null,
						hargaJualPerBuyer: item.hargaJualPerBuyer ?? null,
					})),
				});
			}
		}

		if (input.whName !== undefined || input.countryCode !== undefined) {
			await tx.tracking.upsert({
				where: { batchId: id },
				update: {
					...(input.countryCode !== undefined && {
						countryCode: input.countryCode,
					}),
					...(input.whName !== undefined && { whName: input.whName }),
				},
				create: {
					batchId: id,
					countryCode: nextCountryCode,
					trackingStatus: TrackingStatus.PO,
					whName: input.whName ?? null,
					resiNumber: [],
				},
			});
		}

		const updatedBatch = await tx.batch.update({
			where: { id },
			data: {
				...(input.countryCode && {
					countryCode: input.countryCode,
				}),
				...(input.batchNumber && {
					batchNumber: input.batchNumber,
				}),
				...(input.batchDate && { batchDate: input.batchDate }),
				...(input.title && { title: input.title }),
				...(input.description !== undefined && {
					description: input.description,
				}),
				...(input.shippingFee !== undefined && {
					shippingFee: input.shippingFee,
				}),
				...(input.feeGo !== undefined && {
					feeGo: input.feeGo,
				}),
				...(computedFields
					? { feeRekap: computedFields.resolvedFeeRekap }
					: input.feeRekap !== undefined
						? { feeRekap: input.feeRekap }
						: {}),
				...(input.feeNyelem !== undefined && {
					feeNyelem: input.feeNyelem,
				}),
				...(input.rateHarian !== undefined && {
					rateHarian: input.rateHarian,
				}),
				...(input.rateSeller !== undefined && {
					rateSeller: input.rateSeller,
				}),
				...(input.feeWh !== undefined && {
					feeWh: input.feeWh,
				}),
				...(input.feeProxy !== undefined && {
					feeProxy: input.feeProxy,
				}),
				...(input.tagihanFreebies !== undefined && {
					tagihanFreebies: input.tagihanFreebies,
				}),
				...(validAdminNyelemId !== undefined && {
					adminNyelemId: validAdminNyelemId,
				}),
				...(input.proxyCoName !== undefined && {
					proxyCoName: input.proxyCoName,
				}),
				...(input.status && { status: input.status }),
				...(input.hargaTotal !== undefined
					? { hargaTotal: input.hargaTotal }
					: computedFields
						? { hargaTotal: computedFields.computedHargaTotal }
						: {}),
				...(input.hargaTfSeller !== undefined
					? { hargaTfSeller: input.hargaTfSeller }
					: computedFields
						? { hargaTfSeller: computedFields.computedHargaTfSeller }
						: {}),
				...(input.selisihHarga !== undefined
					? { selisihHarga: input.selisihHarga }
					: computedFields
						? { selisihHarga: computedFields.computedSelisihHarga }
						: {}),
				...(input.labaBersih !== undefined
					? { labaBersih: input.labaBersih }
					: computedFields
						? { labaBersih: computedFields.computedLabaBersih }
						: {}),
			},
			include: {
				adminNyelem: {
					select: {
						id: true,
						name: true,
					},
				},
				items: true,
				tracking: true,
			},
		});

		if (computedFields) {
			await syncOrdersForBatch(
				tx,
				updatedBatch,
				computedFields.computedItems,
			);
		}

		return updatedBatch;
	});
}

export async function getBatchStats() {
	const [activeBatches, totalPcProcessed, waitingCalculation, archivedBatches] =
		await Promise.all([
			prisma.batch.count({
				where: { status: BatchStatus.OPEN },
			}),
			prisma.batchItem.aggregate({
				_sum: { pcs: true },
				where: { batch: { status: BatchStatus.OPEN } },
			}),
			prisma.batch.count({
				where: {
					tracking: {
						trackingStatus: {
							in: [
								TrackingStatus.ARRIVED_WH_INA,
								TrackingStatus.BISA_DI_CO,
								TrackingStatus.DONE,
							],
						},
					},
					labaBersih: null,
				},
			}),
			prisma.batch.count({
				where: { status: BatchStatus.ARCHIVED },
			}),
		]);

	return {
		totalBatchAktif: activeBatches,
		totalPcDiproses: totalPcProcessed._sum.pcs || 0,
		menungguKalkulasiLaba: waitingCalculation,
		batchDiarsipkan: archivedBatches,
		activeBatches,
		activePcs: totalPcProcessed._sum.pcs || 0,
		waitingCalculation,
		archivedBatches,
	};
}

export async function getBatches(query: GetBatchQueryInput) {
	const andConditions: Prisma.BatchWhereInput[] = [];

	if (query.countryCode) {
		andConditions.push({ countryCode: query.countryCode });
	}

	if (query.status) {
		andConditions.push({ status: query.status });
	} else if (query.includeArchived === false) {
		andConditions.push({ status: { not: BatchStatus.ARCHIVED } });
	}

	if (query.whName) {
		andConditions.push({
			tracking: {
				whName: { contains: query.whName, mode: "insensitive" },
			},
		});
	}

	if (query.search) {
		const searchTrimmed = query.search.trim();
		const orConditions: Prisma.BatchWhereInput[] = [
			{ title: { contains: searchTrimmed, mode: "insensitive" } },
			{ proxyCoName: { contains: searchTrimmed, mode: "insensitive" } },
			{
				tracking: {
					whName: { contains: searchTrimmed, mode: "insensitive" },
				},
			},
		];

		const searchNum = parseInt(searchTrimmed, 10);
		if (!Number.isNaN(searchNum) && /^\d+$/.test(searchTrimmed)) {
			orConditions.push({ batchNumber: searchNum });
		}

		const match = searchTrimmed.match(/^([a-zA-Z]{2,3})[- ]?(\d+)$/);
		if (match?.[1] && match[2]) {
			const country = match[1].toUpperCase() as CountryCode;
			const num = parseInt(match[2], 10);
			if (Object.values(CountryCode).includes(country)) {
				orConditions.push({
					AND: [{ countryCode: country }, { batchNumber: num }],
				});
			}
		}

		andConditions.push({ OR: orConditions });
	}

	const where: Prisma.BatchWhereInput =
		andConditions.length > 0 ? { AND: andConditions } : {};

	const page = query.page;
	const limit = query.limit;
	const skip = page && limit ? (page - 1) * limit : undefined;
	const take = limit ?? undefined;

	const [batches, total] = await Promise.all([
		prisma.batch.findMany({
			where,
			orderBy: {
				createdAt: "desc",
			},
			...(skip !== undefined && { skip }),
			...(take !== undefined && { take }),
			include: {
				adminNyelem: {
					select: {
						id: true,
						name: true,
					},
				},
				tracking: {
					select: {
						id: true,
						whName: true,
						boxNo: true,
						trackingStatus: true,
					},
				},
				items: {
					select: {
						id: true,
						pcs: true,
						buyerId: true,
						buyerName: true,
					},
				},
				_count: {
					select: {
						items: true,
						orders: true,
					},
				},
			},
		}),
		page && limit ? prisma.batch.count({ where }) : Promise.resolve(undefined),
	]);

	const data = batches.map((batch) => {
		const totalPcs = batch.items.reduce(
			(sum, item) => sum + (item.pcs || 1),
			0,
		);
		const uniqueBuyers = new Set(
			batch.items.map((i) => i.buyerId).filter(Boolean),
		).size;
		return {
			...batch,
			whName: batch.tracking?.whName ?? null,
			totalPcs,
			totalBuyers: uniqueBuyers,
		};
	});

	const pagination =
		page && limit && total !== undefined
			? {
					total,
					page,
					limit,
					totalPages: Math.ceil(total / limit),
				}
			: undefined;

	return { data, pagination };
}

export async function getBatchById(id: string) {
	const batch = await prisma.batch.findUnique({
		where: { id },
		include: {
			adminNyelem: {
				select: {
					id: true,
					name: true,
					email: true,
				},
			},
			items: {
				include: {
					buyer: {
						select: {
							id: true,
							name: true,
							email: true,
							idLine: true,
							contact: true,
						},
					},
				},
			},
			tracking: true,
		},
	});

	if (!batch) throw AppError.notFound("Batch tidak ditemukan");

	return {
		...batch,
		whName: batch.tracking?.whName ?? null,
	};
}

export async function deleteBatch(id: string) {
	const existingBatch = await prisma.batch.findUnique({
		where: { id },
		include: {
			_count: {
				select: {
					items: true,
					orders: true,
					invoices: true,
				},
			},
		},
	});

	if (!existingBatch) throw AppError.notFound("Batch tidak ditemukan");

	if (
		existingBatch._count.items > 0 ||
		existingBatch._count.orders > 0 ||
		existingBatch._count.invoices > 0
	) {
		throw AppError.badRequest(
			"Batch tidak dapat dihapus karena sudah ada pesanan. Silahkan ubah status menjadi CLOSED atau ARCHIVED.",
		);
	}

	await prisma.batch.delete({
		where: { id },
	});
}

export async function getAdminUsers(query: GetAdminUsersQueryInput) {
	const users = await prisma.user.findMany({
		where: {
			isActive: true,
			...(query.role && { role: query.role }),
			...(query.search && {
				OR: [
					{ name: { contains: query.search, mode: "insensitive" } },
					{ email: { contains: query.search, mode: "insensitive" } },
					{ idLine: { contains: query.search, mode: "insensitive" } },
				],
			}),
		},
		orderBy: { name: "asc" },
		select: {
			id: true,
			name: true,
			email: true,
			role: true,
			idLine: true,
			contact: true,
		},
	});

	return users;
}

export async function getNextBatchNumber(countryCode: CountryCode) {
	const lastBatch = await prisma.batch.findFirst({
		where: { countryCode },
		orderBy: { batchNumber: "desc" },
		select: { batchNumber: true },
	});

	const nextBatchNumber = (lastBatch?.batchNumber ?? 0) + 1;

	return {
		countryCode,
		nextBatchNumber,
		formattedCode: `${countryCode}-${String(nextBatchNumber).padStart(3, "0")}`,
	};
}

export async function getBatchFormOptions() {
	const [buyers, admins, settings, lastBatches] = await Promise.all([
		prisma.user.findMany({
			where: { isActive: true, role: Role.BUYER },
			orderBy: { name: "asc" },
			select: {
				id: true,
				name: true,
				email: true,
				idLine: true,
				contact: true,
			},
		}),
		prisma.user.findMany({
			where: { isActive: true, role: { in: [Role.OWNER, Role.STAFF] } },
			orderBy: { name: "asc" },
			select: {
				id: true,
				name: true,
				email: true,
				role: true,
			},
		}),
		prisma.setting.findUnique({
			where: { id: "singleton" },
		}),
		prisma.batch.groupBy({
			by: ["countryCode"],
			_max: { batchNumber: true },
		}),
	]);

	const nextBatchNumbers: Record<string, number> = {
		CH: 1,
		KR: 1,
		TH: 1,
		JP: 1,
		INA: 1,
	};

	for (const row of lastBatches) {
		nextBatchNumbers[row.countryCode] = (row._max.batchNumber ?? 0) + 1;
	}

	return {
		buyers,
		admins,
		nextBatchNumbers,
		settings: {
			defaultFeeNyelem: settings ? Number(settings.defaultFeeNyelem) : 2000,
			dailyRate: settings?.dailyRate ?? DEFAULT_DAILY_RATE,
			feeRekapTiers: settings?.feeRekapTiers ?? DEFAULT_FEE_REKAP_TIERS,
			deadlineBatchHours: settings?.deadlineBatchHours ?? 24,
		},
	};
}

/**
 * PRD Gabungan v1.4 §5.4 & §5.5: Oper Slot (Reassign kepemilikan item ke buyer lain).
 * Tetap editable walau status pembayaran PAID; tercatat di AuditLog; TIDAK mengirim notifikasi ke buyer.
 */
export async function reassignBatchSlot(
	batchId: string,
	input: ReassignSlotInput,
	adminId: string,
) {
	return prisma.$transaction(async (tx) => {
		const batch = await tx.batch.findUnique({
			where: { id: batchId },
			include: { items: true },
		});
		if (!batch) {
			throw AppError.notFound("Batch tidak ditemukan");
		}

		const targetItem = batch.items.find((i) => i.id === input.itemId);
		if (!targetItem) {
			throw AppError.notFound("Item batch tidak ditemukan");
		}

		const oldBuyerId = targetItem.buyerId;
		if (oldBuyerId === input.newBuyerId) {
			throw AppError.badRequest(
				"Buyer tujuan sama dengan pemilik slot saat ini",
			);
		}

		const newBuyer = await tx.user.findFirst({
			where: { id: input.newBuyerId, role: Role.BUYER },
			select: { id: true, name: true, dnLine: true, isActive: true },
		});
		if (!newBuyer || !newBuyer.isActive) {
			throw AppError.notFound("Buyer tujuan tidak ditemukan atau tidak aktif");
		}

		const newBuyerDisplayName = newBuyer.dnLine || newBuyer.name;

		// 1. Reassign BatchItem ownership
		const updatedItem = await tx.batchItem.update({
			where: { id: targetItem.id },
			data: {
				buyerId: newBuyer.id,
				buyerName: newBuyerDisplayName,
			},
		});

		// 2. Recompute remaining items for old buyer & updated items for new buyer
		const allUpdatedItems = batch.items.map((item) =>
			item.id === targetItem.id
				? { ...item, buyerId: newBuyer.id, buyerName: newBuyerDisplayName }
				: item,
		);
		const oldBuyerRemaining = allUpdatedItems.filter(
			(i) => i.buyerId === oldBuyerId,
		);
		const newBuyerItems = allUpdatedItems.filter(
			(i) => i.buyerId === newBuyer.id,
		);

		const isJp = batch.countryCode === CountryCode.JP;
		const buildItemDetail = (list: typeof allUpdatedItems) =>
			list.map((i) => {
				const raw = isJp ? i.hargaJualPerBuyer : i.hargaPerBuyer;
				return {
					item_name: i.description,
					qty: i.pcs || 1,
					harga_per_buyer: Math.round(Number(raw ?? 0)),
				};
			});

		// 3. Sync Orders for both buyers
		const oldOrder = await tx.order.findFirst({
			where: { batchId, buyerId: oldBuyerId },
		});
		if (oldOrder) {
			if (oldBuyerRemaining.length === 0) {
				await tx.order.update({
					where: { id: oldOrder.id },
					data: { orderStatus: OrderStatus.CANCELLED, itemQty: 0 },
				});
			} else {
				const qty = oldBuyerRemaining.reduce((s, i) => s + (i.pcs || 1), 0);
				await tx.order.update({
					where: { id: oldOrder.id },
					data: { itemQty: qty },
				});
			}
		}

		const newBuyerTotalQty = newBuyerItems.reduce(
			(s, i) => s + (i.pcs || 1),
			0,
		);
		const existingNewOrder = await tx.order.findFirst({
			where: { batchId, buyerId: newBuyer.id },
		});
		if (existingNewOrder) {
			await tx.order.update({
				where: { id: existingNewOrder.id },
				data: {
					itemQty: newBuyerTotalQty,
					orderStatus: OrderStatus.CONFIRMED,
				},
			});
		} else {
			await tx.order.create({
				data: {
					batchId,
					buyerId: newBuyer.id,
					itemQty: newBuyerTotalQty,
					orderStatus: OrderStatus.CONFIRMED,
				},
			});
		}

		// 4. Sync Invoices — supports PAID invoices as well (Oper Slot tetap editable walau PAID)
		const oldInvoice = await tx.invoice.findFirst({
			where: { batchId, buyerId: oldBuyerId },
		});
		const newInvoice = await tx.invoice.findFirst({
			where: { batchId, buyerId: newBuyer.id },
		});

		const newDetail = buildItemDetail(newBuyerItems);
		const newTotal = newDetail.reduce(
			(s, d) => s + d.harga_per_buyer * d.qty,
			0,
		);

		if (oldInvoice && oldBuyerRemaining.length === 0 && !newInvoice) {
			// Full slot transfer: move invoice directly to new buyer (preserves PAID status & payment records)
			await tx.invoice.update({
				where: { id: oldInvoice.id },
				data: {
					buyerId: newBuyer.id,
					itemDetail: newDetail as unknown as Prisma.InputJsonValue,
					totalAmount: newTotal,
				},
			});
		} else {
			if (oldInvoice) {
				if (oldBuyerRemaining.length === 0) {
					if (oldInvoice.invoiceStatus !== InvoiceStatus.PAID) {
						await tx.invoice.delete({ where: { id: oldInvoice.id } });
					}
				} else {
					const oldDetail = buildItemDetail(oldBuyerRemaining);
					const oldTotal = oldDetail.reduce(
						(s, d) => s + d.harga_per_buyer * d.qty,
						0,
					);
					await tx.invoice.update({
						where: { id: oldInvoice.id },
						data: {
							itemDetail: oldDetail as unknown as Prisma.InputJsonValue,
							totalAmount: oldTotal,
						},
					});
				}
			}

			if (newInvoice) {
				await tx.invoice.update({
					where: { id: newInvoice.id },
					data: {
						itemDetail: newDetail as unknown as Prisma.InputJsonValue,
						totalAmount: newTotal,
					},
				});
			} else {
				const setting =
					typeof tx.setting?.findUnique === "function"
						? await tx.setting.findUnique({
								where: { id: "singleton" },
								select: { deadlineBatchHours: true },
							})
						: null;
				const deadlineHours = setting?.deadlineBatchHours ?? 24;
				await tx.invoice.create({
					data: {
						buyerId: newBuyer.id,
						batchId,
						totalAmount: newTotal,
						itemDetail: newDetail as unknown as Prisma.InputJsonValue,
						jpHargaJual: isJp && newTotal > 0 ? newTotal : null,
						invoiceStatus:
							oldInvoice?.invoiceStatus === InvoiceStatus.PAID
								? InvoiceStatus.PAID
								: InvoiceStatus.UNPAID,
						deadlinePayment:
							oldInvoice?.deadlinePayment ??
							new Date(Date.now() + deadlineHours * 60 * 60 * 1000),
					},
				});
			}
		}

		// 5. Append-only AuditLog (NO buyer notification per PRD v1.4)
		await recordAuditLog(
			{
				userId: adminId,
				action: AuditAction.OPER_SLOT,
				targetId: targetItem.id,
				reason: input.reason ?? null,
				metadata: {
					batchId,
					itemId: targetItem.id,
					oldBuyerId,
					newBuyerId: newBuyer.id,
					previousInvoiceStatus: oldInvoice?.invoiceStatus ?? null,
				},
			},
			tx,
		);

		return {
			item: updatedItem,
			oldBuyerId,
			newBuyerId: newBuyer.id,
			newBuyerName: newBuyerDisplayName,
		};
	});
}

export async function toggleBatchDoneLaba(batchId: string, doneLaba: boolean) {
	const existing = await prisma.batch.findUnique({
		where: { id: batchId },
		select: { id: true },
	});
	if (!existing) {
		throw AppError.notFound("Batch tidak ditemukan");
	}

	return prisma.batch.update({
		where: { id: batchId },
		data: {
			doneLaba,
			doneLabaAt: doneLaba ? new Date() : null,
		},
		select: {
			id: true,
			countryCode: true,
			batchNumber: true,
			title: true,
			doneLaba: true,
			doneLabaAt: true,
		},
	});
}
