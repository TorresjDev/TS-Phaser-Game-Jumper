import type { Page } from "@playwright/test";
import { Fingers } from "./helpers/fingers";
import type { GamePage } from "./helpers/gamePage";
import { countInScene, countShared, recordSounds } from "./helpers/resources";
import { expect, test } from "./helpers/test";

// Chromium imitating a phone that is turned. This does not replace testing on a real one.

const PORTRAIT = [390, 844] as const;
const LANDSCAPE = [844, 390] as const;

/** Portrait sizes in CSS pixels. Each one is also turned to landscape. */
const SIZES = [
	[320, 568],
	[375, 667],
	[390, 844],
	[430, 932],
	[768, 1024],
	// The same phone as above, with the browser's own bars taking space.
	[390, 664],
	[340, 844],
] as const;

/** The current run, to show later that it is still the same one. */
const rememberRun = (page: Page) =>
	page.evaluate(() => {
		window.testHook.previousRun = window.testHook.gameScene().run;
	});
const isSameRun = (page: Page) =>
	page.evaluate(() => window.testHook.gameScene().run === window.testHook.previousRun);

const count = async (game: GamePage) => ({
	...(await countShared(game)),
	...(await countInScene(game)),
});

/** Phaser looks for size changes every half second, so this covers two of those checks. */
const expectNoMoreResizing = async (game: GamePage): Promise<void> => {
	await game.page.evaluate(() => {
		const counter = window as { resizes?: number };
		counter.resizes = 0;
		window.testHook.game.scale.on("resize", () => (counter.resizes! += 1));
	});
	await game.letGameRun(1_200);
	const resizes = await game.page.evaluate(() => (window as { resizes?: number }).resizes);
	expect(resizes, "the game should stop resizing once it fits").toBe(0);
};

/** Gives the game this much space, or with "" the normal space again. Phaser may not be told. */
const setSpace = (page: Page, css: string, tellPhaser = true) =>
	page.evaluate(
		([style, tell]) => {
			document.getElementById("app")!.style.cssText = style as string;
			if (tell) {
				window.dispatchEvent(new Event("resize"));
			}
		},
		[css, tellPhaser]
	);

/** Ways to leave the game without any space, as a page around it or a browser might. */
const NO_SPACE = ["height: 0", "width: 0", "width: 0; height: 0", "display: none"];

