import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	CountryCode,
	InvoiceStatus,
	OrderStatus,
	Role,
	TaxInvoiceStatus,
	TrackingStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import app from "@/server";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		user: {
			findUnique: vi.fn(),
			update: vi.fn(),
		},
		batch: {
			findMany: vi.fn(),
			findUnique: vi.fn(),
			count: vi.fn(),
		},
		order: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
		},
		invoice: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
		},
		payment: {
			findFirst: vi.fn(),
			findMany: vi.fn(),
			count: vi.fn(),
			create: vi.fn(),
		},
		poAlbum: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
		},
		taxInvoice: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
		},
		taxPayment: {
			findFirst: vi.fn(),
			findMany: vi.fn(),
			count: vi.fn(),
			create: vi.fn(),
		},
		tracking: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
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

vi.mock("@/lib/auth", () => ({
	auth: {
		api: {
			getSession: vi.fn(),
		},
	},
}));

vi.mock("@/lib/r2", () => ({
	uploadToR2: vi
		.fn()
		.mockResolvedValue("https://r2.test/payments/buyer-1/proof.png"),
}));

const { prisma } = await import("@/lib/prisma");
const { auth } = await import("@/lib/auth");

const mockBuyer = {
	id: "buyer-1",
	name: "Naya",
	email: "naya@test.com",
	role: Role.BUYER,
	isActive: true,
	isOnboarded: true,
	approvalStatus: VerificationStatus.APPROVED,
	idLine: "naya_kpop",
	lineGroup: "GO_1",
};

function mockSession(user: Record<string, unknown> = mockBuyer) {
	vi.mocked(auth.api.getSession).mockResolvedValue({
		user,
		session: { id: "sess-1", userId: user.id },
	} as never);
}

const VALID_PNG_BUFFER = Buffer.from([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

beforeEach(() => {
	vi.clearAllMocks();
});

describe("Security & RBAC boundaries", () => {
	it("returns standard error format 401 when unauthenticated", async () => {
		vi.mocked(auth.api.getSession).mockResolvedValue(null);

		const res = await request(app).get("/api/v1/buyer/orders");
		expect(res.status).toBe(401);
		expect(res.body).toMatchObject({
			success: false,
			error: { code: "UNAUTHORIZED" },
		});
	});

	it("blocks deactivated users (isActive: false) with 403", async () => {
		mockSession({ ...mockBuyer, isActive: false });

		const res = await request(app).get("/api/v1/buyer/me");
		expect(res.status).toBe(403);
		expect(res.body.error.code).toBe("FORBIDDEN");
	});

	it("prevents BUYER from accessing admin endpoints", async () => {
		mockSession(mockBuyer);

		const [batchesRes, paymentsRes, settingsRes] = await Promise.all([
			request(app).get("/api/v1/admin/batches"),
			request(app).get("/api/v1/admin/payments"),
			request(app).get("/api/v1/admin/settings"),
		]);

		expect(batchesRes.status).toBe(403);
		expect(paymentsRes.status).toBe(403);
		expect(settingsRes.status).toBe(403);
	});
});

describe("Buyer Profile & Approval sync", () => {
	it("does NOT reset APPROVED status when updating name or contact with unchanged empty idLine", async () => {
		mockSession();
		vi.mocked(prisma.user.findUnique).mockResolvedValue({
			approvalStatus: VerificationStatus.APPROVED,
			approvalSubmittedAt: new Date(),
			idLine: null,
			lineGroup: "GO_1",
		} as never);
		vi.mocked(prisma.user.update).mockResolvedValue({
			...mockBuyer,
			name: "Naya Updated",
		} as never);

		const res = await request(app)
			.patch("/api/v1/buyer/me")
			.send({ name: "Naya Updated", idLine: "" });

		expect(res.status).toBe(200);
		expect(prisma.user.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.not.objectContaining({
					approvalStatus: VerificationStatus.PENDING,
				}),
			}),
		);
	});
});

