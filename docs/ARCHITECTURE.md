# Architecture

This document explains how Jumper is structured as a simple Phaser + TypeScript sandbox.

## Runtime flow

Scene order:

1. `Boot` loads minimal startup assets.
2. `Preloader` loads gameplay and UI assets.
3. `MainMenu` handles player entry.
4. `Leaderboard` displays saved high scores and timestamps.
5. `Game` runs active gameplay loop.
6. `GameOver` handles fail state and restart flow.

The scene list is wired in `src/main.ts`.

## Core modules

- `src/main.ts`: game config, canvas sizing, physics baseline, scene registration
- `src/scenes/Game.ts`: platformer gameplay, countdown timer, scoring, bomb damage, pause/settings UI
- `src/state/RunState.ts`: score, clock, lives and coin rules for one run, with no Phaser code; tested in `tests/`
- `src/state/SaveData.ts`: the only code that reads or writes browser storage (see [Saved data](#saved-data)); tested in `tests/`
- `src/state/submitScore.ts`: decides whether a finished run asks for initials and joins the leaderboard; tested in `tests/`
- `src/scenes/saveNotice.ts`: the message shown while something cannot be saved
- `src/scenes/Leaderboard.ts`: dedicated leaderboard page with historical score dates
- `src/fitCanvas.ts`: keeps the canvas fitted when a phone is turned (see [Screen size and rotation](#screen-size-and-rotation))
- `src/controls/MobileControls.ts`: touch controls, and which finger holds which one (see [Touch controls](#touch-controls))
- `src/config/settings.ts`: gameplay/audio settings, defaults and validation
- `src/config/leaderboard.ts`: leaderboard ranking, top-10 rule and validation
- `src/scenes/*`: isolated scene classes for lifecycle clarity

## Saved data

Everything is stored in the player's browser with `localStorage`. Nothing is sent to a server.

| Key | Contents | Written |
| --- | --- | --- |
| `jumper.bestScore` | Personal best, as a whole number | When a run beats it |
| `jumper.leaderboard.v1` | Up to 10 entries: `initials`, `score`, `createdAt` | When initials are submitted |
| `jumper.settings.v1` | `sfxEnabled`, `sfxVolume`, `edgeWrapEnabled`, `startingLives` | When a setting changes |
| `jumper.leaderboard.v1.backup` | Exact copies of damaged leaderboards: `version`, `snapshots` | Only before damaged data is replaced |

The run in progress (score, clock, lives) is never saved.

### Rules

- **Personal best:** a whole number, 0 or higher. Anything else counts as 0. It never goes down, and it is kept even if the player skips the initials. A damaged value is replaced by the next run's score. It is not rebuilt from the leaderboard, because those scores may belong to someone else on the same device or be too high (see [Moving to an online leaderboard later](#moving-to-an-online-leaderboard-later)).
- **Leaderboard:** the 10 best scores above 0. The earlier of two tied scores ranks higher, and a tie with tenth place does not qualify. Separate runs with the same score and initials are both kept. Each run can be submitted once.
- **Initials:** three characters, A-Z or 0-9. One or two usable characters are filled with "A". Cancel, or an answer with nothing usable, skips the leaderboard.

### Damaged data

- Each leaderboard entry is checked on its own, so valid ones survive. If the list itself is broken, whole entries are recovered from the text.
- Reading never changes what is stored. The original text is copied to the backup key before damaged data is replaced. If the copy fails, the damaged data is left alone.
- Text counts as damaged unless it is exactly what the game would write for the entries it contains. A harmless difference, such as spacing or field order, also makes a backup: a spare copy is safer than a lost one.
- An entry with an unknown date is kept and shown as "-".
- Each invalid setting gets its default; valid ones are kept.

### Leaderboard backups

- Each damaged text is kept exactly, once. Up to five are kept within 16 KiB (8,192 characters, at two bytes each); the oldest is dropped first.
- If one damaged leaderboard is too large for that limit, it is never replaced. New scores then last only for the session, and the message stays visible.
- A backup in any other format is kept whole, as one copy.

### When storage does not work

- Scores and settings stay in memory **until the page is closed or reloaded**. The menus and Game Over show a message while any record cannot be read or saved. Each record is tracked on its own, so one working record does not hide a problem with another.
- Storage is never written after a failed read, so records that could not be read are not replaced.
- Saving is tried again when the main menu or leaderboard opens. If it works, unsaved scores and changed settings are merged into the saved records.

### Moving to an online leaderboard later

- Treat local scores as unverified. They can be edited in the browser, and scores saved before the carry-over fix may be too high. Do not import them as ranked results.
- Entries have no unique ID, so a server cannot recognise one sent twice. Add an ID to new entries first.
- Use a new key (`.v2`) if the format changes, and keep reading `.v1`.

## Resource ownership and cleanup

The same `Game` scene object is reused for every run, so anything Phaser does not remove when a scene ends would pile up.

| Resource | Belongs to | Created | Removed |
| --- | --- | --- | --- |
| Sprites, text, pause menu, timers, tweens, colliders, keys | The scene | Each run | By Phaser, when the scene ends |
| Touch controls (`MobileControls`), their `resize` listener and their `touchmove` listener on the canvas | The run, but the listeners are on the whole game | Each run, on touch screens | By `MobileControls.destroy()`: on death, and from `Game.cleanUp()` on every exit |
| `collectSound`, `explosionSound` | The whole game | First run | Never; every run uses the same two |
| Animations `left`, `turn`, `right`, `spin` | The whole game | Once, in `Preloader` | Never |
| Pointers: the mouse and three fingers | The whole game | Once, from `input.activePointers` in `src/main.ts` | Never |

- `Game.cleanUp()` runs once when the scene shuts down or is destroyed, so it covers every exit: restart, main menu, death, timeout, and removing the scene. `MobileControls.destroy()` is safe to call twice.
- Sounds are reused rather than destroyed because the explosion (1.9 s) lasts longer than the death pause (1.2 s) and would be cut off.
- When adding something to `this.scale`, `this.sound`, `this.anims`, `this.game` or `window`, remove it in `cleanUp()` or create it only once. Phaser does not do it for you.

## Assets and public files

- Static assets live under `public/assets`.
- Production build copies required assets into `dist/`.
- UI styling is served from `public/style.css`.

## Build system

- Development config: `webpack/config.js` (localhost only)
- Phone testing config: `webpack/config.mobile.js` (opt-in, exposes the dev server to the local network)
- Production config: `webpack/config.prod.js`
- TypeScript transpilation via `ts-loader`
- Asset handling via `file-loader` and copy plugin patterns
- Production builds empty `dist/` first via webpack's `output.clean`

### Deferred dependency update

`html-webpack-plugin` still brings in `css-what` 6, which has open moderate advisories. This is accepted for now because:

- `css-what` is used only to format build error messages, with fixed selectors rather than outside input. It is not part of the published game.
- The fix needs `css-what` 8.1, but the latest `renderkid` release, two levels below `html-webpack-plugin`, only supports version 6. Forcing it would be an unsupported override.

Revisit when `renderkid`, `pretty-error` or `html-webpack-plugin` releases an update. Upstream request: [RenderKid issue 34](https://github.com/AriaMinaei/RenderKid/issues/34).

## Screen size and rotation

The game is always 1024 x 768 inside. Positions, physics and the camera use those numbers on every screen. Only the size of the canvas on the page changes, so turning a phone never touches the run.

| Part | Job |
| --- | --- |
| `#app` in `public/style.css` | The usable part of the screen: the full width and `100dvh` height, minus `env(safe-area-inset-*)`. `100dvh` follows the address bar as it comes and goes; older browsers use `100vh`. |
| `#game-container` | Fills `#app`. Its size never depends on the canvas. Phaser sets the same styles itself if it finds this element without height, so deleting the rule changes nothing today; it stays so the layout does not rely on that. |
| Phaser (`Scale.FIT`, `CENTER_BOTH`) | Makes the canvas the largest 4:3 rectangle that fits the container, and centers it. The rest stays black. |
| `src/fitCanvas.ts` | Corrects Phaser after a phone is turned (see below). |

`viewport-fit=cover` in `index.html` gives the page the whole screen, and the padding on `#app` keeps the game clear of notches and rounded corners. Zooming is not blocked and no orientation is forced.

**Why `fitCanvas.ts` exists.** When the orientation changes, Phaser 3.90 sizes the canvas with the old container size and only then reads the new one. If that happens before its normal resize check, later checks see no difference and the canvas keeps the old size. `fitCanvas` listens to Phaser's `resize` event, which ends every refresh, and refreshes once more if the canvas does not fit. It makes one correction at a time, so it cannot call itself over and over. It ignores a container without width or height, such as a hidden one; Phaser refreshes again once the container has space. Remove it only if a newer Phaser passes `rotation.spec.ts` without it.

**Ownership.** There is one such listener per game, added in `src/main.ts`. Phaser removes it together with the game. Scenes must not add their own. It uses no timers and no extra browser listeners.

## Touch controls

Left, right, jump and PAUSE are at least 48 x 48 CSS pixels on the page. The canvas is smaller than 1024 x 768 on a phone, so `MobileControls` makes them larger in game pixels, again after every `resize`. Their normal sizes (80 x 80, and 92 x 40 for PAUSE) are the minimum in game pixels. What is drawn and what reacts to touch are always the same area. Without a touch screen there are no buttons and PAUSE keeps its normal size.

- **Limit:** a control never grows beyond 176 game pixels, so that the controls cannot fill the screen. This only matters when the canvas is under 280 CSS pixels wide; the controls are then smaller than 48.
- **Drawing order:** the controls are created right after the platforms, so the player, coins and bombs are drawn on top of them. On a small phone the player starts a run in front of the left button.

Every finger is followed on its own:

- A button is held until the last finger on it lifts or leaves.
- A finger that went down on a button controls whichever button it slides onto, and nothing while it is off the buttons or outside the canvas, until it lifts.
- A finger that went down anywhere else does nothing when it slides onto a button. The same goes for one held since before a restart. Sliding onto PAUSE never pauses.
- While left and right are both held, left wins, as it does on the keyboard.
- A finger lifted during a pause is noticed. One that stays down keeps moving the player after RESUME.

PAUSE pauses, and pressing it again resumes. Fingers on it at the same time count as one press (`Game.pressPause()`): the first one decides, and the others do nothing until all have lifted. If RESUME or Escape changes the pause while a finger is still on PAUSE, another finger can use PAUSE again at once. A new run forgets these fingers.

Phaser follows three fingers at once (`activePointers` in `src/main.ts`), so a fourth does nothing. It does not report a finger that moves outside the canvas, which is why `MobileControls` has its own `touchmove` listener.

## Testing

| | Unit tests | Browser tests |
| --- | --- | --- |
| Command | `npm test` | `npm run test:browser` |
| Location | `tests/*.test.mjs` | `tests/browser/*.spec.ts` |
| Runs | Rule and saved data code in Node | The production build from `dist/` in Chromium |
| Best for | Every rule and edge case | Screens, input, reloads, timing between scenes |

### How the browser tests work

- `scripts/serve-dist.mjs` serves `dist/` on this computer only (`127.0.0.1`), under the same path as GitHub Pages, with strict port validation (`1`–`65535`) and pathname-only allow-list lookup. Any other path gets a 404. Set `JUMPER_TEST_PORT` if port 4173 is taken.
- The game contains no test code. `helpers/phaserHook.ts` runs in the test browser before the game and remembers the game object when Phaser starts it.
- `helpers/gamePage.ts` plays with real mouse, touch and keyboard input. `helpers/arrange.ts` changes the running game to reach a situation quickly, such as the last second. All 77 pure-input tests are tagged `@input` and never use `arrange` (`npm run test:browser -- --grep @input`); the remaining 20 set up their situation in the running game: 17 use `arrange`, and three use `testHook` directly, to remove the Game scene, to check the size correction and to check the drawing order.
- `helpers/fingers.ts` puts down, slides and lifts up to several fingers independently. `gamePage.touchTargets()` measures where the controls react.
- Every test starts with empty storage and fails on any uncaught error, console error, HTTP error response, failed network request (`requestfailed`), or request to another site.
- `resource-cleanup.spec.ts` runs twice, with a mouse and keyboard and with touch. It plays ten runs, leaves them in five ways, and fails if sounds, pointers, listeners, touch controls or scene objects grow, or if Phaser warns about a duplicate animation.
- `rotation.spec.ts` (touch) and `window-size.spec.ts` (desktop) measure the container and the canvas in the page after every change of size. Each is compared with the usable part of the window, not with the other: the container should cover it, and the canvas should be the largest centered 4:3 rectangle in it. They cover phones, tablets and desktop windows, every screen of the game, several pixel densities, simulated notches, 60 quick turns, and a container that loses its width or height and gets it back.
- `touch.spec.ts` checks the controls on eight phone and tablet sizes. It compares three things that are measured separately: the area Phaser reacts to, what changes in a screenshot while the button is held, and which real touches near the edges work.
- Full and CI runs enforce completeness via `helpers/completenessReporter.ts`: every required spec file and both `desktop` and `touch` projects must execute at least one passing test, and unexpected skipped tests fail the run.

### Limits

- Chromium only. Touch tests imitate a phone and do not replace testing on a real one.
- `index.html` asks for `src/main.js` and `public/assets/images/ui/favicon.svg`, which are not in the build. The tests exempt only HTTP `404` responses from the test server itself, port included, (and their matching 404 console entries) for those two paths; HTTP `500` responses, network failures, and external origins still fail.
- An emulated phone has no address bar, so shorter windows stand in for one. Real notches, address bars and the order of rotation events in iOS Safari still need a check on a real phone.
- The game does not pause when the page loses focus. This is a known problem that is not fixed yet, so no test covers it.

### Resource baseline

`npm run test:resources` starts 60 runs, leaving them in five different ways, and reports what is left behind. It is not part of CI and does not judge the numbers. The results are also saved in `test-results/resources/`.

After 60 runs, before the cleanup fixes (commit `a2a8ee8`) and after them (commit `c258a69`):

| | Run 1 | Run 60, before | Run 60, after |
| --- | --- | --- | --- |
| Sound objects | 2 | 120 | 2 |
| Duplicate animation warnings | 0 | 236 | 0 |
| Input pointers | 4 | 11 (Phaser's limit) | 4 |
| Resize listeners, desktop | 8 | 8 | 8 |
| Resize listeners, touch | 9 | 44 | 9 |
| Leftover touch controls, touch | 0 | 35 | 0 |

Since then the game has one more resize listener, for [screen rotation](#screen-size-and-rotation): 9 on desktop and 10 with touch, also constant.

After the fixes, the counts were the same at runs 1, 2, 10, 20, 40 and 60. Animations (4), colliders (4), timers (1), tweens (0) and scene objects (31, or 34 with touch) did not grow before or after.

Memory still rises by about 1 MB over 60 desktop runs, as it did before. Heap snapshots over 400 restarts show that this is Chromium's own compiled code, not game objects. Touch readings vary by about 1 MB between measurements, so they show no clear trend. These results cover only what was measured; they do not prove that the game has no memory leaks.

## Deployment model

- Pull requests run `ci.yml`: install, typecheck, lint, test, build, a check of the build output, and the browser tests. Nothing is published.
- Pushes to `main` run `deploy.yml`, which calls `ci.yml` and publishes the exact `dist/` it validated to GitHub Pages. If any check fails, the deploy job does not run.

When changing repository name, ensure `publicPath` in production webpack config matches the new Pages subpath.

## Extension points for contributors

- Add new scenes and register in `src/main.ts`
- Expand gameplay states in `Game.ts` (powerups, enemies, wave logic)
- Add persistent progression (unlocks, checkpoints) through `SaveData.ts`
- Tune gameplay settings UX (pause/menu sliders, lives, accessibility controls)
- Improve mobile UX (button placement presets, haptics, accessibility)
