export interface GameSettings {
	sfxEnabled: boolean;
	sfxVolume: number;
	edgeWrapEnabled: boolean;
	startingLives: number;
}

export const LIVES_OPTIONS = [1, 3, 5, -1] as const;

export const DEFAULT_SETTINGS: GameSettings = {
	sfxEnabled: true,
	sfxVolume: 0.8,
	edgeWrapEnabled: true,
	startingLives: 3,
};

export function formatLives(value: number): string {
	return value < 0 ? "Unlimited" : String(value);
}

export function nextLivesOption(current: number): number {
	const idx = LIVES_OPTIONS.findIndex((value) => value === current);
	const nextIdx = idx >= 0 ? (idx + 1) % LIVES_OPTIONS.length : 0;
	return LIVES_OPTIONS[nextIdx];
}

export function nextVolumeOption(current: number): number {
	const steps = [0, 0.25, 0.5, 0.75, 1];
	const rounded = Math.round(current * 100) / 100;
	const idx = steps.findIndex((value) => value === rounded);
	const nextIdx = idx >= 0 ? (idx + 1) % steps.length : 0;
	return steps[nextIdx];
}

export function formatVolume(value: number): string {
	return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

/** Reads saved text. Each missing or invalid field gets its default; valid ones are kept. */
export function parseSettings(raw: string | null): GameSettings {
	let saved: Partial<Record<keyof GameSettings, unknown>> = {};
	try {
		saved = JSON.parse(raw ?? "{}") ?? {};
	} catch {
		// Unreadable text: use the defaults.
	}
	const { sfxEnabled, sfxVolume, edgeWrapEnabled, startingLives } = saved;
	return {
		sfxEnabled: typeof sfxEnabled === "boolean" ? sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
		sfxVolume:
			typeof sfxVolume === "number" && sfxVolume >= 0 && sfxVolume <= 1
				? sfxVolume
				: DEFAULT_SETTINGS.sfxVolume,
		edgeWrapEnabled:
			typeof edgeWrapEnabled === "boolean" ? edgeWrapEnabled : DEFAULT_SETTINGS.edgeWrapEnabled,
		startingLives:
			LIVES_OPTIONS.find((option) => option === startingLives) ?? DEFAULT_SETTINGS.startingLives,
	};
}
