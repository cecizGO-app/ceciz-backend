import webpush from "web-push";
import { prisma } from "@/lib/prisma";

export interface PushPayload {
	title: string;
	body: string;
	url?: string;
	tag?: string;
	data?: Record<string, unknown>;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
	const publicKey = (process.env.VAPID_PUBLIC_KEY ?? "").trim();
	const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
	const subject = (process.env.VAPID_SUBJECT ?? "mailto:admin@ceciz.id").trim();

	if (!publicKey || !privateKey) {
		return false;
	}

	if (!vapidConfigured) {
		webpush.setVapidDetails(subject, publicKey, privateKey);
		vapidConfigured = true;
	}
	return true;
}

export function resetVapidConfigForTest() {
	vapidConfigured = false;
}

/**
 * Sends a Web Push notification to all active PushSubscriptions of a buyer.
 * Best-effort: never throws to callers and automatically cleans up expired (404/410) subscriptions.
 */
export async function sendPushToBuyer(
	buyerId: string,
	payload: PushPayload,
): Promise<void> {
	try {
		if (!ensureVapidConfigured()) return;
		if (typeof prisma.pushSubscription?.findMany !== "function") return;

		const subscriptions = await prisma.pushSubscription.findMany({
			where: { buyerId },
			select: { id: true, endpoint: true, p256dh: true, auth: true },
		});

		if (!subscriptions || subscriptions.length === 0) return;

		const body = JSON.stringify(payload);

		await Promise.allSettled(
			subscriptions.map(async (sub) => {
				try {
					await webpush.sendNotification(
						{
							endpoint: sub.endpoint,
							keys: { p256dh: sub.p256dh, auth: sub.auth },
						},
						body,
					);
				} catch (err: unknown) {
					const statusCode =
						typeof err === "object" && err !== null && "statusCode" in err
							? Number((err as { statusCode?: unknown }).statusCode)
							: undefined;
					if (
						(statusCode === 404 || statusCode === 410) &&
						typeof prisma.pushSubscription?.delete === "function"
					) {
						await prisma.pushSubscription
							.delete({ where: { id: sub.id } })
							.catch(() => {});
					}
				}
			}),
		);
	} catch {
		// Best-effort push delivery must never fail the primary business operation
	}
}
