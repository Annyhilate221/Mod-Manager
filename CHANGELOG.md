# Changelog

All notable changes to the JJK CC Mod Manager since `0.2.0`.

## [Unreleased]

- **Importing a mod shows progress and can be cancelled.** Files are checked against the zip's CRCs and extracted to a staging folder first, so a failed or cancelled import leaves the installed copy alone. If Windows still has the new files locked (usually an antivirus scan), the manager waits and retries.
- **Extras for the Shibuya Character Pack.** Its loader, helper plugin and UE4SS scripts are now installed, verified and removed by the manager instead of by .bat/.ps1 files. Every file is checked against the pack's SHA-256 manifest, replaced files are backed up in `SixPack_Backups`, and removal restores them.
- Bundled requirements can ship as plain folders instead of zips.
- Refresh and Open mods folder are also available as toolbar buttons.

## [0.4.0] — 2026-11-22

### Mod merging and install

- **Mods editing the same DataTable row are merged per field.** Two mods changing different fields of one row both apply. Only when they set the same field to different values does the higher-priority mod win. Table, parameter and registry names match case-insensitively.
- **New rows keep the game's struct defaults** for fields the mod leaves out, instead of having them zeroed.
- **Wrong-typed values fail the install with the row and field named** instead of being silently coerced. Examples: a non-integer on an int field, `"false"` on a bool, an enum number that isn't a member.
- **Safer install.** Everything is built before the game folder is touched, then copied in one step. The manager tracks the files it installed and removes only those, so hand-placed paks and other ASI plugins are left alone. "Remove installed mods" works with no mods enabled.
- **Safer zip install.** Paths that could escape the mod folder are rejected, and `__MACOSX` and dotfiles are ignored. You're asked before reinstalling the same version.
- Settings are saved atomically with a backup and recovered if the file is corrupt. Quick toggles are no longer lost, and an install can't start while a build is running.
- AssetRegistry rows now require a full `classPath` (e.g. `/Script/Engine.Texture2D`).

### Interface

- **Install status.** Next to Install you'll see "Up to date", "N changes not installed" or "Not installed yet"; click it to see what changed. Enabling or disabling a mod only takes effect after Install. Play now warns if there are changes you haven't installed and offers Install & Play.
- **Conflicts show real conflicts.** A conflict is two mods setting the same field to different values. Each conflict shows every mod's value and which one the build uses. Rows that merge cleanly are counted but not listed.
- **Check JSONs runs a test patch.** It patches each file the way the install does, writing nothing to the game, so it catches errors that would fail the build (e.g. invalid enum values). Problems are listed first; files that pass are collapsed.
- **Set priority on the mod card.** The new box writes `priority` to the mod's `manifest.json`.
- "Remove installed mods" is red and asks for confirmation.
- Mod cards only show the content types a mod has, and no longer repeat the folder name.
- Secondary toolbar actions (Refresh, Enable all, Disable all, Open mods folder) moved to a ⋯ menu.
- Fixed versions showing as "vv3". Settings shows the full game exe path.

### Patcher correctness (checked against the Unreal 5.1 source)

