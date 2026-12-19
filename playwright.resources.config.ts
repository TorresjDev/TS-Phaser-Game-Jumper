import { defineConfig } from "@playwright/test";
import browserTests from "./playwright.config";

// Measures memory and leftover objects over 60 runs. Slow, so it is not part of CI.
export default defineConfig({
	...browserTests,
	testDir: "tests/browser/resources",
	testMatch: "*.measure.ts",
	outputDir: "test-results/resources",
	timeout: 10 * 60_000,
	globalTimeout: 20 * 60_000,
	workers: 2,
	reporter: "list",
	// Recording traces or screenshots would add to the memory being measured.
	use: { ...browserTests.use, trace: "off", screenshot: "off" },
	projects: browserTests.projects!.map(({ name, use }) => ({ name, use })),
});
