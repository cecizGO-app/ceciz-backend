import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("web-push", () => ({
	default: {
		setVapidDetails: vi.fn(),
		sendNotification: vi.fn(),
	},
}));

vi.mock("@/lib/prisma", () => ({
	prisma: {
		pushSubscription: {
			findMany: vi.fn(),
			delete: vi.fn(),
		},
	},
}));

const webpush = (await import("web-push")).default;
const { prisma } = await import("@/lib/prisma");
const { sendPushToBuyer, resetVapidConfigForTest } = await import(
	"./push.service.js"
);

const origPub = process.env.VAPID_PUBLIC_KEY;
const origPriv = process.env.VAPID_PRIVATE_KEY;

beforeEach(() => {
	vi.clearAllMocks();
	resetVapidConfigForTest();
});

afterEach(() => {
	if (origPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
	else process.env.VAPID_PUBLIC_KEY = origPub;
	if (origPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
	else process.env.VAPID_PRIVATE_KEY = origPriv;
});

describe("sendPushToBuyer", () => {
	it("is a no-op when VAPID keys are not configured", async () => {
		delete process.env.VAPID_PUBLIC_KEY;
		delete process.env.VAPID_PRIVATE_KEY;

		await sendPushToBuyer("buyer-1", {
			title: "Test",
			body: "Body",
		});

		expect(prisma.pushSubscription.findMany).not.toHaveBeenCalled();
	});

	it("sends push notifications and deletes expired 410 subscriptions", async () => {
		process.env.VAPID_PUBLIC_KEY = "pub-key";
		process.env.VAPID_PRIVATE_KEY = "priv-key";

		vi.mocked(prisma.pushSubscription.findMany).mockResolvedValue([
			{
				id: "sub-ok",
				endpoint: "https://push.test/ok",
				p256dh: "p256-1",
				auth: "auth-1",
			},
			{
				id: "sub-gone",
				endpoint: "https://push.test/gone",
				p256dh: "p256-2",
				auth: "auth-2",
			},
		] as never);

		vi.mocked(webpush.sendNotification)
			.mockResolvedValueOnce({} as never)
			.mockRejectedValueOnce({ statusCode: 410 });
		vi.mocked(prisma.pushSubscription.delete).mockResolvedValue({} as never);

		await sendPushToBuyer("buyer-1", {
			title: "Pembayaran Disetujui",
			body: "Nominal Rp 100.000",
			url: "/invoices/inv-1",
		});

		expect(webpush.setVapidDetails).toHaveBeenCalledTimes(1);
		expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
		expect(prisma.pushSubscription.delete).toHaveBeenCalledWith({
			where: { id: "sub-gone" },
		});
	});
});
