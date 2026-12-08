import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	BatchStatus,
	CountryCode,
	InvoiceStatus,
	OrderStatus,
	VerificationStatus,
} from "@/generated/prisma/enums";
import { createBatchSchema, updateBatchSchema } from "./batches.schema.js";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		batch: {
			findUnique: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
		},
		batchItem: {
			deleteMany: vi.fn(),
			createMany: vi.fn(),
		},
		order: {
			findFirst: vi.fn(),
			findMany: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
		},
		invoice: {
			findFirst: vi.fn(),
			create: vi.fn(),
			update: vi.fn(),
			delete: vi.fn(),
		},
		notification: {
			create: vi.fn(),
		},
		user: {
			findUnique: vi.fn(),
			create: vi.fn(),
		},
		tracking: {
			upsert: vi.fn(),
		},
		setting: {
			findUnique: vi.fn(),
		},
		$transaction: vi.fn((callback) => callback(prisma)),
	},
}));

const { prisma } = await import("@/lib/prisma");
const { createBatch, updateBatch } = await import("./batches.service.js");

describe("batches.schema validation", () => {
	it("allows hargaAsli = 0 when admin adds empty rows or uses bulk Total PC selector", () => {
		const payload = {
			countryCode: "CH",
			batchNumber: 5,
			batchDate: "2026-11-24",
			title: "WTS Album Chenle Digipack Ver",
			shippingFee: 15,
			feeGo: 25000,
			feeRekap: 6000,
			feeNyelem: 2000,
			rateHarian: 2250,
			rateSeller: 2200,
			feeWh: 15000,
			feeProxy: 10000,
			items: [
				{
					buyerId: "b_01",
					buyerName: "Nadia Putri",
					description: "Chenle Set A",
					hargaAsli: 85,
					pcs: 1,
				},
				{
					buyerId: "b_02",
					description: "",
					hargaAsli: 0,
					pcs: 1,
				},
			],
		};

		const parsed = createBatchSchema.safeParse(payload);
		expect(parsed.success).toBe(true);
		if (parsed.success) {
			expect(parsed.data.items?.[1]?.hargaAsli).toBe(0);
			expect(parsed.data.items?.[1]?.description).toBe("Item");
		}
	});

	it("treats rateHarian = 0 or empty string as null instead of throwing 400", () => {
		const payload = {
			countryCode: "INA",
			batchNumber: 1,
			batchDate: "2026-11-24",
			title: "Batch Ready INA",
			rateHarian: 0,
			rateSeller: "",
		};

		const parsed = createBatchSchema.safeParse(payload);
		expect(parsed.success).toBe(true);
		if (parsed.success) {
			expect(parsed.data.rateHarian).toBeNull();
			expect(parsed.data.rateSeller).toBeNull();
		}
	});

	it("rejects negative hargaAsli", () => {
		const parsed = updateBatchSchema.safeParse({
			items: [
				{
					buyerId: "b_01",
					description: "Test",
					hargaAsli: -10,
					pcs: 1,
				},
			],
		});
		expect(parsed.success).toBe(false);
	});
});

describe("batches.service Buyer–Admin sync", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("auto-approves admin-created buyers, updates unlocked unpaid invoices, and cancels removed buyers", async () => {
		vi.mocked(prisma.batch.findUnique).mockResolvedValue({
			id: "batch-1",
			countryCode: CountryCode.CH,
			batchNumber: 5,
			batchDate: new Date("2026-11-24"),
			title: "CH Batch 5",
			status: BatchStatus.OPEN,
			rateHarian: "2250",
			shippingFee: "0",
			feeWh: "0",
			feeProxy: "0",
			feeGo: "0",
			feeRekap: "4000",
			feeNyelem: "2000",
			items: [],
			tracking: null,
		} as never);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue({
			dailyRate: { CH: 2250 },
			feeRekapTiers: [{ min_pcs: 1, max_pcs: 10, fee: 4000 }],
		} as never);
		vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
		vi.mocked(prisma.batch.update).mockResolvedValue({
			id: "batch-1",
			countryCode: CountryCode.CH,
			batchNumber: 5,
			title: "CH Batch 5",
			items: [],
			tracking: null,
			adminNyelem: null,
		} as never);
		vi.mocked(prisma.order.findFirst).mockResolvedValue(null);
		vi.mocked(prisma.invoice.findFirst)
			.mockResolvedValueOnce({
				id: "inv-existing",
				invoiceStatus: InvoiceStatus.UNPAID,
				payments: [],
			} as never)
			.mockResolvedValueOnce({
				id: "inv-removed",
				invoiceStatus: InvoiceStatus.UNPAID,
				payments: [],
			} as never);
		vi.mocked(prisma.order.findMany).mockResolvedValue([
			{ id: "ord-removed", buyerId: "buyer-old" },
		] as never);

		await updateBatch("batch-1", {
			items: [
				{
					buyerId: "buyer-new",
					buyerName: "Buyer Baru",
					description: "PC Baru",
					hargaAsli: 10,
					pcs: 1,
				},
			],
		});

		expect(prisma.user.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					id: "buyer-new",
					approvalStatus: VerificationStatus.APPROVED,
				}),
			}),
		);
		expect(prisma.invoice.update).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: "inv-existing" },
				data: expect.objectContaining({
					totalAmount: expect.any(Number),
				}),
			}),
		);
		expect(prisma.order.update).toHaveBeenCalledWith({
			where: { id: "ord-removed" },
			data: { orderStatus: OrderStatus.CANCELLED },
		});
		expect(prisma.invoice.delete).toHaveBeenCalledWith({
			where: { id: "inv-removed" },
		});
	});

	it("always uses server-calculated hargaPerBuyer for CH/KR/TH even if client sends custom hargaPerBuyer", async () => {
		vi.mocked(prisma.batch.findUnique).mockResolvedValue(null);
		vi.mocked(prisma.setting.findUnique).mockResolvedValue(null);
		vi.mocked(prisma.user.findUnique).mockResolvedValue({
			id: "buyer-1",
		} as never);
		vi.mocked(prisma.batch.create).mockResolvedValue({
			id: "batch-new",
			countryCode: CountryCode.CH,
			batchNumber: 99,
			title: "Batch CH Server Price",
			items: [],
		} as never);
		vi.mocked(prisma.invoice.create).mockResolvedValue({
			id: "inv-new",
		} as never);

		await createBatch({
			countryCode: CountryCode.CH,
			batchNumber: 99,
			batchDate: new Date("2026-12-01"),
			title: "Batch CH Server Price",
			rateHarian: 2250,
			rateSeller: 2200,
			shippingFee: 0,
			feeGo: 10000,
			feeRekap: 2000,
			feeNyelem: 2000,
			items: [
				{
					buyerId: "buyer-1",
					description: "PC Test",
					hargaAsli: 10,
					pcs: 1,
					// Client tries to spoof hargaPerBuyer to 1
					hargaPerBuyer: 1,
				},
			],
		});

		// Expected server calculation: 10 * 2250 + (10000 + 2000)/1 + 2000 = 36500
		expect(prisma.batch.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					items: {
						create: [
							expect.objectContaining({
								hargaPerBuyer: 36500,
							}),
						],
					},
				}),
			}),
		);
		expect(prisma.invoice.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					buyerId: "buyer-1",
					batchId: "batch-new",
					totalAmount: 36500,
					invoiceStatus: InvoiceStatus.UNPAID,
				}),
			}),
		);
	});
});
