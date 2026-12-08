import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
	prisma: {
		pushSubscription: {
			upsert: vi.fn(),
			findFirst: vi.fn(),
			delete: vi.fn(),
		},
	},
}));

const { getVapidPublicKey } = await import("./push.service.js");

const originalVapidPublicKey = process.env.VAPID_PUBLIC_KEY;

afterEach(() => {
	if (originalVapidPublicKey === undefined) {
		delete process.env.VAPID_PUBLIC_KEY;
	} else {
		process.env.VAPID_PUBLIC_KEY = originalVapidPublicKey;
	}
});

describe("getVapidPublicKey", () => {
	it("returns trimmed VAPID_PUBLIC_KEY when configured", () => {
		process.env.VAPID_PUBLIC_KEY = "  test-vapid-public-key \n";
		expect(getVapidPublicKey()).toEqual({
			vapid_public_key: "test-vapid-public-key",
		});
	});

	it("returns empty string when VAPID_PUBLIC_KEY is unset", () => {
		delete process.env.VAPID_PUBLIC_KEY;
		expect(getVapidPublicKey()).toEqual({ vapid_public_key: "" });
	});
});
