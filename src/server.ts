import "dotenv/config";
import { apiReference } from "@scalar/express-api-reference";
import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { openApiSpec } from "@/docs/openapi";
import { auth } from "@/lib/auth";
import { errorHandler } from "@/middleware/errorHandler";
import { notFound } from "@/middleware/notFound";
import { auditLogsRouter as adminAuditLogsRouter } from "@/modules/admin/audit-logs/audit-logs.routes";
import { batchesRouter as adminBatchesRouter } from "@/modules/admin/batches/batches.routes";
import { buyerApprovalsRouter as adminBuyerApprovalsRouter } from "@/modules/admin/buyer-approvals/buyer-approvals.routes";
import { cashflowRouter as adminCashflowRouter } from "@/modules/admin/cashflow/cashflow.routes";
import { dashboardRouter as adminDashboardRouter } from "@/modules/admin/dashboard/dashboard.routes";
import { invoicesRouter as adminInvoicesRouter } from "@/modules/admin/invoices/invoices.routes";
import { paymentsRouter as adminPaymentsRouter } from "@/modules/admin/payments/payments.routes";
import { poAlbumsRouter as adminPoAlbumsRouter } from "@/modules/admin/po-albums/po-albums.routes";
import { reportsRouter as adminReportsRouter } from "@/modules/admin/reports/reports.routes";
import { rolesRouter as adminRolesRouter } from "@/modules/admin/roles/roles.routes";
import { settingsRouter as adminSettingsRouter } from "@/modules/admin/settings/settings.routes";
import { taxRouter as adminTaxRouter } from "@/modules/admin/tax/tax.routes";
import { trackingRouter as adminTrackingRouter } from "@/modules/admin/tracking/tracking.routes";
import { whInvoicesRouter as adminWhInvoicesRouter } from "@/modules/admin/wh-invoices/wh-invoices.routes";
import { batchesRouter as buyerBatchesRouter } from "@/modules/buyer/batches/batches.routes";
import { historyRouter as buyerHistoryRouter } from "@/modules/buyer/history/history.routes";
import { invoicesRouter as buyerInvoicesRouter } from "@/modules/buyer/invoices/invoices.routes";
import { notificationsRouter as buyerNotificationsRouter } from "@/modules/buyer/notifications/notifications.routes";
import { ordersRouter as buyerOrdersRouter } from "@/modules/buyer/orders/orders.routes";
import { paymentsRouter as buyerPaymentsRouter } from "@/modules/buyer/payments/payments.routes";
import { poAlbumsRouter as buyerPoAlbumsRouter } from "@/modules/buyer/po-albums/po-albums.routes";
import { profileRouter as buyerProfileRouter } from "@/modules/buyer/profile/profile.routes";
import { pushRouter as buyerPushRouter } from "@/modules/buyer/push/push.routes";
import { taxRouter as buyerTaxRouter } from "@/modules/buyer/tax/tax.routes";
import { trackingRouter as buyerTrackingRouter } from "@/modules/buyer/tracking/tracking.routes";
import { contentRouter } from "@/modules/content/content.routes";
import { storageRouter } from "@/modules/storage/storage.routes";

const app: Express = express();
const port = process.env.PORT || 3005;

app.set("trust proxy", 1);
app.use(
	helmet({
		contentSecurityPolicy: false,
		crossOriginResourcePolicy: { policy: "cross-origin" },
	}),
);

const allowedOrigins = [
	process.env.NODE_ENV !== "production" && "http://localhost:5173",
	process.env.NODE_ENV !== "production" && "http://localhost:5174",
	process.env.FRONTEND_ADMIN_URL,
	process.env.FRONTEND_BUYER_URL,
]
	.filter(Boolean)
	.flatMap((url) =>
		(url as string)
			.split(",")
			.map((s) => s.trim().replace(/\/+$/, ""))
			.filter(Boolean),
	);

app.use(
	cors({
		origin: allowedOrigins,
		credentials: true,
	}),
);

app.get("/", (_req, res) => {
	res.json({ status: "ok" });
});

// Scalar API Documentation
if (process.env.ENABLE_DOCS !== "false") {
	app.get("/openapi.json", (_req, res) => {
		res.json(openApiSpec);
	});
	app.use(
		"/reference",
		apiReference({ theme: "purple", spec: { content: openApiSpec } }),
	);
}

app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json({ limit: "1mb" }));

// Admin Routes
app.use(adminAuditLogsRouter);
app.use(adminBatchesRouter);
app.use(adminBuyerApprovalsRouter);
app.use(adminDashboardRouter);
app.use(adminCashflowRouter);
app.use(adminInvoicesRouter);
app.use(adminPaymentsRouter);
app.use(adminPoAlbumsRouter);
app.use(adminReportsRouter);
app.use(adminRolesRouter);
app.use(adminSettingsRouter);
app.use(adminTrackingRouter);
app.use(adminTaxRouter);
app.use(adminWhInvoicesRouter);

// Buyer Routes
app.use(buyerBatchesRouter);
app.use(buyerInvoicesRouter);
app.use(buyerOrdersRouter);
app.use(buyerPaymentsRouter);
app.use(buyerPoAlbumsRouter);
app.use(buyerProfileRouter);
app.use(buyerTaxRouter);
app.use(buyerTrackingRouter);
app.use(buyerNotificationsRouter);
app.use(buyerPushRouter);
app.use(buyerHistoryRouter);

// Content & Public Routes
app.use(contentRouter);
app.use(storageRouter);
app.use(storageRouter);

app.use(notFound);
app.use(errorHandler);

if (
	!process.env.VITEST &&
	process.env.NODE_ENV !== "test" &&
	(process.env.NODE_ENV !== "production" || !process.env.VERCEL)
) {
	app.listen(port, () => {
		console.log(`Server listening on port ${port}`);
		console.log(
			`API Documentation available at http://localhost:${port}/reference`,
		);
	});
}

export default app;
