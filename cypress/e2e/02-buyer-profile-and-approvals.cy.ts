import { getTestContext } from "../support/commands";

describe("02 - Buyer Profile & Admin Buyer Approvals", () => {
	let buyerPendingId: string;

	before(() => {
		const ctx = getTestContext();
		buyerPendingId = ctx.userIds.buyerPending;
	});

	describe("Buyer Profile (/api/v1/buyer/me)", () => {
		it("GET /api/v1/buyer/me returns buyer profile", () => {
			cy.apiRequest({ url: "/api/v1/buyer/me", role: "buyer" }).then((res) => {
				cy.expectSuccess(res, 200);
				const body = res.body as {
					data: { email: string; role: string; approvalStatus: string };
				};
				expect(body.data.email).to.eq("cy_test_buyer1@ceciz.test");
				expect(body.data.role).to.eq("BUYER");
			});
		});

		it("PATCH /api/v1/buyer/me updates allowed fields", () => {
			cy.apiRequest({
				method: "PATCH",
				url: "/api/v1/buyer/me",
				role: "buyer",
				body: {
					name: "CY Test Buyer One Updated",
					contact: "081299998888",
					idLine: "cy_buyer_updated",
					lineGroup: "GO_1",
					address: "Jl. Updated No. 99",
				},
			}).then((res) => {
				cy.expectSuccess(res, 200);
				const body = res.body as { data: { name: string; contact: string } };
				expect(body.data.name).to.eq("CY Test Buyer One Updated");
				expect(body.data.contact).to.eq("081299998888");
			});

			// Restore name
			cy.apiRequest({
				method: "PATCH",
				url: "/api/v1/buyer/me",
				role: "buyer",
				body: { name: "CY Test Buyer One" },
			});
		});

		it("PATCH /api/v1/buyer/me rejects email modification and unknown strict fields", () => {
			cy.apiRequest({
				method: "PATCH",
				url: "/api/v1/buyer/me",
				role: "buyer",
				body: { email: "hacked@ceciz.test" },
			}).then((res) => {
				cy.expectError(res, 400);
			});

			cy.apiRequest({
				method: "PATCH",
				url: "/api/v1/buyer/me",
				role: "buyer",
				body: { role: "OWNER" },
			}).then((res) => {
				cy.expectError(res, 400);
			});
		});

		it("PATCH /api/v1/buyer/me/onboarding marks buyer onboarded", () => {
			cy.apiRequest({
				method: "PATCH",
				url: "/api/v1/buyer/me/onboarding",
				role: "buyerPending",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("Admin Buyer Approvals (/api/v1/admin/buyer-approvals)", () => {
		it("GET /api/v1/admin/buyer-approvals/stats returns stats", () => {
			cy.apiRequest({
				url: "/api/v1/admin/buyer-approvals/stats",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/admin/buyer-approvals supports filters & pagination", () => {
			cy.apiRequest({
				url: "/api/v1/admin/buyer-approvals",
				role: "staff",
				qs: { status: "PENDING", lineGroup: "GO_1", page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
				const body = res.body as { data: unknown[] };
				expect(body.data).to.be.an("array");
			});
		});

		it("PATCH /api/v1/admin/buyer-approvals/:id/verify approves and rejects buyer", () => {
			// Reject first
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/buyer-approvals/${buyerPendingId}/verify`,
				role: "owner",
				body: { status: "REJECTED", rejectReason: "CY_TEST incomplete data" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			// Approve
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/buyer-approvals/${buyerPendingId}/verify`,
				role: "owner",
				body: { status: "APPROVED" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/admin/buyer-approvals/bulk-verify validates and processes bulk verify", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/buyer-approvals/bulk-verify",
				role: "owner",
				body: { buyerIds: [], status: "APPROVED" },
			}).then((res) => {
				cy.expectError(res, 400);
			});

			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/buyer-approvals/bulk-verify",
				role: "owner",
				body: {
					buyerIds: [buyerPendingId],
					status: "REJECTED",
					rejectReason: "CY_TEST bulk reset",
				},
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
