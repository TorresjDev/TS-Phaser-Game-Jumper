import { normalizeInitials, qualifies } from "../config/leaderboard";
import type { SaveData } from "./SaveData";

export interface FinishedRun {
	score: number;
	best: number;
	/** Set on the first try, so one run can never be submitted twice. */
	submitted: boolean;
}

export type SubmitResult = "none" | "added" | "skipped" | "unavailable";

/**
 * Offers a finished run to the leaderboard. Asks for initials only when the score makes the list.
 * Cancelling (null) adds nothing. A missing or blocked prompt adds nothing and never throws.
 */
export function submitScore(
	run: FinishedRun,
	saves: Pick<SaveData, "loadLeaderboard" | "addScore">,
	askInitials: () => string | null
): SubmitResult {
	if (run.submitted) {
		return "none";
	}
	run.submitted = true;
	if (!qualifies(run.score, saves.loadLeaderboard())) {
		return "none";
	}

	let answer: string | null | undefined;
	try {
		answer = askInitials();
	} catch {
		return "unavailable";
	}
	if (typeof answer !== "string") {
		return answer === null ? "skipped" : "unavailable";
	}
	saves.addScore(normalizeInitials(answer), run.score);
	return "added";
}
