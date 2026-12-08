import { z } from "zod";
import { CountryCode, TrackingStatus } from "@/generated/prisma/enums";
import { paginationSchema } from "@/lib/pagination";

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
	z.preprocess((val) => (val === "" ? undefined : val), schema);

export const getTrackingQuerySchema = paginationSchema.extend({
	status: emptyToUndefined(z.enum(TrackingStatus).optional()),
	tracking_status: emptyToUndefined(z.enum(TrackingStatus).optional()),
	country_code: emptyToUndefined(z.enum(CountryCode).optional()),
	is_archived: emptyToUndefined(
		z
			.enum(["true", "false"])
			.transform((v) => v === "true")
			.optional(),
	),
	search: emptyToUndefined(z.string().trim().optional()),
});

export type GetTrackingQuery = z.infer<typeof getTrackingQuerySchema>;
