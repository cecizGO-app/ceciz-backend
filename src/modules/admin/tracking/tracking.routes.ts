import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requirePermission } from "@/middleware/requirePermission";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateTracking,
	handleGetAllTracking,
	handleGetTrackingByBatchId,
	handleGetTrackingStats,
	handleUpdateTracking,
} from "./tracking.controller.js";
import {
	createTrackingSchema,
	getTrackingQuerySchema,
	updateTrackingSchema,
} from "./tracking.schema.js";

export const trackingRouter: Router = Router();

trackingRouter.get(
	"/api/v1/admin/tracking/stats",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canTracking"),
	handleGetTrackingStats,
);

trackingRouter.get(
	"/api/v1/admin/tracking",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canTracking"),
	validate("query", getTrackingQuerySchema),
	handleGetAllTracking,
);

// PRD Gabungan v1.4 §5.5: Form '+ Tambah Tracking'
trackingRouter.post(
	"/api/v1/admin/tracking",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canTracking"),
	validate("body", createTrackingSchema),
	handleCreateTracking,
);

trackingRouter.get(
	"/api/v1/admin/tracking/:batchId",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canTracking"),
	handleGetTrackingByBatchId,
);

trackingRouter.patch(
	"/api/v1/admin/tracking/:batchId",
	requireAuth,
	requireRole(["OWNER", "STAFF"]),
	requirePermission("canTracking"),
	validate("body", updateTrackingSchema),
	handleUpdateTracking,
);
