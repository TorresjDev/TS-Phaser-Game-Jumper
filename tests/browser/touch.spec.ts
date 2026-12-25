import { expect, test as base } from "./helpers/test";
import { Fingers } from "./helpers/fingers";
import type { Box, GamePage, TouchTarget } from "./helpers/gamePage";
import { countShared, EXITS } from "./helpers/resources";

const test = base.extend<{ fingers: Fingers }>({
	fingers: async ({ game }, use) => {
		await use(new Fingers(game));
	},
});

// Chromium imitating a phone. This does not replace testing on a real one.

test.describe("touch controls", { tag: "@input" }, () => {
	test("left and right move the player, who stops on release", async ({ game, fingers }) => {
		const { x } = await game.openAndStart();
		await fingers.hold("rightButton");
		await expect
			.poll(async () => (await game.state()).x, { message: "moves right" })
			.toBeGreaterThan(x + 40);
		await fingers.lift();
		await game.expectState({ velocityX: 0 });
		await fingers.hold("leftButton");
		await game.expectState({ velocityX: -160 });
		await fingers.lift();
		await game.expectState({ velocityX: 0 });
	});

	test("two fingers run and jump at the same time", async ({ game, fingers }) => {
		await game.openAndStart();
		await game.page.waitForFunction(() => window.testHook.gameScene().player.body!.touching.down);
		const ground = (await game.state()).y;
		await fingers.hold("rightButton", "jumpButton");
		await expect
			.poll(
				async () => {
					const { velocityX, y } = await game.state();
					return velocityX === 160 && y < ground - 40;
				},
				{ message: "moves right while in the air" }
			)
			.toBe(true);
		await fingers.lift();
	});

	test("pausing, resuming and restarting work with taps", async ({ game, fingers }) => {
		await game.openAndStart();
		await game.press("PAUSE");
		await game.expectState({ paused: true });
		await game.press("RESUME");
		await game.expectState({ paused: false });
		await game.press("PAUSE");
		await game.expectState({ paused: true });
		expect(await game.newRun(() => game.press("RESTART"))).toMatchObject({
			score: 0,
			lives: 3,
			paused: false,
		});
		await fingers.hold("rightButton");
		await game.expectState({ velocityX: 160 }, "the controls should work in the new run");
		await fingers.lift();
	});
});

/** What the controls tell the game right now. */
const held = (game: GamePage) =>
	game.page.evaluate(() => {
		const { isLeft, isRight, isJump } = window.testHook.gameScene().mobileControls!;
		return { isLeft, isRight, isJump };
	});
const NOTHING_HELD = { isLeft: false, isRight: false, isJump: false };

/** Checks the speed after the game has had time to react, so an old speed cannot pass. */
const expectSpeed = async (game: GamePage, velocityX: number, message: string): Promise<void> => {
	await game.letGameRun(100);
	expect((await game.state()).velocityX, message).toBe(velocityX);
};

/** A spot in the middle of the game, where there is no control. */
const openSpot = (game: GamePage) => game.toPagePosition({ x: 512, y: 400 });

