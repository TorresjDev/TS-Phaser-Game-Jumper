import { test as base, expect } from "@playwright/test";
import { Arrange } from "./arrange";
import { GamePage } from "./gamePage";

const HELD_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "Escape"] as const;

/** Playwright's test, plus the game. Every test gets a new browser profile with empty storage. */
export const test = base.extend<{ game: GamePage; arrange: Arrange }>({
	game: async ({ page, baseURL }, use) => {
		const game = new GamePage(page, baseURL!);
		try {
			await use(game);
		} finally {
			if (!page.isClosed()) {
				for (const key of HELD_KEYS) {
					await page.keyboard.up(key).catch(() => {});
				}
			}
		}
		expect(game.problems, "the browser should report no errors").toEqual([]);
	},
	arrange: async ({ page }, use) => {
		await use(new Arrange(page));
	},
});

export { expect };
