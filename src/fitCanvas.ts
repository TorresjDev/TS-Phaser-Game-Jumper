/**
 * Keeps the canvas fitted to its container when a phone is turned.
 *
 * Phaser 3.90 gets this wrong on its own: when the orientation changes, refresh() sizes the canvas
 * with the old container size and only then reads the new one. Later checks see no difference, so
 * the canvas keeps the size of the previous orientation.
 *
 * Phaser reports "resize" at the end of every refresh. If the canvas does not fit the container
 * size Phaser knows by then, one more refresh corrects it. That one fits, so this cannot loop.
 *
 * Call once per game. Phaser removes the listener together with the game.
 */
export function fitCanvas({ scale }: Phaser.Game): void {
	scale.on(Phaser.Scale.Events.RESIZE, () => {
		const { parentSize, displaySize } = scale;
		const fittedWidth = Math.min(parentSize.width, parentSize.height * displaySize.aspectRatio);
		if (Math.abs(displaySize.width - fittedWidth) > 0.5) {
			scale.refresh();
		}
	});
}
