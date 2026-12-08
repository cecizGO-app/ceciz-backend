import { getTestContext } from "../support/commands";

describe("06 - Tax Invoices, Tax Payments & WH Invoices", () => {
	let buyerId: string;
	let batchId: string;
	let batchItemId: string;
	let taxInvoiceId: string;
	let taxPaymentId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;

		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "CH",
				batchNumber: 99931,
				batchDate: "2026-12-04",
				title: "CY_TEST_CH_TAX_BATCH",
				rateHarian: 2200,
				rateSeller: 2150,
				status: "CLOSED",
				items: [
					{
						buyerId,
						description: "Weibo Merch PC",
						hargaAsli: 100,
						pcs: 2,
					},
				],
			},
		}).then((res) => {
			cy.expectSuccess(res, 201);
			const data = (res.body as { data: { id: string; items?: { id: string }[] } })
				.data;
			batchId = data.id;
			if (data.items?.length) {
				batchItemId = data.items[0]!.id;
			}

			// Move tracking to ARRIVED_WH_INA so it appears in tax preview
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/tracking/${batchId}`,
				role: "owner",
				body: { trackingStatus: "ARRIVED_WH_INA" },
			}).then((trackRes) => {
				cy.expectSuccess(trackRes, 200);
			});
		});
	});

	describe("WH Invoices (/api/v1/admin/wh-invoices)", () => {
		it("POST /api/v1/admin/wh-invoices creates WH invoice & GET lists it", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/wh-invoices",
				role: "owner",
				body: {
					whInvoiceTotal: 150000,
					invoiceDate: "2026-12-05",
					coveredBatchIds: [batchId],
					notes: "CY_TEST WH Invoice",
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
			});

			cy.apiRequest({
				url: "/api/v1/admin/wh-invoices",
				role: "owner",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("Admin & Buyer Tax Flow", () => {
		it("GET /api/v1/admin/taxes/stats & preview", () => {
			cy.apiRequest({ url: "/api/v1/admin/taxes/stats", role: "owner" }).then(
				(res) => {
					cy.expectSuccess(res, 200);
				},
			);

			cy.apiRequest({
				url: "/api/v1/admin/taxes/preview",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/admin/taxes/releases releases tax invoice", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/taxes/releases",
				role: "owner",
				body: {
					releaseName: "CY_TEST_TAX_RELEASE_DEC",
					releasePeriod: "2026-12-CY",
					notes: "CY_TEST tax release",
					items: [
						{
							itemId: batchItemId,
							buyerId,
							batchId,
							item: "Weibo Merch PC",
							pcs: 2,
							category: "PC",
							rateAcuan: 7000,
							subtotal: 14000,
						},
					],
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
			});
		});

		it("GET /api/v1/admin/taxes/invoices, /taxes, and /:id", () => {
			cy.apiRequest({
				url: "/api/v1/admin/taxes/invoices",
				role: "owner",
				qs: { search: "CY_TEST_TAX_RELEASE_DEC", page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
				const rows = (res.body as { data: { id: string }[] }).data;
				expect(rows.length).to.be.greaterThan(0);
				taxInvoiceId = rows[0]!.id;
			});

			cy.apiRequest({
				url: "/api/v1/admin/taxes",
				role: "owner",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/admin/taxes/invoices/:id & PATCH update & waive-penalty", () => {
			cy.apiRequest({
				url: `/api/v1/admin/taxes/invoices/${taxInvoiceId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/taxes/invoices/${taxInvoiceId}`,
				role: "owner",
				body: { taxInvoiceTotal: 15000 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.task("db:setTaxInvoiceOverdue", taxInvoiceId).then(() => {
				cy.apiRequest({
					method: "PATCH",
					url: `/api/v1/admin/taxes/invoices/${taxInvoiceId}/waive-penalty`,
					role: "owner",
					body: { reason: "CY_TEST tax penalty waiver" },
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});
			});
		});

		it("GET /api/v1/buyer/taxes, /:id, and /:id/payments", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/taxes",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/taxes/${taxInvoiceId}`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/taxes/${taxInvoiceId}/payments`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("Admin Tax Payments list, detail, verify & bulk-verify", () => {
			cy.task("db:createTestTaxPayment", {
				taxInvoiceId,
				buyerId,
				amount: 15000,
			}).then((tp) => {
				taxPaymentId = (tp as { id: string }).id;

				cy.apiRequest({
					url: "/api/v1/admin/taxes/payments",
					role: "owner",
					qs: { page: 1, limit: 10 },
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					url: `/api/v1/admin/taxes/payments/${taxPaymentId}`,
					role: "owner",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					method: "PATCH",
					url: `/api/v1/admin/taxes/payments/${taxPaymentId}/verify`,
					role: "owner",
					body: { status: "APPROVED" },
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					method: "POST",
					url: "/api/v1/admin/taxes/payments/bulk-verify",
					role: "owner",
					body: { paymentIds: [], status: "APPROVED" },
				}).then((res) => {
					cy.expectError(res, 400);
				});
			});
		});
	});
});
