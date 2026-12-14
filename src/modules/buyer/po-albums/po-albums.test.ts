import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	PaymentMethod,
	PoCoStatus,
	PoOrderType,
	TrackingStatus,
} from "@/generated/prisma/enums";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		poAlbum: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
			count: vi.fn(),
		},
	},
}));

const { prisma } = await import("@/lib/prisma");
const { getBuyerPoAlbumById, getBuyerPoAlbums } = await import(
	"./po-albums.service.js"
);

beforeEach(() => {
	vi.clearAllMocks();
});

describe("Buyer PO Albums Service", () => {
	it("lists PO albums filtered by buyerId and computes paymentStatus and total", async () => {
		const now = new Date("2026-12-10T10:00:00Z");
		vi.mocked(prisma.poAlbum.findMany).mockResolvedValue([
			{
				id: "po-1",
				buyerId: "buyer-1",
				batchNumber: "KR-001",
				itemName: "SEVENTEEN 17 IS RIGHT HERE",
				orderType: PoOrderType.PO_ALBUM,
				memberName: "Mingyu",
				qty: 2,
				totalQty: 10,
				harga: "250000",
				totalHarga: "500000",
				dpAmount: "200000",
				dpMethod: PaymentMethod.BCA,
				dpPaid: true,
				fpAmount: "300000",
				fpMethod: null,
				fpPaid: false,
				coStatus: PoCoStatus.CO_OPEN,
				trackingStatus: TrackingStatus.PO,
				notes: "Sealed",
				createdAt: now,
				updatedAt: now,
			},
		] as never);
		vi.mocked(prisma.poAlbum.count).mockResolvedValue(1);

		const res = await getBuyerPoAlbums("buyer-1", {
			page: 1,
			limit: 20,
			paymentStatus: "AWAITING_FP",
			coStatus: "CO_OPEN",
			search: "SEVENTEEN",
		});

		expect(prisma.poAlbum.findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					AND: expect.arrayContaining([
						{ buyerId: "buyer-1" },
						{ dpPaid: true, fpPaid: false },
						{ coStatus: PoCoStatus.CO_OPEN },
					]),
				},
				orderBy: { createdAt: "desc" },
				skip: 0,
				take: 20,
			}),
		);
		expect(res.data).toHaveLength(1);
		expect(res.data[0]).toMatchObject({
			id: "po-1",
			buyerId: "buyer-1",
			batchNumber: "KR-001",
			itemName: "SEVENTEEN 17 IS RIGHT HERE",
			harga: 250000,
			totalHarga: 500000,
			dpAmount: 200000,
			fpAmount: 300000,
			total: 500000,
			paymentStatus: "AWAITING_FP",
			coStatus: PoCoStatus.CO_OPEN,
			trackingStatus: TrackingStatus.PO,
		});
		expect(res.meta).toEqual({
			total: 1,
			page: 1,
			limit: 20,
			totalPages: 1,
		});
	});

	it("returns detail only when PO album belongs to buyerId and throws 404 otherwise", async () => {
		vi.mocked(prisma.poAlbum.findFirst).mockResolvedValueOnce(null);

		await expect(getBuyerPoAlbumById("buyer-1", "po-other")).rejects.toThrow(
			"Pesanan PO Album tidak ditemukan",
		);
		expect(prisma.poAlbum.findFirst).toHaveBeenCalledWith({
			where: { id: "po-other", buyerId: "buyer-1" },
		});
	});
});
