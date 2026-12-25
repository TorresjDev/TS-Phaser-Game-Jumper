/**
 * Left, right and jump buttons for touch screens. Also keeps PAUSE large enough for a finger.
 *
 * Every finger is followed on its own, so a button is held until the last finger on it lifts or
 * leaves. A finger that went down on a button controls whichever button it is on until it lifts.
 * One that went down anywhere else, or before these controls existed, does nothing.
 */
export class MobileControls {
	private scene: Phaser.Scene;
	private pauseButton: Phaser.GameObjects.Rectangle;
	private pauseLabel: Phaser.GameObjects.Text;
	private leftButton!: Phaser.GameObjects.Graphics;
	private rightButton!: Phaser.GameObjects.Graphics;
	private jumpButton!: Phaser.GameObjects.Graphics;
	
	// State: the button each finger is on, or undefined while it is off the buttons.
	private readonly fingers = new Map<
		Phaser.Input.Pointer,
		Phaser.GameObjects.Graphics | undefined
	>();
	
	// Configuration
	private readonly BUTTON_SIZE = 80;
	private readonly MARGIN = 20;
	private readonly GAP = 10;
	private readonly PAUSE_WIDTH = 92;
	private readonly PAUSE_HEIGHT = 40;
	private readonly PAUSE_FONT_SIZE = 15;
	// The smallest a control may be on the page, in CSS pixels.
	private readonly MIN_TOUCH_SIZE = 48;
	// Limits how much of the game the controls cover. Reached when the canvas is under 280 CSS
	// pixels wide, which is narrower than current phones.
	private readonly MAX_BUTTON_SIZE = 176;
	private readonly BUTTON_COLOR = 0x444444;
	private readonly BUTTON_ALPHA = 0.5;
	private readonly BUTTON_PRESSED_COLOR = 0x666666;
	private readonly BUTTON_PRESSED_ALPHA = 0.8;

	constructor(
		scene: Phaser.Scene,
		pauseButton: Phaser.GameObjects.Rectangle,
		pauseLabel: Phaser.GameObjects.Text
	) {
		this.scene = scene;
		this.pauseButton = pauseButton;
		this.pauseLabel = pauseLabel;
		this.createControls();
		this.setupInputHandlers();
		
		// Listen for resize events
		this.scene.scale.on('resize', this.handleResize, this);
	}

	private createControls(): void {
		// Create graphics objects if they don't exist
		if (!this.leftButton) this.leftButton = this.scene.add.graphics();
		if (!this.rightButton) this.rightButton = this.scene.add.graphics();
		if (!this.jumpButton) this.jumpButton = this.scene.add.graphics();

		// Set properties common to all buttons
		const shape = new Phaser.Geom.Rectangle(0, 0, this.BUTTON_SIZE, this.BUTTON_SIZE);
		this.buttons.forEach(btn => {
			btn.setScrollFactor(0);
			btn.setInteractive(shape, Phaser.Geom.Rectangle.Contains);
		});

		// On small screens PAUSE is large enough to hide a bomb, so it goes behind them as well.
		this.pauseButton.setDepth(0);
		this.pauseLabel.setDepth(0);

		// Set initial positions and draw
		this.updateLayout();
		this.drawButtons();
	}

	private get buttons(): Phaser.GameObjects.Graphics[] {
		return [this.leftButton, this.rightButton, this.jumpButton];
	}

	private updateLayout(): void {
		const { width, height, displayScale } = this.scene.scale;

		// The canvas is shrunk to fit the screen, so a size on the page needs more game pixels.
		// displayScale is infinite while the canvas has no size.
		const smallest = Math.min(
			this.MIN_TOUCH_SIZE * Math.max(displayScale.x, displayScale.y),
			this.MAX_BUTTON_SIZE
		);
		const size = Math.max(this.BUTTON_SIZE, smallest);
		const y = height - size - this.MARGIN;

		// Scaling a button also scales the area that reacts to touch, so the two always match.
		this.buttons.forEach(btn => btn.setScale(size / this.BUTTON_SIZE));
		this.leftButton.setPosition(this.MARGIN, y);
		this.rightButton.setPosition(this.MARGIN + size + this.GAP, y);
		this.jumpButton.setPosition(width - size - this.MARGIN, y);

		// PAUSE grows from its top right corner, away from the screen edge and the buttons below.
		const { right, top } = this.pauseButton.getBounds();
		const pauseWidth = Math.max(this.PAUSE_WIDTH, smallest);
		const pauseHeight = Math.max(this.PAUSE_HEIGHT, smallest);
		this.pauseButton
			.setSize(pauseWidth, pauseHeight)
			.setPosition(right - pauseWidth / 2, top + pauseHeight / 2);
		this.pauseLabel
			.setFontSize(this.PAUSE_FONT_SIZE * (pauseWidth / this.PAUSE_WIDTH))
			.setPosition(this.pauseButton.x, this.pauseButton.y);
	}

