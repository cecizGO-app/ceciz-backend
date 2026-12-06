import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { GetAuditLogsQuery } from "./audit-logs.schema.js";

export async function getAuditLogs(query: GetAuditLogsQuery) {
	const { page, limit, action, actorId, entityType, search, startDate, endDate } =
		query;
	const skip = (page - 1) * limit;

	const where: Prisma.AuditLogWhereInput = {};
	if (action) where.action = action;
	if (actorId) where.actorId = actorId;
	if (entityType) where.entityType = entityType;

	if (startDate || endDate) {
		where.createdAt = {
			...(startDate && { gte: startDate }),
			...(endDate && { lte: endDate }),
		};
	}

	if (search) {
		where.OR = [
			{ action: { contains: search, mode: "insensitive" } },
			{ actorName: { contains: search, mode: "insensitive" } },
			{ entityType: { contains: search, mode: "insensitive" } },
			{ entityId: { contains: search, mode: "insensitive" } },
		];
	}

	const [data, total] = await Promise.all([
		prisma.auditLog.findMany({
			where,
			orderBy: { createdAt: "desc" },
			skip,
			take: limit,
		}),
		prisma.auditLog.count({ where }),
	]);

	return {
		data,
		pagination: {
			page,
			limit,
			total,
			totalPages: Math.ceil(total / limit) || 1,
		},
	};
}
