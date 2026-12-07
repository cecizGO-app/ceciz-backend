import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";

export type AuditAction =
	| "APPROVE_BUYER"
	| "REJECT_BUYER"
	| "APPROVE_PAYMENT"
	| "REJECT_PAYMENT"
	| "WAIVE_PENALTY"
	| "OPER_SLOT"
	| "CREATE_CASHFLOW"
	| "UPDATE_CASHFLOW"
	| "DELETE_CASHFLOW";

export interface LogAuditParams {
	action: AuditAction;
	actorId: string;
	actorName?: string | null;
	actorRole?: Role | null;
	entityType: string;
	entityId: string;
	metadata?: Record<string, unknown>;
}

/**
 * Append-only audit log helper.
 * Never throws so it won't break primary business flows or legacy unit tests with partial mocks.
 */
export async function logAudit(params: LogAuditParams): Promise<void> {
	try {
		if (!prisma.auditLog?.create) return;
		await prisma.auditLog.create({
			data: {
				action: params.action,
				actorId: params.actorId,
				actorName: params.actorName ?? null,
				actorRole: params.actorRole ?? null,
				entityType: params.entityType,
				entityId: params.entityId,
				...(params.metadata !== undefined && {
					metadata: params.metadata as Prisma.InputJsonValue,
				}),
			},
		});
	} catch (err) {
		console.error("[auditLog] Failed to write audit log:", err);
	}
}
