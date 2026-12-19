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
const backupsIn = (storage) => JSON.parse(storage.items.get(BACKUP)).snapshots;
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
		assert.deepEqual(backupsIn(storage), [original]);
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
		assert.deepEqual(backupsIn(storage), [text.slice(0, -20)]);
	});

	for (const bad of ["null", "5", '"text"', "{}", "not json", "true"]) {
		test(`backs up unreadable data (${bad}) before replacing it`, () => {
			const { storage, saves } = open({ [BOARD]: bad });
			assert.deepEqual(saves.loadLeaderboard(), []);
			saves.addScore("NEW", 20);
			assert.deepEqual(summary(boardIn(storage)), ["NEW 20"]);
			assert.deepEqual(backupsIn(storage), [bad]);
		});
	}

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

describe("leaderboard backups", () => {
	const LIMIT_BYTES = 16 * 1024;
	const damageAndSave = (storage, saves, text) => {
		storage.items.set(BOARD, text);
		saves.addScore("NEW", 20);
	};
	const backUpAll = (texts, items) => {
		const { storage, saves } = open(items);
		texts.forEach((text) => damageAndSave(storage, saves, text));
		return backupsIn(storage);
	};

	test("keeps a snapshot whose text also appears inside an earlier one", () => {
		const texts = ["corrupt_payload_with_90_inside", "90"];
		assert.deepEqual(backUpAll(texts), texts);
	});

	test("keeps one copy of an identical snapshot", () => {
		assert.deepEqual(backUpAll(["bad", "other", "bad"]), ["bad", "other"]);
	});

	test("preserves line breaks, quotes and unusual characters exactly", () => {
		const texts = ["a\nb", "b", "a", '"q" \\ \t', "\u0000\ud83d\ude00\ud800"];
		assert.deepEqual(backUpAll(texts), texts);
	});

	test("keeps the five newest snapshots, dropping the oldest first", () => {
		const texts = [1, 2, 3, 4, 5, 6, 7].map((n) => `damage ${n}`);
		assert.deepEqual(backUpAll(texts), texts.slice(2));
	});

	test("drops the oldest snapshots to stay within 16 KiB", () => {
		const { storage, saves } = open();
		const texts = ["a", "b", "c", "d"].map((letter) => letter.repeat(3000));
		for (const text of texts) {
			damageAndSave(storage, saves, text);
			assert.ok(storage.items.get(BACKUP).length * 2 <= LIMIT_BYTES);
		}
		assert.deepEqual(backupsIn(storage), texts.slice(2));
	});

	test("leaves a record that is too large to back up untouched", () => {
		const { storage, saves } = open();
		damageAndSave(storage, saves, "small damage");
		const backup = storage.items.get(BACKUP);
		const huge = `[${JSON.stringify(entry("OLD", 90))},${"x".repeat(LIMIT_BYTES)}`;
		damageAndSave(storage, saves, huge);
		assert.equal(storage.items.get(BOARD), huge);
		assert.equal(storage.items.get(BACKUP), backup);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["OLD 90", "NEW 20"]);
		assert.equal(saves.hasSaveProblem(), true);
	});

	for (const legacy of [
		"first damage\nsecond damage",
		'["looks","like a list"]',
		'{"version":2,"snapshots":[5]}',
		'{"version":1,"snapshots":["x"]}',
		"null",
	]) {
		test(`keeps an older backup whole: ${JSON.stringify(legacy)}`, () => {
			assert.deepEqual(backUpAll(["second damage"], { [BACKUP]: legacy }), [
				legacy,
				"second damage",
			]);
		});
	}

	for (const [name, rule] of [
		["cannot be read", { failReads: [BACKUP] }],
		["cannot be written", { failWrites: [BACKUP] }],
	]) {
		test(`leaves damaged data alone while the backup ${name}, then recovers`, () => {
			const { storage, saves } = open({ [BACKUP]: "older" });
			Object.assign(storage, rule);
			damageAndSave(storage, saves, "damage");
			assert.equal(storage.items.get(BOARD), "damage");
			assert.equal(storage.items.get(BACKUP), "older");
			assert.deepEqual(summary(saves.loadLeaderboard()), ["NEW 20"]);
			assert.equal(saves.hasSaveProblem(), true);

			Object.assign(storage, { failReads: false, failWrites: false });
			saves.sync();
			assert.deepEqual(backupsIn(storage), ["older", "damage"]);
			assert.deepEqual(summary(boardIn(storage)), ["NEW 20"]);
			assert.equal(saves.hasSaveProblem(), false);
		});
	}

	test("retries a failed save without repeating the backup or the score", () => {
		const { storage, saves } = open();
		storage.failWrites = [BOARD];
		damageAndSave(storage, saves, "damage");
		saves.sync();
		saves.sync();
		assert.equal(storage.items.get(BOARD), "damage");
		assert.deepEqual(backupsIn(storage), ["damage"]);

		storage.failWrites = false;
		saves.sync();
		saves.sync();
		assert.deepEqual(backupsIn(storage), ["damage"]);
		assert.deepEqual(summary(boardIn(storage)), ["NEW 20"]);
	});

	test("makes no backup of text the game wrote itself", () => {
		const unknownDate = { ...entry("AAA", 90), createdAt: "" };
		for (const entries of [[], [entry("AAA", 90), entry("BBB", 80)], [unknownDate]]) {
			const { storage, saves } = open({ [BOARD]: JSON.stringify(entries) });
			saves.addScore("NEW", 20);
			assert.equal(storage.items.has(BACKUP), false);
		}
	});

	// Anything else is backed up, even harmless formatting: a spare copy is safer than a lost one.
	const DATE = '"createdAt":"2026-01-01T12:00:00.000Z"';
	const GOOD = `{"initials":"AAA","score":90,${DATE}}`;
	const withDate = (date) => JSON.stringify([{ initials: "AAA", score: 90, createdAt: date }]);
	for (const [name, text, recovered] of [
		["a date of spaces", withDate("   "), "AAA 90"],
		["a date of unusual blank characters", withDate("\u00a0\u3000\ufeff"), "AAA 90"],
		["an invalid date", withDate("someday"), "AAA 90"],
		["an invalid date containing a space", withDate("some day"), "AAA 90"],
		["a missing date", '[{"initials":"AAA","score":90}]', "AAA 90"],
		["initials containing a space", `[{"initials":"A A","score":90,${DATE}}]`],
		["an unknown field", `[{"initials":"AAA","score":90,${DATE},"level":4}]`, "AAA 90"],
		[
			"a field name containing a space",
			`[{"initials":"AAA","score":90,${DATE},"score ":5}]`,
			"AAA 90",
		],
		["a repeated field", `[{"score":70,"initials":"AAA","score":90,${DATE}}]`, "AAA 90"],
		// 1e13 is short for 10000000000000, so comparing lengths would miss the repeated field.
		[
			"a repeated field and a short number",
			`[{"score":7,"score":1e13,"initials":"AAA",${DATE}}]`,
			"AAA 10000000000000",
		],
		["an empty entry", `[${GOOD},null]`, "AAA 90"],
		["cut-off text", `[${GOOD},{"initials":"BB`, "AAA 90"],
		["text after the list", `${GOOD}[]`, "AAA 90"],
		["an entry outside a list", GOOD, "AAA 90"],
		["extra spacing", `[ ${GOOD} ]\n`, "AAA 90"],
		["fields in another order", `[{${DATE},"score":90,"initials":"AAA"}]`, "AAA 90"],
	]) {
		test(`keeps an exact copy of ${name}`, () => {
			const { storage, saves } = open({ [BOARD]: text });
			saves.addScore("NEW", 20);
			assert.deepEqual(backupsIn(storage), [text]);
			assert.deepEqual(summary(boardIn(storage)), recovered ? [recovered, "NEW 20"] : ["NEW 20"]);
		});
	}

	test("does not replace a blank date until it is backed up", () => {
		const { storage, saves } = open();
		const blank = withDate("   ");
		storage.failWrites = [BACKUP];
		damageAndSave(storage, saves, blank);
		assert.equal(storage.items.get(BOARD), blank);
		assert.deepEqual(summary(saves.loadLeaderboard()), ["AAA 90", "NEW 20"]);
		assert.equal(saves.hasSaveProblem(), true);

		storage.failWrites = [BOARD];
		saves.sync();
		assert.equal(storage.items.get(BOARD), blank);
		assert.deepEqual(backupsIn(storage), [blank]);

		storage.failWrites = false;
		saves.sync();
		assert.deepEqual(backupsIn(storage), [blank]);
		assert.deepEqual(summary(boardIn(storage)), ["AAA 90", "NEW 20"]);
		assert.equal(saves.hasSaveProblem(), false);
	});

	test("never replaces a blank date that is too large to back up", () => {
		const { storage, saves } = open();
		const blank = withDate(" ".repeat(LIMIT_BYTES));
		damageAndSave(storage, saves, blank);
		assert.equal(storage.items.get(BOARD), blank);
		assert.equal(storage.items.has(BACKUP), false);
		assert.equal(saves.hasSaveProblem(), true);
	});
});

