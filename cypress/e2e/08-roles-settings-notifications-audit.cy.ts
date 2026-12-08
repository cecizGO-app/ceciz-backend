import { getTestContext } from "../support/commands";

describe("08 - Roles, Settings, Dashboard, Audit Logs, Notifications & Push", () => {
	let buyerId: string;
	let dynamicStaffId: string;
	let notifId: string;

	before(() => {
		const ctx = getTestContext();
		buyerId = ctx.userIds.buyer;
	});

	describe("Roles & Permissions (/api/v1/admin/roles)", () => {
		it("GET, POST, PATCH, DELETE /api/v1/admin/roles/staff", () => {
			cy.apiRequest({
				url: "/api/v1/admin/roles/staff",
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			const dynEmail = `cy_test_staff_dyn_${Date.now()}@ceciz.test`;
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/admin/roles/staff",
				role: "owner",
				body: {
					name: "CY Dynamic Staff",
					email: dynEmail,
					role: "STAFF",
					staffTitle: "Tester",
					isActive: true,
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
				dynamicStaffId = (res.body as { data: { id: string } }).data.id;
			});
		});

		it("PATCH & DELETE /api/v1/admin/roles/staff/:id", () => {
			cy.apiRequest({
				method: "PATCH",
				url: `/api/v1/admin/roles/staff/${dynamicStaffId}`,
				role: "owner",
				body: { staffTitle: "Senior Tester" },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});

			cy.apiRequest({
				method: "DELETE",
				url: `/api/v1/admin/roles/staff/${dynamicStaffId}`,
				role: "owner",
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET & PATCH /api/v1/admin/roles/permissions (and restore)", () => {
			cy.task("db:getRolePermissions", "STAFF").then((originalPerm) => {
				cy.apiRequest({
					url: "/api/v1/admin/roles/permissions",
					role: "owner",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					method: "PATCH",
					url: "/api/v1/admin/roles/permissions",
					role: "owner",
					body: {
						roleKey: "STAFF",
						label: "Staff",
						permissions: {
							batch: { view: true, create: true, edit: true, delete: false },
							poCo: { view: true, create: false, edit: false, delete: false },
						},
					},
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				// Verify STAFF can now view po-albums
				cy.apiRequest({
					url: "/api/v1/admin/po-albums/stats",
					role: "staff",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				if (originalPerm) {
					const p = originalPerm as {
						roleKey: string;
						label: string;
						permissions: unknown;
					};
					cy.task("db:restoreRolePermissions", p);
				}
			});
		});
	});

	describe("Settings (/api/v1/admin/settings)", () => {
		it("GET, PATCH & POST reset /api/v1/admin/settings (with restore)", () => {
			cy.apiRequest({
				url: "/api/v1/admin/settings",
				role: "owner",
			}).then((getRes) => {
				cy.expectSuccess(getRes, 200);
				const snapshot = (getRes.body as { data: Record<string, unknown> }).data;

				cy.apiRequest({
					method: "PATCH",
					url: "/api/v1/admin/settings",
					role: "owner",
					body: {
						penaltyPerDay: 3500,
						csContact: "WA 0812-CYPRESS-TEST",
					},
				}).then((patchRes) => {
					cy.expectSuccess(patchRes, 200);
				});

				cy.apiRequest({
					method: "POST",
					url: "/api/v1/admin/settings/reset",
					role: "owner",
				}).then((resetRes) => {
					cy.expectSuccess(resetRes, 200);
				});

				cy.task("db:restoreSettings", snapshot);
			});
		});
	});

	describe("Dashboard Activities & Audit Logs", () => {
		it("GET /api/v1/admin/dashboard/activities returns recent activities", () => {
			cy.apiRequest({
				url: "/api/v1/admin/dashboard/activities",
				role: "staff",
				qs: { limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});

		it("GET /api/v1/admin/audit-logs returns paginated audit logs", () => {
			cy.apiRequest({
				url: "/api/v1/admin/audit-logs",
				role: "owner",
				qs: { page: 1, limit: 10 },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});

	describe("Buyer Notifications & Push Subscription", () => {
		it("GET unread-count, list, mark one read, and mark all read", () => {
			cy.task("db:createNotification", {
				userId: buyerId,
				title: "CY_TEST_NOTIF",
				body: "Testing notification read flow",
			}).then((notif) => {
				notifId = (notif as { id: string }).id;

				cy.apiRequest({
					url: "/api/v1/buyer/notifications/unread-count",
					role: "buyer",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					url: "/api/v1/buyer/notifications",
					role: "buyer",
					qs: { page: 1, limit: 10 },
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					method: "PATCH",
					url: `/api/v1/buyer/notifications/${notifId}/read`,
					role: "buyer",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});

				cy.apiRequest({
					method: "PATCH",
					url: "/api/v1/buyer/notifications/read-all",
					role: "buyer",
				}).then((res) => {
					cy.expectSuccess(res, 200);
				});
			});
		});

		it("POST & DELETE /api/v1/buyer/push/subscribe", () => {
			const endpoint = "https://fcm.googleapis.com/fcm/send/cy-test-sub-001";
			cy.apiRequest({
				method: "POST",
				url: "/api/v1/buyer/push/subscribe",
				role: "buyer",
				body: {
					endpoint,
					p256dh: "cy_test_p256dh_key",
					auth: "cy_test_auth_key",
					user_agent: "Cypress-Test",
				},
			}).then((res) => {
				cy.expectSuccess(res, 201);
			});

			cy.apiRequest({
				method: "DELETE",
				url: "/api/v1/buyer/push/subscribe",
				role: "buyer",
				body: { endpoint },
			}).then((res) => {
				cy.expectSuccess(res, 200);
			});
		});
	});
});
