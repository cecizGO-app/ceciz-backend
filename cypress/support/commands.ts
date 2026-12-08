export type TestRole =
	| "owner"
	| "staff"
	| "buyer"
	| "buyer2"
	| "buyerPending"
	| "buyerInactive"
	| "guest";

export interface ApiRequestOptions {
	method?: Cypress.HttpMethod;
	url: string;
	role?: TestRole;
	body?: Cypress.RequestBody;
	qs?: Record<string, string | number | boolean | undefined>;
	headers?: Record<string, string>;
	failOnStatusCode?: boolean;
}

export interface TestSessionContext {
	userIds: Record<Exclude<TestRole, "guest">, string>;
	cookies: Record<Exclude<TestRole, "guest">, string>;
}

declare global {
	namespace Cypress {
		interface Chainable {
			initTestContext(): Chainable<TestSessionContext>;
			apiRequest<T = unknown>(
				options: ApiRequestOptions,
			): Chainable<Cypress.Response<T>>;
			expectSuccess(
				res: Cypress.Response<unknown>,
				expectedStatus?: number,
			): void;
			expectError(
				res: Cypress.Response<unknown>,
				expectedStatus: number,
				expectedCode?: string,
			): void;
		}
	}
}

let cachedTestContext: TestSessionContext | null = null;

export function getTestContext(): TestSessionContext {
	if (!cachedTestContext) {
		throw new Error("Test context not initialized. Call cy.initTestContext() first.");
	}
	return cachedTestContext;
}

Cypress.Commands.add("initTestContext", () => {
	return cy
		.task<TestSessionContext>("db:seedTestUsers")
		.then((ctx) => {
			cachedTestContext = ctx;
			return ctx;
		});
});

Cypress.Commands.add("apiRequest", <T = unknown>(options: ApiRequestOptions) => {
	const {
		method = "GET",
		url,
		role = "owner",
		body,
		qs,
		headers = {},
		failOnStatusCode = false,
	} = options;

	const ctx = cachedTestContext ?? undefined;
	const requestHeaders: Record<string, string> = { ...headers };

	if (role !== "guest") {
		if (!ctx?.cookies?.[role]) {
			throw new Error(
				`Test session cookie for role "${role}" is not initialized. Call cy.initTestContext() first.`,
			);
		}
		requestHeaders.Cookie = `better-auth.session_token=${ctx.cookies[role]}`;
	}

	const cleanQs: Record<string, string | number | boolean> | undefined = qs
		? Object.fromEntries(
				Object.entries(qs).filter(([, v]) => v !== undefined) as Array<
					[string, string | number | boolean]
				>,
			)
		: undefined;

	return cy.request<T>({
		method,
		url,
		body,
		qs: cleanQs,
		headers: requestHeaders,
		failOnStatusCode,
	}).then((res) => {
		// Render API response preview in the test runner viewport for video/screenshot evidence
		cy.document({ log: false }).then((doc) => {
			if (!doc?.body) return;
			const statusColor = res.status < 400 ? "#16a34a" : "#dc2626";
			const preview = JSON.stringify(res.body, null, 2)?.slice(0, 2500) ?? "";
			doc.body.style.margin = "0";
			doc.body.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
			doc.body.style.background = "#0f172a";
			doc.body.style.color = "#e2e8f0";
			doc.body.innerHTML = `
				<div style="padding:20px;">
					<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
						<span style="background:${statusColor};color:#fff;padding:4px 10px;border-radius:6px;font-weight:700;">${res.status}</span>
						<span style="font-size:16px;font-weight:700;color:#38bdf8;">${method}</span>
						<span style="font-size:15px;color:#f8fafc;">${url}</span>
						<span style="margin-left:auto;font-size:12px;color:#94a3b8;">role: ${role} | ${res.duration}ms</span>
					</div>
					<pre style="background:#1e293b;padding:16px;border-radius:8px;overflow:auto;font-size:12px;line-height:1.5;border:1px solid #334155;">${preview.replace(/</g, "&lt;")}</pre>
				</div>
			`;
		});
		return cy.wrap(res, { log: false });
	});
});

Cypress.Commands.add(
	"expectSuccess",
	(res: Cypress.Response<unknown>, expectedStatus = 200) => {
		expect(res.status, `Expected HTTP ${expectedStatus}`).to.eq(expectedStatus);
		expect(res.body).to.be.an("object");
		const body = res.body as { success: boolean; data: unknown };
		expect(body.success, "Expected success=true").to.eq(true);
		expect(body).to.have.property("data");
	},
);

Cypress.Commands.add(
	"expectError",
	(
		res: Cypress.Response<unknown>,
		expectedStatus: number,
		expectedCode?: string,
	) => {
		expect(res.status, `Expected HTTP ${expectedStatus}`).to.eq(expectedStatus);
		expect(res.body).to.be.an("object");
		const body = res.body as {
			success: boolean;
			error?: { code?: string; message?: string };
		};
		expect(body.success, "Expected success=false").to.eq(false);
		expect(body.error).to.be.an("object");
		expect(body.error?.message).to.be.a("string").and.not.be.empty;
		if (expectedCode) {
			expect(body.error?.code).to.eq(expectedCode);
		}
	},
);
