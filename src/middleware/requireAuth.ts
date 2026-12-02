import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, Response } from "express";
import { auth } from "@/lib/auth";
import { sendError } from "@/lib/response";

export const requireAuth = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		const session = await auth.api.getSession({
			headers: fromNodeHeaders(req.headers),
		});

		if (!session) {
			return sendError(
				res,
				401,
				"UNAUTHORIZED",
				"Unauthorized: Silahkan login terlebih dahulu",
			);
		}

		if (session.user.isActive === false) {
			return sendError(
				res,
				403,
				"FORBIDDEN",
				"Forbidden: Akun Anda telah dinonaktifkan",
			);
		}

		req.user = session.user;
		req.session = session.session;
		next();
	} catch {
		return sendError(res, 500, "INTERNAL_SERVER_ERROR", "Internal Server Error");
	}
};