test.describe("several fingers", { tag: "@input" }, () => {
	for (const [name, control, speed] of [
		["left", "leftButton", -160],
		["right", "rightButton", 160],
	] as const) {
		test(`two fingers on ${name}: moves until the last one lifts`, async ({ game, fingers }) => {
			await game.openAndStart();
			for (const [first, last] of [
				[1, 2],
				[2, 1],
			]) {
				await fingers.press(1, control);
				await fingers.press(2, control);
				await expectSpeed(game, speed, "both fingers down");
				await fingers.release(first);
				await expectSpeed(game, speed, `finger ${last} is still down`);
				await fingers.release(last);
				await expectSpeed(game, 0, "no finger is down");
			}
		});
	}

	test("two fingers on jump: held until the last one lifts", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "jumpButton");
		await fingers.press(2, "jumpButton");
		await fingers.release(1);
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isJump: true });
		await fingers.release(2);
		expect(await held(game)).toEqual(NOTHING_HELD);
	});

	test("moving and jumping do not end each other", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "rightButton");
		for (let jump = 0; jump < 3; jump++) {
			await game.page.waitForFunction(() => window.testHook.gameScene().player.body!.touching.down);
			await fingers.press(2, "jumpButton");
			await expect.poll(async () => (await game.state()).velocityY).toBeLessThan(-50);
			await fingers.release(2);
			expect(await held(game)).toEqual({ ...NOTHING_HELD, isRight: true });
			await expectSpeed(game, 160, "still moving after letting go of jump");
		}
		await fingers.press(2, "jumpButton");
		await fingers.release(1);
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isJump: true });
		await expectSpeed(game, 0, "stopped");
		await fingers.release(2);
		expect(await held(game)).toEqual(NOTHING_HELD);
	});

	test("left wins while both directions are held", async ({ game, fingers }) => {
		await game.openAndStart();
		for (const [first, second] of [
			["leftButton", "rightButton"],
			["rightButton", "leftButton"],
		] as const) {
			await fingers.press(1, first);
			await fingers.press(2, second);
			await expectSpeed(game, -160, "left wins");
			await fingers.release(first === "leftButton" ? 1 : 2);
			await expectSpeed(game, 160, "right is still held");
			await fingers.lift();
			await expectSpeed(game, 0, "stopped");
		}
	});

	test("touches the phone takes away do not stay held", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.hold("rightButton", "jumpButton");
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isRight: true, isJump: true });
		await fingers.cancel();
		expect(await held(game)).toEqual(NOTHING_HELD);
		await expectSpeed(game, 0, "stopped");
		// Phaser tries to prevent an event that cannot be prevented. Chromium says so, once, and
		// nothing else may be reported.
		await expect.poll(() => game.problems).toHaveLength(1);
		expect(game.problems.pop()).toMatch(/^Console: Ignored attempt to cancel a touchcancel event/);
	});
});

test.describe("sliding", { tag: "@input" }, () => {
	for (const steps of [1, 12]) {
		test(`between left and right changes direction, in ${steps} step(s)`, async ({
			game,
			fingers,
		}) => {
			await game.openAndStart();
			await fingers.press(1, "leftButton");
			await expectSpeed(game, -160, "left");
			await fingers.slide(1, "rightButton", steps);
			await expectSpeed(game, 160, "slid to right");
			await fingers.slide(1, "leftButton", steps);
			await expectSpeed(game, -160, "slid back to left");
			await fingers.release(1);
			await expectSpeed(game, 0, "stopped");
		});
	}

	test("off the controls stops, and back on continues", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "rightButton");
		await fingers.press(2, "jumpButton");
		await fingers.slide(1, await openSpot(game));
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isJump: true });
		await expectSpeed(game, 0, "off the controls");
		await fingers.slide(1, "rightButton");
		await expectSpeed(game, 160, "back on the control");
		await fingers.lift();
		expect(await held(game)).toEqual(NOTHING_HELD);
	});

	test("out of the canvas stops, for each finger", async ({ game, fingers }) => {
		await game.openAndStart();
		await game.turn(390, 844);
		const below = { x: 60, y: 800 };
		await fingers.press(1, "rightButton");
		await fingers.press(2, "jumpButton");
		await fingers.slide(1, below);
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isJump: true });
		await fingers.slide(2, { x: 330, y: 800 });
		expect(await held(game)).toEqual(NOTHING_HELD);
		await fingers.slide(1, "leftButton");
		await expectSpeed(game, -160, "back in the canvas");
		await fingers.slide(1, below);
		await expectSpeed(game, 0, "out again");
		await fingers.lift();
		expect(await held(game)).toEqual(NOTHING_HELD);
	});

	test("onto a control from elsewhere does nothing", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, await openSpot(game));
		for (const control of ["leftButton", "rightButton", "jumpButton"] as const) {
			await fingers.slide(1, control, 4);
			expect(await held(game), control).toEqual(NOTHING_HELD);
		}
		await fingers.slide(1, "pauseButton", 4);
		await fingers.release(1);
		await fingers.press(1, "jumpButton");
		await fingers.slide(1, "pauseButton", 4);
		await fingers.release(1);
		await game.letGameRun(100);
		await game.expectState({ paused: false });
	});

	test("quick changes of direction leave nothing held", async ({ game, fingers }) => {
		await game.openAndStart();
		const left = await center(game, "leftButton");
		const right = await center(game, "rightButton");
		const jump = await center(game, "jumpButton");
		for (let round = 0; round < 10; round++) {
			await fingers.press(1, left);
			await fingers.slide(1, right);
			await fingers.press(2, left);
			await fingers.release(1);
			await fingers.slide(2, right);
			await fingers.press(3, jump);
			await fingers.release(2);
			await fingers.release(3);
		}
		expect(await held(game)).toEqual(NOTHING_HELD);
		await expectSpeed(game, 0, "stopped");
		await fingers.press(1, "rightButton");
		await expectSpeed(game, 160, "the controls still work");
		await fingers.release(1);
		await expectSpeed(game, 0, "stopped again");
	});
});

