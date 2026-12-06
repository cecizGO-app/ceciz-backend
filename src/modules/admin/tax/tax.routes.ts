import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleBulkVerifyTaxPayments,
	handleGetTaxInvoiceById,
	handleGetTaxInvoices,
	handleGetTaxPaymentById,
	handleGetTaxPayments,
	handleGetTaxPreview,
	handleGetTaxStats,
	handleReleaseTaxInvoices,
	handleUpdateTaxInvoice,
	handleVerifyTaxPayment,
	handleWaiveTaxPenalty,
} from "./tax.controller.js";
import {
	bulkVerifyTaxPaymentSchema,
	getTaxInvoicesAdminQuerySchema,
	getTaxPaymentsAdminQuerySchema,
	releaseTaxSchema,
	updateTaxInvoiceSchema,
	verifyTaxPaymentSchema,
	waiveTaxPenaltySchema,
} from "./tax.schema.js";

export const taxRouter: Router = Router();

// 1. Stats for the 4 top cards on Tax Dashboard
taxRouter.get(
	"/api/v1/admin/taxes/stats",
	requireAuth,
	requireRole(["OWNER"]),
	handleGetTaxStats,
);

// 2. Step 1 Modal: Preview Arrived WH INA items ready for tax release
taxRouter.get(
	"/api/v1/admin/taxes/preview",
	requireAuth,
	requireRole(["OWNER"]),
	handleGetTaxPreview,
);

// 3. Step 2 & 3 Modal: Release periodic multi-batch tax invoices
taxRouter.post(
	"/api/v1/admin/taxes/releases",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", releaseTaxSchema),
	handleReleaseTaxInvoices,
);

// 4. Tax verification queue & payments
taxRouter.get(
	"/api/v1/admin/taxes/payments",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getTaxPaymentsAdminQuerySchema),
	handleGetTaxPayments,
);

taxRouter.post(
	"/api/v1/admin/taxes/payments/bulk-verify",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", bulkVerifyTaxPaymentSchema),
	handleBulkVerifyTaxPayments,
);

taxRouter.get(
	"/api/v1/admin/taxes/payments/:id",
	requireAuth,
	requireRole(["OWNER"]),
	handleGetTaxPaymentById,
);

taxRouter.patch(
	"/api/v1/admin/taxes/payments/:id/verify",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", verifyTaxPaymentSchema),
	handleVerifyTaxPayment,
);

// 5. Invoices list (Table on Dashboard) & Detail
taxRouter.get(
	"/api/v1/admin/taxes/invoices",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getTaxInvoicesAdminQuerySchema),
	handleGetTaxInvoices,
);

taxRouter.get(
	"/api/v1/admin/taxes",
	requireAuth,
	requireRole(["OWNER"]),
	validate("query", getTaxInvoicesAdminQuerySchema),
	handleGetTaxInvoices,
);

taxRouter.get(
	"/api/v1/admin/taxes/invoices/:id",
	requireAuth,
	requireRole(["OWNER"]),
	handleGetTaxInvoiceById,
);

taxRouter.patch(
	"/api/v1/admin/taxes/invoices/:id/waive-penalty",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", waiveTaxPenaltySchema),
	handleWaiveTaxPenalty,
);

taxRouter.patch(
	"/api/v1/admin/taxes/invoices/:id",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", updateTaxInvoiceSchema),
	handleUpdateTaxInvoice,
);
