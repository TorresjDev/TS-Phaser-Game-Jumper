/**
 * Keeps the canvas fitted to its container when a phone is turned.
 *
 * Phaser 3.90 gets this wrong on its own: when the orientation changes, refresh() sizes the canvas
 * with the old container size and only then reads the new one. Later checks see no difference, so
 * the canvas keeps the size of the previous orientation.
 *
 * Phaser reports "resize" at the end of every refresh. If the canvas does not fit the container
 * size Phaser knows by then, one more refresh corrects it.
 *
 * That refresh reports "resize" too, so `correcting` limits it to one correction at a time, even
 * if the canvas still does not fit. A container without any width or height, such as a hidden one,
 * is left alone: no canvas fits it. Phaser refreshes again when the container gets its space back.
 *
 * Call once per game. Phaser removes the listener together with the game.
 */
export function fitCanvas({ scale }: Phaser.Game): void {
	let correcting = false;
	scale.on(Phaser.Scale.Events.RESIZE, () => {
		const { parentSize, displaySize } = scale;
		if (correcting || parentSize.width <= 0 || parentSize.height <= 0) {
			return;
		}
		const fittedWidth = Math.min(parentSize.width, parentSize.height * displaySize.aspectRatio);
		if (Math.abs(displaySize.width - fittedWidth) <= 0.5) {
			return;
		}
		correcting = true;
		try {
			scale.refresh();
		} finally {
			correcting = false;
		}
	});
}
