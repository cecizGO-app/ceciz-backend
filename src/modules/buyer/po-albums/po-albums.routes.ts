import { Router } from "express";
import { requireApprovedBuyer } from "@/middleware/requireApprovedBuyer";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleGetBuyerPoAlbumById,
	handleGetBuyerPoAlbums,
} from "./po-albums.controller.js";
import { getBuyerPoAlbumsQuerySchema } from "./po-albums.schema.js";

export const poAlbumsRouter: Router = Router();

// PRD Group A v1.4 §6.3: Read-only PO Album / CO Web (DP+FP & tracking 7 tahap)
poAlbumsRouter.get(
	"/api/v1/buyer/po-albums",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	validate("query", getBuyerPoAlbumsQuerySchema),
	handleGetBuyerPoAlbums,
);

poAlbumsRouter.get(
	"/api/v1/buyer/po-albums/:id",
	requireAuth,
	requireRole(["BUYER"]),
	requireApprovedBuyer,
	handleGetBuyerPoAlbumById,
);