describe("Buyer Batches & Orders integration", () => {
	it("checks all JP batch items for price availability", async () => {
		mockSession();
		vi.mocked(prisma.batch.findMany).mockResolvedValue([
			{
				id: "batch-jp-1",
				countryCode: CountryCode.JP,
				batchNumber: 1,
				batchDate: new Date(),
				title: "JP Batch",
				description: null,
				status: "OPEN",
				items: [
					{ hargaPerBuyer: "50000", hargaJualPerBuyer: "50000", pcs: 1 },
					{ hargaPerBuyer: null, hargaJualPerBuyer: null, pcs: 1 },
				],
			},
		] as never);
		vi.mocked(prisma.batch.count).mockResolvedValue(1);

		const res = await request(app).get("/api/v1/buyer/batches");
		expect(res.status).toBe(200);
		expect(res.body.data[0].price_status).toBe("PENDING");
	});

	it("masks other buyers' names on GET /api/v1/buyer/batches/:id while exposing buyer's own item", async () => {
		mockSession();
		vi.mocked(prisma.batch.findUnique).mockResolvedValue({
			id: "batch-1",
			countryCode: CountryCode.CH,
			batchNumber: 1,
			batchDate: new Date(),
			title: "CH Batch 1",
			description: null,
			status: "OPEN",
			items: [
				{
					id: "item-1",
					buyerId: "buyer-1",
					description: "Mine",
					pcs: 1,
					hargaPerBuyer: "50000",
					hargaJualPerBuyer: null,
					buyerName: "Naya",
				},
				{
					id: "item-2",
					buyerId: "buyer-other",
					description: "Other",
					pcs: 1,
					hargaPerBuyer: "50000",
					hargaJualPerBuyer: null,
					buyerName: "Secret Buyer",
				},
			],
			tracking: null,
		} as never);

		const res = await request(app).get("/api/v1/buyer/batches/batch-1");
		expect(res.status).toBe(200);
		expect(res.body.data.item_detail[0]).toMatchObject({
			is_mine: true,
			buyer_name: "Naya",
		});
		expect(res.body.data.item_detail[1]).toMatchObject({
			is_mine: false,
			buyer_name: null,
		});
	});

	it("lists buyer orders cleanly without Prisma unknown field errors and formats invoice_summary", async () => {
		mockSession();
		const pastDeadline = new Date(Date.now() - 86_400_000);
		vi.mocked(prisma.order.findMany).mockResolvedValue([
			{
				id: "ord-1",
				batchId: "batch-1",
				itemQty: 2,
				orderStatus: OrderStatus.CONFIRMED,
				createdAt: new Date(),
				batch: {
					id: "batch-1",
					title: "CH Batch 1",
					countryCode: CountryCode.CH,
					batchNumber: 1,
					status: "OPEN",
				},
			},
		] as never);
		vi.mocked(prisma.order.count).mockResolvedValue(1);
		vi.mocked(prisma.invoice.findMany).mockResolvedValue([
			{
				id: "inv-1",
				batchId: "batch-1",
				totalAmount: "150000",
				invoiceStatus: InvoiceStatus.UNPAID,
				deadlinePayment: pastDeadline,
			},
		] as never);

		const res = await request(app).get("/api/v1/buyer/orders");
		expect(res.status).toBe(200);
		expect(res.body.data[0].invoice_summary).toMatchObject({
			id: "inv-1",
			total_amount: 150000,
			invoiceStatus: InvoiceStatus.OVERDUE,
		});
	});

	it("blocks REJECTED buyer from creating an order", async () => {
		mockSession();
		vi.mocked(prisma.user.findUnique).mockResolvedValue({
			isActive: true,
			approvalStatus: VerificationStatus.REJECTED,
		} as never);

		const res = await request(app)
			.post("/api/v1/buyer/orders")
			.send({ batch_id: "batch-1", item_qty: 1 });

		expect(res.status).toBe(403);
	});

	it("blocks PENDING (unapproved) buyer from creating an order", async () => {
		mockSession();
		vi.mocked(prisma.user.findUnique).mockResolvedValue({
			isActive: true,
			approvalStatus: VerificationStatus.PENDING,
		} as never);

		const res = await request(app)
			.post("/api/v1/buyer/orders")
			.send({ batch_id: "batch-1", item_qty: 1 });

		expect(res.status).toBe(403);
		expect(res.body.error.code).toBe("FORBIDDEN");
	});
});

