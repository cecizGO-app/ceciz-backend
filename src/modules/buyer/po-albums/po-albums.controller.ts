import type { Request, Response } from "express";
import { sendSuccess } from "@/lib/response";
import type { GetBuyerPoAlbumsQuery } from "./po-albums.schema.js";
import { getBuyerPoAlbumById, getBuyerPoAlbums } from "./po-albums.service.js";

export async function handleGetBuyerPoAlbums(req: Request, res: Response) {
	const buyerId = req.user!.id;
	const query = req.query as unknown as GetBuyerPoAlbumsQuery;
	const { items, meta } = await getBuyerPoAlbums(buyerId, query);
	return sendSuccess(res, items, 200, meta);
}

export async function handleGetBuyerPoAlbumById(req: Request, res: Response) {
	const buyerId = req.user!.id;
	const id = req.params.id as string;
	const item = await getBuyerPoAlbumById(buyerId, id);
	return sendSuccess(res, item);
}
