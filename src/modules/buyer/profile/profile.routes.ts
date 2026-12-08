import { Router } from "express";
import { requireAuth } from "@/middleware/requireAuth";
import { requireRole } from "@/middleware/requireRole";
import { validate } from "@/middleware/validate";
import {
	handleGetAccountRequestStatus,
	handleGetProfile,
	handleOnboarding,
	handleSubmitAccountRequest,
	handleUpdateProfile,
} from "./profile.controller.js";
import {
	submitAccountRequestSchema,
	updateProfileSchema,
} from "./profile.schema.js";

export const profileRouter: Router = Router();

profileRouter.get(
	"/api/v1/buyer/me",
	requireAuth,
	requireRole(["BUYER"]),
	handleGetProfile,
);

profileRouter.patch(
	"/api/v1/buyer/me",
	requireAuth,
	requireRole(["BUYER"]),
	validate("body", updateProfileSchema),
	handleUpdateProfile,
);

profileRouter.patch(
	"/api/v1/buyer/me/onboarding",
	requireAuth,
	requireRole(["BUYER"]),
	handleOnboarding,
);

// PRD v1.4 §6.1: Pengajuan Akun Buyer Baru (Member LINE GO 1 / GO 2)
profileRouter.post(
	"/api/v1/buyer/account-request",
	requireAuth,
	requireRole(["BUYER"]),
	validate("body", submitAccountRequestSchema),
	handleSubmitAccountRequest,
);

profileRouter.get(
	"/api/v1/buyer/account-request/status",
	requireAuth,
	requireRole(["BUYER"]),
	handleGetAccountRequestStatus,
);