describe("Buyer Invoices & Payments integration", () => {
	it("returns effective OVERDUE status, running penalty, and total_paid for buyer invoices", async () => {
		mockSession();
		const pastDeadline = new Date(Date.now() - 2 * 86_400_000);
		vi.mocked(prisma.invoice.findMany).mockResolvedValue([
			{
				id: "inv-1",
				batchId: "batch-1",
				totalAmount: "100000",
				invoiceStatus: InvoiceStatus.UNPAID,
				deadlinePayment: pastDeadline,
				penaltyWaived: false,
				createdAt: new Date(),
				batch: {
					id: "batch-1",
					title: "Batch 1",
					countryCode: CountryCode.CH,
					batchNumber: 1,
				},
				payments: [{ amount: "20000" }],
			},
		] as never);
		vi.mocked(prisma.invoice.count).mockResolvedValue(1);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			penaltyPerDay: "2000",
		} as never);

		const res = await request(app).get("/api/v1/buyer/invoices?status=OVERDUE");
		expect(res.status).toBe(200);
		expect(res.body.data[0]).toMatchObject({
			id: "inv-1",
			invoice_status: InvoiceStatus.OVERDUE,
			penalty_amount: 4000,
			amount_due: 104000,
			total_paid: 20000,
			remaining_amount: 84000,
		});
	});

	it("returns 400 (not 500) when uploading invalid MIME file for payment proof", async () => {
		mockSession();

		const res = await request(app)
			.post("/api/v1/buyer/invoices/inv-1/payments")
			.attach("proof", Buffer.from("hello"), {
				filename: "test.txt",
				contentType: "text/plain",
			})
			.field("amount", "100000")
			.field("payment_method", "BCA")
			.field("payment_date", "2026-10-01");

		expect(res.status).toBe(400);
		expect(res.body.success).toBe(false);
		expect(res.body.error.code).toBe("UPLOAD_INVALID_MIME");
	});

	it("uploads valid PNG payment proof and transitions invoice to AWAITING_VERIFICATION", async () => {
		mockSession();
		vi.mocked(prisma.invoice.findFirst).mockResolvedValue({
			id: "inv-1",
			buyerId: "buyer-1",
			totalAmount: "100000",
			invoiceStatus: InvoiceStatus.UNPAID,
			batch: { countryCode: CountryCode.CH },
			payments: [],
		} as never);
		vi.mocked(prisma.payment.findFirst).mockResolvedValue(null);
		vi.mocked(prisma.payment.create).mockResolvedValue({
			id: "pay-1",
			invoiceId: "inv-1",
			buyerId: "buyer-1",
			amount: "100000",
			paymentMethod: "BCA",
			verificationStatus: VerificationStatus.PENDING,
		} as never);

		const res = await request(app)
			.post("/api/v1/buyer/invoices/inv-1/payments")
			.attach("proof", VALID_PNG_BUFFER, {
				filename: "proof.png",
				contentType: "image/png",
			})
			.field("amount", "100000")
			.field("payment_method", "BCA")
			.field("payment_date", "2026-10-01");

		expect(res.status).toBe(201);
		expect(res.body.data.amount).toBe(100000);
		expect(prisma.invoice.update).toHaveBeenCalledWith({
			where: { id: "inv-1" },
			data: { invoiceStatus: InvoiceStatus.AWAITING_VERIFICATION },
		});
	});

	it("allows remaining-balance payment upload after partial payment was approved, and blocks when fully paid", async () => {
		mockSession();
		vi.mocked(prisma.invoice.findFirst).mockResolvedValueOnce({
			id: "inv-partial",
			buyerId: "buyer-1",
			totalAmount: "100000",
			invoiceStatus: InvoiceStatus.UNPAID,
			deadlinePayment: new Date(Date.now() + 86_400_000),
			penaltyWaived: false,
			batch: { countryCode: CountryCode.CH },
			payments: [
				{
					id: "pay-old",
					verificationStatus: VerificationStatus.APPROVED,
					amount: "40000",
				},
			],
		} as never);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			penaltyPerDay: "2000",
		} as never);
		vi.mocked(prisma.payment.findFirst).mockResolvedValueOnce(null);
		vi.mocked(prisma.payment.create).mockResolvedValueOnce({
			id: "pay-2",
			invoiceId: "inv-partial",
			buyerId: "buyer-1",
			amount: "60000",
			paymentMethod: "BCA",
			verificationStatus: VerificationStatus.PENDING,
		} as never);

		const okRes = await request(app)
			.post("/api/v1/buyer/invoices/inv-partial/payments")
			.attach("proof", VALID_PNG_BUFFER, {
				filename: "proof2.png",
				contentType: "image/png",
			})
			.field("amount", "60000")
			.field("payment_method", "BCA")
			.field("payment_date", "2026-10-01");

		expect(okRes.status).toBe(201);

		vi.mocked(prisma.invoice.findFirst).mockResolvedValueOnce({
			id: "inv-full",
			buyerId: "buyer-1",
			totalAmount: "100000",
			invoiceStatus: InvoiceStatus.UNPAID,
			deadlinePayment: new Date(Date.now() + 86_400_000),
			penaltyWaived: false,
			batch: { countryCode: CountryCode.CH },
			payments: [
				{
					id: "pay-old",
					verificationStatus: VerificationStatus.APPROVED,
					amount: "100000",
				},
			],
		} as never);

		const dupRes = await request(app)
			.post("/api/v1/buyer/invoices/inv-full/payments")
			.attach("proof", VALID_PNG_BUFFER, {
				filename: "proof3.png",
				contentType: "image/png",
			})
			.field("amount", "100000")
			.field("payment_method", "BCA")
			.field("payment_date", "2026-10-01");

		expect(dupRes.status).toBe(409);
		expect(dupRes.body.error.code).toBe("PAYMENT_ALREADY_APPROVED");
	});

	it("does not return phantom overdue penalty for JP invoices whose price is still pending", async () => {
		mockSession();
		const pastDeadline = new Date(Date.now() - 3 * 86_400_000);
		vi.mocked(prisma.invoice.findMany).mockResolvedValue([
			{
				id: "inv-jp-pending",
				batchId: "batch-jp",
				totalAmount: "0",
				invoiceStatus: InvoiceStatus.UNPAID,
				deadlinePayment: pastDeadline,
				penaltyWaived: false,
				createdAt: new Date(),
				batch: {
					id: "batch-jp",
					title: "JP Batch",
					countryCode: CountryCode.JP,
					batchNumber: 2,
				},
				payments: [],
			},
		] as never);
		vi.mocked(prisma.invoice.count).mockResolvedValue(1);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			penaltyPerDay: "2000",
		} as never);

		const res = await request(app).get("/api/v1/buyer/invoices");
		expect(res.status).toBe(200);
		expect(res.body.data[0]).toMatchObject({
			id: "inv-jp-pending",
			available: false,
			price_status: "PENDING",
			penalty_amount: 0,
			amount_due: 0,
			remaining_amount: 0,
		});
	});
});

