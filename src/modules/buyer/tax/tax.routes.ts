import { Router } from "express";
import { requireApprovedBuyer } from "@/middleware/requireApprovedBuyer";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import { uploadPaymentProof } from "@/modules/buyer/payments/upload.middleware";
import {
	handleGetTaxInvoiceById,
	handleGetTaxInvoices,
	handleGetTaxPayments,
	handleUploadTaxPayment,
} from "./tax.controller.js";
import { getTaxInvoicesQuerySchema } from "./tax.schema.js";

export const taxRouter: Router = Router();

taxRouter.get(
	"/api/v1/buyer/taxes",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("query", getTaxInvoicesQuerySchema),
	handleGetTaxInvoices,
);

taxRouter.get(
	"/api/v1/buyer/taxes/:id",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	handleGetTaxInvoiceById,
);

taxRouter.post(
	"/api/v1/buyer/taxes/:id/payments",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	uploadPaymentProof,
	handleUploadTaxPayment,
);

taxRouter.get(
	"/api/v1/buyer/taxes/:id/payments",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	handleGetTaxPayments,
);
