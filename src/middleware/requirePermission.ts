/// <reference path="../types/express.d.ts" />
import type { NextFunction, Request, Response } from "express";
import { Role } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { sendError } from "@/lib/response";

export type StaffModulePermissionKey =
	| "canBatchRead"
	| "canBatchCreate"
	| "canBatchUpdate"
	| "canBatchDelete"
	| "canTracking"
	| "canUpnote"
	| "canUploadAlbum"
	| "canApproveBuyer"
	| "canReadInvoices"
	| "canReadPoAlbum"
	| "canWritePoAlbum"
	| "canVerifyPayment"
	| "canManageTax"
	| "canManageCashflow";

/**
 * Default Staff Operational permissions aligned with PRD Gabungan v1.4 §3 & PRD Admin v1.6:
 * - Batch: CRU (Read, Create, Update — NO Delete)
 * - Tracking: CRUD penuh (+ Tambah Tracking, Update, Upload Album)
 * - PO Album & Rekapan Jajan (Invoices): Read
 * - Upnote JP & Approve Buyer: enabled by default unless toggled off by Owner
 * - Cashflow / Financial / Delete Batch / Write PO Album: Owner-only by default
 */
export const DEFAULT_STAFF_MODULE_PERMISSIONS: Record<
	StaffModulePermissionKey,
	boolean
> = {
	canBatchRead: true,
	canBatchCreate: true,
	canBatchUpdate: true,
	canBatchDelete: false,
	canTracking: true,
	canUpnote: true,
	canUploadAlbum: true,
	canApproveBuyer: true,
	canReadInvoices: true,
	canReadPoAlbum: true,
	canWritePoAlbum: false,
	canVerifyPayment: false,
	canManageTax: false,
	canManageCashflow: false,
};

function parseModulePermissions(
	raw: unknown,
): Partial<Record<StaffModulePermissionKey, boolean>> {
	if (!raw) return {};
	if (typeof raw === "string") {
		try {
			const parsed = JSON.parse(raw);
			return typeof parsed === "object" && parsed !== null ? parsed : {};
		} catch {
			return {};
		}
	}
	if (typeof raw === "object") {
		return raw as Partial<Record<StaffModulePermissionKey, boolean>>;
	}
	return {};
}

export function resolveStaffPermissions(
	raw: unknown,
): Record<StaffModulePermissionKey, boolean> {
	const overrides = parseModulePermissions(raw);
	return {
		...DEFAULT_STAFF_MODULE_PERMISSIONS,
		...overrides,
	};
}

/**
 * Enforces granular staff module permissions (PRD Gabungan v1.4 §5.2 & §7).
 * OWNER always bypasses permission checks.
 */
export const requirePermission = (permission: StaffModulePermissionKey) => {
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

		if (user.role === Role.OWNER) {
			return next();
		}

		if (user.role !== Role.STAFF) {
			return sendError(
				res,
				403,
				"FORBIDDEN",
				"Forbidden: Anda tidak punya akses ke sumber daya ini",
			);
		}

		try {
			const dbUser =
				typeof prisma.user?.findUnique === "function"
					? await prisma.user.findUnique({
							where: { id: user.id },
							select: { modulePermissions: true },
						})
					: null;

			const rawPermissions =
				dbUser?.modulePermissions ??
				(user as { modulePermissions?: unknown }).modulePermissions;
			const resolved = resolveStaffPermissions(rawPermissions);

			if (!resolved[permission]) {
				return sendError(
					res,
					403,
					"FORBIDDEN_PERMISSION",
					`Forbidden: Akses modul (${permission}) tidak diaktifkan untuk akun staff ini`,
				);
			}

			return next();
		} catch {
			return sendError(
				res,
				500,
				"INTERNAL_SERVER_ERROR",
				"Internal Server Error",
			);
		}
	};
};
