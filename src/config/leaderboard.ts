export interface ScoreEntry {
	initials: string;
	score: number;
	/** ISO date, or empty when unknown. */
	createdAt: string;
}

export const LEADERBOARD_SIZE = 10;

export const isValidScore = (value: unknown): value is number =>
	Number.isSafeInteger(value) && (value as number) >= 0;

/** Best first. The earlier of two tied scores ranks higher; unknown dates count as oldest. */
export function rankScores(entries: ScoreEntry[]): ScoreEntry[] {
	const time = (entry: ScoreEntry): number => Date.parse(entry.createdAt) || 0;
	return [...entries]
		.sort((a, b) => b.score - a.score || time(a) - time(b))
		.slice(0, LEADERBOARD_SIZE);
}

/** True when a new score would make the list. Ties with the last place do not. */
export function qualifies(score: number, ranked: ScoreEntry[]): boolean {
	return (
		isValidScore(score) &&
		score > 0 &&
		(ranked.length < LEADERBOARD_SIZE || score > ranked[ranked.length - 1].score)
	);
}

/** Three characters: extras are cut and gaps are filled with "A". Empty if nothing is usable. */
export function normalizeInitials(raw: unknown): string {
	const usable = typeof raw === "string" ? raw.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
	return usable && usable.slice(0, 3).padEnd(3, "A");
}

/**
 * Reads saved text and keeps every valid entry, even from a damaged list.
 * "damaged" means the text is not exactly what the game would write for these entries, so replacing
 * it could lose something. This includes harmless formatting, which the game never produces.
 */
export function parseLeaderboard(raw: string | null): { entries: ScoreEntry[]; damaged: boolean } {
	if (!raw) {
		return { entries: [], damaged: false };
	}
	const parsed = parseJson(raw);
	// If the list itself is broken, look for whole entries inside the text.
	const items = Array.isArray(parsed) ? parsed : (raw.match(/\{[^{}]*\}/g) ?? []).map(parseJson);
	const entries = items.flatMap(toEntry);
	return { entries, damaged: raw !== JSON.stringify(entries) };
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function toEntry(item: unknown): ScoreEntry[] {
	const { initials, score, createdAt } = (item ?? {}) as Partial<Record<keyof ScoreEntry, unknown>>;
	if (typeof initials !== "string" || !/^[A-Z0-9]{3}$/.test(initials)) {
		return [];
	}
	if (!isValidScore(score) || score === 0) {
		return [];
	}
	const dated = typeof createdAt === "string" && !Number.isNaN(Date.parse(createdAt));
	return [{ initials, score, createdAt: dated ? createdAt : "" }];
}
