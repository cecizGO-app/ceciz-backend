import { z } from "zod";
import { TrackingStatus } from "@/generated/prisma/enums";

const emptyStringToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
	z.preprocess((val) => (val === "" ? undefined : val), schema);

export const getBuyerPoAlbumsQuerySchema = z.object({
	search: emptyStringToUndefined(z.string().trim().optional()),
	paymentStatus: emptyStringToUndefined(
		z.enum(["ALL", "DP_PENDING", "AWAITING_FP", "PAID"]).optional(),
	),
	coStatus: emptyStringToUndefined(
		z
			.enum(["ALL", "NOT_STARTED", "CO_OPEN", "ORDER_SUBMITTED", "COMPLETED"])
			.optional(),
	),
	trackingStatus: emptyStringToUndefined(
		z.union([z.literal("ALL"), z.nativeEnum(TrackingStatus)]).optional(),
	),
	orderType: emptyStringToUndefined(z.enum(["ALL", "PO_ALBUM"]).optional()),
	country: emptyStringToUndefined(
		z.enum(["CH", "KR", "TH", "JP", "INA"]).optional(),
	),
	page: emptyStringToUndefined(z.coerce.number().int().positive().default(1)),
	limit: emptyStringToUndefined(
		z.coerce.number().int().positive().max(100).default(20),
	),
});

export type GetBuyerPoAlbumsQuery = z.infer<typeof getBuyerPoAlbumsQuerySchema>;
