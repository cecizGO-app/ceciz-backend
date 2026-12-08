import type { Prisma } from "@/generated/prisma/client";
import {
	BuyerApprovalStatus,
	LineGroup,
	NotificationChannel,
	NotificationType,
	Role,
} from "@/generated/prisma/enums";
import { logAudit } from "@/lib/auditLog";
import { AppError } from "@/lib/errors";
import { buildMeta, getPaginationArgs } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import type {
	BulkVerifyBuyerApprovalsInput,
	GetBuyerApprovalsQueryInput,
	VerifyBuyerApprovalInput,
} from "./buyer-approvals.schema.js";

const buyerApprovalSelect = {
	id: true,
	name: true,
	email: true,
	dnLine: true,
	idLine: true,
	lineGroup: true,
	approvalStatus: true,
	approvalRejectReason: true,
	approvalSubmittedAt: true,
	approvedAt: true,
	approvedBy: true,
	isActive: true,
	isOnboarded: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.UserSelect;

export async function getBuyerApprovalStats() {
	const [
		pendingCount,
		approvedCount,
		rejectedCount,
		activeGroupMembersCount,
		unsubmittedCount,
	] = await Promise.all([
		prisma.user.count({
			where: {
				role: Role.BUYER,
				approvalStatus: BuyerApprovalStatus.PENDING,
			},
		}),
		prisma.user.count({
			where: {
				role: Role.BUYER,
				approvalStatus: BuyerApprovalStatus.APPROVED,
			},
		}),
		prisma.user.count({
			where: {
				role: Role.BUYER,
				approvalStatus: BuyerApprovalStatus.REJECTED,
			},
		}),
		prisma.user.count({
			where: {
				role: Role.BUYER,
				approvalStatus: BuyerApprovalStatus.APPROVED,
				isActive: true,
				lineGroup: { in: [LineGroup.GO_1, LineGroup.GO_2] },
			},
		}),
		prisma.user.count({
			where: {
				role: Role.BUYER,
				approvalStatus: BuyerApprovalStatus.UNSUBMITTED,
			},
		}),
	]);

	const totalAll =
		pendingCount + approvedCount + rejectedCount + (unsubmittedCount ?? 0);

	return {
		menungguPersetujuan: {
			count: pendingCount,
		},
		akunDisetujui: {
			count: approvedCount,
		},
		pengajuanDitolak: {
			count: rejectedCount,
		},
		totalMemberAktif: {
			count: activeGroupMembersCount,
		},
		tabCounts: {
			unsubmitted: unsubmittedCount ?? 0,
			pending: pendingCount,
			approved: approvedCount,
			rejected: rejectedCount,
			all: totalAll,
		},
	};
}

export async function getBuyerApprovals(query: GetBuyerApprovalsQueryInput) {
	const andConditions: Prisma.UserWhereInput[] = [{ role: Role.BUYER }];

	if (query.status) {
		andConditions.push({ approvalStatus: query.status });
		if (query.status === BuyerApprovalStatus.PENDING) {
			andConditions.push({ isOnboarded: true });
		}
	}

	if (query.lineGroup) {
		andConditions.push({ lineGroup: query.lineGroup });
	}

	if (query.search) {
		andConditions.push({
			OR: [
				{ name: { contains: query.search, mode: "insensitive" } },
				{ dnLine: { contains: query.search, mode: "insensitive" } },
				{ idLine: { contains: query.search, mode: "insensitive" } },
				{ email: { contains: query.search, mode: "insensitive" } },
			],
		});
	}

	const where: Prisma.UserWhereInput = { AND: andConditions };
	const { skip, take } = getPaginationArgs({
		page: query.page,
		limit: query.limit,
	});

	const isPendingTab = query.status === BuyerApprovalStatus.PENDING;

	const [total, buyers] = await Promise.all([
		prisma.user.count({ where }),
		prisma.user.findMany({
			where,
			select: buyerApprovalSelect,
			orderBy: isPendingTab
				? [{ approvalSubmittedAt: "asc" }, { createdAt: "asc" }]
				: [{ approvalSubmittedAt: "desc" }, { createdAt: "desc" }],
			skip,
			take,
		}),
	]);

	const data = buyers.map((buyer) => ({
		...buyer,
		waktuPengajuan: buyer.approvalSubmittedAt ?? buyer.createdAt,
	}));

	return {
		data,
		pagination: buildMeta(total, query.page, query.limit),
	};
}

export async function getBuyerApprovalById(buyerId: string) {
	const buyer = await prisma.user.findFirst({
		where: { id: buyerId, role: Role.BUYER },
		select: buyerApprovalSelect,
	});

	if (!buyer) {
		throw AppError.notFound("Akun buyer tidak ditemukan");
	}

	return {
		...buyer,
		waktuPengajuan: buyer.approvalSubmittedAt ?? buyer.createdAt,
	};
}

async function notifyBuyerApprovalOutcome(buyer: {
	id: string;
	name: string;
	dnLine?: string | null;
	lineGroup?: LineGroup | null;
	approvalStatus: BuyerApprovalStatus;
	approvalRejectReason?: string | null;
}) {
	if (typeof prisma.notification?.create !== "function") return;

	const displayName = buyer.dnLine || buyer.name;
	const groupLabel =
		buyer.lineGroup === LineGroup.GO_1
			? "GO 1"
			: buyer.lineGroup === LineGroup.GO_2
				? "GO 2"
				: "Grup LINE Ceciz";

	if (buyer.approvalStatus === BuyerApprovalStatus.APPROVED) {
		await prisma.notification.create({
			data: {
				buyerId: buyer.id,
				channel: NotificationChannel.IN_APP,
				type: NotificationType.BUYER_ACCOUNT_APPROVED,
				title: "Akun Buyer Disetujui",
				body: `Selamat datang, ${displayName}! Akunmu di ${groupLabel} sudah disetujui admin. Sekarang kamu bisa masuk ke Dashboard.`,
				triggeredByEvent: "buyer.approved",
				referenceId: buyer.id,
			},
		});
	} else if (buyer.approvalStatus === BuyerApprovalStatus.REJECTED) {
		const reasonText = buyer.approvalRejectReason
			? ` Alasan: ${buyer.approvalRejectReason}.`
			: "";
		await prisma.notification.create({
			data: {
				buyerId: buyer.id,
				channel: NotificationChannel.IN_APP,
				type: NotificationType.BUYER_ACCOUNT_REJECTED,
				title: "Pengajuan Akun Ditolak",
				body: `Pengajuan akunmu ditolak.${reasonText} Silakan perbaiki data DN LINE / ID LINE / Group dan kirim ulang.`,
				triggeredByEvent: "buyer.rejected",
				referenceId: buyer.id,
			},
		});
	}
}

export async function verifyBuyerApproval(
	buyerId: string,
	input: VerifyBuyerApprovalInput,
	adminId?: string,
) {
	const existing = await prisma.user.findFirst({
		where: { id: buyerId, role: Role.BUYER },
		select: { id: true },
	});

	if (!existing) {
		throw AppError.notFound("Akun buyer tidak ditemukan");
	}

	const isApproved = input.status === BuyerApprovalStatus.APPROVED;
	const isRejected = input.status === BuyerApprovalStatus.REJECTED;

	const updated = await prisma.user.update({
		where: { id: buyerId },
		data: {
			approvalStatus: input.status,
			approvalRejectReason: isRejected ? (input.rejectReason ?? null) : null,
			approvedAt: isApproved ? new Date() : null,
			approvedBy: isApproved ? (adminId ?? null) : null,
		},
		select: buyerApprovalSelect,
	});

	await notifyBuyerApprovalOutcome(updated);

	if (adminId) {
		await logAudit({
			actorId: adminId,
			action: isApproved ? "APPROVE_BUYER" : "REJECT_BUYER",
			entityType: "BUYER",
			entityId: buyerId,
			metadata: {
				reason: isRejected ? (input.rejectReason ?? null) : null,
				dn_line: updated.dnLine ?? null,
				id_line: updated.idLine ?? null,
				line_group: updated.lineGroup ?? null,
			},
		});
	}

	return {
		...updated,
		waktuPengajuan: updated.approvalSubmittedAt ?? updated.createdAt,
	};
}

export async function bulkVerifyBuyerApprovals(
	input: BulkVerifyBuyerApprovalsInput,
	adminId?: string,
) {
	const isApproved = input.status === BuyerApprovalStatus.APPROVED;
	const isRejected = input.status === BuyerApprovalStatus.REJECTED;

	const result = await prisma.user.updateMany({
		where: {
			id: { in: input.buyerIds },
			role: Role.BUYER,
		},
		data: {
			approvalStatus: input.status,
			approvalRejectReason: isRejected ? (input.rejectReason ?? null) : null,
			approvedAt: isApproved ? new Date() : null,
			approvedBy: isApproved ? (adminId ?? null) : null,
		},
	});

	if (result.count === 0) {
		throw AppError.notFound("Tidak ada akun buyer yang ditemukan");
	}

	if (typeof prisma.user.findMany === "function") {
		const updatedBuyers = await prisma.user.findMany({
			where: { id: { in: input.buyerIds }, role: Role.BUYER },
			select: {
				id: true,
				name: true,
				dnLine: true,
				idLine: true,
				lineGroup: true,
				approvalStatus: true,
				approvalRejectReason: true,
			},
		});

		for (const buyer of updatedBuyers ?? []) {
			await notifyBuyerApprovalOutcome(buyer);
			if (adminId) {
				await logAudit({
					actorId: adminId,
					action: isApproved ? "APPROVE_BUYER" : "REJECT_BUYER",
					entityType: "BUYER",
					entityId: buyer.id,
					metadata: {
						reason: isRejected ? (input.rejectReason ?? null) : null,
						dn_line: buyer.dnLine ?? null,
						id_line: buyer.idLine ?? null,
						line_group: buyer.lineGroup ?? null,
						bulk: true,
					},
				});
			}
		}
	}

	return {
		updatedCount: result.count,
		status: input.status,
	};
}