describe("Buyer Tax & Tracking integration", () => {
	it("returns 0 penalty for PAID tax invoices and respects Setting.maxStorageDays", async () => {
		mockSession();
		const oldDate = new Date(Date.now() - 40 * 86_400_000);
		vi.mocked(prisma.taxInvoice.findMany).mockResolvedValue([
			{
				id: "tax-paid",
				releaseName: "TAX 1",
				releasePeriod: "Oktober 2026",
				taxInvoiceTotal: "14000",
				deadlinePayment: oldDate,
				maxCheckoutDate: new Date(),
				status: TaxInvoiceStatus.PAID,
				createdAt: oldDate,
				payments: [{ amount: "14000" }],
			},
			{
				id: "tax-open",
				releaseName: "TAX 2",
				releasePeriod: "Oktober 2026",
				taxInvoiceTotal: "21000",
				deadlinePayment: oldDate,
				maxCheckoutDate: new Date(),
				status: TaxInvoiceStatus.RELEASED,
				createdAt: oldDate,
				payments: [],
			},
		] as never);
		vi.mocked(prisma.taxInvoice.count).mockResolvedValue(2);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			penaltyPerDay: "2000",
			maxStorageDays: 30,
		} as never);

		const res = await request(app).get("/api/v1/buyer/taxes");
		expect(res.status).toBe(200);
		expect(res.body.data[0]).toMatchObject({
			id: "tax-paid",
			status: TaxInvoiceStatus.PAID,
			penalty_amount: 0,
			show_checkout_reminder: false,
		});
		expect(res.body.data[1]).toMatchObject({
			id: "tax-open",
			status: TaxInvoiceStatus.OVERDUE,
			show_checkout_reminder: true,
		});
	});

	it("attaches Admin checkout_links to Buyer tracking when status is BISA_DI_CO", async () => {
		mockSession();
		vi.mocked(prisma.tracking.findFirst).mockResolvedValue({
			id: "trk-1",
			batchId: "batch-1",
			countryCode: CountryCode.CH,
			trackingStatus: TrackingStatus.BISA_DI_CO,
			resiNumber: ["RESI123"],
			whName: "WH INA",
			boxNo: "B1",
			description: null,
			notes: null,
			isArchived: false,
			batch: {
				id: "batch-1",
				title: "CH Batch 1",
				batchNumber: 1,
				countryCode: CountryCode.CH,
				batchDate: new Date(),
			},
			createdAt: new Date(),
			updatedAt: new Date(),
		} as never);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			googleFormUrl: "https://forms.gle/checkout",
			shopeeCheckoutUrl: "https://shopee.co.id/checkout",
			checkoutStartDate: new Date("2026-10-10"),
			checkoutEndDate: new Date("2026-10-20"),
			googleFormOpen: true,
			shopeeOpen: true,
		} as never);

		const res = await request(app).get("/api/v1/buyer/tracking/batch-1");
		expect(res.status).toBe(200);
		expect(res.body.data.checkout_links).toMatchObject({
			google_form_url: "https://forms.gle/checkout",
			shopee_checkout_url: "https://shopee.co.id/checkout",
			google_form_open: true,
			shopee_open: true,
		});
	});
});