test.describe("turning the phone", () => {
	test(
		"the game fits every phone and tablet size, both ways",
		{ tag: "@input" },
		async ({ game }) => {
			await game.openAndStart();
			await rememberRun(game.page);
			for (const [short, long] of SIZES) {
				await game.turn(short, long);
				await game.expectControlsVisible();
				await game.turn(long, short);
				await game.expectControlsVisible();
			}
			await game.expectScene("Game");
			expect(await isSameRun(game.page)).toBe(true);
		}
	);

	test("the touch controls still match what is on screen", { tag: "@input" }, async ({ game }) => {
		test.setTimeout(60_000);
		const fingers = new Fingers(game);
		await game.openAndStart();
		for (const [width, height] of [PORTRAIT, LANDSCAPE, PORTRAIT]) {
			await game.turn(width, height);
			await game.page.waitForFunction(() => window.testHook.gameScene().player.body!.touching.down);
			const ground = (await game.state()).y;
			await fingers.hold("rightButton", "jumpButton");
			await expect
				.poll(async () => {
					const { velocityX, y } = await game.state();
					return velocityX === 160 && y < ground - 10;
				})
				.toBe(true);
			await fingers.lift();
			await fingers.hold("leftButton");
			await game.expectState({ velocityX: -160 });
			await fingers.lift();
			await game.expectState({ velocityX: 0 });
			await game.press("PAUSE");
			await game.expectState({ paused: true });
			await game.press("RESUME");
			await game.expectState({ paused: false });
		}
	});

	test("works on every screen and changes nothing in the run", async ({ game, arrange }) => {
		test.setTimeout(60_000);
		const turnTwice = async (): Promise<void> => {
			await game.turn(...PORTRAIT);
			await game.turn(...LANDSCAPE);
			await game.turn(...PORTRAIT);
		};
		const fingers = new Fingers(game);
		game.answerInitials("ACE");

		await game.open();
		await turnTwice();
		await game.press("SETTINGS");
		await game.expectLabel("STARTING LIVES");
		await turnTwice();
		await game.expectLabel("STARTING LIVES");
		await game.press("X");
		await game.press("LEADERBOARD");
		await game.expectScene("Leaderboard");
		await turnTwice();
		await game.press("BACK TO MENU");
		await game.expectScene("MainMenu");

		await game.newRun(() => game.press("START GAME"));
		await turnTwice();
		const played = await recordSounds(game);
		await arrange.collectCoins(0);
		await arrange.playerOnGround();
		await game.page.waitForFunction(() => window.testHook.gameScene().player.body!.touching.down);
		const ground = (await game.state()).y;
		await rememberRun(game.page);
		await fingers.hold("jumpButton");
		await expect.poll(async () => (await game.state()).y).toBeLessThan(ground - 10);
		await fingers.lift();
		await turnTwice();
		expect(await isSameRun(game.page)).toBe(true);
		await game.expectState({ score: 10, lives: 3, ended: false });

		await game.press("PAUSE");
		await game.expectState({ paused: true });
		const paused = await game.state();
		await turnTwice();
		expect(await game.state(), "nothing moves while paused").toEqual(paused);
		await game.press("RESUME");
		await game.expectState({ paused: false });

		// Turns during the short pause between the last hit and Game Over.
		await arrange.fatalHit();
		await turnTwice();
		await game.expectScene("GameOver");
		await game.expectLabel("1. ACE - 10");
		await turnTwice();
		expect(await game.savedScores()).toEqual(["ACE 10"]);
		expect(game.prompts).toBe(1);
		expect(await played()).toEqual(["collectSound", "explosionSound"]);

		expect(await game.newRun(() => game.press("PLAY AGAIN"))).toMatchObject({ score: 0, lives: 3 });
		await game.turn(...LANDSCAPE);
		await arrange.fatalHit();
		await game.expectScene("GameOver");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
		await turnTwice();
	});

	test("works while the game is still loading", { tag: "@input" }, async ({ game }) => {
		let finishLoading = (): void => {};
		const held = new Promise<void>((resolve) => {
			finishLoading = resolve;
		});
		await game.page.route("**/coin.png", async (route) => {
			await held;
			await route.continue();
		});
		const asked = game.page.waitForRequest("**/coin.png");
		const opening = game.open();
		await asked;
		await game.turn(...PORTRAIT);
		await game.turn(...LANDSCAPE);
		await game.turn(...PORTRAIT);
		finishLoading();
		await opening;
		await game.expectFitted();
		await game.press("START GAME");
		await game.expectScene("Game");
	});

	test("60 quick turns leave nothing behind", { tag: "@input" }, async ({ game }) => {
		await game.openAndStart();
		await game.press("PAUSE");
		await game.expectState({ paused: true });
		await rememberRun(game.page);
		const before = { ...(await count(game)), ...(await game.state()) };
		for (let turn = 0; turn < 60; turn++) {
			// Every fifth turn waits for the game, the others follow each other at once.
			const [width, height] = turn % 2 ? LANDSCAPE : PORTRAIT;
			await (turn % 5 === 4
				? game.turn(width, height)
				: game.page.setViewportSize({ width, height }));
		}
		await game.expectFitted();
		expect({ ...(await count(game)), ...(await game.state()) }).toEqual(before);
		expect(await isSameRun(game.page)).toBe(true);

		await expectNoMoreResizing(game);
		await game.press("RESUME");
		await game.expectState({ paused: false });
	});

	test(
		"the game stays clear of the notch and rounded corners",
		{ tag: "@input" },
		async ({ game }) => {
			const devtools = await game.page.context().newCDPSession(game.page);
			const setInsets = (insets: { top: number; right: number; bottom: number; left: number }) =>
				devtools.send("Emulation.setSafeAreaInsetsOverride", { insets });
			await game.openAndStart();

			const landscape = { top: 0, right: 180, bottom: 21, left: 180 };
			await setInsets(landscape);
			await game.turn(...LANDSCAPE, landscape);
			const portrait = { top: 47, right: 0, bottom: 34, left: 0 };
			await setInsets(portrait);
			await game.turn(...PORTRAIT, portrait);
			// Only the insets change here, as when a phone is turned upside down.
			const uneven = { top: 300, right: 0, bottom: 34, left: 0 };
			await setInsets(uneven);
			await game.expectFitted(uneven);
			await game.press("PAUSE");
			await game.expectState({ paused: true });
		}
	);
});

