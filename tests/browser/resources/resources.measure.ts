import { mkdirSync, writeFileSync } from "node:fs";
import type { CDPSession } from "@playwright/test";
import type { Arrange } from "../helpers/arrange";
import type { GamePage } from "../helpers/gamePage";
import { expect, test } from "../helpers/test";

// Reports what is left behind after many runs. It does not judge the numbers: growth is listed,
// but only a broken game or a failed measurement makes it fail.

const RUNS = 60;
const CHECKPOINTS = [1, 2, 10, 20, 40, 60];

/** Every way to leave a run and start the next one. Used in turn. */
const EXITS: Record<string, (game: GamePage, arrange: Arrange) => Promise<unknown>> = {
	"Pause > Restart": async (game) => {
		await game.press("PAUSE");
		await game.newRun(() => game.press("RESTART"));
	},
	"Pause > Main Menu": async (game) => {
		await game.press("PAUSE");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
		await game.newRun(() => game.press("START GAME"));
	},
	"Game Over > Play Again": async (game, arrange) => {
		await arrange.fatalHit();
		await game.expectScene("GameOver");
		await game.newRun(() => game.press("PLAY AGAIN"));
	},
	"Game Over > Main Menu": async (game, arrange) => {
		await arrange.fatalHit();
		await game.expectScene("GameOver");
		await game.press("MAIN MENU");
		await game.expectScene("MainMenu");
		await game.newRun(() => game.press("START GAME"));
	},
	"Timeout > Play Again": async (game, arrange) => {
		await arrange.lastSecond();
		await game.expectScene("GameOver");
		await game.newRun(() => game.press("PLAY AGAIN"));
	},
};

/** Things the game has registered with Phaser right now. */
function countRegistered(game: GamePage) {
	return game.page.evaluate(() => {
		const { game, gameScene } = window.testHook;
		const scene = gameScene();
		// Phaser has no public way to count these.
		type Listener = { context?: { leftButton?: Phaser.GameObjects.Graphics } };
		const { _events } = game.scale as unknown as { _events: { resize?: Listener | Listener[] } };
		const controls = [_events.resize ?? []]
			.flat()
			.flatMap(({ context }) => (context?.leftButton ? [context.leftButton] : []));
		const { _active } = scene.physics.world.colliders as unknown as { _active: unknown[] };
		const { _active: timers } = scene.time as unknown as { _active: unknown[] };
		return {
			sounds: (game.sound as unknown as { sounds: unknown[] }).sounds.length,
			resizeListeners: game.scale.listenerCount("resize"),
			touchControls: controls.length,
			staleTouchControls: controls.filter((button) => !button.scene).length,
			pointers: game.input.pointers.length,
			animations: (game.anims as unknown as { anims: { size: number } }).anims.size,
			sceneObjects: scene.children.length,
			colliders: _active.length,
			timers: timers.length,
			tweens: scene.tweens.getTweens().length,
		};
	});
}

/** Objects still in memory after garbage collection, whether or not anything uses them. */
async function countInMemory(devtools: CDPSession) {
	const count = async (prototype: string): Promise<number> => {
		const { result } = await devtools.send("Runtime.evaluate", { expression: prototype });
		const { objects } = await devtools.send("Runtime.queryObjects", {
			prototypeObjectId: result.objectId!,
			objectGroup: "count",
		});
		const { result: length } = await devtools.send("Runtime.callFunctionOn", {
			objectId: objects.objectId,
			functionDeclaration: "function () { return this.length; }",
			returnByValue: true,
		});
		await devtools.send("Runtime.releaseObjectGroup", { objectGroup: "count" });
		return length.value;
	};
	const heaps: number[] = [];
	for (let i = 0; i < 5; i++) {
		await devtools.send("HeapProfiler.collectGarbage");
		heaps.push((await devtools.send("Runtime.getHeapUsage")).usedSize / 1024);
	}
	const metrics = (await devtools.send("Performance.getMetrics")).metrics;
	return {
		heapKB: Math.round(Math.min(...heaps)),
		heapNoiseKB: Math.round(Math.max(...heaps.slice(1)) - Math.min(...heaps.slice(1))),
		domListeners: metrics.find(({ name }) => name === "JSEventListeners")!.value,
		soundsInMemory: await count("Phaser.Sound.BaseSound.prototype"),
		spritesInMemory: await count("Phaser.GameObjects.Sprite.prototype"),
		graphicsInMemory: await count("Phaser.GameObjects.Graphics.prototype"),
		textsInMemory: await count("Phaser.GameObjects.Text.prototype"),
	};
}

