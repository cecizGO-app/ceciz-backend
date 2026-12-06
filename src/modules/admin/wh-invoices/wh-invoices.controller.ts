import type { NextFunction, Request, Response } from "express";
import { sendCreated, sendSuccess } from "@/lib/response";
import type {
	CreateWhInvoiceInput,
	GetWhInvoicesQuery,
} from "./wh-invoices.schema.js";
import * as whInvoicesService from "./wh-invoices.service.js";

export async function handleGetWhInvoices(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const query = req.query as unknown as GetWhInvoicesQuery;
		const result = await whInvoicesService.getWhInvoices(query);
		return sendSuccess(res, result.data, 200, result.pagination);
	} catch (error) {
		next(error);
	}
}

export async function handleCreateWhInvoice(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const input = req.body as CreateWhInvoiceInput;
		const result = await whInvoicesService.createWhInvoice(input, req.user?.id);
		return sendCreated(res, result);
	} catch (error) {
		next(error);
	}
}
