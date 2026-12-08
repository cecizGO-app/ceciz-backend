import type { NextFunction, Request, Response } from "express";
import { sendSuccess } from "@/lib/response";
import type { GetAuditLogsQuery } from "./audit-logs.schema.js";
import * as auditLogsService from "./audit-logs.service.js";

export async function handleGetAuditLogs(
	req: Request,
	res: Response,
	next: NextFunction,
) {
	try {
		const query = req.query as unknown as GetAuditLogsQuery;
		const result = await auditLogsService.getAuditLogs(query);
		return sendSuccess(res, result.data, 200, result.pagination);
	} catch (error) {
		next(error);
	}
}
