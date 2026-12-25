# Changelog

All notable changes to this project are documented in this file.

The format is inspired by Keep a Changelog and follows semantic versioning where practical.

## [Unreleased]

### Added
- Developer experience tooling: TypeScript typecheck, ESLint, and Prettier scripts.
- Contributor documentation: architecture, contribution workflow, security, and code of conduct docs.
- CI workflow to validate pull requests with install, typecheck, lint, and build.
- Node version pinning via `.nvmrc`.
- Gameplay settings system with in-menu and in-game controls.
- Dedicated leaderboard scene with persisted score history and timestamps.
- Game over actions for replay, main menu, and leaderboard navigation.
- Countdown gameplay loop with coin-based time extensions (`+3s` per coin).
- In-place bomb damage feedback and improved contact reliability checks.
- `npm run verify:build` check for the production build output, also run in CI.
- `npm test` regression tests for the run rules (score, clock, lives, coins), saved data and score submission, also run in CI. It fails if the required test files are missing.
- `npm run test:browser` plays the production build in Chromium with Playwright, also run in CI before anything is published, with completeness checks (no empty required specs or skipped tests) and strict network/console error detection.
- `npm run test:resources` measures memory and leftover objects over 60 runs.
- Browser tests that fail if ten runs in a row leave anything behind, with a keyboard and with touch.
- Browser tests for turning a phone and resizing a window, on every screen of the game.
- Browser tests for touch control sizes and for several fingers at once, on eight phone and tablet sizes.

### Fixed
- Left, right, jump and PAUSE are now at least 48 x 48 CSS pixels on phones and tablets. They were as small as 25 x 25, and PAUSE 29 x 13.
- A touch button held with two fingers now stays held until the last one lifts. It used to let go with the first.
- Sliding a finger between left and right now changes direction. Sliding off the buttons or out of the game stops the player.
- The touch controls no longer cover the player, coins or bombs.
- Touching PAUSE with two fingers now pauses. The second finger used to resume the game at once.
- The whole game now fits the screen after a phone is turned. It could keep the size of the previous orientation, with the score and controls cut off.
- The game stays clear of notches and rounded corners, and fits the visible area when a phone shows its address bar.
- Score now resets to 0 on every new run. It used to carry over and could be saved as a false high score.
- The last coin of a set now pays 10 points instead of 20. A coin that reappears under the player can be collected again only after they step off it.
- The score, clock and lives are now locked as soon as a run ends. Coins touched after death no longer count, and the game world freezes until Game Over.
- The delay before Game Over can no longer carry over into a new run.
- Switching from Unlimited to a set number of lives during a run no longer makes the next hit fatal.
- Blocked, full or missing browser storage no longer freezes the game at the end of a run. Scores and settings then last until the page is closed, and a short message says so until every record can be saved again.
- One damaged leaderboard entry no longer erases the others. Damaged data is backed up before it is replaced, keeping up to five copies within 16 KiB.
- A damaged personal best no longer shows as `NaN`, and damaged settings fall back one by one.
- Game Over now appears before asking for initials, and still works if the browser cannot ask for them.

- Playing many runs no longer piles up sounds, touch controls, listeners, pointers and animation warnings.
- Rotating a phone after a restart, a timeout or a return to the menu no longer causes an error.
- Settings in the main menu open with one click again after leaving the menu with them open.

### Security
- Updated vulnerable development dependencies to patched versions within their supported ranges.
- Upgraded `webpack-dev-server` to 6, `webpack-cli` to 7 and `copy-webpack-plugin` to 14, and replaced `clean-webpack-plugin` with webpack's built-in `output.clean`.
- The dev server now accepts connections from this computer only. Use `npm run start:mobile` to test on a phone.

### Changed
- Raised the required Node.js version from 18 to 24 for local development, CI, and deployment.
- GitHub Pages deployment now runs only after the CI checks pass, and publishes the same build they validated.
- Limited GitHub Pages write permissions to the deployment job and updated GitHub Actions to Node 24 releases.
- Upgraded Phaser to `3.90.x`.
- Upgraded build toolchain dependencies to latest compatible stable versions.
- Reworked README to focus on clone-and-go onboarding and deploy clarity.
- Polished menu and pause UI layouts for clearer interaction and spacing.
- Starting lives changed from the pause menu now apply to the next run, and the menu says so.
- Initials are requested only when a score makes the top 10. Cancelling, or entering nothing usable, skips the leaderboard instead of saving "AAA"; the personal best is still kept.

## [3.1.1] - Existing Release

### Notes
- Baseline release prior to documentation and tooling refresh.
