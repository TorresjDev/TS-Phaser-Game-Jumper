// Tests saved scores and settings in src/state/SaveData.ts, using throwaway fake storage.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DEFAULT_SETTINGS } from "../src/config/settings.ts";
import { RunState } from "../src/state/RunState.ts";
import { SaveData } from "../src/state/SaveData.ts";

const BEST = "jumper.bestScore";
const BOARD = "jumper.leaderboard.v1";
const BACKUP = "jumper.leaderboard.v1.backup";
const SETTINGS = "jumper.settings.v1";

// failReads and failWrites are true for every key, or a list of the keys that fail.
const fails = (rule, key) => rule === true || (Array.isArray(rule) && rule.includes(key));

class FakeStorage {
	failReads = false;
	failWrites = false;
	reads = [];
	writes = [];

	constructor(items = {}) {
		this.items = new Map(Object.entries(items));
	}

	getItem(key) {
		this.reads.push(key);
		if (fails(this.failReads, key)) {
			throw new DOMException("Access is denied", "SecurityError");
		}
		return this.items.get(key) ?? null;
	}

	setItem(key, value) {
		this.writes.push(key);
		if (fails(this.failWrites, key)) {
			throw new DOMException("The quota has been exceeded", "QuotaExceededError");
		}
		this.items.set(key, value);
	}
}

const entry = (initials, score, day = 1) => ({
	initials,
	score,
	createdAt: `2026-01-${String(day).padStart(2, "0")}T12:00:00.000Z`,
});

const open = (items) => {
	const storage = new FakeStorage(items);
	return { storage, saves: new SaveData(() => storage) };
};
const openBoard = (entries) => open({ [BOARD]: JSON.stringify(entries) });
const boardIn = (storage) => JSON.parse(storage.items.get(BOARD));
const summary = (entries) => entries.map(({ initials, score }) => `${initials} ${score}`);

const playSession = (saves) => {
	const settings = saves.loadSettings();
	settings.startingLives = 5;
	saves.saveSettings(settings);
	saves.recordBest(40);
	saves.addScore("ABC", 40);
	return {
		best: saves.recordBest(0),
		board: summary(saves.loadLeaderboard()),
		lives: saves.loadSettings().startingLives,
	};
};
const SESSION = { best: 40, board: ["ABC 40"], lives: 5 };

describe("working storage", () => {
	test("starts empty when nothing has been saved", () => {
		const { storage, saves } = open();
		assert.equal(saves.recordBest(0), 0);
		assert.deepEqual(saves.loadLeaderboard(), []);
		assert.deepEqual(saves.loadSettings(), DEFAULT_SETTINGS);
		assert.equal(saves.hasSaveProblem(), false);
		assert.equal(storage.items.size, 0);
	});

	test("keeps scores and settings for the next visit", () => {
		const { storage, saves } = open();
		assert.deepEqual(playSession(saves), SESSION);
		assert.equal(saves.hasSaveProblem(), false);

		const nextVisit = new SaveData(() => storage);
		assert.equal(nextVisit.recordBest(0), 40);
		assert.deepEqual(summary(nextVisit.loadLeaderboard()), ["ABC 40"]);
		assert.equal(nextVisit.loadSettings().startingLives, 5);
	});
});

