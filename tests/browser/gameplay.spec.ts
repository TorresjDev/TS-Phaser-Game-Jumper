import { expect, test } from "./helpers/test";

test.describe("playing with the keyboard", { tag: "@input" }, () => {
	test("a new run starts with 0 points, 3 lives, 45 seconds and 19 coins", async ({ game }) => {
		const state = await game.openAndStart();
		expect(state).toMatchObject({ score: 0, shownScore: "0", lives: 3, coins: 19, bombs: 0 });
		// A very slow computer could lose a second before the first look.
		expect([45, 44]).toContain(state.timeLeft);
		await game.expectLabel("Lives: 3");
	});

	test("the arrow keys move the player, who stops on release", async ({ game }) => {
		const { x } = await game.openAndStart();
		await game.page.keyboard.down("ArrowRight");
		await expect
			.poll(async () => (await game.state()).x, { message: "moves right" })
			.toBeGreaterThan(x + 40);
		await game.page.keyboard.up("ArrowRight");
		await game.expectState({ velocityX: 0 });

		const right = (await game.state()).x;
		await game.page.keyboard.down("ArrowLeft");
		await expect
			.poll(async () => (await game.state()).x, { message: "moves left" })
			.toBeLessThan(right - 40);
		await game.page.keyboard.up("ArrowLeft");
		await game.expectState({ velocityX: 0 });
	});

	test("the up arrow jumps from the ground, and the player lands again", async ({ game }) => {
		await game.openAndStart();
		await game.page.waitForFunction(() => window.testHook.gameScene().player.body!.touching.down);
		const ground = (await game.state()).y;
		await game.page.keyboard.down("ArrowUp");
		await expect
			.poll(async () => (await game.state()).y, { message: "rises" })
			.toBeLessThan(ground - 60);
		await game.page.keyboard.up("ArrowUp");
		await expect
			.poll(async () => (await game.state()).y, { message: "lands" })
			.toBeGreaterThan(ground - 2);
	});

	test("running and jumping collects a first coin worth exactly 10 points", async ({ game }) => {
		await game.openAndStart();
		const firstScore = game.page.waitForFunction(() => {
			const { run, scoreText } = window.testHook.gameScene();
			return run.score > 0 && { score: run.score, shown: scoreText.text };
		});
		await game.page.keyboard.down("ArrowRight");
		await game.page.keyboard.down("ArrowUp");
		try {
			expect(await (await firstScore).jsonValue()).toEqual({ score: 10, shown: "10" });
			expect((await game.state()).coins).toBe(18);
		} finally {
			await game.page.keyboard.up("ArrowRight");
			await game.page.keyboard.up("ArrowUp");
		}
	});

	test("Escape pauses the clock and the player, and RESUME continues", async ({ game }) => {
		await game.openAndStart();
		await game.page.keyboard.press("Escape");
		await game.expectLabel("PAUSED");
		const paused = await game.state();
		await game.page.keyboard.down("ArrowRight");
		await game.letGameRun(1_500);
		expect(await game.state(), "nothing should change while paused").toEqual(paused);

		await game.press("RESUME");
		await game.expectNoLabel("PAUSED");
		await expect
			.poll(async () => (await game.state()).x, { message: "moves again" })
			.toBeGreaterThan(paused.x + 20);
		await expect
			.poll(async () => (await game.state()).timeLeft, { message: "the clock runs again" })
			.toBeLessThan(paused.timeLeft);
	});

	test("clicking PAUSE pauses, and clicking it again resumes", async ({ game }) => {
		await game.openAndStart();
		for (const paused of [true, false, true, false]) {
			await game.press("PAUSE");
			await game.expectState({ paused });
		}
	});

	test("the pause menu returns to the main menu", async ({ game }) => {
		await game.openAndStart();
		await game.press("PAUSE");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
	});
});
