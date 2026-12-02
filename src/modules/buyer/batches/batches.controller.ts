import type { Request, Response } from "express";
import { AppError } from "@/lib/errors";
import { sendSuccess } from "@/lib/response";
import { getBuyerBatchById, getBuyerBatches } from "./batches.service.js";

export async function handleGetBuyerBatches(req: Request, res: Response) {
	const result = await getBuyerBatches(req.query as never);
	return sendSuccess(res, result.data, 200, result.meta);
}

export async function handleGetBuyerBatchById(req: Request, res: Response) {
	const buyerId = req.user!.id;
	const id = req.params.id as string;
	const batch = await getBuyerBatchById(id, buyerId);
	if (!batch) throw AppError.notFound("Batch tidak ditemukan");
	return sendSuccess(res, batch);
}
