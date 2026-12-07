import { z } from "zod";
import { PoOrderType, TrackingStatus } from "@/generated/prisma/enums";
import { paginationSchema } from "@/lib/pagination";

export const getBuyerPoAlbumsQuerySchema = paginationSchema.extend({
	tracking_status: z.enum(TrackingStatus).optional(),
	order_type: z.enum(PoOrderType).optional(),
	batch_number: z.string().trim().min(1).optional(),
	search: z.string().trim().min(1).optional(),
});

export type GetBuyerPoAlbumsQuery = z.infer<typeof getBuyerPoAlbumsQuerySchema>;
