import { OrderStatus, TrackingStatus } from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { GetTrackingQuery } from "./tracking.schema.js";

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

export async function getTrackings(buyerId: string, query: GetTrackingQuery) {
	const { skip, take } = getPaginationArgs(query);

	// Buyer sees tracking for batches where they have an invoice, batch item, or active order
	const where = {
		batch: {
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
		},
	};

	const [trackings, total, checkoutLinks] = await Promise.all([
		prisma.tracking.findMany({
			where,
			skip,
			take,
			orderBy: { updatedAt: "desc" },
			select: {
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
			},
		}),
		prisma.tracking.count({ where }),
		getCheckoutLinks(),
	]);

	const data = trackings.map((t) => ({
		id: t.id,
		batch_id: t.batchId,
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
	}));

	return { data, meta: buildMeta(total, query.page, query.limit) };
}

export async function getTrackingById(
	buyerId: string,
	trackingOrBatchId: string,
) {
	const tracking = await prisma.tracking.findFirst({
		where: {
			OR: [{ id: trackingOrBatchId }, { batchId: trackingOrBatchId }],
			batch: {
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
			},
		},
		select: {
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
		},
	});

	if (!tracking) {
		throw new AppError(404, "TRACKING_NOT_FOUND", "Tracking tidak ditemukan");
	}

	const checkoutLinks =
		tracking.trackingStatus === TrackingStatus.BISA_DI_CO
			? await getCheckoutLinks()
			: null;

	return {
		id: tracking.id,
		batch_id: tracking.batchId,
		country_code: tracking.countryCode,
		tracking_status: tracking.trackingStatus,
		resi_number: tracking.resiNumber,
		wh_name: tracking.whName,
		box_no: tracking.boxNo,
		description: tracking.description,
		notes: tracking.notes,
		is_archived: tracking.isArchived,
		batch: tracking.batch,
		...(checkoutLinks && { checkout_links: checkoutLinks }),
		created_at: tracking.createdAt,
		updated_at: tracking.updatedAt,
	};
}
