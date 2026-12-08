import type { AuditAction } from "@/lib/auditLog";
import { logAudit } from "@/lib/auditLog";

export interface RecordAuditLogInput {
	userId: string;
	action: AuditAction;
	targetId: string;
	entityType?: string;
	reason?: string | null;
	metadata?: Record<string, unknown>;
}

/**
 * Compatibility wrapper around `@/lib/auditLog`.
 */
export async function recordAuditLog(
	input: RecordAuditLogInput,
	_client?: unknown,
) {
	return logAudit({
		action: input.action,
		actorId: input.userId,
		entityType: input.entityType ?? "RECORD",
		entityId: input.targetId,
		metadata: {
			...(input.reason !== undefined ? { reason: input.reason } : {}),
			...(input.metadata ?? {}),
		},
	});
}
