import {
	isValidScore,
	normalizeInitials,
	parseLeaderboard,
	rankScores,
	type ScoreEntry,
} from "../config/leaderboard";
import { DEFAULT_SETTINGS, type GameSettings, parseSettings } from "../config/settings";

const BEST_KEY = "jumper.bestScore";
const LEADERBOARD_KEY = "jumper.leaderboard.v1";
const LEADERBOARD_BACKUP_KEY = "jumper.leaderboard.v1.backup";
const SETTINGS_KEY = "jumper.settings.v1";

type GetStorage = () => Pick<Storage, "getItem" | "setItem"> | null | undefined;
type ReadResult = { ok: true; value: string | null } | { ok: false };

/**
 * Personal best, leaderboard and settings. Nothing here throws when storage is blocked or full.
 *
 * Anything that could not be saved stays in memory and is merged into the saved records on the
 * next successful try. Storage is never written after a failed read, so records that could not be
 * read are never replaced.
 */
export class SaveData {
	private readonly getStorage: GetStorage;
	private lastReadFailed = false;

	// For each record: what storage held when last read, and what still has to be saved.
	private savedBest = 0;
	private unsavedBest = 0;
	private savedScores: ScoreEntry[] = [];
	private unsavedScores: ScoreEntry[] = [];
	private savedSettings: GameSettings = { ...DEFAULT_SETTINGS };
	private unsavedSettings: Partial<GameSettings> = {};
	private currentSettings: GameSettings = { ...DEFAULT_SETTINGS };

	constructor(getStorage: GetStorage) {
		this.getStorage = getStorage;
	}

	/** True when saved data cannot be read, or something from this session is not saved. */
	hasSaveProblem(): boolean {
		return (
			this.lastReadFailed ||
			this.unsavedBest > 0 ||
			this.unsavedScores.length > 0 ||
			Object.keys(this.unsavedSettings).length > 0
		);
	}

	/** Tries again to save anything that is still only in memory. */
	sync(): void {
		this.syncBest();
		this.loadLeaderboard();
		this.loadSettings();
	}

	/** Records a score and returns the personal best, which never goes down. */
	recordBest(score: number): number {
		if (isValidScore(score)) {
			this.unsavedBest = Math.max(this.unsavedBest, score);
		}
		return this.syncBest();
	}

	/** Returns false, and adds nothing, for an invalid score or unusable initials. */
	addScore(rawInitials: string, score: number): boolean {
		const initials = normalizeInitials(rawInitials);
		if (!initials || !isValidScore(score) || score === 0) {
			return false;
		}
		const entry = { initials, score, createdAt: new Date().toISOString() };
		this.unsavedScores = rankScores([...this.unsavedScores, entry]);
		this.loadLeaderboard();
		return true;
	}

	loadLeaderboard(): ScoreEntry[] {
		const stored = this.read(LEADERBOARD_KEY);
		if (stored.ok) {
			const { entries, damaged } = parseLeaderboard(stored.value);
			this.savedScores = rankScores(entries);
			if (this.unsavedScores.length > 0) {
				const merged = rankScores([...entries, ...this.unsavedScores]);
				const safeToReplace = !damaged || this.backUpLeaderboard(stored.value ?? "");
				if (safeToReplace && this.write(LEADERBOARD_KEY, JSON.stringify(merged))) {
					this.savedScores = merged;
					this.unsavedScores = [];
				}
			}
		}
		return rankScores([...this.savedScores, ...this.unsavedScores]);
	}

	loadSettings(): GameSettings {
		const stored = this.read(SETTINGS_KEY);
		if (stored.ok) {
			this.savedSettings = parseSettings(stored.value);
			if (Object.keys(this.unsavedSettings).length > 0) {
				const merged = { ...this.savedSettings, ...this.unsavedSettings };
				if (this.write(SETTINGS_KEY, JSON.stringify(merged))) {
					this.savedSettings = merged;
					this.unsavedSettings = {};
				}
			}
		}
		this.currentSettings = { ...this.savedSettings, ...this.unsavedSettings };
		return { ...this.currentSettings };
	}

	/** Saves only the fields that changed, so settings that could not be read are kept. */
	saveSettings(settings: GameSettings): void {
		const changed = Object.entries(settings).filter(
			([key, value]) => value !== this.currentSettings[key as keyof GameSettings]
		);
		Object.assign(this.unsavedSettings, Object.fromEntries(changed));
		this.loadSettings();
		// The scene keeps using its own copy, so the next change is compared with that.
		this.currentSettings = { ...settings };
	}

	private syncBest(): number {
		const stored = this.read(BEST_KEY);
		if (stored.ok) {
			const value = /^\d+$/.test(stored.value ?? "") ? Number(stored.value) : 0;
			this.savedBest = isValidScore(value) ? value : 0;
			if (this.unsavedBest > this.savedBest && this.write(BEST_KEY, String(this.unsavedBest))) {
				this.savedBest = this.unsavedBest;
			}
			if (this.unsavedBest <= this.savedBest) {
				this.unsavedBest = 0;
			}
		}
		return Math.max(this.savedBest, this.unsavedBest);
	}

	/** Keeps a copy of damaged text before it is replaced. */
	private backUpLeaderboard(damagedText: string): boolean {
		const backup = this.read(LEADERBOARD_BACKUP_KEY);
		if (!backup.ok) {
			return false;
		}
		if (backup.value?.includes(damagedText)) {
			return true;
		}
		const text = backup.value ? `${backup.value}\n${damagedText}` : damagedText;
		return this.write(LEADERBOARD_BACKUP_KEY, text);
	}

	private read(key: string): ReadResult {
		try {
			const storage = this.getStorage();
			this.lastReadFailed = !storage;
			return storage ? { ok: true, value: storage.getItem(key) } : { ok: false };
		} catch {
			this.lastReadFailed = true;
			return { ok: false };
		}
	}

	private write(key: string, value: string): boolean {
		try {
			const storage = this.getStorage();
			storage?.setItem(key, value);
			return Boolean(storage);
		} catch {
			return false;
		}
	}
}

export const saveData = new SaveData(() => window.localStorage);
