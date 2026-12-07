/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import { hasPermission, type PermissionAction } from "@/lib/permissions";
import { sendError } from "@/lib/response";

/**
 * RBAC berbasis permission matrix (Roles & Permissions).
 * OWNER selalu lolos; STAFF wajib punya izin `action` di salah satu `moduleKeys`.
 */
export const requirePermission = (
	moduleKeys: string | string[],
	action: PermissionAction,
) => {
	const keys = Array.isArray(moduleKeys) ? moduleKeys : [moduleKeys];
	return async (req: Request, res: Response, next: NextFunction) => {
		const user = req.user;

		if (!user) {
			return sendError(
				res,
				401,
				"UNAUTHORIZED",
				"Unauthorized: Silahkan login terlebih dahulu",
			);
		}

		try {
			const allowed = await hasPermission(user.role, keys, action);
			if (!allowed) {
				return sendError(
					res,
					403,
					"FORBIDDEN",
					"Forbidden: Anda tidak punya akses ke sumber daya ini",
				);
			}
			return next();
		} catch (err) {
			return next(err);
		}
	};
};
