// Serves the production build in dist/ to the browser tests, under the same path as GitHub Pages.
// Listens on this computer only (127.0.0.1). Playwright starts and stops it.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const BASE_PATH = "/TS-Phaser-Game-Jumper/";
const CONTENT_TYPES = {
	".css": "text/css",
	".html": "text/html",
	".js": "text/javascript",
	".mp3": "audio/mpeg",
	".png": "image/png",
	".svg": "image/svg+xml",
};

const dist = path.resolve(import.meta.dirname, "..", "dist");
const port = Number(process.argv[2]);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
	console.error(
		`Invalid port "${process.argv[2] ?? ""}". Expected an integer between 1 and 65535.`
	);
	process.exit(1);
}

if (!fs.existsSync(path.join(dist, "index.html"))) {
	console.error('No production build found in dist/. Run "npm run build" first.');
	process.exit(1);
}

// Only the files listed here can be requested.
const files = new Map(
	fs
		.readdirSync(dist, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.join(entry.parentPath, entry.name))
		.map((file) => [BASE_PATH + path.relative(dist, file).replaceAll(path.sep, "/"), file])
);
files.set(BASE_PATH, path.join(dist, "index.html"));

const server = http.createServer((request, response) => {
	// Not new URL(): it throws on requests like "//", which would stop the server.
	const [pathname] = request.url.split("?", 1);
	const file = files.get(pathname);
	if (!file) {
		response.writeHead(404).end();
		return;
	}
	response.writeHead(200, {
		"content-type": CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
		"cache-control": "no-store",
	});
	fs.createReadStream(file).pipe(response);
});

server.listen(port, "127.0.0.1");