	private drawButtons(): void {
		this.drawButton(this.leftButton, this.isLeft, 'left');
		this.drawButton(this.rightButton, this.isRight, 'right');
		this.drawButton(this.jumpButton, this.isJump, 'jump');
	}

	private drawButton(
		graphics: Phaser.GameObjects.Graphics, 
		isPressed: boolean, 
		type: 'left' | 'right' | 'jump'
	): void {
		graphics.clear();

		// Background
		graphics.fillStyle(isPressed ? this.BUTTON_PRESSED_COLOR : this.BUTTON_COLOR, isPressed ? this.BUTTON_PRESSED_ALPHA : this.BUTTON_ALPHA);
		graphics.fillRoundedRect(0, 0, this.BUTTON_SIZE, this.BUTTON_SIZE, 10);

		// Icon
		graphics.fillStyle(0xffffff, 0.9);
		
		const cx = this.BUTTON_SIZE / 2;
		const cy = this.BUTTON_SIZE / 2;
		const arrowSize = this.BUTTON_SIZE * 0.4;

		if (type === 'left') {
			graphics.fillTriangle(
				cx + arrowSize * 0.3, cy - arrowSize * 0.5,
				cx + arrowSize * 0.3, cy + arrowSize * 0.5,
				cx - arrowSize * 0.4, cy
			);
		} else if (type === 'right') {
			graphics.fillTriangle(
				cx - arrowSize * 0.3, cy - arrowSize * 0.5,
				cx - arrowSize * 0.3, cy + arrowSize * 0.5,
				cx + arrowSize * 0.4, cy
			);
		} else if (type === 'jump') {
			// Up arrow
			graphics.fillTriangle(
				cx - arrowSize * 0.5, cy + arrowSize * 0.3,
				cx + arrowSize * 0.5, cy + arrowSize * 0.3,
				cx, cy - arrowSize * 0.4
			);
		}
	}

	private setupInputHandlers(): void {
		const { input, game } = this.scene;
		input.on(Phaser.Input.Events.POINTER_DOWN, this.handleDown, this);
		input.on(Phaser.Input.Events.POINTER_MOVE, this.handleMove, this);
		input.on(Phaser.Input.Events.POINTER_UP, this.handleUp, this);
		input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.handleUp, this);
		// Phaser does not report fingers that move outside the canvas.
		game.canvas.addEventListener('touchmove', this.handleTouchMove, { passive: true });
	}

	private handleDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
		const button = this.findButton(over);
		if (button) {
			this.moveFinger(pointer, button);
		} else {
			this.handleUp(pointer);
		}
	}

	private handleMove(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
		if (this.fingers.has(pointer)) {
			this.moveFinger(pointer, this.findButton(over));
		}
	}

	private handleUp(pointer: Phaser.Input.Pointer): void {
		if (this.fingers.delete(pointer)) {
			this.drawButtons();
		}
	}

	private readonly handleTouchMove = (event: TouchEvent): void => {
		for (const { identifier, clientX, clientY } of Array.from(event.changedTouches)) {
			if (document.elementFromPoint(clientX, clientY) === this.scene.game.canvas) {
				continue;
			}
			for (const pointer of this.fingers.keys()) {
				if (pointer.wasTouch && pointer.identifier === identifier) {
					this.moveFinger(pointer, undefined);
				}
			}
		}
	};

	private findButton(
		over: Phaser.GameObjects.GameObject[]
	): Phaser.GameObjects.Graphics | undefined {
		return this.buttons.find(btn => over.includes(btn));
	}

	private moveFinger(
		pointer: Phaser.Input.Pointer,
		button: Phaser.GameObjects.Graphics | undefined
	): void {
		if (this.fingers.has(pointer) && this.fingers.get(pointer) === button) {
			return;
		}
		this.fingers.set(pointer, button);
		this.drawButtons();
	}

	private isHeld(button: Phaser.GameObjects.Graphics): boolean {
		return Array.from(this.fingers.values()).includes(button);
	}

	private handleResize(): void {
		this.updateLayout();
	}

	// Public API for Game Scene
	public get isLeft(): boolean { return this.isHeld(this.leftButton); }
	public get isRight(): boolean { return this.isHeld(this.rightButton); }
	public get isJump(): boolean { return this.isHeld(this.jumpButton); }

	/**
	 * Safe to call more than once. The resize and touchmove listeners are on the whole game, so
	 * Phaser does not remove them when the scene ends.
	 */
	public destroy(): void {
		this.scene.scale.off('resize', this.handleResize, this);
		const { input, game } = this.scene;
		input.off(Phaser.Input.Events.POINTER_DOWN, this.handleDown, this);
		input.off(Phaser.Input.Events.POINTER_MOVE, this.handleMove, this);
		input.off(Phaser.Input.Events.POINTER_UP, this.handleUp, this);
		input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.handleUp, this);
		game.canvas.removeEventListener('touchmove', this.handleTouchMove);
		this.fingers.clear();
		this.buttons.forEach(btn => btn.destroy());
	}
}