describe("storage that fails for some records", () => {
	const KEYS = [BEST, BOARD, SETTINGS];
	const problem = (saves) => {
		saves.sync();
		return saves.hasSaveProblem();
	};

	for (const key of KEYS) {
		test(`reports ${key} as unreadable until it recovers`, () => {
			const { storage, saves } = open();
			storage.failReads = [key];
			assert.equal(problem(saves), true);
			assert.equal(problem(saves), true);
			storage.failReads = false;
			assert.equal(problem(saves), false);
		});
	}

	test("a successful read does not hide another record's failure", () => {
		const { storage, saves } = open();
		storage.failReads = [BEST];
		saves.recordBest(0);
		saves.loadLeaderboard();
		assert.equal(saves.hasSaveProblem(), true);
		saves.loadSettings();
		assert.equal(saves.hasSaveProblem(), true);
	});

	test("reports a problem until every failed record recovers", () => {
		const { storage, saves } = open();
		storage.failReads = KEYS;
		assert.equal(problem(saves), true);
		storage.failReads = [BEST, BOARD];
		assert.equal(problem(saves), true);
		storage.failReads = [BEST];
		assert.equal(problem(saves), true);
		storage.failReads = false;
		assert.equal(problem(saves), false);
	});

	test("follows a record that alternates between failing and working", () => {
		const { storage, saves } = open();
		for (const failing of [true, false, true, false]) {
			storage.failReads = failing ? [BOARD] : false;
			assert.equal(problem(saves), failing);
		}
	});

	test("saves what it can while another record is unreadable", () => {
		const text = JSON.stringify([entry("OLD", 90)]);
		const { storage, saves } = open({ [BOARD]: text });
		storage.failReads = [BOARD];
		playSession(saves);
		assert.equal(storage.items.get(BEST), "40");
		assert.equal(JSON.parse(storage.items.get(SETTINGS)).startingLives, 5);
		assert.equal(storage.items.get(BOARD), text);
		assert.equal(saves.hasSaveProblem(), true);

		storage.failReads = false;
		assert.equal(problem(saves), false);
		assert.deepEqual(summary(boardIn(storage)), ["OLD 90", "ABC 40"]);
	});

	test("forgets a failed backup read once the leaderboard is healthy", () => {
		const { storage, saves } = open({ [BOARD]: "damage" });
		storage.failReads = [BACKUP];
		saves.addScore("NEW", 20);
		assert.equal(saves.hasSaveProblem(), true);
		storage.items.set(BOARD, JSON.stringify([entry("OLD", 90)]));
		assert.equal(problem(saves), false);
		assert.deepEqual(summary(boardIn(storage)), ["OLD 90", "NEW 20"]);
	});
});

describe("retrying when a menu opens", () => {
	test("returns the current records, reading each one once", () => {
		const { storage, saves } = openBoard([entry("OLD", 90)]);
		const { leaderboard, settings } = saves.sync();
		assert.deepEqual(summary(leaderboard), ["OLD 90"]);
		assert.deepEqual(settings, DEFAULT_SETTINGS);
		assert.deepEqual(storage.reads.sort(), [BEST, BOARD, SETTINGS].sort());
		assert.deepEqual(storage.writes, []);
	});

	test("saves everything that was waiting, once", () => {
		const { storage, saves } = open();
		storage.failWrites = true;
		playSession(saves);
		storage.failWrites = false;
		storage.writes = [];
		assert.deepEqual(summary(saves.sync().leaderboard), ["ABC 40"]);
		saves.sync();
		assert.deepEqual(storage.writes.sort(), [BEST, BOARD, SETTINGS].sort());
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
