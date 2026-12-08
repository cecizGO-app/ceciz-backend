import { getTestContext } from "../support/commands";

describe("03 - Admin Batches CRUD, Slot Reassignment & RBAC", () => {
	let buyerId: string;
	let buyer2Id: string;
	let createdBatchId: string;
	let firstItemId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;
		buyer2Id = ctx.userIds.buyer2;
	});

	it("GET /api/v1/admin/users lists users for dropdowns", () => {
		cy.apiRequest({
			url: "/api/v1/admin/users",
			role: "owner",
			qs: { role: "BUYER" },
		}).then((res) => {
			cy.expectSuccess(res, 200);
		});
	});

	it("GET /api/v1/admin/batches/form-options returns form options", () => {
		cy.apiRequest({
			url: "/api/v1/admin/batches/form-options",
			role: "staff",
		}).then((res) => {
			cy.expectSuccess(res, 200);
		});
	});

	it("GET /api/v1/admin/batches/next-number returns next batch number for country", () => {
		cy.apiRequest({
			url: "/api/v1/admin/batches/next-number",
			role: "owner",
			qs: { countryCode: "KR" },
		}).then((res) => {
			cy.expectSuccess(res, 200);
		});
	});

	it("POST /api/v1/admin/batches validates bad payload with 400", () => {
		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "INVALID",
				batchNumber: -1,
				title: "",
			},
		}).then((res) => {
			cy.expectError(res, 400);
		});
	});

	it("POST /api/v1/admin/batches creates a batch with items", () => {
		cy.apiRequest({
			url: "/api/v1/admin/batches/next-number",
			role: "owner",
			qs: { countryCode: "KR" },
		}).then((nextRes) => {
			const nextNum =
				(nextRes.body as { data: { nextBatchNumber?: number; nextNumber?: number } })
					.data.nextBatchNumber ??
				(nextRes.body as { data: { nextNumber?: number } }).data.nextNumber ??
				99901;

			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/batches",
				role: "owner",
				body: {
					countryCode: "KR",
					batchNumber: nextNum + 500,
					batchDate: "2026-12-01",
					title: "CY_TEST_KR_BATCH_01",
					description: "Batch created by Cypress",
					shippingFee: 50000,
					feeGo: 10000,
					feeRekap: 5000,
					feeNyelem: 2000,
					rateHarian: 12.5,
					rateSeller: 12.0,
					status: "OPEN",
					items: [
						{
							buyerId,
							description: "Photocard Karina",
							hargaAsli: 10000,
							pcs: 2,
						},
						{
							buyerId,
							description: "Photocard Winter",
							hargaAsli: 8000,
							pcs: 1,
						},
					],
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				const data = (res.body as { data: { id: string; items?: { id: string }[] } })
					.data;
				createdBatchId = data.id;
				expect(createdBatchId).to.be.a("string");
				if (data.items && data.items.length > 0) {
					firstItemId = data.items[0]!.id;
				}
			});
		});
	});

	it("GET /api/v1/admin/batches/stats & GET /api/v1/admin/batches return batch data", () => {
		cy.apiRequest({ url: "/api/v1/admin/batches/stats", role: "owner" }).then(
			(res) => {
				cy.expectSuccess(res, 200);
			},
		);

		cy.apiRequest({
			url: "/api/v1/admin/batches",
			role: "owner",
			qs: { search: "CY_TEST_KR_BATCH_01", page: 1, limit: 10 },
		}).then((res) => {
			cy.expectSuccess(res, 200);
			const rows = (res.body as { data: { id: string }[] }).data;
			expect(rows.some((b) => b.id === createdBatchId)).to.eq(true);
		});
	});

	it("GET /api/v1/admin/batches/:id returns batch detail & items", () => {
		cy.apiRequest({
			url: `/api/v1/admin/batches/${createdBatchId}`,
			role: "owner",
		}).then((res) => {
			cy.expectSuccess(res, 200);
			const data = (res.body as { data: { id: string; items?: { id: string }[] } })
				.data;
			expect(data.id).to.eq(createdBatchId);
			if (!firstItemId && data.items?.length) {
				firstItemId = data.items[0]!.id;
			}
		});
	});

	it("PATCH /api/v1/admin/batches/:id updates batch", () => {
		cy.apiRequest({
			method: "PATCH",
			url: `/api/v1/admin/batches/${createdBatchId}`,
			role: "owner",
			body: {
				description: "CY_TEST_UPDATED_DESC",
			},
		}).then((res) => {
			cy.expectSuccess(res, 200);
		});
	});

	it("PATCH /api/v1/admin/batches/:id/reassign-slot reassigns slot to buyer2", () => {
		cy.apiRequest({
			url: `/api/v1/admin/batches/${createdBatchId}`,
			role: "owner",
		}).then((getRes) => {
			cy.expectSuccess(getRes, 200);
			const items = (getRes.body as { data: { items?: { id: string }[] } }).data
				.items;
			expect(items).to.be.an("array").and.have.length.greaterThan(0);
			firstItemId = items![0]!.id;

			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/batches/${createdBatchId}/reassign-slot`,
				role: "owner",
				body: {
					batchItemId: firstItemId,
					newBuyerId: buyer2Id,
					reason: "CY_TEST slot transfer",
				},
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	it("PATCH /api/v1/admin/batches/:id/done-laba enforces OWNER-only", () => {
		cy.apiRequest({
			method: "PATCH",
			url: `/api/v1/admin/batches/${createdBatchId}/done-laba`,
			role: "staff",
			body: { doneLaba: true },
		}).then((res) => {
			cy.expectError(res, 403, "FORBIDDEN");
		});

		cy.apiRequest({
			method: "PATCH",
			url: `/api/v1/admin/batches/${createdBatchId}/done-laba`,
			role: "owner",
			body: { doneLaba: true },
		}).then((res) => {
			cy.expectSuccess(res, 200);
		});
	});

	it("DELETE /api/v1/admin/batches/:id rejects batch with items (400) & enforces RBAC on empty batch", () => {
		// Batch with items cannot be deleted
		cy.apiRequest({
			method: "DELETE",
			url: `/api/v1/admin/batches/${createdBatchId}`,
			role: "owner",
		}).then((res) => {
			cy.expectError(res, 400);
		});

		// Create empty batch to test RBAC delete
		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "KR",
				batchNumber: 99998,
				batchDate: "2026-12-01",
				title: "CY_TEST_EMPTY_BATCH_DELETE",
				status: "OPEN",
				items: [],
			},
		}).then((createRes) => {
			cy.expectSuccess(createRes, 201);
			const emptyBatchId = (createRes.body as { data: { id: string } }).data.id;

			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/batches/${emptyBatchId}`,
				role: "staff",
			}).then((res) => {
				cy.expectError(res, 403, "FORBIDDEN");
			});

			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/batches/${emptyBatchId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
