import { beforeEach, describe, expect, it, vi } from "vitest";
import { CountryCode } from "@/generated/prisma/enums";

const mockTx = {
	whInvoice: {
		create: vi.fn(),
	},
	batch: {
		update: vi.fn(),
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
		$transaction: vi.fn((cb: (tx: typeof mockTx) => Promise<unknown>) =>
			cb(mockTx),
		),
	},
}));

const { prisma } = await import("@/lib/prisma");
const { createWhInvoice } = await import("./wh-invoices.service.js");

beforeEach(() => {
	vi.clearAllMocks();
});

describe("createWhInvoice", () => {
	it("allocates tagihanPc proportionally and recalculates hargaTagihanWh, selisihTax, labaKotor, and labaBersih", async () => {
		vi.mocked(prisma.batch.findMany).mockResolvedValue([
			{
				id: "batch-ch-1",
				countryCode: CountryCode.CH,
				batchNumber: 1,
				selisihHarga: "300000",
				hargaTotal: "1000000",
				hargaTfSeller: "700000",
				tagihanFreebies: "20000",
				hargaCoShopee: "10000",
				feeRekap: "10000",
				feeNyelem: "2000",
				items: [{ pcs: 3 }, { pcs: 2 }],
			},
			{
				id: "batch-jp-1",
				countryCode: CountryCode.JP,
				batchNumber: 1,
				selisihHarga: "200000",
				hargaTotal: "800000",
				hargaTfSeller: "600000",
				tagihanFreebies: null,
				hargaCoShopee: null,
				feeRekap: "10000",
				feeNyelem: "15000",
				items: [{ pcs: 5 }],
			},
		] as never);

		mockTx.whInvoice.create.mockResolvedValue({
			id: "wh-1",
			whInvoiceTotal: "200000",
			invoiceDate: new Date("2026-12-07"),
			coveredBatchIds: ["batch-ch-1", "batch-jp-1"],
			allocationDetail: [],
			notes: null,
			createdById: "admin-1",
			createdAt: new Date(),
			updatedAt: new Date(),
		});

		const result = await createWhInvoice(
			{
				whInvoiceTotal: 200000,
				invoiceDate: new Date("2026-12-07"),
				coveredBatchIds: ["batch-ch-1", "batch-jp-1"],
			},
			"admin-1",
		);

		expect(result.whInvoiceTotal).toBe(200000);
		expect(mockTx.batch.update).toHaveBeenCalledTimes(2);

		// CH-001: 5 pcs / 10 pcs -> allocated = 100000
		// selisihTax = 100000 - (20000 + 10000 + 100000) = -30000
		// labaKotor = 300000 + (-30000) = 270000
		// feeNyelemTotal = 5 * 2000 = 10000, feeRekap = 10000 -> labaBersih = 250000
		expect(mockTx.batch.update).toHaveBeenNthCalledWith(1, {
			where: { id: "batch-ch-1" },
			data: {
				tagihanPc: 100000,
				hargaTagihanWh: 100000,
				selisihTax: -30000,
				labaKotor: 270000,
				labaBersih: 250000,
			},
		});

		// JP-001: 5 pcs / 10 pcs -> allocated = 100000
		// selisihTax = 100000 - (0 + 0 + 100000) = 0
		// labaKotor = 200000 + 0 = 200000
		// JP feeNyelem is flat batch fee (15000), feeRekap = 10000 -> labaBersih = 175000
		expect(mockTx.batch.update).toHaveBeenNthCalledWith(2, {
			where: { id: "batch-jp-1" },
			data: {
				tagihanPc: 100000,
				hargaTagihanWh: 100000,
				selisihTax: 0,
				labaKotor: 200000,
				labaBersih: 175000,
			},
		});
	});
});
