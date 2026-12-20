import type { Arrange } from "./arrange";
import type { GamePage } from "./gamePage";

interface Exit {
	leave(game: GamePage, arrange: Arrange): Promise<unknown>;
	startAgain(game: GamePage): Promise<unknown>;
}

const openPauseMenu = (game: GamePage): Promise<void> => game.press("PAUSE");
const die = async (game: GamePage, arrange: Arrange): Promise<void> => {
	await arrange.fatalHit();
	await game.expectScene("GameOver");
};
const goToMainMenu = async (game: GamePage): Promise<void> => {
	await game.press("MAIN MENU");
	await game.expectScene("MainMenu");
};
const startFromMenu = (game: GamePage) => game.newRun(() => game.press("START GAME"));
const playAgain = (game: GamePage) => game.newRun(() => game.press("PLAY AGAIN"));

/** Every way to leave a run and start the next one. */
export const EXITS: Record<string, Exit> = {
	"Pause > Restart": {
		leave: openPauseMenu,
		startAgain: (game) => game.newRun(() => game.press("RESTART")),
	},
	"Pause > Main Menu": {
		leave: async (game) => {
			await openPauseMenu(game);
			await goToMainMenu(game);
		},
		startAgain: startFromMenu,
	},
	"Game Over > Play Again": { leave: die, startAgain: playAgain },
	"Game Over > Main Menu": {
		leave: async (game, arrange) => {
			await die(game, arrange);
			await goToMainMenu(game);
		},
		startAgain: startFromMenu,
	},
	"Timeout > Play Again": {
		leave: async (game, arrange) => {
			await arrange.lastSecond();
			await game.expectScene("GameOver");
		},
		startAgain: playAgain,
	},
};

/** Things that belong to the whole game, so Phaser does not remove them when a scene ends. */
export function countShared(game: GamePage) {
	return game.page.evaluate(() => {
		const { game } = window.testHook;
		// Phaser has no public way to count these.
		type Listener = { context?: { leftButton?: Phaser.GameObjects.Graphics } };
		const { _events } = game.scale as unknown as { _events: { resize?: Listener | Listener[] } };
		const controls = [_events.resize ?? []]
			.flat()
			.flatMap(({ context }) => (context?.leftButton ? [context.leftButton] : []));
		return {
			sounds: (game.sound as unknown as { sounds: unknown[] }).sounds.length,
			resizeListeners: game.scale.listenerCount("resize"),
			touchControls: controls.length,
			staleTouchControls: controls.filter((button) => !button.scene).length,
			pointers: game.input.pointers.length,
			animations: (game.anims as unknown as { anims: { size: number } }).anims.size,
		};
	});
}

/** Things that belong to the running Game scene. */
export function countInScene(game: GamePage) {
	return game.page.evaluate(() => {
		const { game, gameScene } = window.testHook;
		const scene = gameScene();
		const { _active } = scene.physics.world.colliders as unknown as { _active: unknown[] };
		const { _active: timers } = scene.time as unknown as { _active: unknown[] };
		const emitters = [
			game.events,
			game.input.events,
			scene.events,
			scene.input,
			scene.input.keyboard!,
		];
		return {
			sceneObjects: scene.children.length,
			colliders: _active.length,
			timers: timers.length,
			tweens: scene.tweens.getTweens().length,
			otherListeners: emitters
				.flatMap((emitter) => emitter.eventNames().map((name) => emitter.listenerCount(name)))
				.reduce((total, count) => total + count, 0),
		};
	});
}

/** Starts listening, and returns a function that lists every sound played since then. */
export async function recordSounds(game: GamePage): Promise<() => Promise<string[]>> {
	await game.page.evaluate(() => {
		const { sound } = window.testHook.game;
		const played: string[] = [];
		(window as { played?: string[] }).played = played;
		(sound as unknown as { sounds: Phaser.Sound.BaseSound[] }).sounds.forEach((item) =>
			item.on("play", () => played.push(item.key))
		);
	});
	return () => game.page.evaluate(() => (window as { played?: string[] }).played!);
}
