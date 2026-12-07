import { beforeEach, describe, expect, it, vi } from "vitest";

const txMock = {
	batch: {
		findMany: vi.fn(),
		update: vi.fn(),
	},
	whInvoice: {
		create: vi.fn(),
	},
};

vi.mock("@/lib/prisma", () => ({
	prisma: {
		batch: {
			findMany: vi.fn(),
		},
		whInvoice: {
			findMany: vi.fn(),
			count: vi.fn(),
		},
		$transaction: vi.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
			cb(txMock),
		),
	},
}));

const { prisma } = await import("@/lib/prisma");
const { createWhInvoice, previewWhInvoiceDistribution } = await import(
	"./wh-invoices.service.js"
);

beforeEach(() => {
	vi.clearAllMocks();
});

describe("Admin WH Invoices Service (PRD v1.4)", () => {
	it("previews proportional allocation based on batch pcs", async () => {
		vi.mocked(prisma.batch.findMany).mockResolvedValueOnce([
			{
				id: "b1",
				countryCode: "CH",
				batchNumber: 1,
				title: "Batch CH 1",
				tagihanPc: 0,
				items: [{ pcs: 2 }, { pcs: 1 }],
			},
			{
				id: "b2",
				countryCode: "KR",
				batchNumber: 2,
				title: "Batch KR 2",
				tagihanPc: 10000,
				items: [{ pcs: 7 }],
			},
		] as never);

		const preview = await previewWhInvoiceDistribution({
			whInvoiceTotal: 100000,
			coveredBatchIds: ["b1", "b2"],
		});

		expect(preview.totalPcs).toBe(10);
		expect(preview.allocatedAmount).toEqual({
			b1: 30000,
			b2: 70000,
		});
	});

	it("creates WhInvoice and auto-updates batch.tagihanPc proportionally", async () => {
		txMock.batch.findMany.mockResolvedValueOnce([
			{
				id: "b1",
				countryCode: "CH",
				batchNumber: 1,
				title: "Batch CH 1",
				tagihanPc: 5000,
				items: [{ pcs: 1 }],
			},
			{
				id: "b2",
				countryCode: "CH",
				batchNumber: 2,
				title: "Batch CH 2",
				tagihanPc: null,
				items: [{ pcs: 3 }],
			},
		]);

		const now = new Date("2026-12-07T00:00:00Z");
		txMock.whInvoice.create.mockResolvedValueOnce({
			id: "wh_1",
			whInvoiceTotal: 40000,
			coveredBatchIds: ["b1", "b2"],
			allocationRatio: { b1: 0.25, b2: 0.75 },
			allocatedAmount: { b1: 10000, b2: 30000 },
			invoiceDate: now,
			notes: "WH Batch Dec",
			createdAt: now,
			updatedAt: now,
		});

		const result = await createWhInvoice({
			whInvoiceTotal: 40000,
			coveredBatchIds: ["b1", "b2"],
			invoiceDate: now,
			notes: "WH Batch Dec",
		});

		expect(result.allocatedAmount).toEqual({ b1: 10000, b2: 30000 });
		expect(txMock.batch.update).toHaveBeenCalledWith({
			where: { id: "b1" },
			data: { tagihanPc: 15000 },
		});
		expect(txMock.batch.update).toHaveBeenCalledWith({
			where: { id: "b2" },
			data: { tagihanPc: 30000 },
		});
	});
});