describe("Buyer PO Albums & Payment History integration", () => {
	it("returns buyer's own PO albums on GET /api/v1/buyer/po-albums", async () => {
		mockSession();
		const now = new Date("2026-12-10T10:00:00Z");
		vi.mocked(prisma.poAlbum.findMany).mockResolvedValue([
			{
				id: "po-1",
				buyerId: "buyer-1",
				batchNumber: "KR-001",
				itemName: "NCT DREAM Album",
				orderType: "PO_ALBUM",
				memberName: "Jaemin",
				qty: 1,
				totalQty: 5,
				harga: "200000",
				totalHarga: "200000",
				dpAmount: "100000",
				dpMethod: "BCA",
				dpPaid: true,
				fpAmount: "100000",
				fpMethod: "BCA",
				fpPaid: true,
				coStatus: "COMPLETED",
				trackingStatus: TrackingStatus.DONE,
				notes: null,
				createdAt: now,
				updatedAt: now,
			},
		] as never);
		vi.mocked(prisma.poAlbum.count).mockResolvedValue(1);

		const res = await request(app).get("/api/v1/buyer/po-albums");
		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);
		expect(res.body.data).toHaveLength(1);
		expect(res.body.data[0]).toMatchObject({
			id: "po-1",
			buyerId: "buyer-1",
			batchNumber: "KR-001",
			paymentStatus: "PAID",
			total: 200000,
		});
	});

	it("returns approved tax payments alongside regular payments on GET /api/v1/buyer/history/payments", async () => {
		mockSession();
		const now = new Date("2026-12-10T10:00:00Z");
		vi.mocked(prisma.payment.findMany).mockResolvedValue([]);
		vi.mocked(prisma.payment.count).mockResolvedValue(0);
		vi.mocked(prisma.taxPayment.findMany).mockResolvedValue([
			{
				id: "tpay-1",
				taxInvoiceId: "tax-inv-1",
				amount: "14000",
				paymentMethod: "BCA",
				paymentDate: now,
				taxPaymentProofUrl: "https://r2.test/tax.png",
				taxVerificationStatus: VerificationStatus.APPROVED,
				verifiedAt: now,
				createdAt: now,
				updatedAt: now,
				taxInvoice: {
					id: "tax-inv-1",
					releaseName: "TAX 1",
					releasePeriod: "Desember 2026",
					status: TaxInvoiceStatus.PAID,
				},
			},
		] as never);
		vi.mocked(prisma.taxPayment.count).mockResolvedValue(1);

		const res = await request(app).get("/api/v1/buyer/history/payments");
		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);
		expect(res.body.data).toHaveLength(1);
		expect(res.body.data[0]).toMatchObject({
			id: "tpay-1",
			type: "TAX",
			tax_invoice_id: "tax-inv-1",
			amount: 14000,
			verification_status: VerificationStatus.APPROVED,
		});
	});
});
