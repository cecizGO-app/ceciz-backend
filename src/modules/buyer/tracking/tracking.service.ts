import type { Prisma } from "@/generated/prisma/client";
import {
	CountryCode,
	OrderStatus,
	TrackingStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { GetTrackingQuery } from "./tracking.schema.js";

function buildBuyerBatchFilter(buyerId: string): Prisma.BatchWhereInput {
	return {
		OR: [
			{ invoices: { some: { buyerId } } },
			{ items: { some: { buyerId } } },
			{
				orders: {
					some: {
						buyerId,
						orderStatus: { not: OrderStatus.CANCELLED },
					},
				},
			},
		],
	};
}

async function ensureBuyerBatchTrackingsExist(buyerId: string): Promise<void> {
	if (
		typeof prisma.batch?.findMany !== "function" ||
		typeof prisma.tracking?.createMany !== "function"
	) {
		return;
	}

	const batchesWithoutTracking = await prisma.batch.findMany({
		where: {
			AND: [buildBuyerBatchFilter(buyerId), { tracking: { is: null } }],
		},
		select: {
			id: true,
			countryCode: true,
		},
	});

	if (!batchesWithoutTracking || batchesWithoutTracking.length === 0) {
		return;
	}

	await prisma.tracking.createMany({
		data: batchesWithoutTracking.map((batch) => ({
			batchId: batch.id,
			countryCode: batch.countryCode,
			trackingStatus: TrackingStatus.PO,
			resiNumber: [],
		})),
		skipDuplicates: true,
	});
}

async function getCheckoutLinks() {
	const setting = await prisma.setting.findUnique({
		where: { id: "singleton" },
		select: {
			googleFormUrl: true,
			shopeeCheckoutUrl: true,
			checkoutStartDate: true,
			checkoutEndDate: true,
			googleFormOpen: true,
			shopeeOpen: true,
		},
	});
	if (!setting) return null;
	return {
		google_form_url: setting.googleFormUrl,
		shopee_checkout_url: setting.shopeeCheckoutUrl,
		checkout_start_date: setting.checkoutStartDate,
		checkout_end_date: setting.checkoutEndDate,
		google_form_open: setting.googleFormOpen,
		shopee_open: setting.shopeeOpen,
	};
}

const TRACKING_SELECT = {
	id: true,
	batchId: true,
	countryCode: true,
	trackingStatus: true,
	resiNumber: true,
	whName: true,
	boxNo: true,
	description: true,
	notes: true,
	isArchived: true,
	createdAt: true,
	updatedAt: true,
	batch: {
		select: {
			id: true,
			title: true,
			batchNumber: true,
			countryCode: true,
			batchDate: true,
		},
	},
} as const;

function formatTrackingResponse(
	t: {
		id: string;
		batchId: string;
		countryCode: CountryCode;
		trackingStatus: TrackingStatus;
		resiNumber: string[];
		whName: string | null;
		boxNo: string | null;
		description: string | null;
		notes: string | null;
		isArchived: boolean;
		createdAt: Date;
		updatedAt: Date;
		batch: {
			id: string;
			title: string;
			batchNumber: number;
			countryCode: CountryCode;
			batchDate: Date;
		};
	},
	checkoutLinks: Awaited<ReturnType<typeof getCheckoutLinks>>,
) {
	const batchCode = `${t.batch.countryCode}-${String(t.batch.batchNumber).padStart(3, "0")}`;
	return {
		id: t.id,
		batch_id: t.batchId,
		batch_code: batchCode,
		country_code: t.countryCode,
		tracking_status: t.trackingStatus,
		resi_number: t.resiNumber,
		wh_name: t.whName,
		box_no: t.boxNo,
		description: t.description,
		notes: t.notes,
		is_archived: t.isArchived,
		batch: t.batch,
		...(t.trackingStatus === TrackingStatus.BISA_DI_CO &&
			checkoutLinks && { checkout_links: checkoutLinks }),
		created_at: t.createdAt,
		updated_at: t.updatedAt,
	};
}

export async function getTrackings(buyerId: string, query: GetTrackingQuery) {
	const { skip, take } = getPaginationArgs(query);

	// Auto-initialize Tracking rows (default PO) for any buyer batch missing a Tracking record
	await ensureBuyerBatchTrackingsExist(buyerId);

	const andConditions: Prisma.TrackingWhereInput[] = [
		{ batch: buildBuyerBatchFilter(buyerId) },
	];

	const resolvedStatus = query.tracking_status ?? query.status;
	if (resolvedStatus) {
		andConditions.push({ trackingStatus: resolvedStatus });
	}
	if (query.country_code) {
		andConditions.push({ countryCode: query.country_code });
	}
	if (query.is_archived !== undefined) {
		andConditions.push({ isArchived: query.is_archived });
	}
	if (query.search) {
		const searchTrimmed = query.search.trim();
		const orConditions: Prisma.TrackingWhereInput[] = [
			{ whName: { contains: searchTrimmed, mode: "insensitive" } },
			{ boxNo: { contains: searchTrimmed, mode: "insensitive" } },
			{ description: { contains: searchTrimmed, mode: "insensitive" } },
			{ notes: { contains: searchTrimmed, mode: "insensitive" } },
			{ resiNumber: { has: searchTrimmed } },
			{ batch: { title: { contains: searchTrimmed, mode: "insensitive" } } },
		];
		const batchMatch = searchTrimmed.match(/^([a-zA-Z]{2,3})[- ]?(\d+)$/);
		if (batchMatch?.[1] && batchMatch[2]) {
			const country = batchMatch[1].toUpperCase() as CountryCode;
			const num = parseInt(batchMatch[2], 10);
			if (Object.values(CountryCode).includes(country)) {
				orConditions.push({
					batch: { countryCode: country, batchNumber: num },
				});
			}
		}
		andConditions.push({ OR: orConditions });
	}

	const where: Prisma.TrackingWhereInput =
		andConditions.length === 1 ? andConditions[0]! : { AND: andConditions };

	const [trackings, total, checkoutLinks] = await Promise.all([
		prisma.tracking.findMany({
			where,
			skip,
			take,
			orderBy: { updatedAt: "desc" },
			select: TRACKING_SELECT,
		}),
		prisma.tracking.count({ where }),
		getCheckoutLinks(),
	]);

	const data = trackings.map((t) => formatTrackingResponse(t, checkoutLinks));

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getTrackingById(
	buyerId: string,
	trackingOrBatchId: string,
) {
	const buyerBatchFilter = buildBuyerBatchFilter(buyerId);

	let tracking = await prisma.tracking.findFirst({
		where: {
			OR: [{ id: trackingOrBatchId }, { batchId: trackingOrBatchId }],
			batch: buyerBatchFilter,
		},
		select: TRACKING_SELECT,
	});

	// Fallback: if buyer belongs to this batch but Tracking row hasn't been initialized yet, auto-create it
	if (
		!tracking &&
		typeof prisma.batch?.findFirst === "function" &&
		typeof prisma.tracking?.upsert === "function"
	) {
		const batch = await prisma.batch.findFirst({
			where: {
				AND: [{ id: trackingOrBatchId }, buyerBatchFilter],
			},
			select: {
				id: true,
				countryCode: true,
			},
		});

		if (batch) {
			tracking = await prisma.tracking.upsert({
				where: { batchId: batch.id },
				update: {},
				create: {
					batchId: batch.id,
					countryCode: batch.countryCode,
					trackingStatus: TrackingStatus.PO,
					resiNumber: [],
				},
				select: TRACKING_SELECT,
			});
		}
	}

	if (!tracking) {
		throw new AppError(404, "TRACKING_NOT_FOUND", "Tracking tidak ditemukan");
	}

	const checkoutLinks =
		tracking.trackingStatus === TrackingStatus.BISA_DI_CO
			? await getCheckoutLinks()
			: null;

	return formatTrackingResponse(tracking, checkoutLinks);
}
