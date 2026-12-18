import { Scene } from "phaser";
import { saveData } from "../state/SaveData";
import { submitScore, type FinishedRun } from "../state/submitScore";
import { addSaveNotice, refreshSaveNotice } from "./saveNotice";

const PROMPT_DELAY_MS = 50;

export class GameOver extends Scene {
	constructor() {
		super("GameOver");
	}

	create(): void {
		const { width, height } = this.scale;
		const run = this.registry.get("finishedRun") as FinishedRun | undefined;

		this.cameras.main.setBackgroundColor(0xff0000);
		this.add.image(width / 2, height / 2, "background").setAlpha(0.5);
		this.add
			.text(width / 2, height * 0.18, "Game Over", {
				fontFamily: "Arial Black",
				fontSize: 64,
				color: "#ffffff",
				stroke: "#000000",
				strokeThickness: 8,
				align: "center",
			})
			.setOrigin(0.5);

		this.add
			.text(width / 2, height * 0.33, `Score: ${run?.score ?? 0}\nBest: ${run?.best ?? 0}`, {
				fontFamily: "Arial",
				fontSize: 32,
				color: "#ffffff",
				align: "center",
				stroke: "#000000",
				strokeThickness: 6,
			})
			.setOrigin(0.5);
		const topScores = this.add
			.text(width / 2, height * 0.56, this.topScoresText(), {
				fontFamily: "Courier New",
				fontSize: 26,
				color: "#fffde7",
				align: "center",
				stroke: "#000000",
				strokeThickness: 4,
			})
			.setOrigin(0.5);
		const saveNotice = addSaveNotice(this, height * 0.75);

		this.setupNavigation();

		if (!run) {
			return;
		}
		// The prompt stops the page, so wait until this screen has been drawn.
		this.time.delayedCall(PROMPT_DELAY_MS, () => {
			const result = submitScore(run, saveData, () =>
				window.prompt("Enter 3-character initials for the leaderboard:", "AAA")
			);
			topScores.setText(this.topScoresText());
			refreshSaveNotice(saveNotice);
			if (result === "unavailable") {
				const reason =
					"This browser can't ask for initials, so this score is not on the leaderboard.";
				saveNotice
					.setText(saveNotice.visible ? [reason, saveNotice.text] : reason)
					.setVisible(true);
			}
		});
	}

	private setupNavigation(): void {
		const { width, height } = this.scale;
		const buttonY = height * 0.86;
		const buttonW = 210;
		const buttonH = 66;
		const gap = 18;
		const startX = width / 2 - buttonW - gap;

		const playAgainButton = this.add
			.rectangle(startX, buttonY, buttonW, buttonH, 0xe74c3c)
			.setStrokeStyle(3, 0xffffff)
			.setInteractive({ cursor: "pointer" });
		const mainMenuButton = this.add
			.rectangle(width / 2, buttonY, buttonW, buttonH, 0x6d4c41)
			.setStrokeStyle(3, 0xffffff)
			.setInteractive({ cursor: "pointer" });
		const leaderboardButton = this.add
			.rectangle(startX + (buttonW + gap) * 2, buttonY, buttonW, buttonH, 0x00695c)
			.setStrokeStyle(3, 0xffffff)
			.setInteractive({ cursor: "pointer" });

		this.add
			.text(playAgainButton.x, buttonY, "PLAY AGAIN", {
				fontFamily: "Arial Black",
				fontSize: 24,
				color: "#ffffff",
			})
			.setOrigin(0.5);
		this.add
			.text(mainMenuButton.x, buttonY, "MAIN MENU", {
				fontFamily: "Arial Black",
				fontSize: 22,
				color: "#ffffff",
			})
			.setOrigin(0.5);
		this.add
			.text(leaderboardButton.x, buttonY, "LEADERBOARD", {
				fontFamily: "Arial Black",
				fontSize: 20,
				color: "#ffffff",
			})
			.setOrigin(0.5);

		playAgainButton.on("pointerdown", () => this.scene.start("Game"));
		mainMenuButton.on("pointerdown", () => this.scene.start("MainMenu"));
		leaderboardButton.on("pointerdown", () => this.scene.start("Leaderboard"));
	}

	private topScoresText(): string {
		const lines = saveData
			.loadLeaderboard()
			.slice(0, 5)
			.map((entry, idx) => `${idx + 1}. ${entry.initials} - ${entry.score}`);
		return lines.join("\n") || "No scores yet";
	}
}
