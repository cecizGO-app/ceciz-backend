import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type { GetBuyerPoAlbumsQuery } from "./po-albums.schema.js";

function formatBuyerPoAlbum(row: {
	id: string;
	batchNumber: string;
	itemName: string;
	orderType: string;
	memberName: string | null;
	qty: number;
	totalQty: number | null;
	harga: unknown;
	totalHarga: unknown;
	dpAmount: unknown;
	dpMethod: string | null;
	dpPaid: boolean;
	fpAmount: unknown;
	fpMethod: string | null;
	fpPaid: boolean;
	coStatus: string;
	trackingStatus: string;
	notes: string | null;
	createdAt: Date;
	updatedAt: Date;
}) {
	const totalHarga = Number(row.totalHarga);
	const dpAmount = Number(row.dpAmount);
	const fpAmount = row.fpAmount !== null ? Number(row.fpAmount) : null;
	const remainingAmount = Math.max(
		0,
		totalHarga - (row.dpPaid ? dpAmount : 0) - (row.fpPaid && fpAmount ? fpAmount : 0),
	);

	return {
		id: row.id,
		batch_number: row.batchNumber,
		item_name: row.itemName,
		order_type: row.orderType,
		member_name: row.memberName,
		qty: row.qty,
		total_qty: row.totalQty,
		harga: Number(row.harga),
		total_harga: totalHarga,
		dp_amount: dpAmount,
		dp_method: row.dpMethod,
		dp_paid: row.dpPaid,
		fp_amount: fpAmount,
		fp_method: row.fpMethod,
		fp_paid: row.fpPaid,
		remaining_amount: remainingAmount,
		payment_summary_status:
			row.dpPaid && row.fpPaid
				? "LUNAS"
				: row.dpPaid
					? "DP_PAID"
					: "UNPAID",
		co_status: row.coStatus,
		tracking_status: row.trackingStatus,
		notes: row.notes,
		created_at: row.createdAt,
		updated_at: row.updatedAt,
	};
}

export async function getBuyerPoAlbums(
	buyerId: string,
	query: GetBuyerPoAlbumsQuery,
) {
	const { skip, take } = getPaginationArgs(query);
	const where: Prisma.PoAlbumWhereInput = {
		buyerId,
		...(query.tracking_status && { trackingStatus: query.tracking_status }),
		...(query.order_type && { orderType: query.order_type }),
		...(query.batch_number && {
			batchNumber: { contains: query.batch_number, mode: "insensitive" },
		}),
		...(query.search && {
			OR: [
				{ itemName: { contains: query.search, mode: "insensitive" } },
				{ batchNumber: { contains: query.search, mode: "insensitive" } },
				{ memberName: { contains: query.search, mode: "insensitive" } },
			],
		}),
	};

	const [rows, total] = await Promise.all([
		prisma.poAlbum.findMany({
			where,
			orderBy: { createdAt: "desc" },
			skip,
			take,
		}),
		prisma.poAlbum.count({ where }),
	]);

	return {
		items: rows.map(formatBuyerPoAlbum),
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
	return formatBuyerPoAlbum(row);
}
