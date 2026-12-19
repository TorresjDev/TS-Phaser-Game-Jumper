import { expect, test } from "./helpers/test";

const FRESH_RUN = {
	score: 0,
	shownScore: "0",
	lives: 3,
	coins: 19,
	bombs: 0,
	paused: false,
	ended: false,
};

test.describe("starting again", () => {
	test("RESTART resets everything from the last run", async ({ game, arrange }) => {
		await game.openAndStart();
		await arrange.collectCoins(6, 7);
		expect((await game.state()).score).toBe(20);
		await game.page.keyboard.press("Escape");
		const state = await game.newRun(() => game.press("RESTART"));
		expect(state).toMatchObject(FRESH_RUN);
		expect(state.timeLeft, "the clock should not keep the extra seconds").toBeLessThanOrEqual(45);
		await arrange.collectCoins(6);
		expect((await game.state()).score, "the first coin should pay 10 again").toBe(10);
	});

	test("changing starting lives only affects the next run", { tag: "@input" }, async ({ game }) => {
		await game.openAndStart();
		await game.page.keyboard.press("Escape");
		await game.press("+");
		await game.expectLabel(/^5$/);
		await game.press("RESUME");
		expect((await game.state()).lives).toBe(3);
		await game.page.keyboard.press("Escape");
		expect((await game.newRun(() => game.press("RESTART"))).lives).toBe(5);
	});

	test("leaving during the death pause does not end the next run", async ({ game, arrange }) => {
		await game.openAndStart();
		await arrange.fatalHit();
		await game.newRun(() => arrange.restartScene());
		// The death pause lasts 1.2 seconds.
		await game.letGameRun(2_000);
		await game.expectScene("Game");
		expect(await game.state()).toMatchObject(FRESH_RUN);
	});
});

test.describe("coins", () => {
	test("all 19 pay 190, and the last one pays again only after stepping off", async ({
		game,
		arrange,
	}) => {
		await game.openAndStart();
		await arrange.collectCoins(...Array(19).keys());
		expect(await game.state()).toMatchObject({ score: 190, shownScore: "190", coins: 19 });
		await game.letGameRun(1_000);
		expect((await game.state()).score, "standing on the last coin should not pay").toBe(190);

		await arrange.playerOnGround();
		await game.letGameRun(100);
		await arrange.collectCoins(18);
		expect((await game.state()).score).toBe(200);
	});
});

test.describe("the end of a run", () => {
	test("death: nothing scores afterwards, then Game Over and a fresh run", async ({
		game,
		arrange,
	}) => {
		await game.openAndStart();
		await arrange.collectCoins(0);
		await arrange.fatalHit();
		await arrange.playerOnCoin(5);
		await game.letGameRun(500);
		expect(await game.state()).toMatchObject({ score: 10, lives: 0, ended: true });

		await game.expectScene("GameOver");
		await game.expectLabel("Score: 10\nBest: 10");
		expect(await game.newRun(() => game.press("PLAY AGAIN"))).toMatchObject(FRESH_RUN);
	});

	test("timeout: nothing scores afterwards, then Game Over and the menu", async ({
		game,
		arrange,
	}) => {
		await game.openAndStart();
		await arrange.collectCoins(0);
		// One call sets the last second and waits for it. With two, a slow computer could miss the end.
		const scoreAfterwards = await game.page.evaluate(
			() =>
				new Promise<number>((resolve) => {
					const { run, player, coins, events } = window.testHook.gameScene();
					run.timeLeft = 1;
					// Runs after the clock, but before the game looks for coins in the same frame.
					events.on("update", function reachForCoin() {
						if (run.ended) {
							events.off("update", reachForCoin);
							const coin = coins.getChildren()[5] as Phaser.Physics.Arcade.Sprite;
							player.setPosition(coin.x, coin.y);
							events.once("postupdate", () => resolve(run.score));
						}
					});
				})
		);
		expect(scoreAfterwards, "a coin touched as time runs out should not count").toBe(10);
		await game.expectScene("GameOver");
		await game.expectLabel("Score: 10\nBest: 10");
		await game.letGameRun(500);
		expect(await game.saved("jumper.bestScore")).toBe("10");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
	});
});
