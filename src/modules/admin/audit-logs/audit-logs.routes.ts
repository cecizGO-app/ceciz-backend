import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import { handleGetAuditLogs } from "./audit-logs.controller.js";
import { getAuditLogsQuerySchema } from "./audit-logs.schema.js";

export const auditLogsRouter: Router = Router();

auditLogsRouter.get(
	"/api/v1/admin/audit-logs",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getAuditLogsQuerySchema),
	handleGetAuditLogs,
);
