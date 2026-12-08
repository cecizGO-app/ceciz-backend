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
		dnLine: emptyStringToNull(z.string().max(100).nullable().optional()),
		idLine: emptyStringToNull(z.string().max(100).nullable().optional()),
		lineGroup: z.enum(LineGroup).optional().nullable(),
		address: emptyStringToNull(z.string().max(500).nullable().optional()),
		// Reject email if sent
		email: z.undefined({ message: "Email tidak dapat diubah" }).optional(),
	})
	.strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const submitAccountRequestSchema = z
	.object({
		dn_line: z.string().trim().min(1).max(100).optional(),
		dnLine: z.string().trim().min(1).max(100).optional(),
		id_line: z.string().trim().min(1).max(100).optional(),
		idLine: z.string().trim().min(1).max(100).optional(),
		line_group: z.enum(LineGroup).optional(),
		lineGroup: z.enum(LineGroup).optional(),
	})
	.superRefine((data, ctx) => {
		if (!data.dn_line && !data.dnLine) {
			ctx.addIssue({
				code: "custom",
				path: ["dn_line"],
				message: "DN LINE wajib diisi",
			});
		}
		if (!data.id_line && !data.idLine) {
			ctx.addIssue({
				code: "custom",
				path: ["id_line"],
				message: "ID LINE wajib diisi",
			});
		}
		if (!data.line_group && !data.lineGroup) {
			ctx.addIssue({
				code: "custom",
				path: ["line_group"],
				message: "Pilihan Group LINE (GO_1 atau GO_2) wajib diisi",
			});
		}
	})
	.transform((data) => ({
		dnLine: (data.dn_line ?? data.dnLine) as string,
		idLine: (data.id_line ?? data.idLine) as string,
		lineGroup: (data.line_group ?? data.lineGroup) as LineGroup,
	}));

export type SubmitAccountRequestInput = z.infer<
	typeof submitAccountRequestSchema
>;
