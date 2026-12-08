import type { Prisma } from "@/generated/prisma/client";
import {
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
import {
	computeLabaDeductions,
	computeTaxAndLaba,
	toNumberOrNull,
} from "@/lib/batchLaba";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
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
	const lastTier = tiers[tiers.length - 1];
	if (lastTier && lastTier.max_pcs !== null && totalPcs > lastTier.max_pcs) {
		// Untuk > max_pcs (default 60 pcs), gunakan kelipatan +Rp4.000 tiap 5 pcs
		const extraBlocks = Math.ceil((totalPcs - lastTier.max_pcs) / 5);
		return lastTier.fee + extraBlocks * 4000;
	}
	return lastTier?.fee ?? 0;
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
		// Kasus 4: Jepang (JP) -> Harga jual manual oleh admin (bisa null jika belum diisi), Fee Nyelem flat total 1 batch
		const computedItems = items.map((item) => {
			const pcs = item.pcs || 1;
			const manualPrice =
				item.hargaJualPerBuyer !== undefined ? item.hargaJualPerBuyer : null;
			return {
				...item,
				pcs,
				feeNyelem: item.feeNyelem ?? null,
				hargaPerBuyer: manualPrice,
				hargaJualPerBuyer: manualPrice,
			};
		});

		const computedHargaTotal = computedItems.reduce(
			(sum, item) => sum + (item.hargaJualPerBuyer ?? 0) * item.pcs,
			0,
		);
		const computedSelisihHarga = computedHargaTotal - computedHargaTfSeller;
		const computedLabaBersih =
			computedSelisihHarga - feeNyelem - resolvedFeeRekap - tagihanFreebies;

		return {
			resolvedFeeRekap,
			resolvedFeeNyelem: feeNyelem,
			computedItems,
			computedHargaTotal: items.length > 0 ? computedHargaTotal : null,
			computedHargaTfSeller: items.length > 0 ? computedHargaTfSeller : null,
			computedSelisihHarga: items.length > 0 ? computedSelisihHarga : null,
			computedLabaBersih: items.length > 0 ? computedLabaBersih : null,
		};
	}

	if (countryCode === CountryCode.INA) {
		// Kasus 5: Indonesia (INA) -> Tagihan Buyer = Harga Asli + Fee GO per pc
		// feeNyelem pakai nominal total batch (default 13 tier)
		const resolvedFeeGoTotal = feeGo > 0 ? feeGo : 2000 * totalPcs;
		const feeGoPerPc = totalPcs > 0 ? resolvedFeeGoTotal / totalPcs : 2000;
		const resolvedFeeNyelem =
			feeNyelem > 0
				? feeNyelem
				: calculateTieredFeeRekap(totalPcs, feeRekapTiersConfig);

		const computedItems = items.map((item) => {
			const pcs = item.pcs || 1;
			const defaultUnitBuyerIdr = Math.round(item.hargaAsli + feeGoPerPc);
			return {
				...item,
				pcs,
				feeNyelem: item.feeNyelem ?? null,
				hargaPerBuyer: defaultUnitBuyerIdr,
				hargaJualPerBuyer: item.hargaJualPerBuyer ?? null,
			};
		});

		const computedHargaTotal = computedItems.reduce(
			(sum, item) => sum + (item.hargaPerBuyer ?? 0) * item.pcs,
			0,
		);
		const computedSelisihHarga = computedHargaTotal - computedHargaTfSeller;
		const computedLabaBersih =
			computedSelisihHarga - resolvedFeeNyelem - resolvedFeeRekap;

		return {
			resolvedFeeRekap,
			resolvedFeeNyelem,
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
			// Dual-layer (PRD v1.6 §6.1): nilai server selalu dipakai, input client diabaikan
			hargaPerBuyer: defaultUnitBuyerIdr,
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
		resolvedFeeNyelem: feeNyelem,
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
		resolvedFeeNyelem,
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

	// Kalkulasi internal tax/laba (server-side, PRD v1.6 §6.1 & §6.3)
	const createLaba = computeTaxAndLaba({
		selisihHarga: computedSelisihHarga,
		deductions:
			computedSelisihHarga !== null && computedLabaBersih !== null
				? computedSelisihHarga - computedLabaBersih
				: 0,
		tagihanPc: input.tagihanPc,
		tagihanFreebies: input.tagihanFreebies,
		hargaCoShopee: input.hargaCoShopee,
		hargaTagihanWh: input.hargaTagihanWh,
	});
	const createSelisihTax = createLaba.hasTaxData
		? createLaba.selisihTax
		: (input.selisihTax ?? null);
	const createLabaKotor = createLaba.labaKotor ?? input.labaKotor ?? null;
	const createLabaBersih = createLaba.labaBersih ?? input.labaBersih ?? null;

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
				feeNyelem: resolvedFeeNyelem,
				rateHarian: input.rateHarian ?? null,
				rateSeller: input.rateSeller ?? null,
				feeWh: input.feeWh ?? null,
				feeProxy: input.feeProxy ?? null,
				tagihanFreebies: input.tagihanFreebies ?? 0,
				adminNyelemId: validAdminNyelemId,
				proxyCoName: input.proxyCoName ?? null,
				status: input.status ?? BatchStatus.OPEN,
				hargaTotal: computedHargaTotal,
				hargaTfSeller: computedHargaTfSeller,
				selisihHarga: computedSelisihHarga,
				...(input.pemasukanTax !== undefined && {
					pemasukanTax: input.pemasukanTax,
				}),
				...(input.tagihanPc !== undefined && { tagihanPc: input.tagihanPc }),
				...(input.tagihanFreebies !== undefined && {
					tagihanFreebies: input.tagihanFreebies,
				}),
				...(input.hargaCoShopee !== undefined && {
					hargaCoShopee: input.hargaCoShopee,
				}),
				...(input.hargaTagihanWh !== undefined && {
					hargaTagihanWh: input.hargaTagihanWh,
				}),
				selisihTax: createSelisihTax,
				labaKotor: createLabaKotor,
				labaBersih: createLabaBersih,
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
					input.tagihanFreebies !== undefined && input.tagihanFreebies !== null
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

		// ===== Kalkulasi internal tax/laba (server-side, PRD v1.6 §6.1 & §6.3) =====
		const pick = (
			inputVal: number | null | undefined,
			existingVal: unknown,
		): number | null =>
			inputVal !== undefined ? inputVal : toNumberOrNull(existingVal);

		const nextTagihanPc = pick(input.tagihanPc, existingBatch.tagihanPc);
		const nextTagihanFreebies = pick(
			input.tagihanFreebies,
			existingBatch.tagihanFreebies,
		);
		const nextHargaCoShopee = pick(
			input.hargaCoShopee,
			existingBatch.hargaCoShopee,
		);
		const nextHargaTagihanWh = pick(
			input.hargaTagihanWh,
			existingBatch.hargaTagihanWh,
		);
		const nextSelisihHarga = computedFields
			? computedFields.computedSelisihHarga
			: pick(input.selisihHarga, existingBatch.selisihHarga);

		const shouldRecalcLaba =
			computedFields !== null ||
			input.tagihanPc !== undefined ||
			input.tagihanFreebies !== undefined ||
			input.hargaCoShopee !== undefined ||
			input.hargaTagihanWh !== undefined ||
			input.selisihHarga !== undefined ||
			input.selisihTax !== undefined ||
			input.labaKotor !== undefined ||
			input.labaBersih !== undefined ||
			input.feeNyelem !== undefined ||
			input.feeRekap !== undefined;

		let labaData: {
			selisihTax?: number | null;
			labaKotor?: number | null;
			labaBersih?: number | null;
		} = {};
		if (shouldRecalcLaba) {
			let deductions: number;
			if (
				computedFields &&
				computedFields.computedSelisihHarga !== null &&
				computedFields.computedLabaBersih !== null
			) {
				deductions =
					computedFields.computedSelisihHarga -
					computedFields.computedLabaBersih;
			} else {
				deductions = computeLabaDeductions({
					countryCode: nextCountryCode,
					feeNyelem:
						input.feeNyelem !== undefined
							? input.feeNyelem
							: Number(existingBatch.feeNyelem),
					feeRekap:
						input.feeRekap !== undefined
							? input.feeRekap
							: Number(existingBatch.feeRekap),
					items: existingBatch.items.map((item) => ({
						pcs: item.pcs,
						feeNyelem: toNumberOrNull(item.feeNyelem),
					})),
				});
			}

			const laba = computeTaxAndLaba({
				selisihHarga: nextSelisihHarga,
				deductions,
				tagihanPc: nextTagihanPc,
				tagihanFreebies: nextTagihanFreebies,
				hargaCoShopee: nextHargaCoShopee,
				hargaTagihanWh: nextHargaTagihanWh,
			});

			// Nilai server selalu dipakai bila bisa dihitung; fallback ke input Owner
			// hanya bila data dasar (selisih harga) belum tersedia.
			labaData = {
				selisihTax: laba.hasTaxData
					? laba.selisihTax
					: input.selisihTax !== undefined
						? input.selisihTax
						: toNumberOrNull(existingBatch.selisihTax),
				labaKotor:
					laba.labaKotor ??
					(input.labaKotor !== undefined
						? input.labaKotor
						: toNumberOrNull(existingBatch.labaKotor)),
				labaBersih:
					laba.labaBersih ??
					(input.labaBersih !== undefined
						? input.labaBersih
						: toNumberOrNull(existingBatch.labaBersih)),
			};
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
				...(computedFields
					? { feeNyelem: computedFields.resolvedFeeNyelem }
					: input.feeNyelem !== undefined
						? { feeNyelem: input.feeNyelem }
						: {}),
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
				...(computedFields
					? { hargaTotal: computedFields.computedHargaTotal }
					: input.hargaTotal !== undefined
						? { hargaTotal: input.hargaTotal }
						: {}),
				...(computedFields
					? { hargaTfSeller: computedFields.computedHargaTfSeller }
					: input.hargaTfSeller !== undefined
						? { hargaTfSeller: input.hargaTfSeller }
						: {}),
				...(computedFields
					? { selisihHarga: computedFields.computedSelisihHarga }
					: input.selisihHarga !== undefined
						? { selisihHarga: input.selisihHarga }
						: {}),
				...(input.pemasukanTax !== undefined && {
					pemasukanTax: input.pemasukanTax,
				}),
				...(input.tagihanPc !== undefined && { tagihanPc: input.tagihanPc }),
				...(input.tagihanFreebies !== undefined && {
					tagihanFreebies: input.tagihanFreebies,
				}),
				...(input.hargaCoShopee !== undefined && {
					hargaCoShopee: input.hargaCoShopee,
				}),
				...(input.hargaTagihanWh !== undefined && {
					hargaTagihanWh: input.hargaTagihanWh,
				}),
				...labaData,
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
			await syncOrdersForBatch(tx, updatedBatch, computedFields.computedItems);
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

export async function getBatches(query: GetBatchQueryInput, userRole?: Role) {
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

	const isStaff = userRole === Role.STAFF;
	const data = batches.map((batch) => {
		const totalPcs = batch.items.reduce(
			(sum, item) => sum + (item.pcs || 1),
			0,
		);
		const uniqueBuyers = new Set(
			batch.items.map((i) => i.buyerId).filter(Boolean),
		).size;
		const base = {
			...batch,
			whName: batch.tracking?.whName ?? null,
			totalPcs,
			totalBuyers: uniqueBuyers,
		};
		return sanitizeBatchForRole(base, isStaff ? Role.STAFF : userRole);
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

export async function getBatchById(id: string, userRole?: Role) {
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

	const result = {
		...batch,
		whName: batch.tracking?.whName ?? null,
	};

	return sanitizeBatchForRole(result, userRole);
}

const STAFF_HIDDEN_BATCH_FIELDS = [
	"labaBersih",
	"labaKotor",
	"selisihHarga",
	"selisihTax",
	"tagihanPc",
	"tagihanFreebies",
	"pemasukanTax",
	"hargaCoShopee",
	"hargaTagihanWh",
	"doneLaba",
	"doneLabaAt",
] as const;

/**
 * Sembunyikan field kalkulasi internal Owner dari response untuk STAFF.
 */
export function sanitizeBatchForRole<T extends object>(
	batch: T,
	userRole?: Role | string,
): T | Omit<T, (typeof STAFF_HIDDEN_BATCH_FIELDS)[number]> {
	if (userRole !== Role.STAFF) return batch;
	const sanitized = { ...batch } as Record<string, unknown>;
	for (const field of STAFF_HIDDEN_BATCH_FIELDS) {
		delete sanitized[field];
	}
	return sanitized as Omit<T, (typeof STAFF_HIDDEN_BATCH_FIELDS)[number]>;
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
			...(query.role === Role.BUYER && {
				approvalStatus: VerificationStatus.APPROVED,
			}),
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
			where: {
				isActive: true,
				role: Role.BUYER,
				approvalStatus: VerificationStatus.APPROVED,
			},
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

export async function reassignBatchSlot(
	batchId: string,
	input: ReassignSlotInput,
) {
	const batch = await prisma.batch.findUnique({
		where: { id: batchId },
		include: { items: true },
	});
	if (!batch) {
		throw AppError.notFound("Batch tidak ditemukan");
	}

	const targetItem = batch.items.find((item) => item.id === input.batchItemId);
	if (!targetItem) {
		throw AppError.notFound("Item slot tidak ditemukan pada batch ini");
	}

	const newBuyer = await prisma.user.findUnique({
		where: { id: input.newBuyerId },
		select: { id: true, name: true, role: true },
	});
	if (!newBuyer || newBuyer.role !== Role.BUYER) {
		throw AppError.notFound("Buyer tujuan tidak ditemukan");
	}

	const previousBuyerId = targetItem.buyerId;

	return prisma.$transaction(async (tx) => {
		const updatedItem = await tx.batchItem.update({
			where: { id: targetItem.id },
			data: {
				buyerId: newBuyer.id,
				buyerName: newBuyer.name,
			},
		});

		const updatedItems = await tx.batchItem.findMany({
			where: { batchId },
		});

		await syncOrdersForBatch(
			tx,
			{ id: batch.id, countryCode: batch.countryCode },
			updatedItems.map((item) => ({
				buyerId: item.buyerId,
				description: item.description,
				pcs: item.pcs,
				hargaPerBuyer:
					item.hargaPerBuyer !== null ? Number(item.hargaPerBuyer) : null,
				hargaJualPerBuyer:
					item.hargaJualPerBuyer !== null
						? Number(item.hargaJualPerBuyer)
						: null,
			})),
		);

		return {
			batchId,
			batchItemId: updatedItem.id,
			previousBuyerId,
			newBuyerId: newBuyer.id,
			newBuyerName: newBuyer.name,
			reason: input.reason ?? null,
		};
	});
}

export async function toggleDoneLaba(batchId: string, doneLaba: boolean) {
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
			labaBersih: true,
		},
	});
}
