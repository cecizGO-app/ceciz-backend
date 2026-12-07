import type { Request, Response } from "express";
import { sendSuccess } from "@/lib/response";
import type {
	GetWhInvoicesQuery,
	PreviewWhInvoiceQuery,
} from "./wh-invoices.schema.js";
import {
	createWhInvoice,
	getWhInvoices,
	previewWhInvoiceDistribution,
} from "./wh-invoices.service.js";

export async function handlePreviewWhInvoice(req: Request, res: Response) {
	const query = req.query as unknown as PreviewWhInvoiceQuery;
	const data = await previewWhInvoiceDistribution(query);
	return sendSuccess(res, data);
}

export async function handleCreateWhInvoice(req: Request, res: Response) {
	const data = await createWhInvoice(req.body);
	return sendSuccess(res, data, 201);
}

export async function handleGetWhInvoices(req: Request, res: Response) {
	const query = req.query as unknown as GetWhInvoicesQuery;
	const { items, meta } = await getWhInvoices(query);
	return sendSuccess(res, items, 200, meta);
}
