import { beforeEach, describe, expect, it, vi } from "vitest";
import { CountryCode, TrackingStatus } from "@/generated/prisma/enums";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		batch: {
			findMany: vi.fn(),
			findFirst: vi.fn(),
		},
		tracking: {
			createMany: vi.fn(),
			findMany: vi.fn(),
			findFirst: vi.fn(),
			upsert: vi.fn(),
			count: vi.fn(),
		},
		setting: {
			findUnique: vi.fn(),
		},
	},
}));

const { prisma } = await import("@/lib/prisma");
const { getTrackings, getTrackingById } = await import("./tracking.service.js");

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(prisma.setting.findUnique).mockResolvedValue(null);
});

describe("Buyer Tracking Service", () => {
	it("auto-initializes missing Tracking rows for buyer batches before listing", async () => {
		vi.mocked(prisma.batch.findMany).mockResolvedValue([
			{ id: "batch-1", countryCode: CountryCode.CH },
		] as never);
		vi.mocked(prisma.tracking.createMany).mockResolvedValue({
			count: 1,
		} as never);
		vi.mocked(prisma.tracking.findMany).mockResolvedValue([
			{
				id: "trk-1",
				batchId: "batch-1",
				countryCode: CountryCode.CH,
				trackingStatus: TrackingStatus.PO,
				resiNumber: [],
				whName: null,
				boxNo: null,
				description: null,
				notes: null,
				isArchived: false,
				createdAt: new Date("2026-12-08T00:00:00Z"),
				updatedAt: new Date("2026-12-08T00:00:00Z"),
				batch: {
					id: "batch-1",
					title: "CH Batch 1",
					batchNumber: 1,
					countryCode: CountryCode.CH,
					batchDate: new Date("2026-12-08T00:00:00Z"),
				},
			},
		] as never);
		vi.mocked(prisma.tracking.count).mockResolvedValue(1);

		const res = await getTrackings("buyer-1", { page: 1, limit: 20 });

		expect(prisma.tracking.createMany).toHaveBeenCalledWith({
			data: [
				{
					batchId: "batch-1",
					countryCode: CountryCode.CH,
					trackingStatus: TrackingStatus.PO,
					resiNumber: [],
				},
			],
			skipDuplicates: true,
		});
		expect(res.data).toHaveLength(1);
		expect(res.data[0]).toMatchObject({
			id: "trk-1",
			batch_id: "batch-1",
			batch_code: "CH-001",
			tracking_status: TrackingStatus.PO,
		});
	});

	it("auto-creates missing Tracking row in getTrackingById when buyer owns the batch", async () => {
		vi.mocked(prisma.tracking.findFirst).mockResolvedValue(null);
		vi.mocked(prisma.batch.findFirst).mockResolvedValue({
			id: "batch-2",
			countryCode: CountryCode.KR,
		} as never);
		vi.mocked(prisma.tracking.upsert).mockResolvedValue({
			id: "trk-2",
			batchId: "batch-2",
			countryCode: CountryCode.KR,
			trackingStatus: TrackingStatus.PO,
			resiNumber: [],
			whName: null,
			boxNo: null,
			description: null,
			notes: null,
			isArchived: false,
			createdAt: new Date("2026-12-08T00:00:00Z"),
			updatedAt: new Date("2026-12-08T00:00:00Z"),
			batch: {
				id: "batch-2",
				title: "KR Batch 2",
				batchNumber: 2,
				countryCode: CountryCode.KR,
				batchDate: new Date("2026-12-08T00:00:00Z"),
			},
		} as never);

		const res = await getTrackingById("buyer-1", "batch-2");

		expect(prisma.tracking.upsert).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { batchId: "batch-2" },
				create: expect.objectContaining({
					batchId: "batch-2",
					countryCode: CountryCode.KR,
					trackingStatus: TrackingStatus.PO,
				}),
			}),
		);
		expect(res).toMatchObject({
			id: "trk-2",
			batch_id: "batch-2",
			batch_code: "KR-002",
			tracking_status: TrackingStatus.PO,
		});
	});
});
