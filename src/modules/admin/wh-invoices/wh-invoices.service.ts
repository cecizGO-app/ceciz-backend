import type { Prisma } from "@/generated/prisma/client";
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

	const batchMap = new Map(batches.map((b) => [b.id, b]));

	const batchPcsList = batches.map((batch) => {
		const totalPcs = batch.items.reduce((sum, item) => sum + (item.pcs || 1), 0);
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

		for (const alloc of allocations) {
			const batch = batchMap.get(alloc.batchId);
			if (!batch) continue;

			const tagihanPc = alloc.allocatedAmount;
			const hargaTagihanWh = alloc.allocatedAmount;
			const tagihanFreebies = Number(batch.tagihanFreebies ?? 0);
			const hargaCoShopee = Number(batch.hargaCoShopee ?? 0);
			const selisihTax =
				tagihanPc - (tagihanFreebies + hargaCoShopee + hargaTagihanWh);

			const selisihHarga =
				batch.selisihHarga !== null
					? Number(batch.selisihHarga)
					: Number(batch.hargaTotal ?? 0) - Number(batch.hargaTfSeller ?? 0);

			const labaKotor = selisihHarga + selisihTax;

			const feeRekap = Number(batch.feeRekap ?? 0);
			const feeNyelemTotal =
				batch.countryCode === "JP" || batch.countryCode === "INA"
					? Number(batch.feeNyelem ?? 0)
					: batch.items.reduce(
							(sum, item) =>
								sum + Number(item.feeNyelem ?? batch.feeNyelem ?? 0) * (item.pcs || 1),
							0,
						);

			const labaBersih = labaKotor - feeNyelemTotal - feeRekap;

			await tx.batch.update({
				where: { id: alloc.batchId },
				data: {
					tagihanPc,
					hargaTagihanWh,
					selisihTax,
					labaKotor,
					labaBersih,
				},
			});
		}

		return {
			...created,
			whInvoiceTotal: Number(created.whInvoiceTotal),
			allocations,
		};
	});
}
