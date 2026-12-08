import { z } from "zod";
import { LineGroup } from "@/generated/prisma/enums";

const emptyStringToNull = (schema: z.ZodTypeAny) =>
	z.preprocess((val) => {
		if (typeof val === "string") {
			const trimmed = val.trim();
			return trimmed === "" ? null : trimmed;
		}
		return val;
	}, schema);

export const updateProfileSchema = z
	.object({
		name: z.string().trim().min(1).max(100).optional(),
		contact: emptyStringToNull(z.string().max(100).nullable().optional()),
		idLine: emptyStringToNull(z.string().max(100).nullable().optional()),
		lineGroup: z.enum(LineGroup).optional().nullable(),
		address: emptyStringToNull(z.string().max(500).nullable().optional()),
		// Reject email if sent
		email: z.undefined({ message: "Email tidak dapat diubah" }).optional(),
	})
	.strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
