import { getTestContext } from "../support/commands";

describe("04 - Buyer Batches, Orders, Invoices, Payments & History", () => {
	let buyerId: string;
	let batchId: string;
	let orderId: string;
	let invoiceId: string;
	let manualPaymentId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;

		// Create an OPEN batch with an item for buyer1
		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "JP",
				batchNumber: 99911,
				batchDate: "2026-12-02",
				title: "CY_TEST_JP_FLOW_BATCH",
				shippingFee: 40000,
				feeGo: 5000,
				feeRekap: 2000,
				feeNyelem: 2000,
				rateHarian: 110,
				rateSeller: 108,
				status: "OPEN",
				items: [
					{
						buyerId,
						description: "Album JP Limited",
						hargaAsli: 2000,
						pcs: 1,
					},
				],
			},
		}).then((res) => {
			cy.expectSuccess(res, 201);
			batchId = (res.body as { data: { id: string } }).data.id;
		});
	});

	describe("Buyer Batches & Orders", () => {
		it("GET /api/v1/buyer/batches & /:id returns open batches", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/batches",
				role: "buyer",
				qs: { page: 1, limit: 20 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/batches/${batchId}`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/buyer/orders blocks pending buyer and allows approved buyer", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/buyer/orders",
				role: "buyerPending",
				body: { batch_id: batchId, item_qty: 1 },
			}).then((res) => {
				expect(res.status).to.be.oneOf([403, 400]);
			});

			cy.apiRequest({
				method: "POST",
				url: "/api/v1/buyer/orders",
				role: "buyer",
				body: { batch_id: batchId, item_qty: 2 },
			}).then((res) => {
				cy.expectSuccess(res, 201);
				const data = (
					res.body as { data: { order?: { id: string }; id?: string } }
				).data;
				orderId = data.order?.id ?? data.id ?? "";
				expect(orderId).to.be.a("string").and.not.be.empty;
			});
		});

		it("GET /api/v1/buyer/orders & /:id returns buyer orders", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/orders",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/orders/${orderId}`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("Admin & Buyer Invoices", () => {
		it("GET /api/v1/admin/invoices/preview/:batchId previews invoices", () => {
			cy.apiRequest({
				url: `/api/v1/admin/invoices/preview/${batchId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/admin/invoices/generate generates invoices for batch", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/invoices/generate",
				role: "owner",
				body: {
					batchId,
					updateExisting: true,
					notifyBuyers: true,
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
			});
		});

		it("GET /api/v1/admin/invoices/stats, list & detail", () => {
			cy.apiRequest({
				url: "/api/v1/admin/invoices/stats",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/admin/invoices",
				role: "owner",
				qs: { batchId, page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
				const list = (res.body as { data: { id: string }[] }).data;
				expect(list.length).to.be.greaterThan(0);
				invoiceId = list[0]!.id;
			});
		});

		it("GET /api/v1/admin/invoices/:id returns invoice detail", () => {
			cy.apiRequest({
				url: `/api/v1/admin/invoices/${invoiceId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/buyer/invoices & /:id returns buyer invoice", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/invoices",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/invoices/${invoiceId}`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("PATCH /api/v1/admin/invoices/:id/waive-penalty waives overdue penalty", () => {
			cy.task("db:setInvoiceOverdue", invoiceId).then(() => {
				cy.apiRequest({
					method: "PATCH",
					url: `/api/v1/admin/invoices/${invoiceId}/waive-penalty`,
					role: "owner",
					body: { reason: "CY_TEST goodwill penalty waiver" },
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});
			});
		});
	});

	describe("Admin & Buyer Payments + History", () => {
		it("GET /api/v1/admin/payments/batch-options & invoice-lookup", () => {
			cy.apiRequest({
				url: "/api/v1/admin/payments/batch-options",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/admin/payments/invoice-lookup",
				role: "owner",
				qs: { buyerId, batchId },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/admin/payments creates manual payment (PENDING)", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/payments",
				role: "owner",
				body: {
					invoiceId,
					buyerId,
					batchId,
					amount: 10000,
					paymentMethod: "BCA",
					status: "PENDING",
					notes: "CY_TEST manual payment",
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				const data = (res.body as { data: { id: string } }).data;
				manualPaymentId = data.id;
				expect(manualPaymentId).to.be.a("string");
			});
		});

		it("GET /api/v1/admin/payments/stats, list & detail", () => {
			cy.apiRequest({
				url: "/api/v1/admin/payments/stats",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/admin/payments",
				role: "owner",
				qs: { batchId, page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/admin/payments/${manualPaymentId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("PATCH /api/v1/admin/payments/:id/verify validates REJECTED reason and approves", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/payments/${manualPaymentId}/verify`,
				role: "owner",
				body: { status: "REJECTED" },
			}).then((res) => {
				cy.expectError(res, 400);
			});

			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/payments/${manualPaymentId}/verify`,
				role: "owner",
				body: { status: "APPROVED" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("POST /api/v1/admin/payments/bulk-verify validates empty list", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/payments/bulk-verify",
				role: "owner",
				body: { paymentIds: [], status: "APPROVED" },
			}).then((res) => {
				cy.expectError(res, 400);
			});
		});

		it("GET /api/v1/buyer/invoices/:id/payments returns payments for invoice", () => {
			cy.apiRequest({
				url: `/api/v1/buyer/invoices/${invoiceId}/payments`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/buyer/history/batches & payments return buyer history", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/history/batches",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/buyer/history/payments",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
