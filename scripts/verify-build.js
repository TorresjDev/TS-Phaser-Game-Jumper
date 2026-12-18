// Confirms the production build in dist/ contains everything the game needs.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const assets = path.join(root, "public", "assets");

const listFiles = (dir) =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const fullPath = path.join(dir, entry.name);
		return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
	});

const expected = [
	"index.html",
	"bundle.min.js",
	"style.css",
	"favicon.svg",
	...listFiles(assets).map((file) => path.join("assets", path.relative(assets, file))),
];

const problems = expected.filter((file) => {
	const stats = fs.statSync(path.join(dist, file), { throwIfNoEntry: false });
	return !stats?.isFile() || stats.size === 0;
});

if (problems.length > 0) {
	console.error("Build check failed. Missing or empty in dist/:");
	problems.forEach((file) => console.error(`  - ${file}`));
	process.exit(1);
}

console.log(`Build check passed: ${expected.length} expected files in dist/.`);
