import "dotenv/config";
import { defineConfig } from "cypress";
import { cypressTasks } from "./cypress/support/tasks";

export default defineConfig({
	e2e: {
		baseUrl: process.env.CYPRESS_BASE_URL || "http://localhost:3005",
		specPattern: "cypress/e2e/**/*.cy.ts",
		supportFile: "cypress/support/e2e.ts",
		video: false,
		screenshotOnRunFailure: true,
		defaultCommandTimeout: 10000,
		requestTimeout: 15000,
		setupNodeEvents(on) {
			on("task", cypressTasks);
		},
	},
});
