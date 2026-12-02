import {
	CountryCode,
	InvoiceStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { uploadToR2 } from "@/lib/r2";
import { calcPenalty, toWibDay } from "@/services/penalty.service";
import type { UploadPaymentInput } from "./payments.schema.js";
import { validateImageMime } from "./upload.middleware.js";

export async function uploadBatchPayment(
	buyerId: string,
	invoiceId: string,
	file: Express.Multer.File,
	input: UploadPaymentInput,
) {
	// 1. Ownership & pre-upload eligibility check
	const invoice = await prisma.invoice.findFirst({
		where: { id: invoiceId, buyerId },
		include: {
			batch: { select: { countryCode: true } },
			payments: {
				where: {
					verificationStatus: {
						in: [VerificationStatus.PENDING, VerificationStatus.APPROVED],
					},
				},
				select: { id: true, verificationStatus: true, amount: true },
			},
		},
	});

	if (!invoice) throw AppError.notFound("Invoice tidak ditemukan");

	if (invoice.invoiceStatus === InvoiceStatus.PAID) {
		throw AppError.conflict("INVOICE_ALREADY_PAID", "Invoice sudah lunas.");
	}

	// Price gating
	if (Number(invoice.totalAmount) <= 0) {
		throw AppError.conflict(
			"INVOICE_NOT_AVAILABLE",
			invoice.batch.countryCode === CountryCode.JP
				? "Menunggu konfirmasi harga dari admin"
				: "Nominal invoice belum tersedia",
		);
	}

	// 2. Validate no pending payment and check remaining balance
	const hasPending = invoice.payments.some(
		(p) => p.verificationStatus === VerificationStatus.PENDING,
	);
	if (hasPending) {
		throw AppError.conflict(
			"PAYMENT_ALREADY_PENDING",
			"Sudah ada pembayaran yang menunggu verifikasi.",
		);
	}

	const approvedPaid = invoice.payments
		.filter((p) => p.verificationStatus === VerificationStatus.APPROVED)
		.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

	const settings = await prisma.setting.findUnique({
		where: { id: "singleton" },
		select: { penaltyPerDay: true },
	});
	const penaltyPerDay = Number(settings?.penaltyPerDay ?? 2000);
	const runningPenalty = invoice.deadlinePayment
		? calcPenalty(
				invoice.deadlinePayment,
				penaltyPerDay,
				invoice.penaltyWaived ?? false,
			)
		: 0;
	const amountDue = Number(invoice.totalAmount) + runningPenalty;

	if (approvedPaid >= amountDue) {
		throw AppError.conflict(
			"PAYMENT_ALREADY_APPROVED",
			"Pembayaran untuk invoice ini sudah lunas / disetujui.",
		);
	}

	// 3. Payment date cannot be in the future (compare WIB calendar day so early-morning WIB today is valid)
	const now = new Date();
	if (toWibDay(input.payment_date) > toWibDay(now)) {
		throw new AppError(
			400,
			"PAYMENT_DATE_FUTURE",
			"Tanggal pembayaran tidak boleh di masa depan",
		);
	}

	// 4. Validate magic bytes & derive safe extension
	const ext = validateImageMime(file);

	// 5. Upload to R2
	const key = `payments/${buyerId}/${invoiceId}/${Date.now()}.${ext}`;
	const url = await uploadToR2(file.buffer, key, file.mimetype);

	// 6. Atomic creation + invoice status update with race-condition guard
	const payment = await prisma.$transaction(async (tx) => {
		const pendingPayment = await tx.payment.findFirst({
			where: {
				invoiceId,
				verificationStatus: VerificationStatus.PENDING,
			},
			select: { id: true, verificationStatus: true },
		});
		if (pendingPayment) {
			throw AppError.conflict(
				"PAYMENT_ALREADY_PENDING",
				"Sudah ada pembayaran yang menunggu verifikasi.",
			);
		}

		const created = await tx.payment.create({
			data: {
				invoiceId,
				buyerId,
				paymentProofUrl: url,
				amount: input.amount,
				paymentMethod: input.payment_method as never,
				paymentDate: input.payment_date,
				verificationStatus: VerificationStatus.PENDING,
			},
		});

		await tx.invoice.update({
			where: { id: invoiceId },
			data: { invoiceStatus: InvoiceStatus.AWAITING_VERIFICATION },
		});

		return created;
	});

	return {
		...payment,
		amount: Number(payment.amount),
	};
}

export async function getBatchPayments(buyerId: string, invoiceId: string) {
	// Ownership check
	const invoice = await prisma.invoice.findFirst({
		where: { id: invoiceId, buyerId },
		select: { id: true },
	});
	if (!invoice) throw AppError.notFound("Invoice tidak ditemukan");

	const payments = await prisma.payment.findMany({
		where: { invoiceId, buyerId },
		orderBy: { createdAt: "desc" },
		select: {
			id: true,
			amount: true,
			paymentMethod: true,
			paymentDate: true,
			verificationStatus: true,
			rejectReason: true,
			paymentProofUrl: true,
			createdAt: true,
		},
	});

	return payments.map((p) => ({ ...p, amount: Number(p.amount) }));
}
