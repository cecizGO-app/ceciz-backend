import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateWhInvoice,
	handleGetWhInvoices,
} from "./wh-invoices.controller.js";
import {
	createWhInvoiceSchema,
	getWhInvoicesQuerySchema,
} from "./wh-invoices.schema.js";

export const whInvoicesRouter: Router = Router();

whInvoicesRouter.get(
	"/api/v1/admin/wh-invoices",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getWhInvoicesQuerySchema),
	handleGetWhInvoices,
);

whInvoicesRouter.post(
	"/api/v1/admin/wh-invoices",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", createWhInvoiceSchema),
	handleCreateWhInvoice,
);
