import type { Page } from "@playwright/test";

/**
 * Shortcuts that change the running game directly, to reach a situation quickly and reliably.
 * The game's own rules still decide what happens next. Tests that use this are not input tests.
 */
export class Arrange {
	private readonly page: Page;

	constructor(page: Page) {
		this.page = page;
	}

	/** Puts the player on a coin (0-18) and removes bombs, which would make results random. */
	async playerOnCoin(index: number): Promise<void> {
		await this.page.evaluate((i) => {
			const { player, coins, bombs } = window.testHook.gameScene();
			const coin = coins.getChildren()[i] as Phaser.Physics.Arcade.Sprite;
			bombs.clear(true, true);
			player.setVelocity(0, 0).setPosition(coin.x, coin.y - 5);
		}, index);
	}

	/** Puts the player on each of these coins in turn, and waits until the game counts it. */
	async collectCoins(...indexes: number[]): Promise<void> {
		await this.page.evaluate(async (list) => {
			const { run, player, coins, bombs, game } = window.testHook.gameScene();
			const nextFrame = (): Promise<void> =>
				new Promise((resolve) => {
					game.events.once("poststep", () => resolve());
				});
			for (const index of list) {
				const coin = coins.getChildren()[index] as Phaser.Physics.Arcade.Sprite;
				const scoreBefore = run.score;
				player.setVelocity(0, 0).setPosition(coin.x, coin.y - 5);
				for (let frame = 0; run.score === scoreBefore; frame++) {
					if (frame === 60) {
						throw new Error(`Coin ${index} was not collected`);
					}
					await nextFrame();
				}
				// Bombs move randomly, so a hit would make the test unreliable.
				bombs.clear(true, true);
			}
		}, indexes);
	}

	/** Puts the player on the empty ground, away from every coin. */
	async playerOnGround(): Promise<void> {
		await this.page.evaluate(() => {
			window.testHook.gameScene().player.setVelocity(0, 0).setPosition(300, 640);
		});
	}

	/** Leaves one life and drops a bomb on the player. */
	async fatalHit(): Promise<void> {
		await this.page.evaluate(() => {
			const { run, player, bombs } = window.testHook.gameScene();
			run.lives = 1;
			bombs.create(player.x, player.y, "bomb");
		});
		await this.page.waitForFunction(() => window.testHook.gameScene().run.ended);
	}

	/** Leaves one second on the clock. */
	async lastSecond(): Promise<void> {
		await this.page.evaluate(() => {
			window.testHook.gameScene().run.timeLeft = 1;
		});
	}

	async restartScene(): Promise<void> {
		await this.page.evaluate(() => {
			window.testHook.gameScene().scene.restart();
		});
	}

	/**
	 * Simulates browser storage that fails for some records: "jumper." matches all of them.
	 * Call with no arguments to make storage work again.
	 */
	async storageFailure(fails: { reading?: string; writing?: string } = {}): Promise<void> {
		await this.page.evaluate(({ reading, writing }) => {
			const original = ((
				window as { realStorage?: Pick<Storage, "getItem" | "setItem"> }
			).realStorage ??= { getItem: Storage.prototype.getItem, setItem: Storage.prototype.setItem });
			Storage.prototype.getItem = function (key) {
				if (reading && key.startsWith(reading)) {
					throw new DOMException("Simulated read failure", "SecurityError");
				}
				return original.getItem.call(this, key);
			};
			Storage.prototype.setItem = function (key, value) {
				if (writing && key.startsWith(writing)) {
					throw new DOMException("Simulated write failure", "QuotaExceededError");
				}
				original.setItem.call(this, key, value);
			};
		}, fails);
	}
}
