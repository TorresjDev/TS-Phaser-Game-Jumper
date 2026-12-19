// Runs every *.test.mjs file under tests/ with Node's built-in test runner.
// "node --test" succeeds when it finds no files, so missing tests are checked for here.
// Not detected: a test file that exists but contains no test cases.
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const required = [
	"tests/run-state.test.mjs",
	"tests/save-data.test.mjs",
	"tests/submit-score.test.mjs",
];

const fail = (message) => {
	console.error(`Test check failed. ${message}`);
	process.exit(1);
};

if (!fs.existsSync(path.join(root, "tests"))) {
	fail("The tests/ folder is missing.");
}

const testFiles = fs
	.readdirSync(path.join(root, "tests"), { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
	.map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
	.map((file) => file.split(path.sep).join("/"));

if (testFiles.length === 0) {
	fail("No *.test.mjs files found in tests/.");
}

const missing = required.filter((file) => !testFiles.includes(file));
if (missing.length > 0) {
	fail(`Required test file missing: ${missing.join(", ")}`);
}

// Node gets the pattern, not the file list, because it would read a name like "a[1]" as a pattern.
// The tests import TypeScript files directly; the flag hides Node's module type warning for them.
const result = spawnSync(
	process.execPath,
	[
		"--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
		"--import=./scripts/ts-imports.mjs",
		"--test",
		"tests/**/*.test.mjs",
	],
	{ cwd: root, stdio: "inherit" }
);

if (result.error) {
	fail(`Could not start the test runner: ${result.error.message}`);
}
if (result.signal) {
	fail(`The test runner was stopped by ${result.signal}.`);
}
process.exit(result.status ?? 1);