test.describe("held fingers when the game changes", { tag: "@input" }, () => {
	test("lifting a finger while paused stops the player", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "rightButton");
		await expectSpeed(game, 160, "moving");
		await fingers.press(2, "pauseButton");
		await fingers.release(2);
		await game.expectState({ paused: true });
		await fingers.release(1);
		await game.press("RESUME");
		await game.expectState({ paused: false });
		await expectSpeed(game, 0, "nothing is held any more");
		expect(await held(game)).toEqual(NOTHING_HELD);
	});

	test("a finger held through a pause still moves the player", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "rightButton");
		await fingers.press(2, "pauseButton");
		await fingers.release(2);
		await game.expectState({ paused: true });
		await game.letGameRun(100);
		await fingers.press(2, await game.toPagePosition({ x: 512, y: 589 }));
		await game.expectState({ paused: false });
		await fingers.release(2);
		await expectSpeed(game, 160, "still held");
		await fingers.release(1);
		await expectSpeed(game, 0, "stopped");
	});

	test("a finger held through a restart does nothing until it lifts", async ({ game, fingers }) => {
		await game.openAndStart();
		await fingers.press(1, "rightButton");
		await fingers.press(2, "pauseButton");
		await fingers.release(2);
		await game.expectState({ paused: true });
		await game.letGameRun(100);
		const restart = await game.toPagePosition({ x: 292, y: 589 });
		await game.newRun(() => fingers.press(2, restart));
		await game.letGameRun(100);
		// Real fingers never rest completely.
		const { x, y } = await center(game, "rightButton");
		await fingers.slide(1, { x: x + 2, y: y - 2 });
		await fingers.slide(2, "rightButton");
		await expectSpeed(game, 0, "the new run starts standing still");
		await fingers.release(2);
		await fingers.release(1);
		await fingers.press(1, "rightButton");
		await expectSpeed(game, 160, "a new touch works");
		await fingers.release(1);
		await expectSpeed(game, 0, "stopped");
	});

	test("turning the phone with a finger down leaves nothing held", async ({ game, fingers }) => {
		await game.openAndStart();
		for (const [width, height] of [
			[390, 844],
			[844, 390],
		]) {
			await fingers.press(1, "rightButton");
			await expectSpeed(game, 160, "moving");
			await game.turn(width, height);
			await fingers.release(1);
			await expectSpeed(game, 0, "stopped");
			expect(await held(game)).toEqual(NOTHING_HELD);
			await fingers.press(1, "leftButton");
			await fingers.slide(1, "rightButton");
			await expectSpeed(game, 160, "works in the new place");
			await fingers.release(1);
			await expectSpeed(game, 0, "stopped again");
		}
	});
});

