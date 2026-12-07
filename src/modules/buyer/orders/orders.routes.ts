import { Router } from "express";
import { requireApprovedBuyer } from "@/middleware/requireApprovedBuyer";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleCreateOrder,
	handleGetOrderById,
	handleGetOrders,
} from "./orders.controller.js";
import { createOrderSchema, getOrdersQuerySchema } from "./orders.schema.js";

export const ordersRouter: Router = Router();

ordersRouter.post(
	"/api/v1/buyer/orders",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("body", createOrderSchema),
	handleCreateOrder,
);

ordersRouter.get(
	"/api/v1/buyer/orders",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("query", getOrdersQuerySchema),
	handleGetOrders,
);

ordersRouter.get(
	"/api/v1/buyer/orders/:id",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	handleGetOrderById,
);
