import { z } from "zod";

const emptyStringToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
	z.preprocess((val) => (val === "" ? undefined : val), schema);

export const createWhInvoiceSchema = z.object({
	whInvoiceTotal: z.coerce
		.number()
		.positive("Total tagihan WH harus lebih dari 0"),
	invoiceDate: z.coerce.date({ message: "Format tanggal tidak valid" }),
	coveredBatchIds: z
		.array(z.string().trim().min(1))
		.min(1, "Minimal pilih 1 batch"),
	notes: emptyStringToUndefined(z.string().trim().max(1000).optional()),
});

export type CreateWhInvoiceInput = z.infer<typeof createWhInvoiceSchema>;

export const getWhInvoicesQuerySchema = z.object({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
	search: emptyStringToUndefined(z.string().trim().optional()),
});

export type GetWhInvoicesQuery = z.infer<typeof getWhInvoicesQuerySchema>;