test.describe("no space for the game", () => {
	test("the game keeps running and comes back", { tag: "@input" }, async ({ game }) => {
		test.setTimeout(60_000);
		const fingers = new Fingers(game);
		await game.openAndStart();
		await rememberRun(game.page);
		for (const css of NO_SPACE) {
			await test.step(css, async () => {
				await setSpace(game.page, css);
				const frame = await game.page.evaluate(() => window.testHook.game.loop.frame);
				await expect
					.poll(() => game.page.evaluate(() => window.testHook.game.loop.frame), {
						message: "the game should keep running",
					})
					.toBeGreaterThan(frame + 5);
				expect(game.problems).toEqual([]);

				// Phaser is not told, so it has to notice the space by itself.
				await setSpace(game.page, "", false);
				await game.expectFitted();
				await fingers.hold("rightButton");
				await game.expectState({ velocityX: 160 });
				await fingers.lift();
				await game.expectState({ velocityX: 0 });
				await game.press("PAUSE");
				await game.expectState({ paused: true });
				await game.press("RESUME");
				await game.expectState({ paused: false });
			});
		}
		expect(await isSameRun(game.page)).toBe(true);
	});

	test("losing the space many times, then turning quickly", { tag: "@input" }, async ({ game }) => {
		await game.openAndStart();
		await game.press("PAUSE");
		await game.expectState({ paused: true });
		const before = { ...(await count(game)), ...(await game.state()) };
		for (let round = 0; round < 24; round++) {
			await setSpace(game.page, NO_SPACE[round % NO_SPACE.length]);
			// Some rounds give Phaser time to notice, the others follow each other at once.
			if (round % 3 === 0) {
				await game.letGameRun(50);
			}
			if (round % 4 === 1) {
				// Turned while there is no space.
				const [width, height] = round % 8 === 1 ? PORTRAIT : LANDSCAPE;
				await game.page.setViewportSize({ width, height });
			}
			await setSpace(game.page, "");
			if (round % 3 !== 1) {
				await game.expectFitted();
			}
		}
		for (const [width, height] of [PORTRAIT, LANDSCAPE, PORTRAIT, LANDSCAPE, PORTRAIT]) {
			await game.page.setViewportSize({ width, height });
		}
		await game.expectFitted();
		expect({ ...(await count(game)), ...(await game.state()) }).toEqual(before);
		await expectNoMoreResizing(game);
		await game.press("RESUME");
		await game.expectState({ paused: false });
	});

	test("sizes that are not whole pixels", { tag: "@input" }, async ({ game }) => {
		await game.openAndStart();
		for (const [width, height] of [
			[333.4, 250.7],
			[200.6, 340.3],
			[480.5, 360.375],
		]) {
			// Less than one pixel first. Nothing can be seen then, but it must not break anything.
			for (const css of ["width: 500.25px; height: 0.5px", "width: 0.5px; height: 300.25px"]) {
				await setSpace(game.page, css);
				await game.letGameRun(50);
			}
			await setSpace(game.page, `width: ${width}px; height: ${height}px`);
			await game.expectFills({ x: 0, y: 0, width, height });
		}
		await setSpace(game.page, "");
		await game.expectFitted();
		await game.press("PAUSE");
		await game.expectState({ paused: true });
	});

	test("the game corrects its size once at most, and never gets stuck", async ({ game }) => {
		await game.open();
		const result = await game.page.evaluate(() => {
			const { scale } = window.testHook.game;
			const app = document.getElementById("app")!;
			const refreshes = (): number => {
				let count = 0;
				const onResize = (): void => {
					count += 1;
				};
				scale.on("resize", onResize);
				try {
					scale.refresh();
				} finally {
					scale.off("resize", onResize);
				}
				return count;
			};
			const fits = refreshes();
			app.style.width = "400px";
			const corrected = refreshes();
			app.style.height = "0";
			const withoutSpace = refreshes();
			app.style.height = "";
			refreshes();

			// A canvas that may not shrink below this size never fits, however often it is corrected.
			scale.displaySize.setMin(2048, 1536);
			const neverFits = refreshes();
			scale.displaySize.setMin(0, 0);
			refreshes();

			// Something else fails during a correction. The next one should still work.
			scale.once("resize", () => {
				throw new Error("from the test");
			});
			app.style.width = "300px";
			let failure = "";
			try {
				scale.refresh();
			} catch (error) {
				failure = (error as Error).message;
			}
			app.style.width = "200px";
			scale.refresh();
			const { width } = scale.canvas.getBoundingClientRect();
			app.style.width = "";
			return { fits, corrected, withoutSpace, neverFits, failure, width };
		});
		expect(result).toEqual({
			fits: 1,
			corrected: 2,
			withoutSpace: 1,
			neverFits: 2,
			failure: "from the test",
			width: 200,
		});
		await game.expectFitted();
	});
});

test.describe("sharper screens", () => {
	test.use({ deviceScaleFactor: 3 });

	test("turning works with 3 pixels per CSS pixel", { tag: "@input" }, async ({ game }) => {
		await game.open();
		await game.turn(...PORTRAIT);
		await game.turn(...LANDSCAPE);
		await game.press("START GAME");
		await game.expectScene("Game");
	});
});
