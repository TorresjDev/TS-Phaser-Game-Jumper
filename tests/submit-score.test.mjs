// Tests what happens to a finished run's score on the Game Over screen.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SaveData } from "../src/state/SaveData.ts";
import { submitScore } from "../src/state/submitScore.ts";

const setup = (scores = []) => {
	const items = new Map();
	const storage = {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => items.set(key, value),
	};
	const saves = new SaveData(() => storage);
	scores.forEach((score) => saves.addScore("OLD", score));
	return saves;
};
const finish = (score) => ({ score, best: score, submitted: false });
const board = (saves) =>
	saves.loadLeaderboard().map(({ initials, score }) => `${initials} ${score}`);
const TEN = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];

const counter = (answer) => {
	const ask = () => {
		ask.calls += 1;
		return answer;
	};
	ask.calls = 0;
	return ask;
};

describe("asking for initials", () => {
	for (const [name, scores, score, asks] of [
		["a positive score on an empty board", [], 10, 1],
		["a score that beats tenth place", TEN, 20, 1],
		["zero", [], 0, 0],
		["a score below tenth place", TEN.map((s) => s + 10), 10, 0],
		["a tie with tenth place", TEN, 10, 0],
		["NaN", [], NaN, 0],
	]) {
		test(`${asks ? "asks" : "does not ask"} for ${name}`, () => {
			const saves = setup(scores);
			const ask = counter("ABC");
			submitScore(finish(score), saves, ask);
			assert.equal(ask.calls, asks);
			assert.equal(board(saves).includes(`ABC ${score}`), asks === 1);
		});
	}

	test("cancelling adds nothing and keeps the personal best", () => {
		const saves = setup([50]);
		saves.recordBest(80);
		assert.equal(
			submitScore(finish(80), saves, () => null),
			"skipped"
		);
		assert.deepEqual(board(saves), ["OLD 50"]);
		assert.equal(saves.recordBest(0), 80);
	});

	test("a missing or broken prompt adds nothing and does not throw", () => {
		const blocked = () => {
			throw new Error("prompt() is not supported");
		};
		const missing = () => ({}).prompt("Initials");
		for (const ask of [blocked, missing, () => undefined]) {
			const saves = setup([50]);
			assert.equal(submitScore(finish(80), saves, ask), "unavailable");
			assert.deepEqual(board(saves), ["OLD 50"]);
		}
	});

	for (const [typed, saved] of [
		["abc", "ABC"],
		["wxyz", "WXY"],
		[" a1 ", "A1A"],
		["<b>", "BAA"],
		["a", "AAA"],
		["ab", "ABA"],
		["AAA", "AAA"],
	]) {
		test(`saves "${typed}" as ${saved}`, () => {
			const saves = setup();
			assert.equal(
				submitScore(finish(80), saves, () => typed),
				"added"
			);
			assert.deepEqual(board(saves), [`${saved} 80`]);
		});
	}
});

describe("unusable initials", () => {
	for (const typed of ["", "   ", "!!!", "\u00e9\u00f1"]) {
		test(`"${typed}" adds nothing, keeps the personal best and is final`, () => {
			const saves = setup([50]);
			saves.recordBest(80);
			const run = finish(80);
			assert.equal(
				submitScore(run, saves, () => typed),
				"skipped"
			);
			submitScore(run, saves, () => "ABC");
			assert.deepEqual(board(saves), ["OLD 50"]);
			assert.equal(saves.recordBest(0), 80);
		});
	}
});

describe("one submission per run", () => {
	test("opening Game Over again does not add the run twice", () => {
		const saves = setup();
		const run = finish(80);
		const ask = counter("ABC");
		submitScore(run, saves, ask);
		submitScore(run, saves, ask);
		assert.equal(ask.calls, 1);
		assert.deepEqual(board(saves), ["ABC 80"]);
	});

	test("a second call while the prompt is open does nothing", () => {
		const saves = setup();
		const run = finish(80);
		submitScore(run, saves, () => {
			submitScore(run, saves, () => "TWO");
			return "ONE";
		});
		assert.deepEqual(board(saves), ["ONE 80"]);
	});

	test("cancelling is final for that run", () => {
		const saves = setup();
		const run = finish(80);
		submitScore(run, saves, () => null);
		submitScore(run, saves, () => "ABC");
		assert.deepEqual(board(saves), []);
	});

	test("two runs with the same score and initials are both saved", () => {
		const saves = setup();
		submitScore(finish(80), saves, () => "ABC");
		submitScore(finish(80), saves, () => "ABC");
		assert.deepEqual(board(saves), ["ABC 80", "ABC 80"]);
	});
});