test.describe("several fingers on PAUSE", { tag: "@input" }, () => {
	test.use({ viewport: { width: 320, height: 568 } });

	/** Two spots on PAUSE, as far apart as two fingertips. */
	const pauseSpots = async (game: GamePage) => {
		const { x, y, width, height } = (await game.touchTargets()).pauseButton;
		return [
			{ x: x + width * 0.25, y: y + height * 0.25 },
			{ x: x + width * 0.75, y: y + height * 0.75 },
		];
	};
	/**
	 * Taps a button of the pause menu while other fingers stay down. game.press() cannot do that:
	 * after its tap, Chromium no longer tells the page when the other fingers lift.
	 */
	const tapMenu = async (game: GamePage, fingers: Fingers, x: number): Promise<void> => {
		// The menu reacts to touch one frame after it opens.
		await game.letGameRun(100);
		await fingers.press(4, await game.toPagePosition({ x, y: 589 }));
		await fingers.release(4);
	};
	const [RESTART, RESUME] = [292, 512];
	const isPaused = async (game: GamePage) => (await game.state()).paused;

	for (const name of ["together", "one after the other"]) {
		for (const [first, last] of [
			[0, 1],
			[1, 0],
		]) {
			test(`${name}, finger ${first} lifts first: pauses once and stays paused`, async ({
				game,
				fingers,
			}) => {
				await game.openAndStart();
				const spots = await pauseSpots(game);
				if (name === "together") {
					await fingers.hold(...spots);
				} else {
					await fingers.press(0, spots[0]);
					expect(await isPaused(game), "the first finger pauses").toBe(true);
					await game.letGameRun(300);
					await fingers.press(1, spots[1]);
				}
				expect(await isPaused(game), "paused with both fingers down").toBe(true);

				// More than a second, so the clock would show it if it were running.
				const paused = await game.state();
				await game.letGameRun(1_200);
				expect(await game.state(), "nothing moves while both are down").toEqual(paused);
				await fingers.release(first);
				expect(await isPaused(game), "one finger lifted").toBe(true);
				await fingers.release(last);
				await game.letGameRun(1_200);
				expect(await game.state(), "nothing moves after both lifted").toEqual(paused);

				await game.press("RESUME");
				await game.expectState({ paused: false });
				await expect
					.poll(async () => (await game.state()).timeLeft, { message: "the clock runs again" })
					.toBeLessThan(paused.timeLeft);
				await game.press("PAUSE");
				await game.expectState({ paused: true });
				await game.press("PAUSE");
				await game.expectState({ paused: false });
			});
		}
	}

	test("a finger that comes back while the other stays changes nothing", async ({
		game,
		fingers,
	}) => {
		await game.openAndStart();
		const spots = await pauseSpots(game);
		await fingers.press(1, spots[0]);
		for (let tap = 0; tap < 3; tap++) {
			await fingers.press(2, spots[1]);
			await fingers.release(2);
			expect(await isPaused(game), "finger 1 is still down").toBe(true);
		}
		await fingers.release(1);
		await fingers.press(1, spots[0]);
		expect(await isPaused(game), "a new press on PAUSE resumes").toBe(false);
		await fingers.press(2, spots[1]);
		expect(await isPaused(game), "and also counts once").toBe(false);
		await fingers.lift();
		expect(await isPaused(game)).toBe(false);
	});

	test("PAUSE works after RESUME, even with a finger still on it", async ({ game, fingers }) => {
		await game.openAndStart();
		const spots = await pauseSpots(game);
		await fingers.press(1, spots[0]);
		await tapMenu(game, fingers, RESUME);
		expect(await isPaused(game), "RESUME works with a finger on PAUSE").toBe(false);
		await fingers.press(2, spots[1]);
		expect(await isPaused(game), "pauses again").toBe(true);
		await fingers.release(2);
		await fingers.press(2, spots[1]);
		expect(await isPaused(game), "finger 1 is still down").toBe(true);
		await fingers.lift();
		expect(await isPaused(game)).toBe(true);
	});

	test("a finger that left PAUSE for a control does not block it", async ({ game, fingers }) => {
		await game.openAndStart();
		const spots = await pauseSpots(game);
		await fingers.press(1, spots[0]);
		await fingers.release(1);
		expect(await isPaused(game)).toBe(true);
		// The same finger now holds something else, so this is a new press.
		await fingers.press(1, "rightButton");
		await fingers.press(2, spots[1]);
		expect(await isPaused(game), "a new press on PAUSE resumes").toBe(false);
		await fingers.release(2);
		await expectSpeed(game, 160, "finger 1 moves the player");
		await fingers.release(1);
		await expectSpeed(game, 0, "stopped");
	});

	test("a finger held on PAUSE through a restart is forgotten", async ({ game, fingers }) => {
		await game.openAndStart();
		const spots = await pauseSpots(game);
		await fingers.press(1, spots[0]);
		await fingers.press(2, spots[1]);
		await fingers.release(2);
		expect(await isPaused(game)).toBe(true);
		await game.newRun(() => tapMenu(game, fingers, RESTART));
		await game.letGameRun(100);
		expect(await isPaused(game), "the new run is not paused").toBe(false);
		for (const paused of [true, false, true]) {
			await fingers.press(2, spots[1]);
			await fingers.release(2);
			expect(await isPaused(game), "finger 1 does not count in the new run").toBe(paused);
		}
		await fingers.release(1);
		expect(await isPaused(game)).toBe(true);
	});

	test("two fingers pause while a third keeps holding right", async ({ game, fingers }) => {
		await game.openAndStart();
		const spots = await pauseSpots(game);
		await fingers.press(3, "rightButton");
		await expectSpeed(game, 160, "moving");
		await fingers.press(1, spots[0]);
		await fingers.press(2, spots[1]);
		expect(await isPaused(game)).toBe(true);
		const { x } = await game.state();
		await game.letGameRun(300);
		expect((await game.state()).x, "stands still while paused").toBe(x);
		expect(await held(game)).toEqual({ ...NOTHING_HELD, isRight: true });
		await fingers.release(1);
		await fingers.release(2);
		expect(await isPaused(game)).toBe(true);
		await tapMenu(game, fingers, RESUME);
		expect(await isPaused(game)).toBe(false);
		await expectSpeed(game, 160, "right is still held");
		await fingers.release(3);
		await expectSpeed(game, 0, "stopped");
	});
});

