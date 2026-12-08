import type { Prisma } from "@/generated/prisma/client";
import {
	TaxInvoiceStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { uploadToR2 } from "@/lib/r2";
import { validateImageMime } from "@/modules/buyer/payments/upload.middleware";
import { calcPenalty, toWibDay } from "@/services/penalty.service";
import type {
	GetTaxInvoicesQuery,
	UploadTaxPaymentInput,
} from "./tax.schema.js";

function resolveEffectiveTaxStatus(
	status: TaxInvoiceStatus,
	deadline: Date,
	now: Date = new Date(),
): TaxInvoiceStatus {
	if (
		status === TaxInvoiceStatus.RELEASED &&
		deadline.getTime() < now.getTime()
	) {
		return TaxInvoiceStatus.OVERDUE;
	}
	return status;
}

async function getTaxSettings(): Promise<{
	penaltyPerDay: number;
	maxStorageDays: number;
}> {
	const settings = await prisma.setting.findUnique({
		where: { id: "singleton" },
		select: { penaltyPerDay: true, maxStorageDays: true },
	});
	return {
		penaltyPerDay: Number(settings?.penaltyPerDay ?? 2000),
		maxStorageDays: settings?.maxStorageDays ?? 60,
	};
}

export async function getTaxInvoices(
	buyerId: string,
	query: GetTaxInvoicesQuery,
) {
	const { skip, take } = getPaginationArgs(query);
	const now = new Date();

	const and: Prisma.TaxInvoiceWhereInput[] = [
		{ buyerId },
		{ status: { not: TaxInvoiceStatus.DRAFT } },
	];

	if (query.status === TaxInvoiceStatus.RELEASED) {
		and.push({
			status: TaxInvoiceStatus.RELEASED,
			deadlinePayment: { gte: now },
		});
	} else if (query.status === TaxInvoiceStatus.OVERDUE) {
		and.push({
			OR: [
				{ status: TaxInvoiceStatus.OVERDUE },
				{
					status: TaxInvoiceStatus.RELEASED,
					deadlinePayment: { lt: now },
				},
			],
		});
	} else if (query.status) {
		and.push({ status: query.status });
	}

	const where: Prisma.TaxInvoiceWhereInput = { AND: and };

	const [taxInvoices, total] = await Promise.all([
		prisma.taxInvoice.findMany({
			where,
			skip,
			take,
			orderBy: { createdAt: "desc" },
			select: {
				id: true,
				releaseName: true,
				releasePeriod: true,
				taxInvoiceTotal: true,
				deadlinePayment: true,
				maxCheckoutDate: true,
				status: true,
				penaltyWaived: true,
				createdAt: true,
				payments: {
					orderBy: { createdAt: "desc" },
					select: {
						amount: true,
						taxVerificationStatus: true,
						rejectReason: true,
					},
				},
			},
		}),
		prisma.taxInvoice.count({ where }),
	]);

	const { penaltyPerDay, maxStorageDays } = await getTaxSettings();

	const data = taxInvoices.map((inv) => {
		const isPaid = inv.status === TaxInvoiceStatus.PAID;
		const penaltyWaived = inv.penaltyWaived ?? false;
		const penaltyAmount = isPaid
			? 0
			: calcPenalty(inv.deadlinePayment, penaltyPerDay, penaltyWaived, now);
		const totalTax = Number(inv.taxInvoiceTotal);
		const totalPaid = inv.payments
			.filter(
				(p) =>
					p.taxVerificationStatus === undefined ||
					p.taxVerificationStatus === VerificationStatus.APPROVED,
			)
			.reduce((s, p) => s + Number(p.amount), 0);
		const latestPayment = inv.payments[0] ?? null;
		const amountDue = totalTax + penaltyAmount;
		const daysSinceRelease = Math.floor(
			(now.getTime() - inv.createdAt.getTime()) / (1000 * 60 * 60 * 24),
		);

		return {
			id: inv.id,
			release_name: inv.releaseName,
			release_period: inv.releasePeriod,
			tax_invoice_total: totalTax,
			deadline_payment: inv.deadlinePayment,
			max_checkout_date: inv.maxCheckoutDate,
			status: resolveEffectiveTaxStatus(inv.status, inv.deadlinePayment, now),
			penalty_amount: penaltyAmount,
			penalty_waived: penaltyWaived,
			amount_due: amountDue,
			total_paid: totalPaid,
			remaining_amount: Math.max(amountDue - totalPaid, 0),
			latest_payment_status: latestPayment?.taxVerificationStatus ?? null,
			reject_reason: latestPayment?.rejectReason ?? null,
			show_checkout_reminder: !isPaid && daysSinceRelease >= maxStorageDays,
		};
	});

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getTaxInvoiceById(buyerId: string, taxInvoiceId: string) {
	const taxInvoice = await prisma.taxInvoice.findFirst({
		where: {
			id: taxInvoiceId,
			buyerId,
			status: { not: TaxInvoiceStatus.DRAFT },
		},
		include: {
			payments: {
				orderBy: { createdAt: "desc" },
				select: {
					id: true,
					amount: true,
					paymentMethod: true,
					paymentDate: true,
					taxPaymentProofUrl: true,
					taxVerificationStatus: true,
					rejectReason: true,
					createdAt: true,
				},
			},
		},
	});

	if (!taxInvoice) return null;

	const { penaltyPerDay, maxStorageDays } = await getTaxSettings();
	const now = new Date();
	const isPaid = taxInvoice.status === TaxInvoiceStatus.PAID;
	const penaltyWaived = taxInvoice.penaltyWaived ?? false;
	const penaltyAmount = isPaid
		? 0
		: calcPenalty(taxInvoice.deadlinePayment, penaltyPerDay, penaltyWaived, now);
	const totalTax = Number(taxInvoice.taxInvoiceTotal);
	const amountDue = totalTax + penaltyAmount;
	const totalPaid = taxInvoice.payments
		.filter((p) => p.taxVerificationStatus === VerificationStatus.APPROVED)
		.reduce((s, p) => s + Number(p.amount), 0);
	const latestPayment = taxInvoice.payments[0] ?? null;
	const daysSinceRelease = Math.floor(
		(now.getTime() - taxInvoice.createdAt.getTime()) / (1000 * 60 * 60 * 24),
	);

	return {
		id: taxInvoice.id,
		release_name: taxInvoice.releaseName,
		release_period: taxInvoice.releasePeriod,
		tax_invoice_total: totalTax,
		breakdown_detail: taxInvoice.breakdownDetail,
		deadline_payment: taxInvoice.deadlinePayment,
		max_checkout_date: taxInvoice.maxCheckoutDate,
		status: resolveEffectiveTaxStatus(
			taxInvoice.status,
			taxInvoice.deadlinePayment,
			now,
		),
		penalty_amount: penaltyAmount,
		amount_due: amountDue,
		total_paid: totalPaid,
		remaining_amount: Math.max(amountDue - totalPaid, 0),
		latest_payment_status: latestPayment?.taxVerificationStatus ?? null,
		reject_reason: latestPayment?.rejectReason ?? null,
		show_checkout_reminder: !isPaid && daysSinceRelease >= maxStorageDays,
		payments: taxInvoice.payments.map((p) => ({
			...p,
			amount: Number(p.amount),
		})),
	};
}

export async function uploadTaxPayment(
	buyerId: string,
	taxInvoiceId: string,
	file: Express.Multer.File,
	input: UploadTaxPaymentInput,
) {
	const taxInvoice = await prisma.taxInvoice.findFirst({
		where: {
			id: taxInvoiceId,
			buyerId,
			status: { not: TaxInvoiceStatus.DRAFT },
		},
		include: {
			payments: {
				where: {
					taxVerificationStatus: {
						in: [VerificationStatus.PENDING, VerificationStatus.APPROVED],
					},
				},
				select: { id: true, taxVerificationStatus: true },
			},
		},
	});

	if (!taxInvoice) throw AppError.notFound("Tagihan tax tidak ditemukan");

	if (taxInvoice.status === TaxInvoiceStatus.PAID) {
		throw AppError.conflict(
			"INVOICE_ALREADY_PAID",
			"Tagihan tax ini sudah lunas.",
		);
	}

	if (taxInvoice.payments.length > 0) {
		throw AppError.conflict(
			"TAX_PAYMENT_ALREADY_PENDING",
			"Sudah ada pembayaran tax yang menunggu verifikasi atau sudah disetujui.",
		);
	}

	// Payment date cannot be in the future (compare WIB calendar day)
	if (toWibDay(input.payment_date) > toWibDay(new Date())) {
		throw new AppError(
			400,
			"PAYMENT_DATE_FUTURE",
			"Tanggal pembayaran tidak boleh di masa depan",
		);
	}

	const ext = validateImageMime(file);

	const key = `tax-payments/${buyerId}/${taxInvoiceId}/${Date.now()}.${ext}`;
	const url = await uploadToR2(file.buffer, key, file.mimetype);

	const created = await prisma.$transaction(async (tx) => {
		const activePayment = await tx.taxPayment.findFirst({
			where: {
				taxInvoiceId,
				taxVerificationStatus: {
					in: [VerificationStatus.PENDING, VerificationStatus.APPROVED],
				},
			},
			select: { id: true },
		});
		if (activePayment) {
			throw AppError.conflict(
				"TAX_PAYMENT_ALREADY_PENDING",
				"Sudah ada pembayaran tax yang menunggu verifikasi atau sudah disetujui.",
			);
		}

		return tx.taxPayment.create({
			data: {
				taxInvoiceId,
				buyerId,
				taxPaymentProofUrl: url,
				amount: input.amount,
				paymentMethod: input.payment_method as never,
				paymentDate: input.payment_date,
				taxVerificationStatus: VerificationStatus.PENDING,
			},
		});
	});

	return {
		...created,
		amount: Number(created.amount),
	};
}

export async function getTaxPayments(buyerId: string, taxInvoiceId: string) {
	const taxInvoice = await prisma.taxInvoice.findFirst({
		where: {
			id: taxInvoiceId,
			buyerId,
			status: { not: TaxInvoiceStatus.DRAFT },
		},
		select: { id: true },
	});
	if (!taxInvoice) throw AppError.notFound("Tagihan tax tidak ditemukan");

	const payments = await prisma.taxPayment.findMany({
		where: { taxInvoiceId, buyerId },
		orderBy: { createdAt: "desc" },
		select: {
			id: true,
			amount: true,
			paymentMethod: true,
			paymentDate: true,
			taxVerificationStatus: true,
			rejectReason: true,
			taxPaymentProofUrl: true,
			createdAt: true,
		},
	});

	return payments.map((p) => ({ ...p, amount: Number(p.amount) }));
}
