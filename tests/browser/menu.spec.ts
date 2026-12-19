import { expect, test } from "./helpers/test";

test.describe("main menu", { tag: "@input" }, () => {
	test("loads, shows the canvas and starts a game", async ({ game }) => {
		await game.open();
		await expect(game.page.locator("canvas")).toBeVisible();
		await game.expectLabel("READY TO JUMP?");
		await game.press("START GAME");
		await game.expectScene("Game");
	});

	test("opens and closes the settings", async ({ game }) => {
		await game.open();
		await game.press("SETTINGS");
		await game.expectLabel("STARTING LIVES");
		await game.press("X");
		await game.expectNoLabel("STARTING LIVES");
	});

	test("settings open again after leaving the menu with them open", async ({ game }) => {
		await game.open();
		await game.press("SETTINGS");
		await game.expectLabel("STARTING LIVES");
		await game.page.keyboard.press("Enter");
		await game.expectScene("Game");
		await game.press("PAUSE");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
		await game.press("SETTINGS");
		await game.expectLabel("STARTING LIVES");
	});

	test("opens and leaves the leaderboard", async ({ game }) => {
		await game.open();
		await game.press("LEADERBOARD");
		await game.expectScene("Leaderboard");
		await game.expectLabel("No leaderboard entries yet.");
		await game.press("BACK TO MENU");
		await game.expectScene("MainMenu");
	});
});
