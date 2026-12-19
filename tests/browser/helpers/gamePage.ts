import { expect, type Page } from "@playwright/test";
import { installPhaserHook } from "./phaserHook";

export type SceneKey = "MainMenu" | "Leaderboard" | "Game" | "GameOver";
type StorageKey =
	| "jumper.bestScore"
	| "jumper.leaderboard.v1"
	| "jumper.settings.v1"
	| "jumper.leaderboard.v1.backup";

/** index.html asks for these, but the build does not contain them. Harmless, and not yet fixed. */
const KNOWN_MISSING_PATHS = ["src/main.js", "public/assets/images/ui/favicon.svg"];

/** Plays the game like a person would: real mouse, touch and keyboard input. */
export class GamePage {
	readonly page: Page;
	/** How many times the game has asked for initials. */
	prompts = 0;
	/** Errors, failed downloads and requests to other sites. Checked after every test. */
	readonly problems: string[] = [];
	private readonly known404Urls = new Set<string>();
	private answer: string | null = null;

	/** @param baseURL Where the test server serves the game. Nothing else may be requested. */
	constructor(page: Page, baseURL: string) {
		this.page = page;
		const { origin } = new URL(baseURL);
		const knownMissingUrls = KNOWN_MISSING_PATHS.map((path) => new URL(path, baseURL).href);
		page.on("pageerror", (error) => this.problems.push(`Uncaught: ${error.message}`));
		page.on("console", (message) => {
			if (message.type() !== "error") {
				return;
			}
			const url = message.location().url;
			const text = message.text();
			const isExpected404 =
				this.known404Urls.has(url) &&
				text.startsWith("Failed to load resource:") &&
				text.includes("404");
			if (!isExpected404) {
				this.problems.push(`Console: ${text}`);
			}
		});
		page.on("response", (response) => {
			const url = response.url();
			if (response.status() === 404 && knownMissingUrls.includes(url)) {
				this.known404Urls.add(url);
				return;
			}
			if (response.status() >= 400) {
				this.problems.push(`HTTP ${response.status()}: ${url}`);
			}
		});
		page.on("requestfailed", (request) => {
			const url = request.url();
			const reason = request.failure()?.errorText ?? "unknown";
			// Chromium aborts a module script fetch right after it receives the known 404 response.
			if (reason === "net::ERR_ABORTED" && this.known404Urls.has(url)) {
				return;
			}
			this.problems.push(`Failed request (${reason}): ${url}`);
		});
		page.on("request", (request) => {
			const url = request.url();
			if (!url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url)) {
				this.problems.push(`Request to another site: ${url}`);
			}
		});
		page.on("dialog", async (dialog) => {
			this.prompts += 1;
			await (this.answer === null ? dialog.dismiss() : dialog.accept(this.answer));
		});
	}

	/** Opens the main menu with empty storage, or with the given saved records. */
	async open(saved: Partial<Record<StorageKey, string>> = {}): Promise<void> {
		await this.page.addInitScript(installPhaserHook);
		await this.page.addInitScript((records) => {
			// This also runs on reloads, which must keep whatever the game saved.
			if (!sessionStorage.getItem("prepared")) {
				sessionStorage.setItem("prepared", "yes");
				Object.entries(records).forEach(([key, text]) => localStorage.setItem(key, text));
			}
		}, saved);
		await this.page.goto("");
		await this.expectScene("MainMenu");
	}

	async reload(): Promise<void> {
		await this.page.reload();
		await this.expectScene("MainMenu");
	}

	/** What to answer when the game asks for initials. Null presses Cancel. */
	answerInitials(answer: string | null): void {
		this.answer = answer;
	}

	async expectScene(key: SceneKey): Promise<void> {
		await expect
			.poll(() => this.page.evaluate(() => window.testHook?.sceneKey()), {
				message: `the ${key} screen should open`,
				timeout: 10_000,
			})
			.toBe(key);
	}

	/** Every visible text on the current screen. */
	labels(): Promise<string[]> {
		return this.page.evaluate(() => {
			const scene = window.testHook.game.scene.getScenes(true)[0];
			const texts = (objects: Phaser.GameObjects.GameObject[]): string[] =>
				objects.flatMap((object) => {
					if (!(object as Phaser.GameObjects.Text).visible) {
						return [];
					}
					return object.type === "Container"
						? texts((object as Phaser.GameObjects.Container).list)
						: object.type === "Text"
							? [(object as Phaser.GameObjects.Text).text]
							: [];
				});
			return texts(scene.children.list);
		});
	}

	async expectLabel(text: string | RegExp): Promise<void> {
		const matching =
			typeof text === "string" ? expect.stringContaining(text) : expect.stringMatching(text);
		await expect
			.poll(() => this.labels(), { message: `"${text}" should be on screen` })
			.toContainEqual(matching);
	}

	async expectNoLabel(text: string): Promise<void> {
		await expect
			.poll(async () => (await this.labels()).join("\n"), { message: `"${text}" should be gone` })
			.not.toContain(text);
	}

	/** Clicks (or taps, on touch screens) the button with this label, at its real position. */
	async press(label: string): Promise<void> {
		const button = await this.page
			.waitForFunction(
				(text) => {
					const scene = window.testHook.game.scene.getScenes(true)[0];
					// Phaser adds new buttons to this list one frame after they appear. Before that,
					// clicks on them are lost.
					const { _list: clickable } = scene.input as unknown as {
						_list: Phaser.GameObjects.Text[];
					};
					const find = (objects: Phaser.GameObjects.GameObject[]): Phaser.Math.Vector2[] =>
						objects.flatMap((object) => {
							if (object.type === "Container") {
								return find((object as Phaser.GameObjects.Container).list);
							}
							const { type, visible, text: own } = object as Phaser.GameObjects.Text;
							return type === "Text" && visible && own === text
								? [(object as Phaser.GameObjects.Text).getCenter()]
								: [];
						});
					const spot = find(scene.children.list)
						.reverse()
						.find(({ x, y }) =>
							clickable.some(
								// The touch controls are drawings, which have no bounds.
								(object) => "getBounds" in object && object.getBounds().contains(x, y)
							)
						);
					return spot && { x: spot.x, y: spot.y };
				},
				label,
				{ timeout: 5_000 }
			)
			.catch(() => {
				throw new Error(`There is no "${label}" button to press`);
			});
		const { x, y } = await this.toPagePosition((await button.jsonValue())!);
		if (await this.page.evaluate(() => navigator.maxTouchPoints > 0)) {
			await this.page.touchscreen.tap(x, y);
		} else {
			await this.page.mouse.click(x, y);
		}
	}

	/** Converts game coordinates (1024 x 768) to a position on the page. */
	async toPagePosition(spot: { x: number; y: number }): Promise<{ x: number; y: number }> {
		const box = (await this.page.locator("canvas").boundingBox())!;
		return { x: box.x + (spot.x * box.width) / 1024, y: box.y + (spot.y * box.height) / 768 };
	}

	/** Does something that should start a new run, and returns how that run looks as it begins. */
	async newRun(action: () => Promise<void>): ReturnType<GamePage["state"]> {
		await this.page.evaluate(() => {
			window.testHook.previousRun = window.testHook.gameScene().run;
		});
		try {
			await action();
			await this.page.waitForFunction(
				() => {
					const { sceneKey, gameScene, previousRun } = window.testHook;
					return sceneKey() === "Game" && gameScene().run !== previousRun;
				},
				undefined,
				{ timeout: 10_000 }
			);
		} finally {
			if (!this.page.isClosed()) {
				await this.page
					.evaluate(() => {
						delete window.testHook?.previousRun;
					})
					.catch(() => {});
			}
		}
		return this.state();
	}

	/** Opens the game and starts a run with the menu button. */
	async openAndStart(saved?: Parameters<GamePage["open"]>[0]): ReturnType<GamePage["state"]> {
		await this.open(saved);
		return this.newRun(() => this.press("START GAME"));
	}

	state() {
		return this.page.evaluate(() => {
			const { run, scoreText, player, coins, bombs } = window.testHook.gameScene();
			return {
				score: run.score,
				shownScore: scoreText.text,
				lives: run.lives,
				timeLeft: run.timeLeft,
				paused: run.paused,
				ended: run.ended,
				coins: coins.countActive(true),
				bombs: bombs.countActive(true),
				x: player.x,
				y: player.y,
				velocityX: player.body!.velocity.x,
				velocityY: player.body!.velocity.y,
			};
		});
	}

	/** Waits until the state matches, and fails with the last state if it never does. */
	async expectState(
		expected: Partial<Awaited<ReturnType<GamePage["state"]>>> | Record<string, unknown>,
		message?: string
	): Promise<void> {
		await expect.poll(() => this.state(), { message }).toMatchObject(expected);
	}

	/**
	 * Lets the game itself run for a while, to show that something does NOT happen.
	 * Counts game time, so a slow computer gets the same amount of play.
	 */
	async letGameRun(milliseconds: number): Promise<void> {
		await this.page.evaluate((duration) => {
			const { loop, events } = window.testHook.game;
			return new Promise<void>((resolve) => {
				let left = duration;
				const onStep = (): void => {
					left -= loop.delta;
					if (left <= 0) {
						events.off("step", onStep);
						resolve();
					}
				};
				events.on("step", onStep);
			});
		}, milliseconds);
	}

	/** Changes the window size, as turning a phone does, and waits until the game has reacted. */
	async resize(width: number, height: number): Promise<void> {
		const resized = this.page.evaluate(
			() =>
				new Promise<void>((resolve) => {
					window.testHook.game.scale.once("resize", () => resolve());
				})
		);
		await this.page.setViewportSize({ width, height });
		await resized;
		await this.letGameRun(100);
	}

	saved(key: StorageKey): Promise<string | null> {
		return this.page.evaluate((name) => localStorage.getItem(name), key);
	}

	async savedScores(): Promise<string[]> {
		const entries = JSON.parse((await this.saved("jumper.leaderboard.v1")) ?? "[]");
		return entries.map(
			(entry: { initials: string; score: number }) => `${entry.initials} ${entry.score}`
		);
	}
}
