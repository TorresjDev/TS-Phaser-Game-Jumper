import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Playwright does not notice a deleted test file, so these are checked for here.
const REQUIRED_SPECS = [
	"menu.spec.ts",
	"gameplay.spec.ts",
	"run-rules.spec.ts",
	"saved-data.spec.ts",
	"resource-cleanup.spec.ts",
	"touch.spec.ts",
	"rotation.spec.ts",
	"window-size.spec.ts",
];
const REQUIRED_PROJECTS = ["desktop", "touch"];
const testDir = path.join(__dirname, "tests", "browser");
const missing = REQUIRED_SPECS.filter((file) => !existsSync(path.join(testDir, file)));
if (missing.length > 0) {
	throw new Error(`Required browser test file missing: ${missing.join(", ")}`);
}

const port = Number(process.env.JUMPER_TEST_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
	throw new Error(`Invalid JUMPER_TEST_PORT: ${process.env.JUMPER_TEST_PORT}`);
}
const baseURL = `http://127.0.0.1:${port}/TS-Phaser-Game-Jumper/`;
const isCI = Boolean(process.env.CI);

function isFilteredOrListingRun(argv: string[]): boolean {
	const args = argv.slice(2);
	const testIndex = args.indexOf("test");
	const testArgs = testIndex >= 0 ? args.slice(testIndex + 1) : args;
	const filterFlags = new Set([
		"--list",
		"-g",
		"--grep",
		"--grep-invert",
		"--project",
		"--last-failed",
		"--only-changed",
		"--shard",
	]);
	const valueFlags = new Set([
		"-c",
		"--config",
		"-j",
		"--workers",
		"--reporter",
		"--output",
		"--timeout",
		"--global-timeout",
		"--retries",
		"--repeat-each",
		"--max-failures",
		"--trace",
		"--ui-host",
		"--ui-port",
	]);
	for (let i = 0; i < testArgs.length; i++) {
		const arg = testArgs[i];
		const flag = arg.split("=", 1)[0];
		if (filterFlags.has(flag)) {
			return true;
		}
		if (valueFlags.has(flag)) {
			if (!arg.includes("=")) {
				i += 1;
			}
			continue;
		}
		if (!arg.startsWith("-")) {
			return true;
		}
	}
	return false;
}

const isListingRun = process.argv.includes("--list");
const enforceCompleteness = !isListingRun && (isCI || !isFilteredOrListingRun(process.argv));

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
	reporter: [
		["list"],
		["html", { open: "never" }],
		[
			"./tests/browser/helpers/completenessReporter.ts",
			{
				requiredSpecs: REQUIRED_SPECS,
				requiredProjects: REQUIRED_PROJECTS,
				enforce: enforceCompleteness,
			},
		],
	],
	use: {
		baseURL,
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			testIgnore: ["touch.spec.ts", "rotation.spec.ts"],
			use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 } },
		},
		{
			name: "touch",
			testMatch: ["touch.spec.ts", "rotation.spec.ts", "resource-cleanup.spec.ts"],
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
