import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	CountryCode,
	InvoiceStatus,
	PaymentMethod,
	TaxInvoiceStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		payment: {
			findMany: vi.fn(),
			count: vi.fn(),
		},
		taxPayment: {
			findMany: vi.fn(),
			count: vi.fn(),
		},
	},
}));

const { prisma } = await import("@/lib/prisma");
const { getPaymentHistory } = await import("./history.service.js");

beforeEach(() => {
	vi.clearAllMocks();
});

describe("Buyer History Service - getPaymentHistory", () => {
	it("merges approved batch payments and approved tax payments sorted by updatedAt desc", async () => {
		const t1 = new Date("2026-12-01T10:00:00Z");
		const t2 = new Date("2026-12-05T10:00:00Z");
		const t3 = new Date("2026-12-03T10:00:00Z");

		vi.mocked(prisma.payment.findMany).mockResolvedValue([
			{
				id: "pay-1",
				invoiceId: "inv-1",
				amount: "150000",
				paymentMethod: PaymentMethod.BCA,
				paymentDate: t1,
				paymentProofUrl: "https://r2.test/pay-1.png",
				verificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t1,
				notes: "Lunas",
				createdAt: t1,
				updatedAt: t1,
				invoice: {
					id: "inv-1",
					invoiceStatus: InvoiceStatus.PAID,
					batch: {
						id: "batch-1",
						title: "CH Batch 1",
						batchNumber: 1,
						countryCode: CountryCode.CH,
					},
				},
			},
			{
				id: "pay-2",
				invoiceId: "inv-2",
				amount: "80000",
				paymentMethod: PaymentMethod.QRIS,
				paymentDate: t3,
				paymentProofUrl: "https://r2.test/pay-2.png",
				verificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t3,
				notes: null,
				createdAt: t3,
				updatedAt: t3,
				invoice: {
					id: "inv-2",
					invoiceStatus: InvoiceStatus.PAID,
					batch: {
						id: "batch-2",
						title: "KR Batch 2",
						batchNumber: 2,
						countryCode: CountryCode.KR,
					},
				},
			},
		] as never);
		vi.mocked(prisma.payment.count).mockResolvedValue(2);

		vi.mocked(prisma.taxPayment.findMany).mockResolvedValue([
			{
				id: "tpay-1",
				taxInvoiceId: "tax-inv-1",
				amount: "21000",
				paymentMethod: PaymentMethod.SEABANK,
				paymentDate: t2,
				taxPaymentProofUrl: "https://r2.test/tax-1.png",
				taxVerificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t2,
				createdAt: t2,
				updatedAt: t2,
				taxInvoice: {
					id: "tax-inv-1",
					releaseName: "TAX Desember 1",
					releasePeriod: "Desember 2026",
					status: TaxInvoiceStatus.PAID,
				},
			},
		] as never);
		vi.mocked(prisma.taxPayment.count).mockResolvedValue(1);

		const res = await getPaymentHistory("buyer-1", { page: 1, limit: 20 });

		expect(res.meta).toEqual({
			total: 3,
			page: 1,
			limit: 20,
			totalPages: 1,
		});
		expect(res.data).toHaveLength(3);
		// Most recent (t2) is tax payment
		expect(res.data[0]).toMatchObject({
			id: "tpay-1",
			type: "TAX",
			invoice_id: null,
			tax_invoice_id: "tax-inv-1",
			amount: 21000,
			payment_method: PaymentMethod.SEABANK,
			verification_status: VerificationStatus.APPROVED,
			tax_invoice: {
				id: "tax-inv-1",
				releaseName: "TAX Desember 1",
				releasePeriod: "Desember 2026",
				status: TaxInvoiceStatus.PAID,
			},
		});
		// Second (t3) and third (t1) are regular batch payments
		expect(res.data[1]).toMatchObject({
			id: "pay-2",
			type: "BATCH",
			invoice_id: "inv-2",
			tax_invoice_id: null,
			amount: 80000,
		});
		expect(res.data[2]).toMatchObject({
			id: "pay-1",
			type: "BATCH",
			invoice_id: "inv-1",
			tax_invoice_id: null,
			amount: 150000,
		});
	});

	it("paginates merged batch and tax payments accurately on page 2", async () => {
		const t1 = new Date("2026-12-01T10:00:00Z");
		const t2 = new Date("2026-12-02T10:00:00Z");
		const t3 = new Date("2026-12-03T10:00:00Z");

		vi.mocked(prisma.payment.findMany).mockResolvedValue([
			{
				id: "pay-1",
				invoiceId: "inv-1",
				amount: "100000",
				paymentMethod: PaymentMethod.BCA,
				paymentDate: t1,
				paymentProofUrl: "https://r2.test/pay-1.png",
				verificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t1,
				notes: null,
				createdAt: t1,
				updatedAt: t1,
				invoice: {
					id: "inv-1",
					invoiceStatus: InvoiceStatus.PAID,
					batch: {
						id: "b1",
						title: "B1",
						batchNumber: 1,
						countryCode: CountryCode.CH,
					},
				},
			},
		] as never);
		vi.mocked(prisma.payment.count).mockResolvedValue(1);

		vi.mocked(prisma.taxPayment.findMany).mockResolvedValue([
			{
				id: "tpay-2",
				taxInvoiceId: "tax-2",
				amount: "14000",
				paymentMethod: PaymentMethod.QRIS,
				paymentDate: null,
				taxPaymentProofUrl: "https://r2.test/tpay-2.png",
				taxVerificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t3,
				createdAt: t3,
				updatedAt: t3,
				taxInvoice: {
					id: "tax-2",
					releaseName: "TAX 2",
					releasePeriod: "Desember 2026",
					status: TaxInvoiceStatus.PAID,
				},
			},
			{
				id: "tpay-1",
				taxInvoiceId: "tax-1",
				amount: "7000",
				paymentMethod: PaymentMethod.BCA,
				paymentDate: t2,
				taxPaymentProofUrl: "https://r2.test/tpay-1.png",
				taxVerificationStatus: VerificationStatus.APPROVED,
				verifiedAt: t2,
				createdAt: t2,
				updatedAt: t2,
				taxInvoice: {
					id: "tax-1",
					releaseName: "TAX 1",
					releasePeriod: "Desember 2026",
					status: TaxInvoiceStatus.PAID,
				},
			},
		] as never);
		vi.mocked(prisma.taxPayment.count).mockResolvedValue(2);

		const res = await getPaymentHistory("buyer-1", { page: 2, limit: 2 });

		expect(res.meta).toEqual({
			total: 3,
			page: 2,
			limit: 2,
			totalPages: 2,
		});
		expect(res.data).toHaveLength(1);
		expect(res.data[0]?.id).toBe("pay-1");
	});
});