/** Time between frames over two seconds, and the game's own work per frame, in milliseconds. */
function measureFrames(game: GamePage) {
	return game.page.evaluate(async () => {
		const { events } = window.testHook.game;
		const gaps: number[] = [];
		const work: number[] = [];
		let last = 0;
		let started = 0;
		const onStart = (): void => {
			started = performance.now();
			if (last) gaps.push(started - last);
			last = started;
		};
		const onEnd = (): void => {
			work.push(performance.now() - started);
		};
		events.on("prestep", onStart).on("postrender", onEnd);
		await new Promise((resolve) => setTimeout(resolve, 2_000));
		events.off("prestep", onStart).off("postrender", onEnd);
		const at = (list: number[], share: number): number =>
			Number(list.sort((a, b) => a - b)[Math.floor(list.length * share)].toFixed(2));
		return { frameMs: at(gaps, 0.5), frameP95Ms: at(gaps, 0.95), workMs: at(work, 0.5) };
	});
}

test.describe.configure({ mode: "parallel" });

test("resources after 60 runs", async ({ game, arrange }, { project }) => {
	let duplicateAnimationWarnings = 0;
	game.page.on("console", (message) => {
		duplicateAnimationWarnings += Number(
			message.text().startsWith("AnimationManager key already exists")
		);
	});
	const rows: Record<string, number>[] = [];
	const growth: Record<string, { uses: number; sounds: number; resizeListeners: number }> = {};
	const exits = Object.entries(EXITS);

	await game.openAndStart();
	const devtools = await game.page.context().newCDPSession(game.page);
	await devtools.send("Performance.enable");

	for (let run = 1; run <= RUNS; run++) {
		await arrange.collectCoins(6, 7);
		await arrange.playerOnGround();
		if (CHECKPOINTS.includes(run)) {
			// Long enough for the score animation to finish.
			await game.letGameRun(500);
			rows.push({
				run,
				...(await countRegistered(game)),
				duplicateAnimationWarnings,
				...(await countInMemory(devtools)),
				...(await measureFrames(game)),
			});
		}
		if (run === RUNS) break;

		const [name, exit] = exits[(run - 1) % exits.length];
		const before = await countRegistered(game);
		await exit(game, arrange);
		const after = await countRegistered(game);
		const total = (growth[name] ??= { uses: 0, sounds: 0, resizeListeners: 0 });
		total.uses += 1;
		total.sounds += after.sounds - before.sounds;
		total.resizeListeners += after.resizeListeners - before.resizeListeners;
	}

	expect(rows.map(({ run }) => run)).toEqual(CHECKPOINTS);
	report(`${project.name}: after N runs`, rows, project.name);
	report(
		`${project.name}: added by each way of leaving a run`,
		Object.entries(growth).map(([exit, { uses, sounds, resizeListeners }]) => ({
			exit,
			uses,
			soundsPerUse: sounds / uses,
			resizeListenersPerUse: resizeListeners / uses,
		})),
		`${project.name}-exits`
	);
});

test("idle: the same measurements without new runs", async ({ game }, { project }) => {
	await game.openAndStart();
	await game.press("PAUSE");
	const devtools = await game.page.context().newCDPSession(game.page);
	await devtools.send("Performance.enable");
	const rows: Record<string, number>[] = [];
	for (const measurement of CHECKPOINTS.keys()) {
		// About as many calls into the page as ten runs make.
		for (let i = 0; i < 100; i++) await countRegistered(game);
		const { heapKB, heapNoiseKB, domListeners } = await countInMemory(devtools);
		rows.push({ measurement: measurement + 1, heapKB, heapNoiseKB, domListeners });
	}
	report(`${project.name}: idle, to show what measuring itself adds`, rows, `${project.name}-idle`);
});

function report(title: string, rows: Record<string, number | string>[], file: string): void {
	const width =
		2 + Math.max(...rows.flatMap((row) => Object.values(row).map((v) => String(v).length)));
	const columns = rows.map((_row, index) => index);
	const lines = Object.keys(rows[0]).map((key) =>
		[key.padEnd(28), ...columns.map((index) => String(rows[index][key]).padStart(width))].join("")
	);
	console.log(`\n${title}\n${lines.join("\n")}\n`);
	mkdirSync("test-results/resources", { recursive: true });
	writeFileSync(`test-results/resources/${file}.json`, JSON.stringify(rows, null, "\t"));
}
