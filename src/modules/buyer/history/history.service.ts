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

	const batchWhere = {
		buyerId,
		verificationStatus: VerificationStatus.APPROVED,
	};
	const taxWhere = {
		buyerId,
		taxVerificationStatus: VerificationStatus.APPROVED,
	};

	const [batchPayments, taxPayments] = await Promise.all([
		prisma.payment.findMany({
			where: batchWhere,
			orderBy: { updatedAt: "desc" },
			select: {
				id: true,
				invoiceId: true,
				amount: true,
				paymentMethod: true,
				paymentDate: true,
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
		typeof prisma.taxPayment?.findMany === "function"
			? prisma.taxPayment.findMany({
					where: taxWhere,
					orderBy: { updatedAt: "desc" },
					select: {
						id: true,
						taxInvoiceId: true,
						amount: true,
						paymentMethod: true,
						paymentDate: true,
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
				})
			: Promise.resolve([]),
	]);

	const combined = [
		...batchPayments.map((p) => ({
			id: p.id,
			payment_type: "BATCH" as const,
			invoice_id: p.invoiceId,
			tax_invoice_id: null,
			amount: Number(p.amount),
			payment_method: p.paymentMethod,
			payment_date: p.paymentDate,
			verification_status: p.verificationStatus,
			verified_at: p.verifiedAt,
			notes: p.notes,
			invoice: p.invoice,
			tax_invoice: null,
			created_at: p.createdAt,
			updated_at: p.updatedAt,
		})),
		...taxPayments.map((tp) => ({
			id: tp.id,
			payment_type: "TAX" as const,
			invoice_id: null,
			tax_invoice_id: tp.taxInvoiceId,
			amount: Number(tp.amount),
			payment_method: tp.paymentMethod,
			payment_date: tp.paymentDate ?? tp.createdAt,
			verification_status: tp.taxVerificationStatus,
			verified_at: tp.verifiedAt,
			notes: null,
			invoice: null,
			tax_invoice: tp.taxInvoice,
			created_at: tp.createdAt,
			updated_at: tp.updatedAt,
		})),
	].sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime());

	const total = combined.length;
	const data = combined.slice(skip, skip + take);

	return { data, meta: buildMeta(total, query.page, query.limit) };
}
