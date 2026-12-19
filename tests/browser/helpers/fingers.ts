import type { CDPSession } from "@playwright/test";
import type { GamePage } from "./gamePage";

type Control = "leftButton" | "rightButton" | "jumpButton";

/**
 * Presses and holds the on-screen controls, with one finger each. Uses Chromium's DevTools,
 * because Playwright's own touch support is limited to single taps.
 */
export class Fingers {
	private readonly game: GamePage;
	// Kept open: closing it would lift the fingers.
	private devtools?: CDPSession;

	constructor(game: GamePage) {
		this.game = game;
	}

	async hold(...controls: Control[]): Promise<void> {
		const spots = await this.game.page.evaluate((names) => {
			const { mobileControls } = window.testHook.gameScene();
			return names.map((name) => ({
				x: mobileControls![name].x + 40,
				y: mobileControls![name].y + 40,
			}));
		}, controls);
		const points = await Promise.all(spots.map((spot) => this.game.toPagePosition(spot)));
		await this.send(
			"touchStart",
			points.map((point, id) => ({ ...point, id }))
		);
	}

	async lift(): Promise<void> {
		await this.send("touchEnd", []);
	}

	private async send(
		type: "touchStart" | "touchEnd",
		touchPoints: { x: number; y: number; id: number }[]
	): Promise<void> {
		const { page } = this.game;
		this.devtools ??= await page.context().newCDPSession(page);
		await this.devtools.send("Input.dispatchTouchEvent", { type, touchPoints });
	}
}