const center = async (game: GamePage, target: TouchTarget) => {
	const { x, y, width, height } = (await game.touchTargets())[target];
	return { x: x + width / 2, y: y + height / 2 };
};

/** The part of the page that looks different while a finger is on the control. */
const drawnBox = async (game: GamePage, fingers: Fingers, target: TouchTarget): Promise<Box> => {
	const box = (await game.touchTargets())[target];
	const canvas = (await game.page.locator("canvas").boundingBox())!;
	const left = Math.max(canvas.x, Math.floor(box.x - 8));
	const top = Math.max(canvas.y, Math.floor(box.y - 8));
	const clip = {
		x: left,
		y: top,
		width: Math.min(canvas.x + canvas.width, Math.ceil(box.x + box.width + 8)) - left,
		height: Math.min(canvas.y + canvas.height, Math.ceil(box.y + box.height + 8)) - top,
	};
	const picture = async () => (await game.page.screenshot({ clip })).toString("base64");
	const before = await picture();
	await fingers.press(1, target);
	await game.letGameRun(50);
	const during = await picture();
	await fingers.release(1);
	const part = await game.page.evaluate(
		async (pictures) => {
			const [a, b] = await Promise.all(
				pictures.map(async (data) => {
					const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
					const image = await createImageBitmap(blob);
					const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
					context.drawImage(image, 0, 0);
					return context.getImageData(0, 0, image.width, image.height);
				})
			);
			const xs: number[] = [];
			const ys: number[] = [];
			for (let i = 0; i < a.data.length; i += 4) {
				const change = [0, 1, 2].reduce(
					(sum, c) => sum + Math.abs(a.data[i + c] - b.data[i + c]),
					0
				);
				if (change > 20) {
					xs.push((i / 4) % a.width);
					ys.push(Math.floor(i / 4 / a.width));
				}
			}
			const range = (list: number[], size: number) => {
				const from = list.reduce((x, y) => Math.min(x, y), Infinity);
				const to = list.reduce((x, y) => Math.max(x, y), -Infinity) + 1;
				return { from: from / size, length: (to - from) / size };
			};
			return { x: range(xs, a.width), y: range(ys, a.height) };
		},
		[before, during]
	);
	return {
		x: clip.x + part.x.from * clip.width,
		y: clip.y + part.y.from * clip.height,
		width: part.x.length * clip.width,
		height: part.y.length * clip.height,
	};
};

