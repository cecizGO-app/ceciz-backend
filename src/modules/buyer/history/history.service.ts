import { InvoiceStatus, VerificationStatus } from "@/generated/prisma/enums";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { GetHistoryQuery } from "./history.schema.js";

export async function getBatchHistory(buyerId: string, query: GetHistoryQuery) {
	const { skip, take } = getPaginationArgs(query);

	const where = {
		buyerId,
		invoiceStatus: InvoiceStatus.PAID,
	};

	const [invoices, total] = await Promise.all([
		prisma.invoice.findMany({
			where,
			skip,
			take,
			orderBy: { updatedAt: "desc" },
			select: {
				id: true,
				batchId: true,
				totalAmount: true,
				invoiceStatus: true,
				deadlinePayment: true,
				createdAt: true,
				updatedAt: true,
				batch: {
					select: {
						id: true,
						title: true,
						batchNumber: true,
						countryCode: true,
						batchDate: true,
						status: true,
					},
				},
			},
		}),
		prisma.invoice.count({ where }),
	]);

	const data = invoices.map((inv) => ({
		id: inv.id,
		batch_id: inv.batchId,
		total_amount: Number(inv.totalAmount),
		invoice_status: inv.invoiceStatus,
		deadline_payment: inv.deadlinePayment,
		batch: inv.batch,
		created_at: inv.createdAt,
		updated_at: inv.updatedAt,
	}));

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getPaymentHistory(
	buyerId: string,
	query: GetHistoryQuery,
) {
	const { skip, take } = getPaginationArgs(query);
	const fetchLimit = skip + take;

	const paymentWhere = {
		buyerId,
		verificationStatus: VerificationStatus.APPROVED,
	};

	const taxPaymentWhere = {
		buyerId,
		taxVerificationStatus: VerificationStatus.APPROVED,
	};

	const [payments, paymentTotal, taxPayments, taxPaymentTotal] =
		await Promise.all([
			prisma.payment.findMany({
				where: paymentWhere,
				take: fetchLimit,
				orderBy: { updatedAt: "desc" },
				select: {
					id: true,
					invoiceId: true,
					amount: true,
					paymentMethod: true,
					paymentDate: true,
					paymentProofUrl: true,
					verificationStatus: true,
					verifiedAt: true,
					notes: true,
					createdAt: true,
					updatedAt: true,
					invoice: {
						select: {
							id: true,
							invoiceStatus: true,
							batch: {
								select: {
									id: true,
									title: true,
									batchNumber: true,
									countryCode: true,
								},
							},
						},
					},
				},
			}),
			prisma.payment.count({ where: paymentWhere }),
			prisma.taxPayment.findMany({
				where: taxPaymentWhere,
				take: fetchLimit,
				orderBy: { updatedAt: "desc" },
				select: {
					id: true,
					taxInvoiceId: true,
					amount: true,
					paymentMethod: true,
					paymentDate: true,
					taxPaymentProofUrl: true,
					taxVerificationStatus: true,
					verifiedAt: true,
					createdAt: true,
					updatedAt: true,
					taxInvoice: {
						select: {
							id: true,
							releaseName: true,
							releasePeriod: true,
							status: true,
						},
					},
				},
			}),
			prisma.taxPayment.count({ where: taxPaymentWhere }),
		]);

	const batchItems = payments.map((p) => ({
		id: p.id,
		type: "BATCH" as const,
		invoice_id: p.invoiceId,
		tax_invoice_id: null as string | null,
		amount: Number(p.amount),
		payment_method: p.paymentMethod,
		payment_date: p.paymentDate,
		payment_proof_url: p.paymentProofUrl,
		verification_status: p.verificationStatus,
		verified_at: p.verifiedAt,
		notes: p.notes,
		invoice: p.invoice,
		tax_invoice: null as {
			id: string;
			releaseName: string;
			releasePeriod: string;
			status: string;
		} | null,
		created_at: p.createdAt,
		updated_at: p.updatedAt,
	}));

	const taxItems = taxPayments.map((tp) => ({
		id: tp.id,
		type: "TAX" as const,
		invoice_id: null as string | null,
		tax_invoice_id: tp.taxInvoiceId,
		amount: Number(tp.amount),
		payment_method: tp.paymentMethod,
		payment_date: tp.paymentDate ?? tp.createdAt,
		payment_proof_url: tp.taxPaymentProofUrl,
		verification_status: tp.taxVerificationStatus,
		verified_at: tp.verifiedAt,
		notes: null as string | null,
		invoice: null as (typeof batchItems)[number]["invoice"] | null,
		tax_invoice: tp.taxInvoice,
		created_at: tp.createdAt,
		updated_at: tp.updatedAt,
	}));

	const merged = [...batchItems, ...taxItems].sort((a, b) => {
		const diff = b.updated_at.getTime() - a.updated_at.getTime();
		if (diff !== 0) return diff;
		return b.created_at.getTime() - a.created_at.getTime();
	});

	const data = merged.slice(skip, skip + take);
	const total = paymentTotal + taxPaymentTotal;

	return { data, meta: buildMeta(total, query.page, query.limit) };
}
