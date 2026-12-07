import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requirePermission } from "@/middleware/requirePermission";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleBulkVerifyBuyerApprovals,
	handleGetBuyerApprovalById,
	handleGetBuyerApprovalStats,
	handleGetBuyerApprovals,
	handleVerifyBuyerApproval,
} from "./buyer-approvals.controller.js";
import {
	bulkVerifyBuyerApprovalsSchema,
	getBuyerApprovalsQuerySchema,
	verifyBuyerApprovalSchema,
} from "./buyer-approvals.schema.js";

export const buyerApprovalsRouter: Router = Router();

const approvalGuard = [
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canApproveBuyer"),
];

// Summary stats for the 4 top cards & tab counts (legacy + PRD §5.5 paths)
buyerApprovalsRouter.get(
	"/api/v1/admin/buyer-approvals/stats",
	...approvalGuard,
	handleGetBuyerApprovalStats,
);
buyerApprovalsRouter.get(
	"/api/v1/admin/buyers/requests/stats",
	...approvalGuard,
	handleGetBuyerApprovalStats,
);

// Bulk approve / reject buyer accounts
buyerApprovalsRouter.post(
	"/api/v1/admin/buyer-approvals/bulk-verify",
	...approvalGuard,
	validate("body", bulkVerifyBuyerApprovalsSchema),
	handleBulkVerifyBuyerApprovals,
);
buyerApprovalsRouter.post(
	"/api/v1/admin/buyers/bulk-verify",
	...approvalGuard,
	validate("body", bulkVerifyBuyerApprovalsSchema),
	handleBulkVerifyBuyerApprovals,
);

// List buyer accounts with status tabs, lineGroup filter, search & pagination
buyerApprovalsRouter.get(
	"/api/v1/admin/buyer-approvals",
	...approvalGuard,
	validate("query", getBuyerApprovalsQuerySchema),
	handleGetBuyerApprovals,
);
buyerApprovalsRouter.get(
	"/api/v1/admin/buyers/requests",
	...approvalGuard,
	validate("query", getBuyerApprovalsQuerySchema),
	handleGetBuyerApprovals,
);

// Detail buyer account (PRD §5.5)
buyerApprovalsRouter.get(
	"/api/v1/admin/buyer-approvals/:id",
	...approvalGuard,
	handleGetBuyerApprovalById,
);
buyerApprovalsRouter.get(
	"/api/v1/admin/buyers/:id",
	...approvalGuard,
	handleGetBuyerApprovalById,
);

// Approve or reject a single buyer account
buyerApprovalsRouter.patch(
	"/api/v1/admin/buyer-approvals/:id/verify",
	...approvalGuard,
	validate("body", verifyBuyerApprovalSchema),
	handleVerifyBuyerApproval,
);
buyerApprovalsRouter.patch(
	"/api/v1/admin/buyers/:id/verify",
	...approvalGuard,
	validate("body", verifyBuyerApprovalSchema),
	handleVerifyBuyerApproval,
);