for (const [name, width, height] of [
	["small phone, portrait", 320, 568],
	["small phone, landscape", 568, 320],
	["phone, portrait", 390, 844],
	["phone, landscape", 844, 390],
	["large phone, portrait", 430, 932],
	["large phone, landscape", 932, 430],
	["tablet, portrait", 768, 1024],
	["tablet, landscape", 1024, 768],
] as const) {
	test.describe(`${name} (${width} x ${height})`, { tag: "@input" }, () => {
		test.use({ viewport: { width, height } });

		test("every control is at least 48 pixels, apart from the others", async ({ game }) => {
			await game.openAndStart();
			const targets = await game.touchTargets();
			const canvas = (await game.page.locator("canvas").boundingBox())!;
			const entries = Object.entries(targets);
			for (const [target, box] of entries) {
				test.info().annotations.push({
					type: target,
					description: `${box.width.toFixed(1)} x ${box.height.toFixed(1)} CSS pixels`,
				});
				// 0.01 allows for rounding in the calculation, not for smaller controls.
				expect.soft(box.width, `${target} width`).toBeGreaterThanOrEqual(47.99);
				expect.soft(box.height, `${target} height`).toBeGreaterThanOrEqual(47.99);
				expect.soft(box.x, `${target} left edge`).toBeGreaterThanOrEqual(canvas.x);
				expect.soft(box.y, `${target} top edge`).toBeGreaterThanOrEqual(canvas.y);
				const right = canvas.x + canvas.width;
				const bottom = canvas.y + canvas.height;
				expect.soft(box.x + box.width, `${target} right edge`).toBeLessThanOrEqual(right);
				expect.soft(box.y + box.height, `${target} bottom edge`).toBeLessThanOrEqual(bottom);
			}
			entries.forEach(([nameA, a], index) => {
				for (const [nameB, b] of entries.slice(index + 1)) {
					const gap = Math.max(
						b.x - (a.x + a.width),
						a.x - (b.x + b.width),
						b.y - (a.y + a.height),
						a.y - (b.y + b.height)
					);
					expect.soft(gap, `space between ${nameA} and ${nameB}`).toBeGreaterThan(2);
				}
			});
			const { pauseButton, jumpButton } = targets;
			expect(
				jumpButton.y - (pauseButton.y + pauseButton.height),
				"PAUSE should be more than a finger away from jump"
			).toBeGreaterThan(48);
		});

		test("the controls react exactly where they are drawn", async ({ game, fingers }) => {
			await game.openAndStart();
			// Away from the controls, so that the player is not in the pictures.
			await fingers.press(1, "rightButton");
			await expect.poll(async () => (await game.state()).x).toBeGreaterThan(540);
			await fingers.release(1);

			for (const [target, flag] of [
				["leftButton", "isLeft"],
				["rightButton", "isRight"],
				["jumpButton", "isJump"],
			] as const) {
				const drawn = await drawnBox(game, fingers, target);
				const area = (await game.touchTargets())[target];
				for (const key of ["x", "y", "width", "height"] as const) {
					expect(Math.abs(drawn[key] - area[key]), `${target} ${key}`).toBeLessThan(2);
				}
				for (const { x, y, inside } of probes(drawn)) {
					await fingers.press(1, { x, y });
					expect(await held(game), `${target} at ${x}, ${y}`).toEqual({
						...NOTHING_HELD,
						[flag]: inside,
					});
					await fingers.release(1);
				}
			}

			const { pauseButton } = await game.touchTargets();
			for (const { x, y, inside } of probes(pauseButton)) {
				await fingers.press(1, { x, y });
				await fingers.release(1);
				expect((await game.state()).paused, `PAUSE at ${x}, ${y}`).toBe(inside);
				if (inside) {
					await game.page.keyboard.press("Escape");
					await game.expectState({ paused: false });
				}
			}
		});

		test("moving, jumping, pausing and restarting work", async ({ game, fingers }) => {
			await game.openAndStart();
			await fingers.press(1, "leftButton");
			await fingers.slide(1, "rightButton", 3);
			await fingers.press(2, "rightButton");
			await fingers.release(1);
			await expectSpeed(game, 160, "finger 2 is still down");
			await fingers.press(1, "jumpButton");
			await expect.poll(async () => (await game.state()).velocityY).toBeLessThan(-50);
			await fingers.release(1);
			await expectSpeed(game, 160, "still moving after the jump");
			await fingers.press(1, "pauseButton");
			await fingers.lift();
			await game.expectState({ paused: true });
			await game.press("RESUME");
			await game.expectState({ paused: false });
			await expectSpeed(game, 0, "nothing is held after the pause");
			await game.press("PAUSE");
			await game.expectState({ paused: true });
			await game.newRun(() => game.press("RESTART"));
			await expectSpeed(game, 0, "nothing is held in the new run");
			await fingers.press(1, "leftButton");
			await expectSpeed(game, -160, "the controls work in the new run");
			await fingers.release(1);
			await expectSpeed(game, 0, "stopped");
		});
	});
}

/** Just inside two opposite corners, where the control should react, and just outside each side. */
function probes({ x, y, width, height }: Box): { x: number; y: number; inside: boolean }[] {
	const [right, bottom, middleX, middleY] = [x + width, y + height, x + width / 2, y + height / 2];
	return [
		{ x: x + 2, y: y + 2, inside: true },
		{ x: right - 2, y: bottom - 2, inside: true },
		{ x: x - 2, y: middleY, inside: false },
		{ x: right + 2, y: middleY, inside: false },
		{ x: middleX, y: y - 2, inside: false },
		{ x: middleX, y: bottom + 2, inside: false },
	];
}

