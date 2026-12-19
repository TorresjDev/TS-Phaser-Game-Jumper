import { Fingers } from "./helpers/fingers";
import type { GamePage } from "./helpers/gamePage";
import { countInScene, countShared, EXITS } from "./helpers/resources";
import { expect, test } from "./helpers/test";

// Runs with a mouse and keyboard, and again with touch. Compares each run with the first one, so
// it does not depend on how many objects Phaser itself creates.

const count = async (game: GamePage) => ({
	...(await countShared(game)),
	...(await countInScene(game)),
});

test("ten runs leave nothing behind, and the game still works", async ({
	game,
	arrange,
	hasTouch,
}) => {
	test.setTimeout(90_000);
	const warnings: string[] = [];
	game.page.on("console", (message) => {
		if (message.type() === "warning" && message.text().startsWith("AnimationManager")) {
			warnings.push(message.text());
		}
	});
	const controls = hasTouch ? 1 : 0;

	await game.openAndStart();
	const first = await count(game);
	expect(first).toMatchObject({ sounds: 2, touchControls: controls, staleTouchControls: 0 });

	const exits = Object.entries(EXITS);
	for (let run = 1; run <= 10; run++) {
		const [name, { leave, startAgain }] = exits[run % exits.length];
		await arrange.collectCoins(6);
		await leave(game, arrange);
		if (name !== "Pause > Restart") {
			expect(await countShared(game), `between runs, after ${name}`).toMatchObject({
				sounds: first.sounds,
				touchControls: 0,
				resizeListeners: first.resizeListeners - controls,
			});
		}
		await startAgain(game);
		expect(await count(game), `after run ${run}, left with ${name}`).toEqual(first);
	}
	expect(warnings).toEqual([]);

	const { width, height } = game.page.viewportSize()!;
	await game.resize(height, width);
	await game.resize(width, height);

	const animations = () =>
		game.page.evaluate(() => {
			const { player, coins } = window.testHook.gameScene();
			const [coin] = coins.getChildren() as Phaser.Physics.Arcade.Sprite[];
			return [player, coin].map(({ anims }) => `${anims.getName()} ${anims.isPlaying}`);
		});
	const fingers = new Fingers(game);
	await (hasTouch ? fingers.hold("rightButton") : game.page.keyboard.down("ArrowRight"));
	await game.expectState({ velocityX: 160 });
	expect(await animations()).toEqual(["right true", "spin true"]);
	await (hasTouch ? fingers.lift() : game.page.keyboard.up("ArrowRight"));
	await game.expectState({ velocityX: 0 });
	expect((await animations())[0]).toContain("turn");
});

test("coins and bombs each play one sound, also after restarts", async ({ game, arrange }) => {
	await game.openAndStart();
	for (let i = 0; i < 2; i++) {
		await game.press("PAUSE");
		await game.newRun(() => game.press("RESTART"));
	}
	await game.page.evaluate(() => {
		const { sound } = window.testHook.game;
		const played: string[] = [];
		(window as { played?: string[] }).played = played;
		(sound as unknown as { sounds: Phaser.Sound.BaseSound[] }).sounds.forEach((item) =>
			item.on("play", () => played.push(item.key))
		);
	});
	const played = () => game.page.evaluate(() => (window as { played?: string[] }).played);

	await arrange.collectCoins(6);
	expect(await played()).toEqual(["collectSound"]);
	await game.press("PAUSE");
	await game.press("RESUME");
	await arrange.collectCoins(7);
	expect(await played()).toEqual(["collectSound", "collectSound"]);
	await arrange.fatalHit();
	await game.expectScene("GameOver");
	expect(await played()).toEqual(["collectSound", "collectSound", "explosionSound"]);
});
