import type { GameSettings } from "../config/settings";

const RUN_SECONDS = 45;
const COIN_POINTS = 10;
const COIN_SECONDS = 3;

// A coin that reappears under the player waits until they step off it.
type CoinStatus = "available" | "collected" | "waiting";

export type CoinResult = "ignored" | "collected" | "set-complete";
export type HitResult = "ignored" | "hurt" | "dead";
export type TickResult = "ignored" | "running" | "expired";

/**
 * Score, clock, lives and coin rules for one run. Create a new one for every run.
 * Has no Phaser code, so the tests can run it directly in Node.
 */
export class RunState {
	score = 0;
	timeLeft = RUN_SECONDS;
	/** Negative means unlimited. */
	lives: number;
	paused = false;
	ended = false;
	private readonly unlimitedLives: boolean;
	private readonly coins: CoinStatus[];

	constructor(settings: Pick<GameSettings, "startingLives">, coinCount: number) {
		// Copied, so changing the setting mid-run only affects the next run.
		this.lives = settings.startingLives;
		this.unlimitedLives = settings.startingLives < 0;
		this.coins = Array<CoinStatus>(coinCount).fill("available");
	}

	get isActive(): boolean {
		return !this.paused && !this.ended;
	}

	collectCoin(index: number): CoinResult {
		if (!this.isActive || this.coins[index] !== "available") {
			return "ignored";
		}
		this.coins[index] = "collected";
		this.score += COIN_POINTS;
		this.timeLeft += COIN_SECONDS;

		if (this.coins.some((status) => status !== "collected")) {
			return "collected";
		}
		this.coins.fill("waiting");
		return "set-complete";
	}

	/** Makes waiting coins collectible once the player no longer touches them. */
	releaseCoins(isTouching: (index: number) => boolean): void {
		this.coins.forEach((status, index) => {
			if (status === "waiting" && !isTouching(index)) {
				this.coins[index] = "available";
			}
		});
	}

	takeHit(): HitResult {
		if (!this.isActive) {
			return "ignored";
		}
		if (this.unlimitedLives) {
			return "hurt";
		}
		this.lives = Math.max(0, this.lives - 1);
		if (this.lives > 0) {
			return "hurt";
		}
		this.ended = true;
		return "dead";
	}

	/** Counts down one second. */
	tick(): TickResult {
		if (!this.isActive) {
			return "ignored";
		}
		this.timeLeft -= 1;
		if (this.timeLeft > 0) {
			return "running";
		}
		this.ended = true;
		return "expired";
	}
}
