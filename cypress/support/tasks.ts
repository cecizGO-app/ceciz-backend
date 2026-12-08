import "dotenv/config";
import crypto from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { makeSignature } from "better-auth/crypto";
import { PrismaClient } from "../../src/generated/prisma/client";

let prismaClient: PrismaClient | null = null;

function getPrisma(): PrismaClient {
	if (!prismaClient) {
		const databaseUrl = process.env.DATABASE_URL;
		if (!databaseUrl) {
			throw new Error("DATABASE_URL is not set in environment");
		}
		const adapter = new PrismaPg({ connectionString: databaseUrl });
		prismaClient = new PrismaClient({ adapter });
	}
	return prismaClient;
}

export const TEST_USER_IDS = {
	owner: "cy_test_owner_001",
	staff: "cy_test_staff_001",
	buyer: "cy_test_buyer_approved_001",
	buyer2: "cy_test_buyer_approved_002",
	buyerPending: "cy_test_buyer_pending_001",
	buyerInactive: "cy_test_buyer_inactive_001",
} as const;

export type TestRoleKey = keyof typeof TEST_USER_IDS;

async function createSignedSessionCookie(userId: string): Promise<string> {
	const prisma = getPrisma();
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret) {
		throw new Error("BETTER_AUTH_SECRET is not set in environment");
	}

	const token = crypto.randomBytes(24).toString("hex");
	const sessionId = `cy_sess_${crypto.randomBytes(12).toString("hex")}`;
	const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24); // 24 hours

	await prisma.session.create({
		data: {
			id: sessionId,
			userId,
			token,
			expiresAt,
			ipAddress: "127.0.0.1",
			userAgent: "Cypress-Backend-Test",
		},
	});

	const signature = await makeSignature(token, secret);
	return encodeURIComponent(`${token}.${signature}`);
}

