import type { CDPSession } from "@playwright/test";
import type { GamePage, TouchTarget } from "./gamePage";

/** A control, meaning its center, or a position on the page in CSS pixels. */
type Place = TouchTarget | { x: number; y: number };

/**
 * Touches the screen with several fingers that move and lift independently. Uses Chromium's
 * DevTools, because Playwright's own touch support is limited to single taps.
 *
 * Fingers are numbered by the test and keep their number until they are lifted.
 */
export class Fingers {
	private readonly game: GamePage;
	private readonly down = new Map<number, { x: number; y: number }>();
	// Kept open: closing it would lift the fingers.
	private devtools?: CDPSession;

	constructor(game: GamePage) {
		this.game = game;
	}

	/** Puts one more finger on the screen. The others stay where they are. */
	async press(finger: number, place: Place): Promise<void> {
		if (this.down.has(finger)) {
			throw new Error(`Finger ${finger} is already down`);
		}
		this.down.set(finger, await this.find(place));
		await this.send("touchStart");
	}

	/** Moves one finger without lifting it, in this many steps. One step skips what is between. */
	async slide(finger: number, place: Place, steps = 1): Promise<void> {
		const from = this.down.get(finger);
		if (!from) {
			throw new Error(`Finger ${finger} is not down`);
		}
		const to = await this.find(place);
		for (let step = 1; step <= steps; step++) {
			this.down.set(finger, {
				x: from.x + ((to.x - from.x) * step) / steps,
				y: from.y + ((to.y - from.y) * step) / steps,
			});
			await this.send("touchMove");
		}
	}

	/** Lifts one finger. The others stay down. */
	async release(finger: number): Promise<void> {
		const point = this.down.get(finger);
		if (!point) {
			throw new Error(`Finger ${finger} is not down`);
		}
		this.down.delete(finger);
		// Chromium lifts exactly the fingers in this list. Leaving one out of touchMove does nothing.
		await this.send("touchEnd", new Map([[finger, point]]));
	}

	/** Holds these places, with one finger each, all put down at once. The first is finger 0. */
	async hold(...places: Place[]): Promise<void> {
		const points = await Promise.all(places.map((place) => this.find(place)));
		points.forEach((point, finger) => this.down.set(finger, point));
		await this.send("touchStart");
	}

	/** Lifts every finger. */
	async lift(): Promise<void> {
		this.down.clear();
		await this.send("touchEnd");
	}

	/** The phone takes the touches away, as it does for its own gestures. */
	async cancel(): Promise<void> {
		this.down.clear();
		await this.send("touchCancel");
	}

	private async find(place: Place): Promise<{ x: number; y: number }> {
		return typeof place === "string" ? center((await this.game.touchTargets())[place]) : place;
	}

	private async send(
		type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
		fingers = this.down
	): Promise<void> {
		const { page } = this.game;
		this.devtools ??= await page.context().newCDPSession(page);
		const touchPoints = [...fingers].map(([id, point]) => ({ ...point, id }));
		await this.devtools.send("Input.dispatchTouchEvent", { type, touchPoints });
	}
}

const center = ({
	x,
	y,
	width,
	height,
}: {
	x: number;
	y: number;
	width: number;
	height: number;
}) => ({
	x: x + width / 2,
	y: y + height / 2,
});
