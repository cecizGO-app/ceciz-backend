/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import type { Role } from "@/generated/prisma/enums";
import { sendError } from "@/lib/response";

export const requireRole = (allowedRoles: Role[]) => {
	return (req: Request, res: Response, next: NextFunction) => {
		const user = req.user;

		if (!user) {
			return sendError(
				res,
				401,
				"UNAUTHORIZED",
				"Unauthorized: Silahkan login terlebih dahulu",
			);
		}

		if (!allowedRoles.includes(user.role)) {
			return sendError(
				res,
				403,
				"FORBIDDEN",
				"Forbidden: Anda tidak punya akses ke sumber daya ini",
			);
		}

		next();
	};
};
