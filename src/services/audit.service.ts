import type { AuditAction } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export interface RecordAuditLogInput {
	userId: string;
	action: AuditAction;
	targetId: string;
	reason?: string | null;
	metadata?: Prisma.InputJsonValue;
}

type AuditLogClient = {
	auditLog?: {
		create: (args: {
			data: {
				userId: string;
				action: AuditAction;
				targetId: string;
				reason?: string | null;
				metadata?: Prisma.InputJsonValue;
			};
		}) => Promise<unknown>;
	};
};

/**
 * Append-only audit log writer (PRD Gabungan v1.4 §5.2 & §7).
 * Supports running inside an existing Prisma transaction or standalone.
 */
export async function recordAuditLog(
	input: RecordAuditLogInput,
	client: AuditLogClient = prisma,
) {
	if (!client.auditLog || typeof client.auditLog.create !== "function") {
		return null;
	}

	return client.auditLog.create({
		data: {
			userId: input.userId,
			action: input.action,
			targetId: input.targetId,
			reason: input.reason ?? null,
			...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
		},
	});
}