export const cypressTasks: Cypress.Tasks = {
	async "db:seedTestUsers"() {
		const prisma = getPrisma();

		// Clean previous test sessions for deterministic state
		await prisma.session.deleteMany({
			where: {
				userId: { in: Object.values(TEST_USER_IDS) },
			},
		});

		const usersData = [
			{
				id: TEST_USER_IDS.owner,
				name: "CY Test Owner",
				email: "cy_test_owner@ceciz.test",
				emailVerified: true,
				role: "OWNER" as const,
				approvalStatus: "APPROVED" as const,
				isOnboarded: true,
				isActive: true,
			},
			{
				id: TEST_USER_IDS.staff,
				name: "CY Test Staff",
				email: "cy_test_staff@ceciz.test",
				emailVerified: true,
				role: "STAFF" as const,
				staffTitle: "Admin Nyelem QA",
				approvalStatus: "APPROVED" as const,
				isOnboarded: true,
				isActive: true,
			},
			{
				id: TEST_USER_IDS.buyer,
				name: "CY Test Buyer One",
				email: "cy_test_buyer1@ceciz.test",
				emailVerified: true,
				role: "BUYER" as const,
				contact: "081234567890",
				address: "Jl. Cypress Test No. 1, Jakarta",
				idLine: "cy_buyer_one",
				lineGroup: "GO_1" as const,
				approvalStatus: "APPROVED" as const,
				isOnboarded: true,
				isActive: true,
			},
			{
				id: TEST_USER_IDS.buyer2,
				name: "CY Test Buyer Two",
				email: "cy_test_buyer2@ceciz.test",
				emailVerified: true,
				role: "BUYER" as const,
				contact: "081234567891",
				address: "Jl. Cypress Test No. 2, Bandung",
				idLine: "cy_buyer_two",
				lineGroup: "GO_2" as const,
				approvalStatus: "APPROVED" as const,
				isOnboarded: true,
				isActive: true,
			},
			{
				id: TEST_USER_IDS.buyerPending,
				name: "CY Test Buyer Pending",
				email: "cy_test_buyer_pending@ceciz.test",
				emailVerified: true,
				role: "BUYER" as const,
				contact: "081234567892",
				address: "Jl. Cypress Pending No. 3",
				idLine: "cy_buyer_pending",
				lineGroup: "GO_1" as const,
				approvalStatus: "PENDING" as const,
				isOnboarded: false,
				isActive: true,
			},
			{
				id: TEST_USER_IDS.buyerInactive,
				name: "CY Test Buyer Inactive",
				email: "cy_test_buyer_inactive@ceciz.test",
				emailVerified: true,
				role: "BUYER" as const,
				approvalStatus: "APPROVED" as const,
				isOnboarded: true,
				isActive: false,
			},
		];

		for (const u of usersData) {
			await prisma.user.upsert({
				where: { id: u.id },
				update: u,
				create: u,
			});
		}

		const cookies: Record<TestRoleKey, string> = {
			owner: await createSignedSessionCookie(TEST_USER_IDS.owner),
			staff: await createSignedSessionCookie(TEST_USER_IDS.staff),
			buyer: await createSignedSessionCookie(TEST_USER_IDS.buyer),
			buyer2: await createSignedSessionCookie(TEST_USER_IDS.buyer2),
			buyerPending: await createSignedSessionCookie(
				TEST_USER_IDS.buyerPending,
			),
			buyerInactive: await createSignedSessionCookie(
				TEST_USER_IDS.buyerInactive,
			),
		};

		return {
			userIds: TEST_USER_IDS,
			cookies,
		};
	},

	async "db:createSession"(userId: string) {
		return createSignedSessionCookie(userId);
	},

	async "db:createNotification"(payload: {
		userId: string;
		title: string;
		body: string;
	}) {
		const prisma = getPrisma();
		const notif = await prisma.notification.create({
			data: {
				buyerId: payload.userId,
				channel: "IN_APP",
				type: "INVOICE_NEW",
				title: payload.title,
				body: payload.body,
				triggeredByEvent: "CYPRESS_TEST",
			},
		});
		return notif;
	},

	async "db:setInvoiceOverdue"(invoiceId: string) {
		const prisma = getPrisma();
		const past = new Date(Date.now() - 1000 * 60 * 60 * 48);
		return prisma.invoice.update({
			where: { id: invoiceId },
			data: {
				invoiceStatus: "OVERDUE",
				deadlinePayment: past,
				penaltyAmount: 4000,
			},
		});
	},

	async "db:setTaxInvoiceOverdue"(taxInvoiceId: string) {
		const prisma = getPrisma();
		const past = new Date(Date.now() - 1000 * 60 * 60 * 48);
		return prisma.taxInvoice.update({
			where: { id: taxInvoiceId },
			data: {
				status: "OVERDUE",
				deadlinePayment: past,
				penaltyAmount: 4000,
			},
		});
	},

	async "db:createTestTaxPayment"(payload: {
		taxInvoiceId: string;
		buyerId: string;
		amount: number;
	}) {
		const prisma = getPrisma();
		return prisma.taxPayment.create({
			data: {
				taxInvoiceId: payload.taxInvoiceId,
				buyerId: payload.buyerId,
				amount: payload.amount,
				paymentMethod: "BCA",
				paymentDate: new Date(),
				taxPaymentProofUrl: "https://r2.test/cy-test-tax-proof.png",
				taxVerificationStatus: "PENDING",
			},
		});
	},

	async "db:restoreSettings"(snapshot: Record<string, unknown>) {
		const prisma = getPrisma();
		const allowedKeys = [
			"defaultFeeNyelem",
			"dailyRate",
			"penaltyPerDay",
			"deadlineBatchHours",
			"deadlineTaxHours",
			"taxRatePcChThJp",
			"taxRatePcKr",
			"taxRateNonPcPerGram",
			"feeRekapTiers",
			"maxStorageDays",
			"csContact",
			"googleFormUrl",
			"shopeeCheckoutUrl",
			"checkoutStartDate",
			"checkoutEndDate",
			"googleFormOpen",
			"shopeeOpen",
		];
		const data: Record<string, unknown> = {};
		for (const k of allowedKeys) {
			if (k in snapshot) {
				data[k] = snapshot[k];
			}
		}
		await prisma.setting.upsert({
			where: { id: "singleton" },
			update: data,
			create: { id: "singleton", ...data } as never,
		});
		return true;
	},

	async "db:getRolePermissions"(roleKey: string) {
		const prisma = getPrisma();
		return prisma.rolePermission.findUnique({ where: { roleKey } });
	},

	async "db:restoreRolePermissions"(payload: {
		roleKey: string;
		label: string;
		permissions: unknown;
	}) {
		const prisma = getPrisma();
		await prisma.rolePermission.upsert({
			where: { roleKey: payload.roleKey },
			update: {
				label: payload.label,
				permissions: payload.permissions as never,
			},
			create: {
				roleKey: payload.roleKey,
				label: payload.label,
				permissions: payload.permissions as never,
			},
		});
		return true;
	},

	async "db:cleanupTestData"() {
		const prisma = getPrisma();
		const testIds = Object.values(TEST_USER_IDS);

		// Clean up test batches (title starts with CY_TEST_)
		const testBatches = await prisma.batch.findMany({
			where: { title: { startsWith: "CY_TEST_" } },
			select: { id: true },
		});
		const batchIds = testBatches.map((b) => b.id);

		if (batchIds.length > 0) {
			await prisma.payment.deleteMany({
				where: { invoice: { batchId: { in: batchIds } } },
			});
			await prisma.invoice.deleteMany({
				where: { batchId: { in: batchIds } },
			});
			await prisma.order.deleteMany({
				where: { batchId: { in: batchIds } },
			});
			await prisma.tracking.deleteMany({
				where: { batchId: { in: batchIds } },
			});
			await prisma.batchItem.deleteMany({
				where: { batchId: { in: batchIds } },
			});
			await prisma.batch.deleteMany({
				where: { id: { in: batchIds } },
			});
		}

		// Clean up tax invoices / payments for test buyers or CY_TEST_ releaseName
		await prisma.taxPayment.deleteMany({
			where: {
				OR: [
					{ buyerId: { in: testIds } },
					{ taxInvoice: { releaseName: { startsWith: "CY_TEST_" } } },
				],
			},
		});
		await prisma.taxInvoice.deleteMany({
			where: {
				OR: [
					{ buyerId: { in: testIds } },
					{ releaseName: { startsWith: "CY_TEST_" } },
				],
			},
		});

		// Clean up PO albums, WH invoices, cashflow, profit periods, admin fee periods, audit logs, notifications, push subscriptions
		await prisma.poAlbum.deleteMany({
			where: {
				OR: [
					{ itemName: { startsWith: "CY_TEST_" } },
					{ buyerId: { in: testIds } },
				],
			},
		});
		await prisma.whInvoice.deleteMany({
			where: { notes: { startsWith: "CY_TEST_" } },
		});
		await prisma.cashflowEntry.deleteMany({
			where: { description: { startsWith: "CY_TEST_" } },
		});
		await prisma.profitPeriod.deleteMany({
			where: { periodName: { startsWith: "CY_TEST_" } },
		});
		await prisma.adminFeePeriod.deleteMany({
			where: { periodName: { startsWith: "CY_TEST_" } },
		});
		await prisma.notification.deleteMany({
			where: { buyerId: { in: testIds } },
		});
		await prisma.pushSubscription.deleteMany({
			where: { buyerId: { in: testIds } },
		});
		await prisma.auditLog.deleteMany({
			where: { actorId: { in: testIds } },
		});

		// Clean up any dynamically created test staff users
		await prisma.user.deleteMany({
			where: {
				email: { startsWith: "cy_test_staff_dyn_" },
			},
		});

		return true;
	},
};
