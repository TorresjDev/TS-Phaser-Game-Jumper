import { fitCanvas } from "./fitCanvas";
import { Boot } from "./scenes/Boot";
import { Game } from "./scenes/Game";
import { GameOver } from "./scenes/GameOver";
import { Leaderboard } from "./scenes/Leaderboard";
import { MainMenu } from "./scenes/MainMenu";
import { Preloader } from "./scenes/Preloader";

//  Find out more information about the Game Config at:
//  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
const config: Phaser.Types.Core.GameConfig = {
	type: Phaser.AUTO,
	width: 1024,
	height: 768,
	parent: "game-container",
	backgroundColor: "#028af8",
	scale: {
		mode: Phaser.Scale.FIT,
		autoCenter: Phaser.Scale.CENTER_BOTH,
	},
	input: {
		// Fingers followed at once: left, right and jump. Phaser adds the mouse itself.
		activePointers: 3,
	},
	physics: {
		default: "arcade",
		arcade: {
			gravity: { x: 0, y: 369 },
			debug: false,
		},
	},
	scene: [Boot, Preloader, MainMenu, Leaderboard, Game, GameOver],
};

const game = new Phaser.Game(config);
fitCanvas(game);

export default game;
