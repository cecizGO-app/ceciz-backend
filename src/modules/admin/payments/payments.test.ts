import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceStatus, VerificationStatus } from "@/generated/prisma/enums";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		payment: {
			findUnique: vi.fn(),
			findUniqueOrThrow: vi.fn(),
			update: vi.fn(),
			aggregate: vi.fn(),
			count: vi.fn(),
		},
		invoice: {
			findFirst: vi.fn(),
			update: vi.fn(),
		},
		setting: {
			findUnique: vi.fn(),
		},
		notification: {
			create: vi.fn(),
		},
		$transaction: vi.fn((callback) => callback(prisma)),
	},
}));

vi.mock("@/lib/r2", () => ({
	uploadToR2: vi.fn().mockResolvedValue("https://r2.test/proof.jpg"),
}));

const { prisma } = await import("@/lib/prisma");
const { verifyPayment, bulkVerifyPayments, uploadPaymentProof, lookupInvoice } =
	await import("./payments.service.js");

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(prisma.setting.findUnique).mockResolvedValue({
		penaltyPerDay: "2000",
	} as never);
});

describe("Admin Payments Service", () => {
	it("marks invoice PAID and records penaltyAmount when payment covers total + penalty", async () => {
		const deadline = new Date("2026-10-01T10:00:00Z");
		const paymentDate = new Date("2026-10-03T10:00:00Z"); // 2 days late -> 4000 penalty
		const existingPayment = {
			id: "pay-1",
			invoiceId: "inv-1",
			buyerId: "buyer-1",
			amount: "104000",
			paymentDate,
			verificationStatus: VerificationStatus.PENDING,
			invoice: {
				id: "inv-1",
				totalAmount: "100000",
				deadlinePayment: deadline,
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.update).mockResolvedValue({
			...existingPayment,
			verificationStatus: VerificationStatus.APPROVED,
			verifiedAt: existingPayment.paymentDate,
		} as never);
		vi.mocked(prisma.payment.aggregate).mockResolvedValue({
			_sum: { amount: "104000" },
		} as never);

		await verifyPayment("pay-1", { status: "APPROVED" }, "admin-1");

		expect(prisma.invoice.update).toHaveBeenCalledWith({
			where: { id: "inv-1" },
			data: {
				invoiceStatus: InvoiceStatus.PAID,
				penaltyAmount: 4000,
			},
		});
		expect(prisma.notification.create).toHaveBeenCalledTimes(1);
	});

	it("does NOT mark invoice PAID if payment omits overdue unwaived penalty", async () => {
		const deadline = new Date("2026-10-01T10:00:00Z");
		const paymentDate = new Date("2026-10-03T10:00:00Z"); // 2 days late -> 4000 penalty
		const existingPayment = {
			id: "pay-1",
			invoiceId: "inv-1",
			buyerId: "buyer-1",
			amount: "100000",
			paymentDate,
			verificationStatus: VerificationStatus.PENDING,
			invoice: {
				id: "inv-1",
				totalAmount: "100000",
				deadlinePayment: deadline,
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.update).mockResolvedValue({
			...existingPayment,
			verificationStatus: VerificationStatus.APPROVED,
			verifiedAt: existingPayment.paymentDate,
		} as never);
		vi.mocked(prisma.payment.aggregate).mockResolvedValue({
			_sum: { amount: "100000" },
		} as never);

		await verifyPayment("pay-1", { status: "APPROVED" }, "admin-1");

		expect(prisma.invoice.update).not.toHaveBeenCalled();
	});

	it("marks invoice PAID with 0 penalty when buyer paid before deadline even if admin verifies after deadline", async () => {
		const deadline = new Date("2026-10-02T10:00:00Z");
		const paymentDate = new Date("2026-10-01T10:00:00Z"); // paid 1 day BEFORE deadline
		const verifiedAt = new Date("2026-10-05T10:00:00Z"); // admin verifies 3 days AFTER deadline
		const existingPayment = {
			id: "pay-ontime",
			invoiceId: "inv-ontime",
			buyerId: "buyer-1",
			amount: "100000",
			paymentDate,
			verificationStatus: VerificationStatus.PENDING,
			invoice: {
				id: "inv-ontime",
				invoiceStatus: InvoiceStatus.AWAITING_VERIFICATION,
				totalAmount: "100000",
				deadlinePayment: deadline,
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.update).mockResolvedValue({
			...existingPayment,
			verificationStatus: VerificationStatus.APPROVED,
			verifiedAt,
		} as never);
		vi.mocked(prisma.payment.aggregate).mockResolvedValue({
			_sum: { amount: "100000" },
		} as never);

		await verifyPayment("pay-ontime", { status: "APPROVED" }, "admin-1");

		expect(prisma.invoice.update).toHaveBeenCalledWith({
			where: { id: "inv-ontime" },
			data: {
				invoiceStatus: InvoiceStatus.PAID,
				penaltyAmount: 0,
			},
		});
		expect(prisma.notification.create).toHaveBeenCalledTimes(1);
	});

	it("skips duplicate update and notification when status is unchanged", async () => {
		const existingPayment = {
			id: "pay-1",
			invoiceId: "inv-1",
			buyerId: "buyer-1",
			amount: "100000",
			paymentDate: new Date(),
			verificationStatus: VerificationStatus.APPROVED,
			invoice: {
				id: "inv-1",
				totalAmount: "100000",
				deadlinePayment: new Date(Date.now() + DAY),
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue(
			existingPayment as never,
		);

		await verifyPayment("pay-1", { status: "APPROVED" }, "admin-1");

		expect(prisma.payment.update).not.toHaveBeenCalled();
		expect(prisma.notification.create).not.toHaveBeenCalled();
	});

	it("reverts invoice status to OVERDUE when payment is rejected past deadline", async () => {
		const existingPayment = {
			id: "pay-1",
			invoiceId: "inv-1",
			buyerId: "buyer-1",
			amount: "100000",
			paymentDate: new Date(),
			verificationStatus: VerificationStatus.PENDING,
			invoice: {
				id: "inv-1",
				totalAmount: "100000",
				deadlinePayment: new Date(Date.now() - 2 * DAY),
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.update).mockResolvedValue({
			...existingPayment,
			verificationStatus: VerificationStatus.REJECTED,
		} as never);
		vi.mocked(prisma.payment.aggregate).mockResolvedValue({
			_sum: { amount: "0" },
		} as never);
		vi.mocked(prisma.payment.count).mockResolvedValue(0);

		const res = await bulkVerifyPayments(
			{
				paymentIds: ["pay-1"],
				status: "REJECTED",
				rejectReason: "Nominal kurang",
			},
			"admin-1",
		);

		expect(res.count).toBe(1);
		expect(prisma.invoice.update).toHaveBeenCalledWith({
			where: { id: "inv-1" },
			data: { invoiceStatus: InvoiceStatus.OVERDUE },
		});
	});

	it("reverts AWAITING_VERIFICATION invoice to OVERDUE/UNPAID when approved partial payment still leaves balance", async () => {
		const deadline = new Date(Date.now() - 2 * DAY);
		const existingPayment = {
			id: "pay-part",
			invoiceId: "inv-part",
			buyerId: "buyer-1",
			amount: "40000",
			paymentDate: new Date(),
			verificationStatus: VerificationStatus.PENDING,
			invoice: {
				id: "inv-part",
				invoiceStatus: InvoiceStatus.AWAITING_VERIFICATION,
				totalAmount: "100000",
				deadlinePayment: deadline,
				penaltyWaived: false,
			},
		};

		vi.mocked(prisma.payment.findUnique).mockResolvedValue(
			existingPayment as never,
		);
		vi.mocked(prisma.payment.update).mockResolvedValue({
			...existingPayment,
			verificationStatus: VerificationStatus.APPROVED,
			verifiedAt: existingPayment.paymentDate,
		} as never);
		vi.mocked(prisma.payment.aggregate).mockResolvedValue({
			_sum: { amount: "40000" },
		} as never);
		vi.mocked(prisma.payment.count).mockResolvedValue(0);

		await verifyPayment("pay-part", { status: "APPROVED" }, "admin-1");

		expect(prisma.invoice.update).toHaveBeenCalledWith({
			where: { id: "inv-part" },
			data: { invoiceStatus: InvoiceStatus.OVERDUE },
		});
	});

	it("computes dynamic running penalty in lookupInvoice for unpaid overdue invoices", async () => {
		vi.mocked(prisma.invoice.findFirst).mockResolvedValue({
			id: "inv-overdue",
			buyerId: "buyer-1",
			invoiceStatus: InvoiceStatus.UNPAID,
			totalAmount: "100000",
			penaltyAmount: "0",
			deadlinePayment: new Date(Date.now() - 3 * DAY),
			penaltyWaived: false,
			batch: { id: "b-1", countryCode: "CH", batchNumber: 1, title: "CH 1" },
			payments: [{ amount: "20000" }],
		} as never);

		const res = await lookupInvoice("buyer-1", "b-1");
		expect(res.penaltyAmount).toBe(6000);
		expect(res.remainingAmount).toBe(86000);
	});

	it("rejects spoofed non-image file in uploadPaymentProof", async () => {
		const fakeFile = {
			originalname: "malware.jpg",
			mimetype: "image/jpeg",
			size: 16,
			buffer: Buffer.from("not-an-image-buf"),
		} as Express.Multer.File;

		await expect(uploadPaymentProof(fakeFile)).rejects.toMatchObject({
			statusCode: 400,
			code: "VALIDATION_ERROR",
		});
	});
});
