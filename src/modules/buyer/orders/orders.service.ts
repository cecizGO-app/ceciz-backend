import {
	BuyerApprovalStatus,
	CountryCode,
	InvoiceStatus,
	NotificationChannel,
	NotificationType,
	OrderStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { CreateOrderInput, GetOrdersQuery } from "./orders.schema.js";

export async function createOrder(buyerId: string, _input: CreateOrderInput) {
	return prisma.$transaction(async (tx) => {
		const buyer = await tx.user.findUnique({
			where: { id: buyerId },
			select: { isActive: true, approvalStatus: true },
		});
		if (!buyer?.isActive) {
			throw AppError.forbidden("Akun buyer tidak aktif");
		}
		if (buyer.approvalStatus === BuyerApprovalStatus.REJECTED) {
			throw AppError.forbidden(
				"Akun Anda ditolak. Silakan perbarui DN LINE, ID LINE, dan grup LINE pada profil untuk pengajuan ulang.",
			);
		}
		if (buyer.approvalStatus !== BuyerApprovalStatus.APPROVED) {
			throw AppError.forbidden(
				"Akun Anda masih menunggu persetujuan admin. Lengkapi DN LINE, ID LINE, dan grup LINE terlebih dahulu.",
			);
		}

		// 1. Validate batch
		const batch = await tx.batch.findUnique({
			where: { id: _input.batch_id },
			include: {
				items: {
					where: { buyerId },
					select: {
						id: true,
						description: true,
						pcs: true,
						hargaPerBuyer: true,
						hargaJualPerBuyer: true,
					},
				},
			},
		});

		if (!batch) throw AppError.notFound("Batch tidak ditemukan");
		if (batch.status !== "OPEN")
			throw AppError.conflict("BATCH_CLOSED", "Batch sudah ditutup");

		// 2. Get settings for deadline
		const settings = await tx.setting.findUnique({
			where: { id: "singleton" },
			select: { deadlineBatchHours: true, penaltyPerDay: true },
		});
		const deadlineHours = settings?.deadlineBatchHours ?? 24;

		const isJp = batch.countryCode === CountryCode.JP;

		// 3. Find buyer's items in this batch to calculate total
		const buyerItems = batch.items;
		if (buyerItems.length === 0) {
			throw AppError.badRequest(
				"Tidak ada item untukmu di batch ini. Hubungi admin untuk menambahkan item.",
			);
		}

		// 4. Calculate total amount and item detail consistently with Admin Invoices
		let missingPrice = false;
		const itemDetail = buyerItems.map((item) => {
			const rawPrice = isJp ? item.hargaJualPerBuyer : item.hargaPerBuyer;
			if (rawPrice === null || rawPrice === undefined) {
				missingPrice = true;
			}
			return {
				item_name: item.description,
				qty: item.pcs || 1,
				harga_per_buyer: Math.round(Number(rawPrice ?? 0)),
			};
		});

		const totalPcs = itemDetail.reduce((sum, item) => sum + item.qty, 0);

		if (!isJp && missingPrice) {
			throw AppError.conflict(
				"INVOICE_NOT_AVAILABLE",
				"Harga item belum tersedia. Hubungi admin.",
			);
		}

		const totalAmount =
			isJp && missingPrice
				? null
				: itemDetail.reduce(
						(sum, item) => sum + item.harga_per_buyer * item.qty,
						0,
					);

		// 5. Upsert order (authoritative qty from batch items)
		const existingOrder = await tx.order.findFirst({
			where: { batchId: _input.batch_id, buyerId },
		});

		const order = existingOrder
			? await tx.order.update({
					where: { id: existingOrder.id },
					data: {
						itemQty: totalPcs,
						orderStatus:
							existingOrder.orderStatus === OrderStatus.CANCELLED
								? OrderStatus.PENDING
								: existingOrder.orderStatus,
					},
				})
			: await tx.order.create({
					data: {
						batchId: _input.batch_id,
						buyerId,
						itemQty: totalPcs,
					},
				});

		// 6. 1 invoice per buyer per batch: upsert
		const existingInvoice = await tx.invoice.findFirst({
			where: { batchId: _input.batch_id, buyerId },
			include: {
				payments: {
					where: {
						verificationStatus: {
							in: [VerificationStatus.APPROVED, VerificationStatus.PENDING],
						},
					},
					select: { id: true, verificationStatus: true },
				},
			},
		});

		const deadlinePayment = new Date(
			Date.now() + deadlineHours * 60 * 60 * 1000,
		);

		if (existingInvoice) {
			const hasApproved = existingInvoice.payments.some(
				(p) => p.verificationStatus === VerificationStatus.APPROVED,
			);
			if (
				existingInvoice.invoiceStatus === InvoiceStatus.PAID ||
				hasApproved
			) {
				throw AppError.conflict(
					"INVOICE_ALREADY_PAID",
					"Pembayaran invoice sudah disetujui. Tidak dapat mengubah order.",
				);
			}
			const hasPending = existingInvoice.payments.some(
				(p) => p.verificationStatus === VerificationStatus.PENDING,
			);
			if (
				existingInvoice.invoiceStatus === InvoiceStatus.AWAITING_VERIFICATION ||
				hasPending
			) {
				throw AppError.conflict(
					"PAYMENT_ALREADY_PENDING",
					"Pembayaran invoice sedang menunggu verifikasi. Tidak dapat mengubah order.",
				);
			}
		}

		const invoice = existingInvoice
			? await tx.invoice.update({
					where: { id: existingInvoice.id },
					data: {
						itemDetail,
						...(totalAmount !== null && { totalAmount }),
					},
				})
			: await tx.invoice.create({
					data: {
						buyerId,
						batchId: _input.batch_id,
						totalAmount: totalAmount ?? 0,
						itemDetail,
						invoiceStatus: InvoiceStatus.UNPAID,
						deadlinePayment,
					},
				});

		// Notify only when a brand-new invoice with confirmed price is created
		if (!existingInvoice && !(isJp && totalAmount === null)) {
			await tx.notification.create({
				data: {
					buyerId,
					channel: NotificationChannel.IN_APP,
					type: NotificationType.INVOICE_NEW,
					title: "Invoice Baru",
					body: `Tagihan batch ${batch.title} sebesar Rp ${totalAmount?.toLocaleString("id-ID") ?? "-"} telah dibuat.`,
					triggeredByEvent: "ORDER_CREATED",
					referenceId: invoice.id,
				},
			});
		}

		return {
			order,
			invoice: {
				...invoice,
				totalAmount: Number(invoice.totalAmount),
			},
		};
	});
}

export async function getOrders(buyerId: string, query: GetOrdersQuery) {
	const { skip, take } = getPaginationArgs(query);

	const where = {
		buyerId,
		...(query.status && { orderStatus: query.status }),
	};

	const [orders, total] = await Promise.all([
		prisma.order.findMany({
			where,
			skip,
			take,
			orderBy: { createdAt: "desc" },
			include: {
				batch: {
					select: {
						id: true,
						title: true,
						countryCode: true,
						batchNumber: true,
						status: true,
					},
				},
			},
		}),
		prisma.order.count({ where }),
	]);

	if (orders.length === 0) {
		return { data: [], meta: buildMeta(total, query.page, query.limit) };
	}

	const batchIds = orders.map((o) => o.batchId);
	const invoices = await prisma.invoice.findMany({
		where: { buyerId, batchId: { in: batchIds } },
		select: {
			id: true,
			batchId: true,
			totalAmount: true,
			invoiceStatus: true,
			deadlinePayment: true,
		},
	});

	const now = new Date();
	const invoiceByBatch = Object.fromEntries(
		invoices.map((inv) => {
			const effectiveStatus =
				inv.invoiceStatus === InvoiceStatus.UNPAID &&
				inv.deadlinePayment.getTime() < now.getTime()
					? InvoiceStatus.OVERDUE
					: inv.invoiceStatus;
			return [
				inv.batchId,
				{
					id: inv.id,
					batchId: inv.batchId,
					total_amount: Number(inv.totalAmount),
					invoiceStatus: effectiveStatus,
					deadlinePayment: inv.deadlinePayment,
				},
			];
		}),
	);

	const data = orders.map((order) => ({
		id: order.id,
		batch_id: order.batchId,
		batch: order.batch,
		item_qty: order.itemQty,
		order_status: order.orderStatus,
		created_at: order.createdAt,
		invoice_summary: invoiceByBatch[order.batchId] ?? null,
	}));

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getOrderById(buyerId: string, orderId: string) {
	const order = await prisma.order.findFirst({
		where: { id: orderId, buyerId },
		include: {
			batch: {
				select: {
					id: true,
					title: true,
					countryCode: true,
					batchNumber: true,
					status: true,
					batchDate: true,
				},
			},
		},
	});

	if (!order) return null;

	const invoice = await prisma.invoice.findFirst({
		where: { batchId: order.batchId, buyerId },
		select: {
			id: true,
			totalAmount: true,
			invoiceStatus: true,
			deadlinePayment: true,
			itemDetail: true,
		},
	});

	const now = new Date();
	const effectiveStatus =
		invoice &&
		invoice.invoiceStatus === InvoiceStatus.UNPAID &&
		invoice.deadlinePayment.getTime() < now.getTime()
			? InvoiceStatus.OVERDUE
			: invoice?.invoiceStatus;

	return {
		id: order.id,
		batch: order.batch,
		item_qty: order.itemQty,
		order_status: order.orderStatus,
		created_at: order.createdAt,
		invoice_summary: invoice
			? {
					id: invoice.id,
					invoiceStatus: effectiveStatus,
					deadlinePayment: invoice.deadlinePayment,
					itemDetail: invoice.itemDetail,
					total_amount: Number(invoice.totalAmount),
				}
			: null,
	};
}
