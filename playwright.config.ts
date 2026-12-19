import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Playwright does not notice a deleted test file, so these are checked for here.
const REQUIRED_SPECS = [
	"menu.spec.ts",
	"gameplay.spec.ts",
	"run-rules.spec.ts",
	"saved-data.spec.ts",
	"touch.spec.ts",
];
const testDir = path.join(__dirname, "tests", "browser");
const missing = REQUIRED_SPECS.filter((file) => !existsSync(path.join(testDir, file)));
if (missing.length > 0) {
	throw new Error(`Required browser test file missing: ${missing.join(", ")}`);
}

const port = Number(process.env.JUMPER_TEST_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}/TS-Phaser-Game-Jumper/`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
	testDir,
	testMatch: "*.spec.ts",
	outputDir: "test-results",
	fullyParallel: true,
	forbidOnly: isCI,
	// A flaky test should be fixed, not hidden by running it again.
	retries: 0,
	workers: isCI ? 1 : 4,
	timeout: 30_000,
	globalTimeout: 10 * 60_000,
	expect: { timeout: 5_000 },
	reporter: [["list"], ["html", { open: "never" }]],
	use: {
		baseURL,
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			testIgnore: "touch.spec.ts",
			use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 } },
		},
		{
			name: "touch",
			testMatch: "touch.spec.ts",
			use: { ...devices["Pixel 7 landscape"] },
		},
	],
	// Tests the build in dist/ as it is, so run "npm run build" first.
	webServer: {
		command: `node scripts/serve-dist.mjs ${port}`,
		url: baseURL,
		reuseExistingServer: false,
		timeout: 15_000,
	},
});
