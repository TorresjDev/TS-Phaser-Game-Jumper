// Tests the real game rules in src/state/RunState.ts. Node 24 runs TypeScript files directly.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RunState } from "../src/state/RunState.ts";

const COINS = 19;
const UNLIMITED = -1;

const newRun = (startingLives = 3) => new RunState({ startingLives }, COINS);

const collectAll = (run) => {
	const results = [];
	for (let coin = 0; coin < COINS; coin++) {
		results.push(run.collectCoin(coin));
	}
	return results;
};

const runOutOfTime = (run) => {
	const results = [];
	for (let second = 0; second < 45; second++) {
		results.push(run.tick());
	}
	return results;
};

describe("starting a run", () => {
	test("starts with a clean score, clock, lives and flags", () => {
		const run = newRun(5);
		assert.equal(run.score, 0);
		assert.equal(run.timeLeft, 45);
		assert.equal(run.lives, 5);
		assert.equal(run.paused, false);
		assert.equal(run.ended, false);
	});

	test("carries nothing over from a previous run", () => {
		const previous = newRun(1);
		collectAll(previous);
		previous.paused = true;
		previous.paused = false;
		previous.takeHit();

		const next = newRun(3);
		assert.equal(next.score, 0);
		assert.equal(next.timeLeft, 45);
		assert.equal(next.lives, 3);
		assert.equal(next.ended, false);
		assert.equal(next.collectCoin(18), "collected");
		assert.equal(next.score, 10);
	});
});

describe("collecting coins", () => {
	test("pays 10 points and 3 seconds", () => {
		const run = newRun();
		assert.equal(run.collectCoin(0), "collected");
		assert.equal(run.score, 10);
		assert.equal(run.timeLeft, 48);
	});

	test("pays once when the same coin is reported twice", () => {
		const run = newRun();
		run.collectCoin(4);
		assert.equal(run.collectCoin(4), "ignored");
		assert.equal(run.score, 10);
		assert.equal(run.timeLeft, 48);
	});

	test("pays exactly 190 points for all 19 coins", () => {
		const run = newRun();
		const results = collectAll(run);
		assert.equal(run.score, 190);
		assert.equal(run.timeLeft, 45 + 19 * 3);
		assert.deepEqual(results, [...Array(18).fill("collected"), "set-complete"]);
	});

	test("does not pay again while the player stays on the last coin", () => {
		const run = newRun();
		collectAll(run);
		for (let frame = 0; frame < 600; frame++) {
			run.releaseCoins((coin) => coin === 18);
			assert.equal(run.collectCoin(18), "ignored");
		}
		assert.equal(run.score, 190);
		assert.equal(run.timeLeft, 45 + 19 * 3);
	});

	test("pays again once the player has left the coin and returned", () => {
		const run = newRun();
		collectAll(run);
		run.releaseCoins((coin) => coin === 18);
		run.releaseCoins(() => false);
		assert.equal(run.collectCoin(18), "collected");
		assert.equal(run.score, 200);
	});

	test("makes the other coins of the next set available straight away", () => {
		const run = newRun();
		collectAll(run);
		run.releaseCoins((coin) => coin === 18);
		assert.equal(run.collectCoin(0), "collected");
		assert.equal(run.score, 200);
	});

	test("keeps every coin collectible over several sets", () => {
		const run = newRun();
		for (let set = 1; set <= 3; set++) {
			run.releaseCoins(() => false);
			collectAll(run);
			assert.equal(run.score, set * 190);
		}
	});
});

describe("pausing", () => {
	test("blocks coins, damage and the clock until resumed", () => {
		const run = newRun();
		run.paused = true;
		assert.equal(run.collectCoin(0), "ignored");
		assert.equal(run.takeHit(), "ignored");
		assert.equal(run.tick(), "ignored");
		assert.deepEqual([run.score, run.lives, run.timeLeft], [0, 3, 45]);

		run.paused = false;
		assert.equal(run.collectCoin(0), "collected");
	});
});

describe("ending a run", () => {
	test("locks the score, clock and lives after death", () => {
		const run = newRun(1);
		run.collectCoin(0);
		assert.equal(run.takeHit(), "dead");
		assert.equal(run.collectCoin(1), "ignored");
		assert.equal(run.takeHit(), "ignored");
		assert.deepEqual([run.score, run.timeLeft, run.lives], [10, 48, 0]);
	});

	test("locks the score and clock after time runs out", () => {
		const run = newRun();
		runOutOfTime(run);
		assert.equal(run.collectCoin(0), "ignored");
		assert.deepEqual([run.score, run.timeLeft], [0, 0]);
	});

	test("reports time running out exactly once", () => {
		const run = newRun();
		const results = [...runOutOfTime(run), run.tick(), run.tick()];
		assert.equal(results.filter((result) => result === "expired").length, 1);
		assert.equal(results.indexOf("expired"), 44);
	});

	test("ends once when death comes before the clock", () => {
		const run = newRun(1);
		const endings = [run.takeHit(), ...runOutOfTime(run), run.takeHit()];
		assert.deepEqual(
			endings.filter((result) => result !== "ignored"),
			["dead"]
		);
	});

	test("ends once when the clock comes before a hit", () => {
		const run = newRun(1);
		const endings = [...runOutOfTime(run), run.takeHit()];
		assert.deepEqual(
			endings.filter((result) => result !== "running" && result !== "ignored"),
			["expired"]
		);
		assert.equal(run.lives, 1);
	});
});

describe("lives", () => {
	test("finite lives count down to death", () => {
		const run = newRun(3);
		assert.deepEqual([run.takeHit(), run.takeHit(), run.takeHit()], ["hurt", "hurt", "dead"]);
		assert.equal(run.lives, 0);
		assert.equal(run.ended, true);
	});

	test("unlimited lives never run out", () => {
		const run = newRun(UNLIMITED);
		for (let hit = 0; hit < 50; hit++) {
			assert.equal(run.takeHit(), "hurt");
		}
		assert.equal(run.lives, UNLIMITED);
		assert.equal(run.ended, false);
	});

	for (const [from, to] of [
		[UNLIMITED, 3],
		[3, UNLIMITED],
		[3, 5],
		[5, 1],
	]) {
		test(`changing starting lives from ${from} to ${to} waits for the next run`, () => {
			const settings = { startingLives: from };
			const run = new RunState(settings, COINS);
			run.takeHit();
			const livesBefore = run.lives;

			settings.startingLives = to;
			assert.equal(run.lives, livesBefore);
			assert.equal(run.takeHit(), "hurt");
			assert.equal(run.lives, from < 0 ? UNLIMITED : from - 2);

			assert.equal(new RunState(settings, COINS).lives, to);
		});
	}
});