describe("broken storage", () => {
	const blocked = () => {
		throw new DOMException("Access is denied", "SecurityError");
	};
	const failing = (flags) => Object.assign(new FakeStorage(), flags);

	for (const [name, getStorage] of [
		["is missing", () => undefined],
		["is null", () => null],
		["throws when accessed", blocked],
		["fails every read", () => failing({ failReads: true })],
		["is full", () => failing({ failWrites: true })],
	]) {
		test(`keeps the session working when storage ${name}`, () => {
			const saves = new SaveData(getStorage);
			assert.deepEqual(playSession(saves), SESSION);
			assert.equal(saves.hasSaveProblem(), true);
		});
	}

	test("does not write over records it could not read", () => {
		const items = {
			[BEST]: "500",
			[BOARD]: JSON.stringify([entry("OLD", 500)]),
			[SETTINGS]: JSON.stringify({ ...DEFAULT_SETTINGS, edgeWrapEnabled: false }),
		};
		const { storage, saves } = open(items);
		storage.failReads = true;
		playSession(saves);
		assert.deepEqual(Object.fromEntries(storage.items), items);
	});

	test("reports unreadable storage even with nothing to save, until it recovers", () => {
		const { storage, saves } = open();
		storage.failReads = true;
		saves.sync();
		assert.equal(saves.hasSaveProblem(), true);
		storage.failReads = false;
		saves.sync();
		assert.equal(saves.hasSaveProblem(), false);
	});

	test("reports no problem when a full storage had nothing new to save", () => {
		const { storage, saves } = open({ [BEST]: "500" });
		storage.failWrites = true;
		assert.equal(saves.recordBest(20), 500);
		assert.equal(saves.hasSaveProblem(), false);
	});

	test("merges the session into existing records once storage recovers", () => {
		const { storage, saves } = open({
			[BEST]: "30",
			[BOARD]: JSON.stringify([entry("OLD", 500), entry("LOW", 10)]),
			[SETTINGS]: JSON.stringify({ ...DEFAULT_SETTINGS, edgeWrapEnabled: false }),
		});
		storage.failReads = true;
		storage.failWrites = true;
		playSession(saves);

		storage.failReads = false;
		storage.failWrites = false;
		saves.sync();
		assert.equal(storage.items.get(BEST), "40");
		assert.deepEqual(summary(boardIn(storage)), ["OLD 500", "ABC 40", "LOW 10"]);
		const settings = JSON.parse(storage.items.get(SETTINGS));
		assert.equal(settings.startingLives, 5);
		assert.equal(settings.edgeWrapEnabled, false);
		assert.equal(saves.hasSaveProblem(), false);

		saves.sync();
		assert.equal(boardIn(storage).length, 3);
	});

	test("keeps a higher best score that appears when storage recovers", () => {
		const { storage, saves } = open({ [BEST]: "500" });
		storage.failReads = true;
		assert.equal(saves.recordBest(40), 40);
		storage.failReads = false;
		assert.equal(saves.recordBest(0), 500);
		assert.equal(storage.items.get(BEST), "500");
	});
});

describe("personal best", () => {
	test("goes up but never down", () => {
		const { storage, saves } = open({ [BEST]: "100" });
		assert.equal(saves.recordBest(60), 100);
		assert.equal(storage.items.get(BEST), "100");
		assert.equal(saves.recordBest(130), 130);
		assert.equal(storage.items.get(BEST), "130");
	});

	for (const bad of [
		"abc",
		"NaN",
		"Infinity",
		"-50",
		"",
		"12.5",
		"1e3",
		"null",
		"{}",
		"99999999999999999999",
	]) {
		test(`ignores a saved value of "${bad}" and recovers`, () => {
			const { storage, saves } = open({ [BEST]: bad });
			assert.equal(saves.recordBest(0), 0);
			assert.equal(saves.recordBest(20), 20);
			assert.equal(storage.items.get(BEST), "20");
		});
	}

	test("ignores an invalid new score", () => {
		const { storage, saves } = open({ [BEST]: "100" });
		for (const bad of [NaN, Infinity, -10, 10.5]) {
			assert.equal(saves.recordBest(bad), 100);
		}
		assert.equal(storage.items.get(BEST), "100");
	});
});

