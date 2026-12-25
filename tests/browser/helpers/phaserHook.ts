import type { RunState } from "../../../src/state/RunState";

/** The parts of the Game scene that tests read or change. They are private in the game's code. */
export interface GameScene extends Phaser.Scene {
	run: RunState;
	player: Phaser.Physics.Arcade.Sprite;
	coins: Phaser.Physics.Arcade.StaticGroup;
	bombs: Phaser.Physics.Arcade.Group;
	scoreText: Phaser.GameObjects.Text;
	mobileControls?: Record<"leftButton" | "rightButton" | "jumpButton", Phaser.GameObjects.Graphics> &
		Record<"isLeft" | "isRight" | "isJump", boolean>;
}

declare global {
	interface Window {
		testHook: {
			game: Phaser.Game;
			/** Key of the running scene, once it is fully set up. */
			sceneKey(): string | undefined;
			gameScene(): GameScene;
			previousRun?: RunState;
		};
	}
}

/**
 * Runs in the page before the game's code. The game has no test code of its own: Phaser sets
 * window.Phaser while it loads, and this uses that moment to remember the game when it starts.
 */
export function installPhaserHook(): void {
	let phaser: typeof Phaser;
	const hook = {
		sceneKey: () => {
			const scene = hook.game?.scene.getScenes(true)[0];
			// Objects only react to input from the frame after they were created.
			return scene?.sys.isActive() && scene.time.now > scene.time.startTime
				? scene.sys.settings.key
				: undefined;
		},
		gameScene: () => hook.game.scene.getScene("Game") as GameScene,
	} as Window["testHook"];
	window.testHook = hook;

	Object.defineProperty(window, "Phaser", {
		configurable: true,
		get: () => phaser,
		set(value: typeof Phaser) {
			phaser = value;
			const prototype = value.Game.prototype as unknown as { boot(): void };
			const { boot } = prototype;
			prototype.boot = function (this: Phaser.Game) {
				hook.game = this;
				boot.call(this);
			};
		},
	});
}
