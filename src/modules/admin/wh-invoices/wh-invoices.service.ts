import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type {
	CreateWhInvoiceInput,
	GetWhInvoicesQuery,
	PreviewWhInvoiceQuery,
} from "./wh-invoices.schema.js";

function computeProportionalDistribution(
	whInvoiceTotal: number,
	batches: Array<{
		id: string;
		countryCode: string;
		batchNumber: number;
		title: string;
		tagihanPc: unknown;
		items: Array<{ pcs: number }>;
	}>,
) {
	const batchPcsList = batches.map((b) => ({
		batch: b,
		pcs: b.items.reduce((sum, item) => sum + (item.pcs || 1), 0),
	}));

	const totalPcs = batchPcsList.reduce((sum, b) => sum + b.pcs, 0);
	if (totalPcs <= 0) {
		throw AppError.badRequest(
			"Total pcs pada batch yang dipilih harus lebih dari 0",
		);
	}

	const allocationRatio: Record<string, number> = {};
	const allocatedAmount: Record<string, number> = {};
	let allocatedSoFar = 0;

	batchPcsList.forEach((entry, idx) => {
		const ratio = Number((entry.pcs / totalPcs).toFixed(6));
		allocationRatio[entry.batch.id] = ratio;

		const isLast = idx === batchPcsList.length - 1;
		const amount = isLast
			? Math.round((whInvoiceTotal - allocatedSoFar) * 100) / 100
			: Math.round(whInvoiceTotal * ratio);

		allocatedAmount[entry.batch.id] = amount;
		allocatedSoFar += amount;
	});

	const breakdown = batchPcsList.map((entry) => ({
		batchId: entry.batch.id,
		countryCode: entry.batch.countryCode,
		batchNumber: entry.batch.batchNumber,
		title: entry.batch.title,
		totalPcs: entry.pcs,
		allocationRatio: allocationRatio[entry.batch.id],
		allocatedAmount: allocatedAmount[entry.batch.id],
		existingTagihanPc: Number(entry.batch.tagihanPc ?? 0),
	}));

	return { totalPcs, allocationRatio, allocatedAmount, breakdown };
}

export async function previewWhInvoiceDistribution(
	query: PreviewWhInvoiceQuery,
) {
	const uniqueBatchIds = Array.from(new Set(query.coveredBatchIds));
	if (uniqueBatchIds.length === 0) {
		throw AppError.badRequest("Pilih minimal 1 batch");
	}

	const batches = await prisma.batch.findMany({
		where: { id: { in: uniqueBatchIds } },
		select: {
			id: true,
			countryCode: true,
			batchNumber: true,
			title: true,
			tagihanPc: true,
			items: { select: { pcs: true } },
		},
	});

	if (batches.length !== uniqueBatchIds.length) {
		throw AppError.notFound("Sebagian batch yang dipilih tidak ditemukan");
	}

	const result = computeProportionalDistribution(query.whInvoiceTotal, batches);
	return {
		whInvoiceTotal: query.whInvoiceTotal,
		totalPcs: result.totalPcs,
		allocationRatio: result.allocationRatio,
		allocatedAmount: result.allocatedAmount,
		breakdown: result.breakdown,
	};
}

export async function createWhInvoice(input: CreateWhInvoiceInput) {
	const uniqueBatchIds = Array.from(new Set(input.coveredBatchIds));

	return prisma.$transaction(async (tx) => {
		const batches = await tx.batch.findMany({
			where: { id: { in: uniqueBatchIds } },
			select: {
				id: true,
				countryCode: true,
				batchNumber: true,
				title: true,
				tagihanPc: true,
				items: { select: { pcs: true } },
			},
		});

		if (batches.length !== uniqueBatchIds.length) {
			throw AppError.notFound("Sebagian batch yang dipilih tidak ditemukan");
		}

		const { totalPcs, allocationRatio, allocatedAmount, breakdown } =
			computeProportionalDistribution(input.whInvoiceTotal, batches);

		const whInvoice = await tx.whInvoice.create({
			data: {
				whInvoiceTotal: input.whInvoiceTotal,
				coveredBatchIds: uniqueBatchIds,
				allocationRatio,
				allocatedAmount,
				invoiceDate: input.invoiceDate,
				notes: input.notes ?? null,
			},
		});

		// Auto-call: distribusikan alokasi proporsional ke kolom tagihanPc tiap batch terkait (PRD v1.4 §5.2)
		for (const b of batches) {
			const added = allocatedAmount[b.id] ?? 0;
			const nextTagihanPc = Number(b.tagihanPc ?? 0) + added;
			await tx.batch.update({
				where: { id: b.id },
				data: { tagihanPc: nextTagihanPc },
			});
		}

		return {
			id: whInvoice.id,
			whInvoiceTotal: Number(whInvoice.whInvoiceTotal),
			coveredBatchIds: whInvoice.coveredBatchIds,
			allocationRatio: whInvoice.allocationRatio,
			allocatedAmount: whInvoice.allocatedAmount,
			invoiceDate: whInvoice.invoiceDate,
			notes: whInvoice.notes,
			totalPcs,
			breakdown,
			createdAt: whInvoice.createdAt,
			updatedAt: whInvoice.updatedAt,
		};
	});
}

export async function getWhInvoices(query: GetWhInvoicesQuery) {
	const { skip, take } = getPaginationArgs(query);
	const where = query.search
		? { notes: { contains: query.search, mode: "insensitive" as const } }
		: {};

	const [rows, total] = await Promise.all([
		prisma.whInvoice.findMany({
			where,
			orderBy: { invoiceDate: "desc" },
			skip,
			take,
		}),
		prisma.whInvoice.count({ where }),
	]);

	return {
		items: rows.map((row) => ({
			id: row.id,
			whInvoiceTotal: Number(row.whInvoiceTotal),
			coveredBatchIds: row.coveredBatchIds,
			allocationRatio: row.allocationRatio,
			allocatedAmount: row.allocatedAmount,
			invoiceDate: row.invoiceDate,
			notes: row.notes,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt,
		})),
		meta: buildMeta(total, query.page, query.limit),
	};
}