describe("leaderboard", () => {
	const damaged = [
		entry("AAA", 90),
		null,
		7,
		"text",
		[],
		{},
		{ initials: "BBB" },
		{ score: 80 },
		{ ...entry("CCC", 70), score: "70" },
		entry("DDD", -70),
		entry("EEE", 0),
		entry("FFF", 10.5),
		entry("TOOLONG", 60),
		entry("<b>", 60),
		entry("", 60),
		{ ...entry("GGG", 50), createdAt: "not a date" },
		{ initials: "HHH", score: 40 },
		entry("III", 30),
	];

	test("keeps every valid entry when others are damaged", () => {
		const { saves } = openBoard(damaged);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["AAA 90", "GGG 50", "HHH 40", "III 30"]);
	});

	test("shows an unknown date as empty instead of inventing one", () => {
		const { saves } = openBoard(damaged);
		const dates = saves.loadLeaderboard().map((saved) => saved.createdAt);
		assert.deepEqual(dates, [entry("AAA", 90).createdAt, "", "", entry("III", 30).createdAt]);
	});

	test("adds a score without losing valid entries, and backs up the damaged data", () => {
		const { storage, saves } = openBoard(damaged);
		const original = storage.items.get(BOARD);
		saves.addScore("NEW", 60);
		assert.deepEqual(summary(boardIn(storage)), ["AAA 90", "NEW 60", "GGG 50", "HHH 40", "III 30"]);
		assert.equal(storage.items.get(BACKUP), original);
	});

	test("only reading never changes what is saved", () => {
		const { storage, saves } = openBoard(damaged);
		const before = [...storage.items];
		saves.loadLeaderboard();
		saves.sync();
		assert.deepEqual([...storage.items], before);
	});

	test("recovers whole entries from cut-off text", () => {
		const text = JSON.stringify([entry("AAA", 90), entry("BBB", 80), entry("CCC", 70)]);
		const { storage, saves } = open({ [BOARD]: text.slice(0, -20) });
		saves.addScore("NEW", 85);
		assert.deepEqual(summary(boardIn(storage)), ["AAA 90", "NEW 85", "BBB 80"]);
		assert.equal(storage.items.get(BACKUP), text.slice(0, -20));
	});

	for (const bad of ["null", "5", '"text"', "{}", "not json", "true"]) {
		test(`backs up unreadable data (${bad}) before replacing it`, () => {
			const { storage, saves } = open({ [BOARD]: bad });
			assert.deepEqual(saves.loadLeaderboard(), []);
			saves.addScore("NEW", 20);
			assert.deepEqual(summary(boardIn(storage)), ["NEW 20"]);
			assert.equal(storage.items.get(BACKUP), bad);
		});
	}

	test("leaves damaged data alone when it cannot be backed up", () => {
		const { storage, saves } = open({ [BOARD]: "not json" });
		storage.failWrites = true;
		saves.addScore("NEW", 20);
		assert.equal(storage.items.get(BOARD), "not json");
		assert.deepEqual(summary(saves.loadLeaderboard()), ["NEW 20"]);
		assert.equal(saves.hasSaveProblem(), true);
	});

	test("keeps an earlier backup when the data is damaged again", () => {
		const { storage, saves } = open({ [BOARD]: "first damage" });
		saves.addScore("AAA", 20);
		storage.items.set(BOARD, "second damage");
		saves.addScore("BBB", 30);
		assert.equal(storage.items.get(BACKUP), "first damage\nsecond damage");
	});

	test("makes no backup of healthy data", () => {
		const { storage, saves } = openBoard([entry("AAA", 90)]);
		saves.addScore("NEW", 20);
		assert.equal(storage.items.has(BACKUP), false);
	});

	test("keeps the ten best in order", () => {
		const { storage, saves } = open();
		for (const score of [50, 120, 10, 90, 30, 70, 110, 20, 100, 40, 80, 60]) {
			saves.addScore("ABC", score);
		}
		const scores = boardIn(storage).map((saved) => saved.score);
		assert.deepEqual(scores, [120, 110, 100, 90, 80, 70, 60, 50, 40, 30]);
	});

	test("ranks the earlier of two tied scores first", () => {
		const { saves } = openBoard([entry("NEW", 50, 9), entry("OLD", 50, 2), entry("TOP", 60, 5)]);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["TOP 60", "OLD 50", "NEW 50"]);
		saves.addScore("NOW", 50);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["TOP 60", "OLD 50", "NEW 50", "NOW 50"]);
	});

	test("keeps separate runs with the same initials and score", () => {
		const { storage, saves } = open();
		saves.addScore("ABC", 50);
		saves.addScore("ABC", 50);
		assert.deepEqual(summary(boardIn(storage)), ["ABC 50", "ABC 50"]);
	});

	test("saves a valid date with each score", () => {
		const { storage, saves } = open();
		const before = Date.now();
		saves.addScore("ABC", 50);
		const saved = Date.parse(boardIn(storage)[0].createdAt);
		assert.ok(saved >= before && saved <= Date.now());
	});
});

