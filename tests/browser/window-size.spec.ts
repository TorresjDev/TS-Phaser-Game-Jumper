import { expect, test } from "./helpers/test";

const SIZES = [
	[1024, 768],
	[1280, 720],
	[1366, 768],
	[1920, 1080],
	// Unusual windows: very wide, tall and small.
	[1600, 400],
	[500, 900],
	[333, 251],
] as const;

for (const deviceScaleFactor of [1, 2]) {
	test.describe(`desktop window, ${deviceScaleFactor} pixel(s) per CSS pixel`, () => {
		test.use({ deviceScaleFactor, viewport: { width: 1280, height: 720 } });

		test("the game fits and stays clickable in every size", { tag: "@input" }, async ({ game }) => {
			await game.openAndStart();
			await game.expectFitted();
			for (const [width, height] of SIZES) {
				await game.turn(width, height);
				await game.press("PAUSE");
				await game.expectState({ paused: true });
				await game.press("RESUME");
				await game.expectState({ paused: false });
			}
			expect((await game.state()).score).toBe(0);
		});
	});
}
