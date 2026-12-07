import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requirePermission } from "@/middleware/requirePermission";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleGenerateInvoices,
	handleGetInvoiceById,
	handleGetInvoicePreview,
	handleGetInvoiceStats,
	handleGetInvoices,
	handleWaivePenalty,
} from "./invoices.controller.js";
import {
	generateInvoicesSchema,
	getInvoicesAdminQuerySchema,
	waivePenaltySchema,
} from "./invoices.schema.js";

export const invoicesRouter: Router = Router();

// Modul permission yang memberi akses baca Rekapan Jajan (invoice) untuk STAFF
const INVOICE_VIEW_PERMISSION_KEYS = [
	"rekapanJajan",
	"invoice",
	"paymentVerification",
];

// 1. Stats untuk 4 kartu dashboard invoice
invoicesRouter.get(
	"/api/v1/admin/invoices/stats",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	// Staff read-only Rekapan Jajan bila punya izin view (PRD v1.6 §3/§6.11)
	requirePermission(INVOICE_VIEW_PERMISSION_KEYS, "view"),
	handleGetInvoiceStats,
);

// 2. Preview tagihan per buyer sebelum generate
invoicesRouter.get(
	"/api/v1/admin/invoices/preview/:batchId",
	requireAuth,
	requireRole(["OWNER"]),
	handleGetInvoicePreview,
);

// 3. Generate / rilis invoice untuk semua buyer dalam batch
invoicesRouter.post(
	"/api/v1/admin/invoices/generate",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", generateInvoicesSchema),
	handleGenerateInvoices,
);

// 4. List invoice (tabel utama)
invoicesRouter.get(
	"/api/v1/admin/invoices",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	// Staff read-only Rekapan Jajan bila punya izin view (PRD v1.6 §3/§6.11)
	requirePermission(INVOICE_VIEW_PERMISSION_KEYS, "view"),
	validate("query", getInvoicesAdminQuerySchema),
	handleGetInvoices,
);

// 5. Detail invoice
invoicesRouter.get(
	"/api/v1/admin/invoices/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	// Staff read-only Rekapan Jajan bila punya izin view (PRD v1.6 §3/§6.11)
	requirePermission(INVOICE_VIEW_PERMISSION_KEYS, "view"),
	handleGetInvoiceById,
);

// 6. Waive penalty (bebaskan denda) - khusus OWNER
invoicesRouter.patch(
	"/api/v1/admin/invoices/:id/waive-penalty",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", waivePenaltySchema),
	handleWaivePenalty,
);
