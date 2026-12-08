import { Router } from "express";
import { requireApprovedBuyer } from "@/middleware/requireApprovedBuyer";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleGetBatchHistory,
	handleGetPaymentHistory,
} from "./history.controller.js";
import { getHistoryQuerySchema } from "./history.schema.js";

export const historyRouter: Router = Router();

historyRouter.get(
	"/api/v1/buyer/history/batches",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("query", getHistoryQuerySchema),
	handleGetBatchHistory,
);

historyRouter.get(
	"/api/v1/buyer/history/payments",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("query", getHistoryQuerySchema),
	handleGetPaymentHistory,
);
