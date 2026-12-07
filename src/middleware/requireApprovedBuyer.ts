/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import { BuyerApprovalStatus, Role } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { sendError } from "@/lib/response";

/**
 * Gatekeeping middleware for Buyer transaction endpoints (PRD Group A v1.4 §6.1 & §9).
 * Blocks any BUYER whose approvalStatus !== APPROVED (UNSUBMITTED / PENDING / REJECTED).
 */
export const requireApprovedBuyer = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	const user = req.user;
	if (!user) {
		return sendError(
			res,
			401,
			"UNAUTHORIZED",
			"Unauthorized: Silahkan login terlebih dahulu",
		);
	}

	if (user.role !== Role.BUYER) {
		return next();
	}

	try {
		const dbUser =
			typeof prisma.user?.findUnique === "function"
				? await prisma.user.findUnique({
						where: { id: user.id },
						select: {
							approvalStatus: true,
							approvalRejectReason: true,
						},
					})
				: null;

		const status =
			dbUser?.approvalStatus ??
			(user.approvalStatus as BuyerApprovalStatus | undefined) ??
			BuyerApprovalStatus.UNSUBMITTED;

		if (status === BuyerApprovalStatus.APPROVED) {
			return next();
		}

		if (status === BuyerApprovalStatus.REJECTED) {
			const reason = dbUser?.approvalRejectReason;
			return sendError(
				res,
				403,
				"BUYER_ACCOUNT_REJECTED",
				reason
					? `Pengajuan akun kamu ditolak: ${reason}. Silakan perbaiki data DN LINE, ID LINE, dan Group lalu kirim ulang pengajuan.`
					: "Pengajuan akun kamu ditolak admin. Silakan perbaiki data lalu kirim ulang pengajuan.",
			);
		}

		if (status === BuyerApprovalStatus.UNSUBMITTED) {
			return sendError(
				res,
				403,
				"BUYER_ACCOUNT_UNSUBMITTED",
				"Lengkapi data pengajuan akun LINE (DN LINE, ID LINE, dan Group GO 1 / GO 2) terlebih dahulu.",
			);
		}

		return sendError(
			res,
			403,
			"BUYER_ACCOUNT_PENDING",
			"Akun kamu sedang menunggu persetujuan admin sebelum dapat mengakses Buyer Dashboard.",
		);
	} catch {
		return sendError(res, 500, "INTERNAL_SERVER_ERROR", "Internal Server Error");
	}
};
