import { expect, test as base } from "./helpers/test";
import { Fingers } from "./helpers/fingers";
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

			const controls = await game.page.evaluate(() =>
				(["leftButton", "rightButton", "jumpButton"] as const).map((key) => {
					const { x, y, visible } = window.testHook.gameScene().mobileControls![key];
					return visible && x >= 0 && y >= 0 && x + 80 <= 1024 && y + 80 <= 768;
				})
			);
			expect(controls, "left, right and jump should be visible").toEqual([true, true, true]);
		});
	});
}
