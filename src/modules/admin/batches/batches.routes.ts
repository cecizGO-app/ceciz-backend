import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requirePermission } from "@/middleware/requirePermission";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateBatch,
	handleDeleteBatch,
	handleGetAdminUsers,
	handleGetBatchById,
	handleGetBatches,
	handleGetBatchFormOptions,
	handleGetBatchStats,
	handleGetNextBatchNumber,
	handleReassignBatchSlot,
	handleToggleDoneLaba,
	handleUpdateBatch,
} from "./batches.controller.js";
import {
	createBatchSchema,
	getAdminUsersQuerySchema,
	getBatchQuerySchema,
	getNextBatchNumberQuerySchema,
	reassignSlotSchema,
	toggleDoneLabaSchema,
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
	requirePermission("canBatchRead"),
	handleGetBatchFormOptions,
);

batchesRouter.get(
	"/api/v1/admin/batches/next-number",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchRead"),
	validate("query", getNextBatchNumberQuerySchema),
	handleGetNextBatchNumber,
);

batchesRouter.post(
	"/api/v1/admin/batches",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchCreate"),
	validate("body", createBatchSchema),
	handleCreateBatch,
);

batchesRouter.get(
	"/api/v1/admin/batches/stats",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchRead"),
	handleGetBatchStats,
);

// PRD Gabungan v1.4 §5.5: Oper Slot (tetap editable walau status PAID, OWNER only, tanpa notifikasi)
batchesRouter.patch(
	"/api/v1/admin/batches/:id/reassign-slot",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", reassignSlotSchema),
	handleReassignBatchSlot,
);

// PRD Gabungan v1.4 §5.2: DONE LABA toggle (OWNER only)
batchesRouter.patch(
	"/api/v1/admin/batches/:id/done-laba",
	requireAuth,
	requireRole(["OWNER"]),
	validate("body", toggleDoneLabaSchema),
	handleToggleDoneLaba,
);

batchesRouter.patch(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchUpdate"),
	validate("body", updateBatchSchema),
	handleUpdateBatch,
);

batchesRouter.get(
	"/api/v1/admin/batches",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchRead"),
	validate("query", getBatchQuerySchema),
	handleGetBatches,
);

batchesRouter.get(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canBatchRead"),
	handleGetBatchById,
);

// PRD Gabungan v1.4 §3: Staff CRU Batch only — DELETE khusus OWNER
batchesRouter.delete(
	"/api/v1/admin/batches/:id",
	requireAuth,
	requireRole(["OWNER"]),
	handleDeleteBatch,
);
