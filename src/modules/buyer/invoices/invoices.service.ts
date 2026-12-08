import type { Prisma } from "@/generated/prisma/client";
import {
	CountryCode,
	InvoiceStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { calcPenalty } from "@/services/penalty.service";
import type { GetInvoicesQuery } from "./invoices.schema.js";

function resolveEffectiveStatus(
	status: InvoiceStatus,
	deadline: Date,
	now: Date = new Date(),
): InvoiceStatus {
	if (status === InvoiceStatus.UNPAID && deadline.getTime() < now.getTime()) {
		return InvoiceStatus.OVERDUE;
	}
	return status;
}

async function getPenaltyPerDay(): Promise<number> {
	const settings = await prisma.setting.findUnique({
		where: { id: "singleton" },
		select: { penaltyPerDay: true },
	});
	return Number(settings?.penaltyPerDay ?? 2000);
}

export async function getInvoices(buyerId: string, query: GetInvoicesQuery) {
	const { skip, take } = getPaginationArgs(query);
	const now = new Date();

	const and: Prisma.InvoiceWhereInput[] = [{ buyerId }];
	if (query.batch_id) and.push({ batchId: query.batch_id });
	if (query.status === InvoiceStatus.UNPAID) {
		and.push({
			invoiceStatus: InvoiceStatus.UNPAID,
			deadlinePayment: { gte: now },
		});
	} else if (query.status === InvoiceStatus.OVERDUE) {
		and.push({
			OR: [
				{ invoiceStatus: InvoiceStatus.OVERDUE },
				{
					invoiceStatus: InvoiceStatus.UNPAID,
					deadlinePayment: { lt: now },
				},
			],
		});
	} else if (query.status) {
		and.push({ invoiceStatus: query.status });
	}

	const where: Prisma.InvoiceWhereInput = { AND: and };

	const [invoices, total] = await Promise.all([
		prisma.invoice.findMany({
			where,
			skip,
			take,
			orderBy: { createdAt: "desc" },
			select: {
				id: true,
				batchId: true,
				totalAmount: true,
				invoiceStatus: true,
				deadlinePayment: true,
				penaltyWaived: true,
				createdAt: true,
				batch: {
					select: {
						id: true,
						title: true,
						countryCode: true,
						batchNumber: true,
					},
				},
				payments: {
					orderBy: { createdAt: "desc" },
					select: {
						amount: true,
						verificationStatus: true,
						rejectReason: true,
					},
				},
			},
		}),
		prisma.invoice.count({ where }),
	]);

	const penaltyPerDay = await getPenaltyPerDay();

	const data = invoices.map((inv) => {
		const isPaid = inv.invoiceStatus === InvoiceStatus.PAID;
		const totalAmount = Number(inv.totalAmount);
		const isJpPendingPrice =
			inv.batch.countryCode === CountryCode.JP && totalAmount <= 0;
		const penaltyAmount =
			isPaid || isJpPendingPrice
				? 0
				: calcPenalty(inv.deadlinePayment, penaltyPerDay, inv.penaltyWaived, now);
		const totalPaid = inv.payments
			.filter(
				(p) =>
					p.verificationStatus === undefined ||
					p.verificationStatus === VerificationStatus.APPROVED,
			)
			.reduce((s, p) => s + Number(p.amount), 0);
		const latestPayment = inv.payments[0] ?? null;
		const amountDue = isJpPendingPrice ? 0 : totalAmount + penaltyAmount;

		return {
			id: inv.id,
			batch_id: inv.batchId,
			batch: inv.batch,
			available: !isJpPendingPrice,
			price_status: isJpPendingPrice ? "PENDING" : "AVAILABLE",
			total_amount: totalAmount,
			invoice_status: isJpPendingPrice
				? inv.invoiceStatus
				: resolveEffectiveStatus(inv.invoiceStatus, inv.deadlinePayment, now),
			deadline_payment: inv.deadlinePayment,
			penalty_amount: penaltyAmount,
			penalty_waived: inv.penaltyWaived,
			amount_due: amountDue,
			total_paid: totalPaid,
			remaining_amount: Math.max(amountDue - totalPaid, 0),
			latest_payment_status: latestPayment?.verificationStatus ?? null,
			reject_reason: latestPayment?.rejectReason ?? null,
			created_at: inv.createdAt,
		};
	});

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getInvoiceById(buyerId: string, invoiceId: string) {
	const invoice = await prisma.invoice.findFirst({
		where: { id: invoiceId, buyerId },
		include: {
			batch: {
				select: {
					id: true,
					title: true,
					countryCode: true,
					batchNumber: true,
					batchDate: true,
				},
			},
			payments: {
				orderBy: { createdAt: "desc" },
				select: {
					id: true,
					amount: true,
					paymentMethod: true,
					paymentDate: true,
					paymentProofUrl: true,
					verificationStatus: true,
					rejectReason: true,
					createdAt: true,
				},
			},
		},
	});

	if (!invoice) return null;

	// JP gating: if JP and harga_jual is null/0, return limited info
	const isJp = invoice.batch.countryCode === CountryCode.JP;
	if (isJp && Number(invoice.totalAmount) <= 0) {
		return {
			available: false,
			message: "Menunggu konfirmasi harga dari admin",
		};
	}

	const penaltyPerDay = await getPenaltyPerDay();
	const now = new Date();
	const isPaid = invoice.invoiceStatus === InvoiceStatus.PAID;
	const penaltyAmount = isPaid
		? 0
		: calcPenalty(
				invoice.deadlinePayment,
				penaltyPerDay,
				invoice.penaltyWaived,
				now,
			);
	const totalAmount = Number(invoice.totalAmount);
	const amountDue = totalAmount + penaltyAmount;
	const totalPaid = invoice.payments
		.filter((p) => p.verificationStatus === VerificationStatus.APPROVED)
		.reduce((s, p) => s + Number(p.amount), 0);
	const latestPayment = invoice.payments[0] ?? null;

	return {
		available: true,
		id: invoice.id,
		batch_id: invoice.batchId,
		batch: invoice.batch,
		total_amount: totalAmount,
		item_detail: invoice.itemDetail,
		invoice_status: resolveEffectiveStatus(
			invoice.invoiceStatus,
			invoice.deadlinePayment,
			now,
		),
		deadline_payment: invoice.deadlinePayment,
		penalty_amount: penaltyAmount,
		penalty_waived: invoice.penaltyWaived,
		amount_due: amountDue,
		total_paid: totalPaid,
		remaining_amount: Math.max(amountDue - totalPaid, 0),
		latest_payment_status: latestPayment?.verificationStatus ?? null,
		reject_reason: latestPayment?.rejectReason ?? null,
		payments: invoice.payments.map((p) => ({
			...p,
			amount: Number(p.amount),
		})),
		created_at: invoice.createdAt,
	};
}
