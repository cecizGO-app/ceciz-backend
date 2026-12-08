import { getTestContext } from "../support/commands";

describe("05 - Admin & Buyer Tracking + PO Albums", () => {
	let buyerId: string;
	let batchId: string;
	let poAlbumId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;

		cy.apiRequest({
			method: "POST",
			url: "/api/v1/admin/batches",
			role: "owner",
			body: {
				countryCode: "TH",
				batchNumber: 99921,
				batchDate: "2026-12-03",
				title: "CY_TEST_TH_TRACKING_BATCH",
				rateHarian: 450,
				rateSeller: 440,
				status: "OPEN",
				items: [
					{
						buyerId,
						description: "GMMTV Merch",
						hargaAsli: 500,
						pcs: 1,
					},
				],
			},
		}).then((res) => {
			cy.expectSuccess(res, 201);
			batchId = (res.body as { data: { id: string } }).data.id;
		});
	});

	describe("Tracking (/api/v1/admin/tracking & /api/v1/buyer/tracking)", () => {
		it("GET /api/v1/admin/tracking/stats, list & detail", () => {
			cy.apiRequest({ url: "/api/v1/admin/tracking/stats", role: "staff" }).then(
				(res) => {
					cy.expectSuccess(res, 200);
				},
			);

			cy.apiRequest({
				url: "/api/v1/admin/tracking",
				role: "staff",
				qs: { search: "CY_TEST_TH_TRACKING_BATCH", tab: "all" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/admin/tracking/${batchId}`,
				role: "staff",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("PATCH /api/v1/admin/tracking/:batchId updates tracking status & resi", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/tracking/${batchId}`,
				role: "staff",
				body: {
					trackingStatus: "ARRIVED_WH_INA",
					resiNumber: ["RESI-CY-001"],
					boxNo: "BOX-99",
					notes: "CY_TEST arrived in WH INA",
				},
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/buyer/tracking & /:id returns buyer tracking", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/tracking",
				role: "buyer",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/buyer/tracking/${batchId}`,
				role: "buyer",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("PO Albums (/api/v1/admin/po-albums)", () => {
		it("POST /api/v1/admin/po-albums creates PO album entries", () => {
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/po-albums",
				role: "owner",
				body: {
					batchNumber: "KR-CY-99",
					itemName: "CY_TEST_AESPA_ALBUM",
					orderType: "PO_ALBUM",
					coStatus: "NOT_STARTED",
					trackingStatus: "PO",
					items: [
						{
							buyerId,
							memberName: "Karina",
							qty: 1,
							harga: 250000,
							dpAmount: 150000,
							dpMethod: "BCA",
							dpPaid: true,
							fpAmount: 100000,
							fpPaid: false,
						},
					],
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				const data = res.body as {
					data: { id?: string; items?: { id: string }[] } | { id: string }[];
				};
				if (Array.isArray(data.data)) {
					poAlbumId = data.data[0]!.id;
				} else {
					poAlbumId = data.data.id ?? data.data.items?.[0]?.id ?? "";
				}
				expect(poAlbumId).to.be.a("string").and.not.be.empty;
			});
		});

		it("GET /api/v1/admin/po-albums/stats, list & detail", () => {
			cy.apiRequest({
				url: "/api/v1/admin/po-albums/stats",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: "/api/v1/admin/po-albums",
				role: "owner",
				qs: { search: "CY_TEST_AESPA_ALBUM", page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				url: `/api/v1/admin/po-albums/${poAlbumId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("PATCH /api/v1/admin/po-albums/:id updates FP & CO status", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/po-albums/${poAlbumId}`,
				role: "owner",
				body: {
					fpPaid: true,
					fpMethod: "QRIS",
					coStatus: "CO_OPEN",
					trackingStatus: "ARRIVED_WH_INA",
				},
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("DELETE /api/v1/admin/po-albums/:id deletes PO album", () => {
			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/po-albums/${poAlbumId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
