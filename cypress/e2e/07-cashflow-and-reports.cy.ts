import { getTestContext } from "../support/commands";

describe("07 - Cashflow & Financial Reports", () => {
	let buyerId: string;
	let batchId: string;
	let cashflowId: string;
	let profitPeriodId: string;
	let adminFeePeriodId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;

		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "INA",
				batchNumber: 99941,
				batchDate: "2026-12-05",
				title: "CY_TEST_INA_REPORTS_BATCH",
				feeGo: 15000,
				feeRekap: 5000,
				feeNyelem: 3000,
				status: "CLOSED",
				items: [
					{
						buyerId,
						description: "Local Merch",
						hargaAsli: 50000,
						pcs: 1,
					},
				],
			},
		}).then((res) => {
			cy.expectSuccess(res, 201);
			batchId = (res.body as { data: { id: string } }).data.id;
		});
	});

	describe("Cashflow (/api/v1/admin/cashflow)", () => {
		it("POST /api/v1/admin/cashflow creates entry & GET stats/list", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/cashflow",
				role: "owner",
				body: {
					entryDate: "2026-12-05",
					type: "EXPENSE",
					amount: 25000,
					category: "Packing",
					paymentMethod: "BCA",
					description: "CY_TEST_CASHFLOW_PACKING",
					notes: "Bubble wrap",
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				cashflowId = (res.body as { data: { id: string } }).data.id;
				expect(cashflowId).to.be.a("string");
			});

			cy.apiRequest({
				url: "/api/v1/admin/cashflow/stats",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/admin/cashflow",
				role: "owner",
				qs: { search: "CY_TEST_CASHFLOW_PACKING", page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("PATCH & DELETE /api/v1/admin/cashflow/:id", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/cashflow/${cashflowId}`,
				role: "owner",
				body: { amount: 30000, notes: "Updated bubble wrap" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/cashflow/${cashflowId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("Reports (/api/v1/admin/reports)", () => {
		it("GET, POST & DELETE /api/v1/admin/reports/profit", () => {
			cy.apiRequest({
				url: "/api/v1/admin/reports/profit",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/reports/profit/periods",
				role: "owner",
				body: {
					periodName: "CY_TEST_PROFIT_PERIOD",
					startDate: "2026-12-01",
					endDate: "2026-12-31",
					batchIds: [batchId],
					packingCost: 5000,
					otherCost: 0,
					adminAPercent: 80,
					adminBPercent: 20,
					goSavingsPercent: 0,
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				profitPeriodId = (res.body as { data: { id: string } }).data.id;
			});
		});

		it("DELETE /api/v1/admin/reports/profit/periods/:id removes profit period", () => {
			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/reports/profit/periods/${profitPeriodId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET, POST, PATCH, DELETE /api/v1/admin/reports/admin-fees", () => {
			cy.apiRequest({
				url: "/api/v1/admin/reports/admin-fees",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/reports/admin-fees",
				role: "owner",
				body: {
					periodName: "CY_TEST_ADMIN_FEE_DEC",
					adminName: "Admin QA",
					batchCount: 1,
					batchIds: [batchId],
					feeNyelem: 3000,
					feeRekap: 5000,
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				adminFeePeriodId = (res.body as { data: { id: string } }).data.id;
			});
		});

		it("PATCH & DELETE /api/v1/admin/reports/admin-fees/:id", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/reports/admin-fees/${adminFeePeriodId}`,
				role: "owner",
				body: { feeNyelem: 4000 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/reports/admin-fees/${adminFeePeriodId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/admin/reports/payment-summary returns payment summary", () => {
			cy.apiRequest({
				url: "/api/v1/admin/reports/payment-summary",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
