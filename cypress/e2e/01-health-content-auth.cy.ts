describe("01 - Health, Content, Docs & Auth/Role Guards", () => {
	describe("Public & Health Endpoints", () => {
		it("GET / returns status ok", () => {
			cy.apiRequest({ url: "/", role: "guest" }).then((res) => {
				expect(res.status).to.eq(200);
				expect(res.body).to.deep.equal({ status: "ok" });
			});
		});

		it("GET /openapi.json returns OpenAPI spec", () => {
			cy.apiRequest({ url: "/openapi.json", role: "guest" }).then((res) => {
				expect(res.status).to.eq(200);
				expect(res.body).to.have.property("openapi");
				expect(res.body).to.have.property("paths");
			});
		});

		it("GET /reference returns Scalar API reference HTML", () => {
			cy.apiRequest({ url: "/reference", role: "guest" }).then((res) => {
				expect(res.status).to.eq(200);
				expect(res.headers["content-type"]).to.include("text/html");
			});
		});

		it("GET /api/v1/content/cs-contact returns CS contact", () => {
			cy.apiRequest({ url: "/api/v1/content/cs-contact", role: "guest" }).then(
				(res) => {
					cy.expectSuccess(res, 200);
					const body = res.body as { data: { csContact: string } };
					expect(body.data.csContact).to.be.a("string").and.not.be.empty;
				},
			);
		});

		it("GET /api/v1/content/faq returns FAQ list", () => {
			cy.apiRequest({ url: "/api/v1/content/faq", role: "guest" }).then(
				(res) => {
					cy.expectSuccess(res, 200);
					const body = res.body as { data: { faqs: unknown[] } };
					expect(body.data.faqs).to.be.an("array").and.have.length.greaterThan(0);
				},
			);
		});

		it("GET /api/v1/buyer/push/vapid-public-key returns public key or null", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/push/vapid-public-key",
				role: "guest",
			}).then((res) => {
				expect([200, 404, 503]).to.include(res.status);
			});
		});

		it("GET unknown route returns 404", () => {
			cy.apiRequest({
				url: "/api/v1/unknown-endpoint-xyz",
				role: "guest",
			}).then((res) => {
				cy.expectError(res, 404);
			});
		});
	});

	describe("Authentication & Authorization Guards", () => {
		it("Rejects unauthenticated requests with 401 UNAUTHORIZED", () => {
			cy.apiRequest({ url: "/api/v1/buyer/me", role: "guest" }).then((res) => {
				cy.expectError(res, 401, "UNAUTHORIZED");
			});

			cy.apiRequest({ url: "/api/v1/admin/batches", role: "guest" }).then(
				(res) => {
					cy.expectError(res, 401, "UNAUTHORIZED");
				},
			);
		});

		it("Rejects inactive user with 403 FORBIDDEN", () => {
			cy.apiRequest({
				url: "/api/v1/buyer/me",
				role: "buyerInactive",
			}).then((res) => {
				cy.expectError(res, 403, "FORBIDDEN");
			});
		});

		it("Rejects BUYER accessing admin endpoints with 403 FORBIDDEN", () => {
			cy.apiRequest({ url: "/api/v1/admin/batches", role: "buyer" }).then(
				(res) => {
					cy.expectError(res, 403, "FORBIDDEN");
				},
			);
			cy.apiRequest({ url: "/api/v1/admin/settings", role: "buyer" }).then(
				(res) => {
					cy.expectError(res, 403, "FORBIDDEN");
				},
			);
		});

		it("Rejects OWNER accessing buyer-only endpoints with 403 FORBIDDEN", () => {
			cy.apiRequest({ url: "/api/v1/buyer/me", role: "owner" }).then((res) => {
				cy.expectError(res, 403, "FORBIDDEN");
			});
		});

		it("Rejects STAFF accessing OWNER-only endpoints with 403 FORBIDDEN", () => {
			cy.apiRequest({ url: "/api/v1/admin/settings", role: "staff" }).then(
				(res) => {
					cy.expectError(res, 403, "FORBIDDEN");
				},
			);
			cy.apiRequest({ url: "/api/v1/admin/audit-logs", role: "staff" }).then(
				(res) => {
					cy.expectError(res, 403, "FORBIDDEN");
				},
			);
			cy.apiRequest({ url: "/api/v1/admin/roles/staff", role: "staff" }).then(
				(res) => {
					cy.expectError(res, 403, "FORBIDDEN");
				},
			);
		});
	});
});
