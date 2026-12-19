import { test as base, expect } from "@playwright/test";
import { Arrange } from "./arrange";
import { GamePage } from "./gamePage";

/** Playwright's test, plus the game. Every test gets a new browser profile with empty storage. */
export const test = base.extend<{ game: GamePage; arrange: Arrange }>({
	game: async ({ page }, use) => {
		const game = new GamePage(page);
		await use(game);
		expect(game.problems, "the browser should report no errors").toEqual([]);
	},
	arrange: async ({ page }, use) => {
		await use(new Arrange(page));
	},
});

export { expect };