- Fixed asset-registry writing for non-ASCII names, dependency data and package data.
- Fixed cooked-table writing:
  - struct property order (own fields first, then the parent's)
  - fixed-size array fields
  - map/set layout and enums inside containers
  - non-ASCII names
  - export sizes when a table grows
- Every stock table still round-trips byte-identical.

## [0.3.4] — 2026-11-20

### Fixes

- **Names ending in `_<number>` added by mods now match the game's own names.** Unreal stores a name like `CN_230` as base `CN` plus a number, and code or other assets looking up `CN_230` expect that form. When the patched table had no `CN` entry yet, the patcher stored the whole text instead, which the game treats as a different name, so every lookup missed it silently. Symptoms: a crash when moving the character-select cursor onto an added character (`EXCEPTION_ACCESS_VIOLATION` reading `0x8`), blank added emblems in Customize → Emblem and the gallery, and the rewards popup re-granting the same items. 0.3.2 made it more visible: the case-variant duplicate-row workaround some mods relied on no longer added the base names. Mods using that workaround can drop it. Rebuild your mod pack after updating.
- The same rule now applies to new keys in `parameters/*.json` and to asset-registry rows added by mods (package paths and asset names such as `T_Emblem_9001`).
- **Keys that differ from a stock key only in letter case are caught.** The game treats `cn_041` and `CN_041` as the same key, so a "new" `parameters/*.json` key like that now fails with an error naming the stock key instead of silently overriding it. A registry row that differs from a stock asset only in case is skipped instead of being added twice.

### Other changes

- The rebuilt asset registry is now byte-identical to what the game's cooker produces (asset order and name hashes match Unreal exactly).

## [0.3.3] — 2026-11-19

### Fixes

- **Invalid enum values no longer become a different value silently.** A datatable enum field whose value is not a member name or number (for example the quoted number `"4"`) was written as `0`, i.e. another valid member, with no message. The install now fails and names every bad value: `AttackDataTable1: row "CP_090_ATTACKA_01_01": field "AttackTransitionType": "4" is not a member of enum EGameAttackTransitionType`. Use a number (`4`) or the member name (`"Input"` / `"EGameAttackTransitionType::Input"`). All invalid rows of a table are listed in one error. Also applies to `parameters/*.json`.

## [0.3.2] — 2026-11-19

Covers `0.3.0...0.3.2` (`0.3.1` was never released).

### Fixes

- **Game crash at boot after installing a mod that uses `"None"` in a name list** (`LowLevelFatalError … Bad name index -1`). A `"None"` (or empty) value inside an array/set/map FName field was written as name index -1 in tables whose stock name map has no `None` entry (e.g. `CharacterChatDataTable` `Id_ChatText` / `Id_Voice`). The cooked patcher now adds `None` to the name map when it is actually serialized, and refuses to write any FName that is not in the name map (the install fails with a clear error instead of producing a broken package).
- **Datatable field names with the wrong capitalisation were silently dropped** (the stock value was kept). They are now applied to the real field, as UE does, and the install log shows a `[warn]` line per corrected field. Fields that match nothing in the row struct are reported as `[error] … does not exist in the table (ignored)`.

### Other changes

- Mods can ship a `scripts/` folder (ASI/DLL plugins + sidecars); its contents are deployed to the game's `scripts/` dir next to the exe (Ultimate ASI Loader). The overlap view can filter by type.
- Packaging console reports datatable rows that were not found (skipped) and rows that were added.
- Export remembers the last folder and defaults the file name from the mod manifest.
- Footer paths replaced by an actionable status bar; a JSON check tool was added.
- Mod, requirement, and render work yields to the event loop so the UI stays responsive.

### Setup wizard

- New first-launch setup wizard (auto-opens until completed, rerunnable via **Settings → Run setup wizard…**) with three steps:
  1. **Game location** — pick `Jujutsu Kaisen CC.exe` (replaces the bare native dialog on first run).
  2. **Clean up old files** — detects legacy `UE4SS` (`dwmapi.dll` + `ue4ss/`) and `DataTablePatcher` (`ue4ss/Mods/DataTablePatcher/`) installs next to the game exe and deletes whatever you tick (players don't need either; only UE4SS Lua mod developers should keep UE4SS).
  3. **Signature bypass** — shows install state and installs the bundled `SigBypasser` zip when missing (reuses the Requirements pipeline).
- Completion is remembered in `config.json` (`setupWizardCompleted`); closing or skipping also marks it seen so it never nags.

## [0.3.0] — 2026-10-01

Covers `0.2.0...0.3.0` (plus `db80703` CI follow-up on top).

### Mod distribution format: `.jjkmod`

- New mod package format `.jjkmod` (a zip with a `.jjkmod` extension). It must contain either a single top-level mod folder or a root-level `manifest.json`.
- **Add mod** picker now accepts both `.jjkmod` and `.zip` (`Mod packages` filter).
- **Package mod** changed from `(zip)` to `(.jjkmod)` — output is `<ModName>.jjkmod` via a new `packageSingleMod` implementation. The save dialog now asks where to save (default `mods/jjkmod/<Mod>.jjkmod`, extension auto-appended, overwrite allowed).
- Windows installer registers the `.jjkmod` file association (`JJK Mod Package`, app icon). Double-clicking a `.jjkmod` opens/focuses the app and installs it.
- Double-click delivery fixed with a `renderer-ready` handshake: main queues files from `argv` / `second-instance` / `open-file` and only sends `open-mod-file` after the renderer subscribes, so cold-start files are never lost in the `did-finish-load` race. Reloads also reset the ready flag.
- Install flow is confirm-first: renderer peeks the file (title/version without extracting) and shows *"Do you want to install TITLE (version)?"* with a **Currently installed** status line (new / update / same-version reinstall / older-than-installed) plus a static *"Only install mods from sources you trust"* note. Title rendering uses `textContent` (no path shown).
- Version-aware installs preserved: newer `manifest.json` versions replace older ones, otherwise the install is reported as up-to-date / unchanged.

### New: `parameters/*.json` pipeline for cooked Blueprint parameter mods

- Mods can now ship `parameters/*.json` — merged by filename, then patched into pristine cooked Blueprint assets instead of shipping whole conflicting `.uasset` files.
- Supported short names: `sceneCapture.json`, `character.json`, `storyDemo.json`, `exchangeImage.json`, `dynamicIcon.json` (mapped to the 5 `GameWidget*Parameter_BP` assets).
- Format is a datatables-style row dump of **new ID → complete literal row value** (`$`-prefixed keys are ignored as author annotations). Merging is priority-ascending per row key; same new key in several mods resolves by priority with a visible warning.
- Validation is strict: unknown struct fields / unknown image entries are build errors listing valid names; reusing an existing base-asset key is a build error (new characters must use new IDs).
- New baseline data: `data/parameters/` (10 pristine `.uasset`/`.uexp` pairs) + `data/parameters/base-manifest.json` (SHA-256 + size verification — a mismatch stops the build with a re-extract hint). Merged rows are staged at `Jujutsu Kaisen CC/Content/Widgets/Commons/`. Nothing is emitted when no enabled mod contributes rows.
- Shipping any of the 5 managed assets whole under `assets/` now logs a migration warning (merged output wins).
- Packaging performance: usmap is parsed once per datatable/parameter batch and shared via the patcher's shared-registry build; heavy sync chunks `yieldToEventLoop()` (`setImmediate`) so `package-progress` IPC flushes and the UI doesn't look hung. `CookedDatatablePatcher` submodule bumped accordingly.

### Overlap / conflict detection

- New `lib/conflicts.js`: scans only **enabled** mods against the same inputs the pipeline merges — same datatable row key, same parameter row key, same `assets/`/`pak_assets/` relative path, same `AssetRegistry.json` `objectName`, same prebuilt `*.pak/*.utoc/*.ucas` basename.
- Rules mirror the pipeline: highest `priority` wins, ties break alphabetically. Only file paths + row *keys* are read (never full asset bytes), one walk per mod, in-memory cache — toggling mods recomputes instantly with no disk I/O; refresh/install/folder-change rescans.
- UI: toolbar `⚠ N overlaps` button + per-mod `⚠ N overlaps` badges + **Overlapping files** modal showing each overlap and its winner. Result list capped at 400 (counts stay exact); scan warnings surfaced (max 10). Check is advisory and never breaks state loads.

### UI modernization + branding

- Full visual refresh (`renderer/styles.css`, `renderer/index.html`, `renderer/renderer.js`): dark theme, background glow, branded top bar with `logo.svg`, new `icon.png` / `icon.ico` / `favicon.png`, `scripts/generate-icons.cjs` icon generator, window icon + `#0c0e15` background, NSIS + exe branded with the multi-size ICO (16–256) for crisp taskbar/Explorer/title-bar rendering.
- Button renames: **Install Mods** → **Install enabled mods**, **Package mod (zip)** → **Package mod (.jjkmod)**. **Add mod** icon changed to plus.
- New library toolbar: search box (with clear button), `All / Enabled / Disabled` filter segmented control, `Sort: Priority ↓ / Name A–Z / Enabled first`, `0 / 0 enabled` count badge.
- Mod cards: icon thumbnails (or letter tiles), version + priority display, content checklist chips, per-mod overlap badges, per-mod footer **Tools (⋯)** menu — *Open folder*, *Create manifest.json* (new tool, never overwrites), *Package mod (.jjkmod)*. Footer Tools menu auto-flips below the trigger when room above is clipped.
- New toast system (`#toastRoot`, max 4 stacked, success/info/error variants) replacing most alerts.
- New modals: packaging progress console, **Overlapping files**, **Install mod?** confirmation, reworked Settings / Requirements cards, status bar (`mods folder` / `game linked` dots + *"higher priority wins"* hint), requirements-missing + app-update pills in the top bar.

### Mod metadata

- `manifest.json` now supports `title`, `description`, `version`, `priority`, `icon`. Priority default `0`, higher wins; UI lists highest-priority first.
- `icon`: image path relative to the mod folder (`.png/.jpg/.jpeg/.webp/.gif/.bmp/.svg/.ico`, max 512 KB, `../` escapes ignored). Resolved to a data URL with mtime-based caching; missing/invalid icons fall back to letter tiles.
- `version` shown in the library and used for update/unchanged decisions on `.jjkmod`/`.zip` installs (`compareVersions`, `peekModInfo`, `readVersionFromModFolder`).
- New **Create manifest.json** tool per mod (defaults `title=<folder>`, `version=1.0.0`, `priority=0`); skips when one already exists.
- Enabled-state storage migrated from legacy `disabledMods` blacklist to `enabledMods` whitelist (new mods default off); toggle-all helpers added.

### Fixes

- `.jjkmod` double-click race (handshake + queued delivery, focus/restore on delivery).
- Install prompt no longer shows file paths; uses safe text rendering; correctly reports new vs. update vs. up-to-date vs. newer-installed.
- `electron-builder 26` CI failure: dropped deprecated root `directories` key (kept `build.directories.output=dist`).

### CI / build / release

- New `beta-release.yml`: builds the Windows installer on PRs; on pushes to `main` / manual dispatch publishes a floating `beta` prerelease (installer + portable exe originally, now **NSIS setup only** per `db80703`). Filenames are stamped `*-beta-<UTC-date>-<sha>`; release notes carry commit + SmartScreen unsigned warning.
- CI reliability: Defender realtime scan disabled on `windows-latest` runners (fixes `EPERM rmdir` flakes), each project installs in its own step with `npm ci` (root `--ignore-scripts`, patchers with scripts for `prepare`/dist builds) so failures are isolated with full logs.
- `package.json`: version `0.2.0` → `0.3.0`; `files` now includes `scripts/**`; `win.icon` + `nsis.installerIcon/uninstallerIcon/installerHeaderIcon` + `fileAssociations[.jjkmod]` wired to `renderer/assets/icon.ico`; added `repository` / `bugs` / `homepage` metadata.
- README rewritten for all of the above: beta download badge/notice, **Install enabled mods** flow, `.jjkmod` section (format, association, portable-build caveat), `manifest.json` reference, **Overlaps** section, `parameters/*.json` reference (all 5 assets, row shapes, error cases, Urame example), 8-step packaging behavior, updated project layout.

### Commits since 0.2.0

`0ed9926` Modernize UI · `2b33c82` CI Defender fix · `b06a091` CI split installs · `ed0cef7` electron-builder 26 fix · `b6d7a42` parameters pipeline · `50a3dc1` CookedDataPatcher update · `485b739` NSIS/exe icon branding · `26ba3d6` responsive packaging UI · `0091d03` Add-mod plus icon · `3d43024` Package (.jjkmod) + Create manifest tool · `fde3af1` save-location dialog · `4087d09` Tools-menu flip · `6dc3018` .jjkmod association fix · `8ec2366` trust note + version status · `a0e7e05` inline TITLE (version) · `6736421` Bump to 0.3.0 · `db80703` NSIS-only CI.
