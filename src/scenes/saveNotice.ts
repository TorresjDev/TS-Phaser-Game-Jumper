import type { Scene } from "phaser";
import { saveData } from "../state/SaveData";

const MESSAGE = "Saving unavailable. Unsaved progress may be lost on refresh or close.";

/** A quiet line of text, shown only while something cannot be read or saved. */
export function addSaveNotice(scene: Scene, y: number): Phaser.GameObjects.Text {
	const notice = scene.add
		.text(scene.scale.width / 2, y, MESSAGE, {
			fontFamily: "Arial",
			fontSize: 22,
			color: "#fff59d",
			align: "center",
			stroke: "#000000",
			strokeThickness: 4,
		})
		.setOrigin(0.5);
	refreshSaveNotice(notice);
	return notice;
}

export function refreshSaveNotice(notice?: Phaser.GameObjects.Text): void {
	notice?.setVisible(saveData.hasSaveProblem());
}
