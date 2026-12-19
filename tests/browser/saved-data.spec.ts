import type { Arrange } from "./helpers/arrange";
import type { GamePage } from "./helpers/gamePage";
import { expect, test } from "./helpers/test";

const NOTICE = "Saving unavailable.";

/** Plays a run worth 10 points and dies. */
async function finishRun(game: GamePage, arrange: Arrange): Promise<void> {
	await arrange.collectCoins(0);
	await arrange.fatalHit();
	await game.expectScene("GameOver");
}

async function expectPrompts(game: GamePage, count: number): Promise<void> {
	await expect.poll(() => game.prompts, { message: "times asked for initials" }).toBe(count);
}

test.describe("scores", () => {
	test("initials and the personal best are saved and survive a reload", async ({
		game,
		arrange,
	}) => {
		await game.openAndStart();
		game.answerInitials("ace");
		await finishRun(game, arrange);
		await game.expectLabel("1. ACE - 10");
		expect(await game.savedScores()).toEqual(["ACE 10"]);

		await game.reload();
		await game.press("LEADERBOARD");
		await game.expectScene("Leaderboard");
		await game.expectLabel(/01 {2}ACE +10 /);
		await game.press("BACK TO MENU");
		await game.expectScene("MainMenu");

		// A run without points shows the best from before the reload.
		await game.newRun(() => game.press("START GAME"));
		await arrange.fatalHit();
		await game.expectScene("GameOver");
		await game.expectLabel("Score: 0\nBest: 10");
		expect(game.prompts, "a score of 0 should not ask for initials").toBe(1);
	});

	for (const [name, answer] of [
		["cancelling", null],
		["empty initials", ""],
	] as const) {
		test(`${name} skips the leaderboard but keeps the personal best`, async ({ game, arrange }) => {
			await game.openAndStart();
			game.answerInitials(answer);
			await finishRun(game, arrange);
			await expectPrompts(game, 1);
			await game.expectLabel("No scores yet");
			expect(await game.savedScores()).toEqual([]);
			expect(await game.saved("jumper.bestScore")).toBe("10");
		});
	}
});

test.describe("when storage fails (simulated)", () => {
	test("Game Over works, and the score is saved once after recovery", async ({ game, arrange }) => {
		await game.openAndStart();
		await arrange.storageFailure({ writing: "jumper." });
		game.answerInitials("ACE");
		await finishRun(game, arrange);
		await game.expectLabel("1. ACE - 10");
		await game.expectLabel(NOTICE);
		expect(await game.savedScores(), "nothing can be saved yet").toEqual([]);

		await arrange.storageFailure();
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
		await game.expectNoLabel(NOTICE);
		await game.press("LEADERBOARD");
		await game.expectScene("Leaderboard");
		expect(await game.savedScores(), "the waiting score should be saved once").toEqual(["ACE 10"]);
		expect(game.prompts).toBe(1);
	});

	test("one unreadable record shows the notice until it recovers", async ({ game, arrange }) => {
		await game.open({ "jumper.bestScore": "500" });
		await game.expectNoLabel(NOTICE);
		await arrange.storageFailure({ reading: "jumper.bestScore" });
		await game.press("LEADERBOARD");
		await game.expectScene("Leaderboard");
		await game.expectLabel(NOTICE);

		await arrange.storageFailure();
		await game.press("BACK TO MENU");
		await game.expectScene("MainMenu");
		await game.expectNoLabel(NOTICE);
		expect(await game.saved("jumper.bestScore")).toBe("500");
	});
});
