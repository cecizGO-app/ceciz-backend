import type { Request, Response } from "express";
import { logAudit } from "@/lib/auditLog";
import { sendCreated, sendSuccess } from "@/lib/response";
import type {
	CreateBatchInput,
	DoneLabaInput,
	GetAdminUsersQueryInput,
	GetBatchQueryInput,
	GetNextBatchNumberQueryInput,
	ReassignSlotInput,
	UpdateBatchInput,
} from "./batches.schema.js";
import * as batchesService from "./batches.service.js";

/**
 * Field kalkulasi internal yang hanya boleh diisi/diubah OWNER (PRD v1.6 RBAC).
 * Bila dikirim oleh STAFF, field ini di-strip sebelum diteruskan ke service.
 */
export const OWNER_ONLY_BATCH_FIELDS = [
	"labaBersih",
	"labaKotor",
	"selisihHarga",
	"selisihTax",
	"tagihanPc",
	"tagihanFreebies",
	"pemasukanTax",
	"hargaCoShopee",
	"hargaTagihanWh",
] as const;

function stripOwnerOnlyFields<T extends Record<string, unknown>>(
	input: T,
	role: string | undefined,
): T {
	if (role !== "STAFF") return input;
	const sanitized = { ...input };
	for (const field of OWNER_ONLY_BATCH_FIELDS) {
		delete sanitized[field];
	}
	return sanitized;
}

export async function handleCreateBatch(req: Request, res: Response) {
	const input = stripOwnerOnlyFields(
		req.body as CreateBatchInput,
		req.user?.role,
	);
	const result = await batchesService.createBatch(input);
	return sendCreated(
		res,
		batchesService.sanitizeBatchForRole(result, req.user?.role),
	);
}

export async function handleUpdateBatch(req: Request, res: Response) {
	const id = req.params.id as string;
	const input = stripOwnerOnlyFields(
		req.body as UpdateBatchInput,
		req.user?.role,
	);
	const result = await batchesService.updateBatch(id, input);
	return sendSuccess(
		res,
		batchesService.sanitizeBatchForRole(result, req.user?.role),
	);
}

export async function handleGetBatchStats(_req: Request, res: Response) {
	const result = await batchesService.getBatchStats();
	return sendSuccess(res, result);
}

export async function handleGetBatchFormOptions(_req: Request, res: Response) {
	const result = await batchesService.getBatchFormOptions();
	return sendSuccess(res, result);
}

export async function handleGetNextBatchNumber(req: Request, res: Response) {
	const query = req.query as unknown as GetNextBatchNumberQueryInput;
	const result = await batchesService.getNextBatchNumber(query.countryCode);
	return sendSuccess(res, result);
}

export async function handleGetAdminUsers(req: Request, res: Response) {
	const query = req.query as unknown as GetAdminUsersQueryInput;
	const result = await batchesService.getAdminUsers(query);
	return sendSuccess(res, result);
}

export async function handleGetBatches(req: Request, res: Response) {
	const query = req.query as unknown as GetBatchQueryInput;
	const { data, pagination } = await batchesService.getBatches(
		query,
		req.user?.role,
	);
	return sendSuccess(res, data, 200, pagination);
}

export async function handleGetBatchById(req: Request, res: Response) {
	const id = req.params.id as string;
	const result = await batchesService.getBatchById(id, req.user?.role);
	return sendSuccess(res, result);
}

export async function handleReassignSlot(req: Request, res: Response) {
	const id = req.params.id as string;
	const input = req.body as ReassignSlotInput;
	const result = await batchesService.reassignBatchSlot(id, input);
	if (req.user) {
		await logAudit({
			action: "OPER_SLOT",
			actorId: req.user.id,
			actorName: req.user.name,
			actorRole: req.user.role,
			entityType: "BATCH_ITEM",
			entityId: input.batchItemId,
			metadata: {
				batchId: id,
				previousBuyerId: result.previousBuyerId,
				newBuyerId: input.newBuyerId,
				reason: input.reason ?? null,
			},
		});
	}
	return sendSuccess(res, result);
}

export async function handleDoneLaba(req: Request, res: Response) {
	const id = req.params.id as string;
	const input = req.body as DoneLabaInput;
	const result = await batchesService.toggleDoneLaba(id, input.doneLaba);
	return sendSuccess(res, result);
}

export async function handleDeleteBatch(req: Request, res: Response) {
	const id = req.params.id as string;
	await batchesService.deleteBatch(id);
	return sendSuccess(res, null);
}
