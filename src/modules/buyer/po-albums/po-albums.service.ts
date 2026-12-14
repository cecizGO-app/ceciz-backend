import type { Prisma } from "@/generated/prisma/client";
import type {
	PoCoStatus,
	PoOrderType,
	TrackingStatus,
} from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { GetBuyerPoAlbumsQuery } from "./po-albums.schema.js";

function formatBuyerPoAlbumRow(row: {
	id: string;
	buyerId: string;
	batchNumber: string;
	itemName: string;
	orderType: string;
	memberName: string | null;
	qty: number;
	totalQty: number | null;
	harga: Prisma.Decimal | number | string;
	totalHarga: Prisma.Decimal | number | string;
	dpAmount: Prisma.Decimal | number | string;
	dpMethod: string | null;
	dpPaid: boolean;
	fpAmount: Prisma.Decimal | number | string | null;
	fpMethod: string | null;
	fpPaid: boolean;
	coStatus: string;
	trackingStatus: string;
	notes: string | null;
	createdAt: Date;
	updatedAt: Date;
}) {
	const dpAmount = Number(row.dpAmount);
	const fpAmount = row.fpAmount !== null ? Number(row.fpAmount) : null;
	const totalHarga = Number(row.totalHarga);
	const total = fpAmount !== null ? dpAmount + fpAmount : totalHarga;

	const paymentStatus =
		row.dpPaid && row.fpPaid
			? "PAID"
			: row.dpPaid
				? "AWAITING_FP"
				: "DP_PENDING";

	return {
		id: row.id,
		buyerId: row.buyerId,
		batchNumber: row.batchNumber,
		itemName: row.itemName,
		orderType: row.orderType,
		memberName: row.memberName,
		qty: row.qty,
		totalQty: row.totalQty,
		harga: Number(row.harga),
		totalHarga,
		dpAmount,
		dpMethod: row.dpMethod,
		dpPaid: row.dpPaid,
		fpAmount,
		fpMethod: row.fpMethod,
		fpPaid: row.fpPaid,
		total,
		paymentStatus,
		coStatus: row.coStatus,
		trackingStatus: row.trackingStatus,
		notes: row.notes,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

function buildPaymentStatusWhere(
	paymentStatus: GetBuyerPoAlbumsQuery["paymentStatus"],
): Prisma.PoAlbumWhereInput | undefined {
	switch (paymentStatus) {
		case "DP_PENDING":
			return { dpPaid: false };
		case "AWAITING_FP":
			return { dpPaid: true, fpPaid: false };
		case "PAID":
			return { dpPaid: true, fpPaid: true };
		default:
			return undefined;
	}
}

export async function getBuyerPoAlbums(
	buyerId: string,
	query: GetBuyerPoAlbumsQuery,
) {
	const { skip, take } = getPaginationArgs(query);

	const and: Prisma.PoAlbumWhereInput[] = [{ buyerId }];
	const paymentWhere = buildPaymentStatusWhere(query.paymentStatus);
	if (paymentWhere) and.push(paymentWhere);
	if (query.coStatus && query.coStatus !== "ALL") {
		and.push({ coStatus: query.coStatus as PoCoStatus });
	}
	if (query.trackingStatus && query.trackingStatus !== "ALL") {
		and.push({ trackingStatus: query.trackingStatus as TrackingStatus });
	}
	if (query.orderType && query.orderType !== "ALL") {
		and.push({ orderType: query.orderType as PoOrderType });
	}
	if (query.country) {
		and.push({
			batchNumber: { startsWith: `${query.country}-`, mode: "insensitive" },
		});
	}
	if (query.search) {
		and.push({
			OR: [
				{ batchNumber: { contains: query.search, mode: "insensitive" } },
				{ itemName: { contains: query.search, mode: "insensitive" } },
				{ memberName: { contains: query.search, mode: "insensitive" } },
				{ notes: { contains: query.search, mode: "insensitive" } },
			],
		});
	}

	const where: Prisma.PoAlbumWhereInput = { AND: and };

	const [rows, total] = await Promise.all([
		prisma.poAlbum.findMany({
			where,
			skip,
			take,
			orderBy: { createdAt: "desc" },
		}),
		prisma.poAlbum.count({ where }),
	]);

	return {
		data: rows.map(formatBuyerPoAlbumRow),
		meta: buildMeta(total, query.page, query.limit),
	};
}

export async function getBuyerPoAlbumById(buyerId: string, id: string) {
	const row = await prisma.poAlbum.findFirst({
		where: { id, buyerId },
	});

	if (!row) {
		throw AppError.notFound("Pesanan PO Album tidak ditemukan");
	}

	return formatBuyerPoAlbumRow(row);
}
