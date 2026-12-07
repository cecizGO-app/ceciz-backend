import type { Prisma } from "@/generated/prisma/client";
import {
	computeLabaDeductions,
	computeTaxAndLaba,
	toNumberOrNull,
} from "@/lib/batchLaba";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import type {
	CreateWhInvoiceInput,
	GetWhInvoicesQuery,
} from "./wh-invoices.schema.js";

export async function getWhInvoices(query: GetWhInvoicesQuery) {
	const { page, limit, search } = query;
	const skip = (page - 1) * limit;

	const where: Prisma.WhInvoiceWhereInput = {};
	if (search) {
		where.OR = [{ notes: { contains: search, mode: "insensitive" } }];
	}

	const [rows, total] = await Promise.all([
		prisma.whInvoice.findMany({
			where,
			orderBy: { invoiceDate: "desc" },
			skip,
			take: limit,
		}),
		prisma.whInvoice.count({ where }),
	]);

	const data = rows.map((row) => ({
		...row,
		whInvoiceTotal: Number(row.whInvoiceTotal),
	}));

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

export async function createWhInvoice(
	input: CreateWhInvoiceInput,
	createdById?: string,
) {
	const uniqueBatchIds = Array.from(new Set(input.coveredBatchIds));

	const batches = await prisma.batch.findMany({
		where: { id: { in: uniqueBatchIds } },
		include: {
			items: {
				select: { pcs: true, feeNyelem: true },
			},
		},
	});

	if (batches.length === 0) {
		throw AppError.notFound("Batch yang dipilih tidak ditemukan");
	}

	const batchPcsList = batches.map((batch) => {
		const totalPcs = batch.items.reduce(
			(sum, item) => sum + (item.pcs || 1),
			0,
		);
		return {
			batchId: batch.id,
			batchCode: `${batch.countryCode}-${String(batch.batchNumber).padStart(3, "0")}`,
			totalPcs,
		};
	});

	const grandTotalPcs = batchPcsList.reduce((sum, b) => sum + b.totalPcs, 0);

	// Bagi proporsional sesuai pcs; jika grandTotalPcs === 0, bagi rata per batch
	let allocatedSoFar = 0;
	const allocations = batchPcsList.map((b, idx) => {
		const isLast = idx === batchPcsList.length - 1;
		let allocatedAmount: number;
		if (isLast) {
			allocatedAmount = Math.round(input.whInvoiceTotal - allocatedSoFar);
		} else if (grandTotalPcs > 0) {
			allocatedAmount = Math.round(
				(input.whInvoiceTotal * b.totalPcs) / grandTotalPcs,
			);
			allocatedSoFar += allocatedAmount;
		} else {
			allocatedAmount = Math.round(input.whInvoiceTotal / batchPcsList.length);
			allocatedSoFar += allocatedAmount;
		}

		return {
			batchId: b.batchId,
			batchCode: b.batchCode,
			totalPcs: b.totalPcs,
			allocatedAmount,
		};
	});

	return prisma.$transaction(async (tx) => {
		const created = await tx.whInvoice.create({
			data: {
				whInvoiceTotal: input.whInvoiceTotal,
				invoiceDate: input.invoiceDate,
				coveredBatchIds: allocations.map((a) => a.batchId),
				allocationDetail: allocations as unknown as Prisma.InputJsonValue,
				notes: input.notes ?? null,
				createdById: createdById ?? null,
			},
		});

		const batchById = new Map(batches.map((b) => [b.id, b]));

		for (const alloc of allocations) {
			const batch = batchById.get(alloc.batchId);
			const data: {
				tagihanPc: number;
				hargaTagihanWh?: number | null;
				selisihTax?: number | null;
				labaKotor?: number | null;
				labaBersih?: number | null;
			} = { tagihanPc: alloc.allocatedAmount };

			// PRD v1.6 §6.3: alokasi Tagihan PC ikut me-recalculate kolom turunan
			// (hargaTagihanWh, selisihTax, labaKotor, labaBersih) bila batch sudah punya data tax/laba.
			if (batch) {
				const selisihHarga = toNumberOrNull(batch.selisihHarga);
				const hasExistingTaxOrLaba =
					selisihHarga !== null ||
					batch.labaBersih !== null ||
					batch.labaKotor !== null ||
					batch.selisihTax !== null ||
					batch.tagihanFreebies !== null ||
					batch.hargaCoShopee !== null ||
					batch.hargaTagihanWh !== null;

				if (hasExistingTaxOrLaba) {
					const hargaTagihanWh =
						toNumberOrNull(batch.hargaTagihanWh) ?? alloc.allocatedAmount;
					const laba = computeTaxAndLaba({
						selisihHarga,
						deductions: computeLabaDeductions({
							countryCode: batch.countryCode,
							feeNyelem: Number(batch.feeNyelem),
							feeRekap: Number(batch.feeRekap),
							items: batch.items.map((item) => ({
								pcs: item.pcs,
								feeNyelem: toNumberOrNull(item.feeNyelem),
							})),
						}),
						tagihanPc: alloc.allocatedAmount,
						tagihanFreebies: toNumberOrNull(batch.tagihanFreebies),
						hargaCoShopee: toNumberOrNull(batch.hargaCoShopee),
						hargaTagihanWh,
					});
					data.hargaTagihanWh = hargaTagihanWh;
					data.selisihTax = laba.selisihTax;
					if (laba.labaKotor !== null) data.labaKotor = laba.labaKotor;
					if (laba.labaBersih !== null) data.labaBersih = laba.labaBersih;
				}
			}

			await tx.batch.update({
				where: { id: alloc.batchId },
				data,
			});
		}

		return {
			...created,
			whInvoiceTotal: Number(created.whInvoiceTotal),
			allocations,
		};
	});
}
