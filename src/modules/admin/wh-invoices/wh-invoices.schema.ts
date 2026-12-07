import { z } from "zod";
import { paginationSchema } from "@/lib/pagination";

export const createWhInvoiceSchema = z.object({
	whInvoiceTotal: z.coerce.number().positive("Total tagihan WH harus > 0"),
	coveredBatchIds: z
		.array(z.string().trim().min(1))
		.min(1, "Pilih minimal 1 batch yang dicakup tagihan WH"),
	invoiceDate: z.coerce.date(),
	notes: z.string().trim().max(500).optional().nullable(),
});

export const previewWhInvoiceQuerySchema = z.object({
	whInvoiceTotal: z.coerce.number().positive("Total tagihan WH harus > 0"),
	coveredBatchIds: z
		.string()
		.trim()
		.min(1)
		.transform((val) =>
			val
				.split(",")
				.map((s) => s.trim())
				.filter(Boolean),
		),
});

export const getWhInvoicesQuerySchema = paginationSchema.extend({
	search: z.string().trim().min(1).optional(),
});

export type CreateWhInvoiceInput = z.infer<typeof createWhInvoiceSchema>;
export type PreviewWhInvoiceQuery = z.infer<typeof previewWhInvoiceQuerySchema>;
export type GetWhInvoicesQuery = z.infer<typeof getWhInvoicesQuerySchema>;
