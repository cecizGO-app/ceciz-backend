import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requirePermission } from "@/middleware/requirePermission";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateBatch,
	handleDeleteBatch,
	handleDoneLaba,
	handleGetAdminUsers,
	handleGetBatchById,
	handleGetBatches,
	handleGetBatchFormOptions,
	handleGetBatchStats,
	handleGetNextBatchNumber,
	handleReassignSlot,
	handleUpdateBatch,
} from "./batches.controller.js";
import {
	createBatchSchema,
	doneLabaSchema,
	getAdminUsersQuerySchema,
	getBatchQuerySchema,
	getNextBatchNumberQuerySchema,
	reassignSlotSchema,
	updateBatchSchema,
} from "./batches.schema.js";

export const batchesRouter: Router = Router();

batchesRouter.get(
	"/api/v1/admin/users",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	validate("query", getAdminUsersQuerySchema),
	handleGetAdminUsers,
);

batchesRouter.get(
	"/api/v1/admin/batches/form-options",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "view"),
	handleGetBatchFormOptions,
);

batchesRouter.get(
	"/api/v1/admin/batches/next-number",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "view"),
	validate("query", getNextBatchNumberQuerySchema),
	handleGetNextBatchNumber,
);

batchesRouter.post(
	"/api/v1/admin/batches",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "create"),
	validate("body", createBatchSchema),
	handleCreateBatch,
);

batchesRouter.get(
	"/api/v1/admin/batches/stats",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "view"),
	handleGetBatchStats,
);

batchesRouter.patch(
	"/api/v1/admin/batches/:id/reassign-slot",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "edit"),
	validate("body", reassignSlotSchema),
	handleReassignSlot,
);

batchesRouter.patch(
	"/api/v1/admin/batches/:id/done-laba",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", doneLabaSchema),
	handleDoneLaba,
);

batchesRouter.patch(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "edit"),
	validate("body", updateBatchSchema),
	handleUpdateBatch,
);

batchesRouter.get(
	"/api/v1/admin/batches",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "view"),
	validate("query", getBatchQuerySchema),
	handleGetBatches,
);

batchesRouter.get(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("batch", "view"),
	handleGetBatchById,
);

batchesRouter.delete(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	// RBAC: hapus batch default OWNER-only; STAFF hanya jika diberi izin batch.delete
	requirePermission("batch", "delete"),
	handleDeleteBatch,
);
