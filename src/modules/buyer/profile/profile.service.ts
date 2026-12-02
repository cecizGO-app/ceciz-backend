import { VerificationStatus } from "@/generated/prisma/enums";
import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import type { UpdateProfileInput } from "./profile.schema.js";

const profileSelect = {
	id: true,
	name: true,
	email: true,
	image: true,
	contact: true,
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
			idLine: true,
			lineGroup: true,
		},
	});
	if (!existing) throw AppError.notFound("Profil pengguna tidak ditemukan");

	const idLineChanged =
		data.idLine !== undefined &&
		(data.idLine ?? null) !== (existing.idLine ?? null);
	const lineGroupChanged =
		data.lineGroup !== undefined &&
		(data.lineGroup ?? null) !== (existing.lineGroup ?? null);
	const hasVerificationUpdate = idLineChanged || lineGroupChanged;
	const shouldResubmit =
		(existing.approvalStatus === VerificationStatus.REJECTED ||
			existing.approvalStatus === VerificationStatus.APPROVED) &&
		hasVerificationUpdate;

	return prisma.user.update({
		where: { id: buyerId },
		data: {
			...(data.name !== undefined && { name: data.name }),
			...(data.contact !== undefined && { contact: data.contact }),
			...(data.idLine !== undefined && { idLine: data.idLine }),
			...(data.lineGroup !== undefined && { lineGroup: data.lineGroup }),
			...(data.address !== undefined && { address: data.address }),
			...(shouldResubmit && {
				approvalStatus: VerificationStatus.PENDING,
				approvalRejectReason: null,
				approvalSubmittedAt: new Date(),
				approvedAt: null,
				approvedBy: null,
			}),
			...(!shouldResubmit &&
				(hasVerificationUpdate ||
					(!existing.approvalSubmittedAt &&
						(data.idLine !== undefined || data.lineGroup !== undefined))) && {
					approvalSubmittedAt: new Date(),
				}),
		},
		select: profileSelect,
	});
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
