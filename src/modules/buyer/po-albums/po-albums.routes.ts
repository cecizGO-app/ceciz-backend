import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleGetBuyerPoAlbumById,
	handleGetBuyerPoAlbums,
} from "./po-albums.controller.js";
import { getBuyerPoAlbumsQuerySchema } from "./po-albums.schema.js";

export const poAlbumsRouter: Router = Router();

poAlbumsRouter.get(
	"/api/v1/buyer/po-albums",
	requireAuth,
	requireRole(["BUYER"]),
	validate("query", getBuyerPoAlbumsQuerySchema),
	handleGetBuyerPoAlbums,
);

poAlbumsRouter.get(
	"/api/v1/buyer/po-albums/:id",
	requireAuth,
	requireRole(["BUYER"]),
	handleGetBuyerPoAlbumById,
);
