import { z } from "zod";

const emptyStringToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
	z.preprocess((val) => (val === "" ? undefined : val), schema);

export const getAuditLogsQuerySchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	action: emptyStringToUndefined(z.string().trim().optional()),
	actorId: emptyStringToUndefined(z.string().trim().optional()),
	entityType: emptyStringToUndefined(z.string().trim().optional()),
	search: emptyStringToUndefined(z.string().trim().optional()),
	startDate: emptyStringToUndefined(z.coerce.date().optional()),
	endDate: emptyStringToUndefined(z.coerce.date().optional()),
});

export type GetAuditLogsQuery = z.infer<typeof getAuditLogsQuerySchema>;
