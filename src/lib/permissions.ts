import { Role } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";

export type PermissionAction = "view" | "create" | "edit" | "delete";

export type ModulePermission = Record<PermissionAction, boolean>;

export type PermissionMatrix = Record<string, ModulePermission>;

export const DEFAULT_ROLE_MATRICES: Array<{
	roleKey: string;
	label: string;
	permissions: PermissionMatrix;
}> = [
	{
		roleKey: "STAFF",
		label: "Staff",
		permissions: {
			batch: { view: true, create: true, edit: true, delete: false },
			calculation: { view: true, create: true, edit: true, delete: false },
			approvalBuyer: { view: true, create: true, edit: true, delete: false },
			tracking: { view: true, create: true, edit: true, delete: false },
			paymentVerification: {
				view: false,
				create: false,
				edit: false,
				delete: false,
			},
			tax: { view: false, create: false, edit: false, delete: false },
			poCo: { view: false, create: false, edit: false, delete: false },
			cashflow: { view: false, create: false, edit: false, delete: false },
			reports: { view: false, create: false, edit: false, delete: false },
			settings: { view: false, create: false, edit: false, delete: false },
		},
	},
];

/**
 * Cek apakah role memiliki izin `action` pada salah satu `moduleKeys`.
 * - OWNER selalu diizinkan.
 * - BUYER selalu ditolak.
 * - STAFF dicek dari tabel role_permissions (fallback ke DEFAULT_ROLE_MATRICES).
 */
export async function hasPermission(
	role: Role | undefined | null,
	moduleKeys: string[],
	action: PermissionAction,
): Promise<boolean> {
	if (!role) return false;
	if (role === Role.OWNER) return true;
	if (role !== Role.STAFF) return false;

	let matrix: PermissionMatrix | undefined;
	try {
		const row = await prisma.rolePermission?.findUnique({
			where: { roleKey: role },
			select: { permissions: true },
		});
		if (row?.permissions && typeof row.permissions === "object") {
			matrix = row.permissions as unknown as PermissionMatrix;
		}
	} catch (err) {
		console.error("[permissions] Failed to read role permissions:", err);
	}

	if (!matrix) {
		matrix = DEFAULT_ROLE_MATRICES.find((m) => m.roleKey === role)?.permissions;
	}

	if (!matrix) return false;
	return moduleKeys.some((key) => matrix?.[key]?.[action] === true);
}