describe("adding a score directly", () => {
	test("rejects invalid scores and unusable initials", () => {
		const { storage, saves } = open();
		for (const [initials, score] of [
			...[NaN, Infinity, -10, 0, 10.5, 2 ** 60, "40", null].map((bad) => ["ABC", bad]),
			...["", "   ", "!!!", null, undefined, 7].map((bad) => [bad, 40]),
		]) {
			assert.equal(saves.addScore(initials, score), false, `${initials} ${score}`);
		}
		assert.deepEqual(saves.loadLeaderboard(), []);
		assert.equal(saves.hasSaveProblem(), false);
		assert.deepEqual(storage.writes, []);
	});

	test("accepts and tidies usable initials", () => {
		const { saves } = open();
		assert.equal(saves.addScore("ab", 40), true);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["ABA 40"]);
	});
});

describe("settings", () => {
	test("replaces only the invalid fields", () => {
		const { saves } = open({
			[SETTINGS]: '{"sfxEnabled":"yes","sfxVolume":0.3,"edgeWrapEnabled":false,"startingLives":0}',
		});
		assert.deepEqual(saves.loadSettings(), {
			sfxEnabled: DEFAULT_SETTINGS.sfxEnabled,
			sfxVolume: 0.3,
			edgeWrapEnabled: false,
			startingLives: DEFAULT_SETTINGS.startingLives,
		});
	});

	for (const [field, values] of [
		["sfxEnabled", ['"true"', "1", "null"]],
		["edgeWrapEnabled", ['"no"', "0", "null"]],
		["sfxVolume", ["-0.1", "1.1", "1e999", '"0.5"', "null"]],
		["startingLives", ["0", "2", "2.5", "-2", "1e9", '"3"', "null"]],
	]) {
		test(`rejects invalid ${field}`, () => {
			for (const value of values) {
				const { saves } = open({ [SETTINGS]: `{"${field}":${value}}` });
				assert.equal(saves.loadSettings()[field], DEFAULT_SETTINGS[field], value);
			}
		});
	}

	test("accepts every supported value", () => {
		for (const startingLives of [1, 3, 5, -1]) {
			for (const sfxVolume of [0, 0.37, 1]) {
				const settings = {
					sfxEnabled: false,
					sfxVolume,
					edgeWrapEnabled: false,
					startingLives,
				};
				const { saves } = open({ [SETTINGS]: JSON.stringify(settings) });
				assert.deepEqual(saves.loadSettings(), settings);
			}
		}
	});

	test("uses defaults for unreadable settings", () => {
		for (const bad of ["not json", "null", "5", "[]", '"text"']) {
			const { saves } = open({ [SETTINGS]: bad });
			assert.deepEqual(saves.loadSettings(), DEFAULT_SETTINGS);
		}
	});

	test("changes after storage recovers keep the settings the player never touched", () => {
		const { storage, saves } = open({ [SETTINGS]: '{"sfxVolume":0.2,"edgeWrapEnabled":false}' });
		storage.failReads = true;
		const settings = saves.loadSettings();
		storage.failReads = false;
		for (const startingLives of [5, -1, 1]) {
			settings.startingLives = startingLives;
			saves.saveSettings(settings);
		}
		const saved = JSON.parse(storage.items.get(SETTINGS));
		assert.deepEqual(
			[saved.sfxVolume, saved.edgeWrapEnabled, saved.startingLives],
			[0.2, false, 1]
		);
	});

	test("a lives change that cannot be saved still waits for the next run", () => {
		const { storage, saves } = open();
		storage.failWrites = true;
		const settings = saves.loadSettings();
		const run = new RunState(settings, 19);
		settings.startingLives = -1;
		saves.saveSettings(settings);
		assert.equal(run.takeHit(), "hurt");
		assert.equal(run.lives, 2);
		assert.equal(new RunState(saves.loadSettings(), 19).lives, -1);
	});
});
