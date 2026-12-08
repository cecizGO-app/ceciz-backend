import { BuyerApprovalStatus } from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import type {
	SubmitAccountRequestInput,
	UpdateProfileInput,
} from "./profile.schema.js";

const profileSelect = {
	id: true,
	name: true,
	email: true,
	image: true,
	contact: true,
	dnLine: true,
	idLine: true,
	lineGroup: true,
	address: true,
	isOnboarded: true,
	approvalStatus: true,
	approvalRejectReason: true,
	approvalSubmittedAt: true,
	approvedAt: true,
	role: true,
	createdAt: true,
} as const;

export async function getProfile(buyerId: string) {
	const user = await prisma.user.findUnique({
		where: { id: buyerId },
		select: profileSelect,
	});
	if (!user) throw AppError.notFound("Profil pengguna tidak ditemukan");
	return user;
}

export async function updateProfile(buyerId: string, data: UpdateProfileInput) {
	const existing = await prisma.user.findUnique({
		where: { id: buyerId },
		select: {
			approvalStatus: true,
			approvalSubmittedAt: true,
			dnLine: true,
			idLine: true,
			lineGroup: true,
		},
	});
	if (!existing) throw AppError.notFound("Profil pengguna tidak ditemukan");

	const dnLineChanged =
		data.dnLine !== undefined &&
		(data.dnLine ?? null) !== (existing.dnLine ?? null);
	const idLineChanged =
		data.idLine !== undefined &&
		(data.idLine ?? null) !== (existing.idLine ?? null);
	const lineGroupChanged =
		data.lineGroup !== undefined &&
		(data.lineGroup ?? null) !== (existing.lineGroup ?? null);
	const hasVerificationUpdate =
		dnLineChanged || idLineChanged || lineGroupChanged;
	const shouldResubmit =
		(existing.approvalStatus === BuyerApprovalStatus.UNSUBMITTED ||
			existing.approvalStatus === BuyerApprovalStatus.REJECTED ||
			existing.approvalStatus === BuyerApprovalStatus.APPROVED) &&
		hasVerificationUpdate;

	return prisma.user.update({
		where: { id: buyerId },
		data: {
			...(data.name !== undefined && { name: data.name }),
			...(data.contact !== undefined && { contact: data.contact }),
			...(data.dnLine !== undefined && { dnLine: data.dnLine }),
			...(data.idLine !== undefined && { idLine: data.idLine }),
			...(data.lineGroup !== undefined && { lineGroup: data.lineGroup }),
			...(data.address !== undefined && { address: data.address }),
			...(shouldResubmit && {
				approvalStatus: BuyerApprovalStatus.PENDING,
				approvalRejectReason: null,
				approvalSubmittedAt: new Date(),
				approvedAt: null,
				approvedBy: null,
			}),
			...(!shouldResubmit &&
				(hasVerificationUpdate ||
					(!existing.approvalSubmittedAt &&
						(data.dnLine !== undefined ||
							data.idLine !== undefined ||
							data.lineGroup !== undefined))) && {
					approvalSubmittedAt: new Date(),
				}),
		},
		select: profileSelect,
	});
}

export async function submitAccountRequest(
	buyerId: string,
	data: SubmitAccountRequestInput,
) {
	const existing = await prisma.user.findUnique({
		where: { id: buyerId },
		select: { id: true, approvalStatus: true },
	});
	if (!existing) throw AppError.notFound("Profil pengguna tidak ditemukan");

	if (existing.approvalStatus === BuyerApprovalStatus.APPROVED) {
		throw AppError.badRequest(
			"Akun kamu sudah disetujui admin. Gunakan menu Profil untuk mengubah data.",
		);
	}

	const now = new Date();
	const updated = await prisma.user.update({
		where: { id: buyerId },
		data: {
			dnLine: data.dnLine,
			idLine: data.idLine,
			lineGroup: data.lineGroup,
			approvalStatus: BuyerApprovalStatus.PENDING,
			approvalSubmittedAt: now,
			approvalRejectReason: null,
		},
		select: profileSelect,
	});

	return formatAccountRequestStatus(updated);
}

export async function getAccountRequestStatus(buyerId: string) {
	const user = await prisma.user.findUnique({
		where: { id: buyerId },
		select: profileSelect,
	});
	if (!user) throw AppError.notFound("Profil pengguna tidak ditemukan");
	return formatAccountRequestStatus(user);
}

function formatAccountRequestStatus(user: {
	id: string;
	name: string;
	email: string;
	dnLine: string | null;
	idLine: string | null;
	lineGroup: string | null;
	approvalStatus: BuyerApprovalStatus;
	approvalSubmittedAt: Date | null;
	approvedAt: Date | null;
	approvalRejectReason: string | null;
}) {
	return {
		id: user.id,
		name: user.name,
		email: user.email,
		dn_line: user.dnLine,
		id_line: user.idLine,
		line_group: user.lineGroup,
		approval_status: user.approvalStatus,
		requested_at: user.approvalSubmittedAt,
		approved_at: user.approvedAt,
		reject_reason: user.approvalRejectReason,
		// camelCase aliases for client convenience
		dnLine: user.dnLine,
		idLine: user.idLine,
		lineGroup: user.lineGroup,
		approvalStatus: user.approvalStatus,
		requestedAt: user.approvalSubmittedAt,
		approvedAt: user.approvedAt,
		rejectReason: user.approvalRejectReason,
	};
}

export async function setOnboarded(buyerId: string) {
	const existing = await prisma.user.findUnique({
		where: { id: buyerId },
		select: { id: true },
	});
	if (!existing) throw AppError.notFound("Profil pengguna tidak ditemukan");

	return prisma.user.update({
		where: { id: buyerId },
		data: { isOnboarded: true },
		select: { id: true, isOnboarded: true },
	});
}
