import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateWhInvoice,
	handleGetWhInvoices,
	handlePreviewWhInvoice,
} from "./wh-invoices.controller.js";
import {
	createWhInvoiceSchema,
	getWhInvoicesQuerySchema,
	previewWhInvoiceQuerySchema,
} from "./wh-invoices.schema.js";

export const whInvoicesRouter: Router = Router();

// PRD Gabungan v1.4 §5.5: Tagihan PC dari WH (Multi-Batch)
whInvoicesRouter.get(
	"/api/v1/admin/wh-invoices/preview",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", previewWhInvoiceQuerySchema),
	handlePreviewWhInvoice,
);

whInvoicesRouter.post(
	"/api/v1/admin/wh-invoices",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", createWhInvoiceSchema),
	handleCreateWhInvoice,
);

whInvoicesRouter.get(
	"/api/v1/admin/wh-invoices",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getWhInvoicesQuerySchema),
	handleGetWhInvoices,
);
