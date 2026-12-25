import { expect, type Page } from "@playwright/test";
import { installPhaserHook } from "./phaserHook";

export type SceneKey = "MainMenu" | "Leaderboard" | "Game" | "GameOver";
export type TouchTarget = "leftButton" | "rightButton" | "jumpButton" | "pauseButton";
type StorageKey =
	| "jumper.bestScore"
	| "jumper.leaderboard.v1"
	| "jumper.settings.v1"
	| "jumper.leaderboard.v1.backup";

/** index.html asks for these, but the build does not contain them. Harmless, and not yet fixed. */
const KNOWN_MISSING_PATHS = ["src/main.js", "public/assets/images/ui/favicon.svg"];

/** Space at the edges of the screen that a notch or rounded corners cover, in CSS pixels. */
interface Insets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

/** A rectangle in the window, in CSS pixels. */
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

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

	/**
	 * The areas that react to a finger, in CSS pixels on the page. Read from Phaser's own input data
	 * and the measured canvas, not from the numbers the game calculates its layout with.
	 */
	touchTargets(): Promise<Record<TouchTarget, Box>> {
		// All in one call: tests ask for this often, while fingers are down and the clock is running.
		return this.page.evaluate(() => {
			type Target = Phaser.GameObjects.Graphics | Phaser.GameObjects.Rectangle;
			const { mobileControls, children } = window.testHook.gameScene();
			const label = children.list.find(
				(object) => (object as Phaser.GameObjects.Text).text === "PAUSE"
			) as Phaser.GameObjects.Text;
			const pauseButton = children.list.find(
				(object) =>
					object.type === "Rectangle" &&
					object.input &&
					(object as Phaser.GameObjects.Rectangle).getBounds().contains(label.x, label.y)
			) as Phaser.GameObjects.Rectangle;
			const canvas = document.querySelector("canvas")!.getBoundingClientRect();
			const area = (target: Target) => {
				const { x, y, width, height } = target.input!.hitArea as Phaser.Geom.Rectangle;
				const { displayOriginX = 0, displayOriginY = 0 } = target as Phaser.GameObjects.Rectangle;
				const matrix = target.getWorldTransformMatrix();
				const [left, top] = [x - displayOriginX, y - displayOriginY];
				const from = matrix.transformPoint(left, top);
				const to = matrix.transformPoint(left + width, top + height);
				const [scaleX, scaleY] = [canvas.width / 1024, canvas.height / 768];
				return {
					x: canvas.x + from.x * scaleX,
					y: canvas.y + from.y * scaleY,
					width: (to.x - from.x) * scaleX,
					height: (to.y - from.y) * scaleY,
				};
			};
			const { leftButton, rightButton, jumpButton } = mobileControls!;
			return {
				leftButton: area(leftButton),
				rightButton: area(rightButton),
				jumpButton: area(jumpButton),
				pauseButton: area(pauseButton),
			};
		});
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

	/** Changes the window size, and waits until the canvas fits the new one. */
	async turn(width: number, height: number, insets?: Insets): Promise<void> {
		await this.page.setViewportSize({ width, height });
		await this.expectFitted(insets);
	}

	/** The game should fill the window, without the parts covered by a notch or rounded corners. */
	async expectFitted(insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }): Promise<void> {
		const { width, height } = this.page.viewportSize()!;
		await this.expectFills({
			x: insets.left,
			y: insets.top,
			width: width - insets.left - insets.right,
			height: height - insets.top - insets.bottom,
		});
	}

	/**
	 * The container should cover exactly this part of the window, and the canvas should be the
	 * largest 4:3 rectangle in it, centered. Both are measured in the page, not by Phaser, and
	 * compared with this space instead of each other, so one cannot hide a mistake in the other.
	 */
	async expectFills(space: Box): Promise<void> {
		const { width, height } = this.page.viewportSize()!;
		const fitted = Math.min(space.width, (space.height * 4) / 3);
		const expected = {
			container: space,
			canvas: {
				x: space.x + (space.width - fitted) / 2,
				y: space.y + (space.height - (fitted * 3) / 4) / 2,
				width: fitted,
				height: (fitted * 3) / 4,
			},
			// The page should not scroll or zoom out to show something wider.
			window: { x: 0, y: 0, width, height },
			page: { x: 0, y: 0, width, height },
		};
		type Part = keyof typeof expected;
		const measure = (): Promise<Record<Part, Box>> =>
			this.page.evaluate(() => {
				const box = (selector: string) => {
					const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
					return { x, y, width, height };
				};
				const { scrollWidth, scrollHeight } = document.documentElement;
				return {
					container: box("#game-container"),
					canvas: box("canvas"),
					window: { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight },
					page: { x: 0, y: 0, width: scrollWidth, height: scrollHeight },
				};
			});
		await expect
			.poll(
				async () => {
					const measured = await measure();
					return (Object.keys(expected) as Part[]).flatMap((part) =>
						(["x", "y", "width", "height"] as const)
							.filter(
								(key) =>
									Math.abs(measured[part][key] - expected[part][key]) >
									// Phaser centers the canvas on whole pixels, so up to 1 pixel off is fine.
									(part === "canvas" ? 1 : 0.1)
							)
							.map(
								(key) => `${part} ${key}: ${measured[part][key]} instead of ${expected[part][key]}`
							)
					);
				},
				{ message: `the game should fit a ${width} x ${height} window` }
			)
			.toEqual([]);
	}

	/** The touch controls, the PAUSE button and the score should all be in the visible page. */
	async expectControlsVisible(): Promise<void> {
		const texts = await this.page.evaluate(() => {
			const { scoreText, children } = window.testHook.gameScene();
			return children.list
				.filter(
					(object) => object === scoreText || (object as Phaser.GameObjects.Text).text === "PAUSE"
				)
				.flatMap((object) => {
					const { x, y, right, bottom } = (object as Phaser.GameObjects.Text).getBounds();
					return [
						{ x: x + 1, y: y + 1 },
						{ x: right - 1, y: bottom - 1 },
					];
				});
		});
		const onPage = [
			...(await Promise.all(texts.map((spot) => this.toPagePosition(spot)))),
			...Object.values(await this.touchTargets()).flatMap(({ x, y, width, height }) => [
				{ x: x + 0.5, y: y + 0.5 },
				{ x: x + width - 0.5, y: y + height - 0.5 },
			]),
		];
		expect(onPage).toHaveLength(12);
		const hits = await this.page.evaluate(
			(points) => points.map(({ x, y }) => document.elementFromPoint(x, y)?.tagName),
			onPage
		);
		expect(hits, "no control should be cut off").toEqual(onPage.map(() => "CANVAS"));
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