test("the controls never cover the player, coins or bombs", async ({ game }) => {
	await game.openAndStart();
	const covering = await game.page.evaluate(() => {
		const { children, player, coins, bombs, mobileControls } = window.testHook.gameScene();
		const bomb = bombs.create(600, 100, "bomb") as Phaser.GameObjects.GameObject;
		const controls = children.list.filter(
			(object) =>
				Object.values(mobileControls!).includes(object as Phaser.GameObjects.Graphics) ||
				(object as Phaser.GameObjects.Text).text === "PAUSE"
		);
		// Phaser draws the list from first to last once it is sorted by depth.
		children.queueDepthSort();
		children.depthSort();
		const lastControl = Math.max(...controls.map((object) => children.list.indexOf(object)));
		return {
			controls: controls.length,
			behindControls: [player, coins.getChildren()[0], bomb].map(
				(object) => children.list.indexOf(object) < lastControl
			),
		};
	});
	// Left, right and jump, and the box and label of PAUSE.
	expect(covering).toEqual({ controls: 5, behindControls: [false, false, false] });
});

test.describe("old touch controls", () => {
	// Where the canvas and buttons end up after turning a phone is checked in rotation.spec.ts.
	test("turning the phone after leaving runs causes no errors", async ({
		game,
		arrange,
		fingers,
	}) => {
		test.setTimeout(60_000);
		const turnTwice = async (): Promise<void> => {
			await game.resize(390, 844);
			await game.resize(844, 390);
		};

		await game.openAndStart();
		for (const [name, { leave, startAgain }] of Object.entries(EXITS)) {
			await leave(game, arrange);
			await turnTwice();
			await startAgain(game);
			await turnTwice();
			expect(game.problems, `after leaving with ${name}`).toEqual([]);
		}

		await fingers.hold("rightButton");
		await game.expectState({ velocityX: 160 });
		// A finger held through a restart should not keep the new player moving.
		await game.newRun(() => arrange.restartScene());
		await game.letGameRun(200);
		await game.expectState({ velocityX: 0 });
		await fingers.lift();
	});

	test("stop listening to the page after every way of leaving a run", async ({ game, arrange }) => {
		test.setTimeout(60_000);
		const devtools = await game.page.context().newCDPSession(game.page);
		const touchListeners = async (): Promise<number> => {
			const { result } = await devtools.send("Runtime.evaluate", {
				expression: 'document.querySelector("canvas")',
			});
			const { listeners } = await devtools.send("DOMDebugger.getEventListeners", {
				objectId: result.objectId!,
			});
			return listeners.filter(({ type }) => type === "touchmove").length;
		};
		await game.open();
		// Phaser's own.
		const withoutControls = await touchListeners();
		await game.newRun(() => game.press("START GAME"));
		expect(await touchListeners()).toBe(withoutControls + 1);
		for (const [name, { leave, startAgain }] of Object.entries(EXITS)) {
			await leave(game, arrange);
			if (name !== "Pause > Restart") {
				expect(await touchListeners(), `after leaving with ${name}`).toBe(withoutControls);
			}
			await startAgain(game);
			expect(await touchListeners(), `in the run after ${name}`).toBe(withoutControls + 1);
		}
	});

	test("are removed together with the Game scene", async ({ game }) => {
		await game.openAndStart();
		await game.page.evaluate(() => {
			window.testHook.game.scene.remove("Game");
		});
		await expect
			.poll(() => countShared(game))
			.toMatchObject({ touchControls: 0, staleTouchControls: 0 });
	});
});

for (const [name, viewport] of [
	["landscape", { width: 844, height: 390 }],
	["portrait", { width: 390, height: 844 }],
] as const) {
	test.describe(`phone held in ${name}`, { tag: "@input" }, () => {
		test.use({ viewport });

		test("the whole game fits, with the controls on screen", async ({ game }) => {
			await game.openAndStart();
			await game.expectFitted();
			const box = (await game.page.locator("canvas").boundingBox())!;
			expect(box.width).toBeGreaterThan(300);
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
			expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);

			await game.expectControlsVisible();
		});
	});
}
