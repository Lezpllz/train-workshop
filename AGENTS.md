# Train Workshop — engineering handbook

This is the deep reference for **anyone changing this repository**: contributors, maintainers, and AI coding agents. It assumes you can read JavaScript. If you are looking for "what is this mod and how do I install it", that lives in [`README.md`](README.md).

The document is an engineering report on the tree at the commit named below. Nothing here is aspirational. Every number was counted in the files at that commit; the command block in [Verifying this document](#verifying-this-document) reproduces each count. Dates are `YYYY-MM-DD`. A claim that rests on `README.md`, the game docs, or an upstream statement is marked as such.

This handbook documents `selnoz/train-workshop` (Subway Builder mod "Train Workshop", editor by Lezpllz, with Claude) as of upstream commit `f19481f5b5407698e955f96407175cc9539f1d85` ("Release 1.1.2: match Railyard manifest rules", 2026-12-25). This branch was cut from that exact commit, so the tree documented here is that commit's tree; upstream `main` had not moved past it at the time of writing.

The mod is a single file: `index.js`. There is no build step, no bundler, no JSX, no modules, and no test runner. The file the game loads is the file in git. The references for voice and structure are the engineering handbooks in `debug-cli/nzportable-duck` (`# nzportable-duck, engineering handbook`) and `debug-cli/graip` (`# graip — engineering handbook`).

---

## Hard rules that no section overrides

1. **No invented data.** Do not add a number, count, version, date, or file fact you have not verified in the tree at the commit you are documenting. README claims are claims until the code confirms them.
2. **Maintenance rule.** After any change, update this file and any README text that went stale, in the same change. If the maintainer later adopts a `CHANGELOG.md`, keep it in sync the same way.
3. **No claimed capability that does not exist.** Never claim a feature, test, CI, license, or game API that the code does not provide. There is no test runner, no CI, no license file, and no `CHANGELOG.md` upstream or here.
4. **The mod id in `manifest.json` never changes without a migration plan.** The game stores mod data keyed by id; a changed id orphans every saved type and preset from earlier versions (see §3 and §15).
5. **Imported JSON is untrusted.** It never bypasses `sanitize` / `validDef` / `validCostValues`. A malformed or hostile file is rejected, never merged.
6. **Delete means hide, never unregister.** The game has no unregister call. Deleted custom types stay registered-but-invisible so saves that use them keep loading. Any code that calls a remove/delete game API is wrong for this mod.
7. **Upstream credit stays.** The author line "Editor by Lezpllz, with Claude" appears in `README.md`, `manifest.json` (`author.name`), and the panel credit (`Workshop`). Do not remove or alter it.

---

## 0. How to use this document

| If you are… | Read |
| --- | --- |
| Opening the repo for the first time | Hard rules, §1 mental model, §2 map, §3 manifest/install |
| Editing the field table (`SECTIONS` / `FLAGS`) | §6, §5 state shape, §14 testing |
| Touching storage or state shape (`saved` / `library` / `prefs`) | §5, §11 import/export, §17 checklist |
| Touching import/export or untrusted data | §11, §5 `sanitize`/`norm*`, §15 traps |
| Touching delete / restore / forget | §9, §5 `saved.deleted`/`saved.installed`, §15 |
| Changing costs or presets | §8, §10, §6 (the Costs section) |
| Changing the panel UI or CSS | §12, §14 testing |
| Syncing a fork with a new upstream release | §16 playbook, §2 map, §18 open questions |
| Reviewing a PR | §17 review checklist, §14 verification |

---

## Anti-slop rules

These are copied in substance from the two reference handbooks.

- **No invented data, dates, or version numbers.** A number not counted in the tree at the documented commit is a bug in the doc, not a fact.
- **A fix is not "done" until a check confirms it, and a claim that a check passed names the check and the result.** "It compiles" is not verification here; `node --check` is.
- **No filler, placeholder, or boilerplate prose.** No "welcome to" preamble, no "in today's world".
- **No duplicate sections.** One place per topic.
- **No generic AI phrasing.** Write like an engineer who read the code.
- **Short sentences, active voice.** Prefer "the mod registers the type" over "registration of the type is performed by the mod".
- **No silently dropped features.** If a change removes a control or a behavior, the doc says what was removed, why, and what replaces it.
- **If a number here disagrees with the tree, the tree is right.** Fix the document in the same commit that changed the code.

---

## 1. Mental model

The whole mod is one IIFE in `index.js` that runs when Subway Builder loads it. It captures the game's `SubwayBuilderAPI`, loads its own scoped storage, then registers a floating panel. The panel edits train-type records through the game's `api.trains` API and persists everything under the mod's id.

```
game loads index.js
   │  IIFE captures window.SubwayBuilderAPI; if absent → log + return
   │  const store = api.storage.scoped()      (captured before any await)
   │  const { React, components } = api.utils  (h = React.createElement)
   ▼
scoped storage loads async (3 independent store.get promises)
   │  saved    → normSaved()  → applySaved() registers + patches types
   │  library  → normLibrary()
   │  prefs    → speedUnit + open sections
   ▼
api.hooks.onGameInit → applySaved() again + fitProblems() toast
   ▼
addFloatingPanel('train-workshop', render: Workshop)
   │  three tabs stay mounted (hidden via display:none): Edit / Library / Transit corner
   ▼
Edit tab edits a draft → Apply & save → buildPatch() → applyPatch()
   │  applyPatch → api.trains.modifyTrainType + persist to storage
   ▼
re-apply on every game start keeps saves consistent
```

Consequences you must internalise:

- **One file, no build.** The game loads `index.js` as written. There is no transpile step to hide behind; the loaded file is the source file.
- **The game is the runtime.** There is no Node/server context. All rendering is `React.createElement` (`h`) into a panel the game owns. You cannot unit-test the UI here without the game.
- **Storage is per-mod-id.** `api.storage.scoped()` namespaces everything under `manifest.json`'s `id` (`train-workshop`). Change the id and the old data is invisible to the new version (§3, §15).
- **Types are registered into the game and never unregistered.** The mod adds and patches types at runtime; it only ever hides them, never removes them (§9).
- **The library is inert until installed.** Presets live in mod storage, never in a game save, and do nothing until you install or apply them (§10).

---

## 2. Repository map

Tracked tree at `f19481f5b5407698e955f96407175cc9539f1d85` (counted 2026-12-27 with `git ls-files`, `wc -lc`):

| Path | Bytes | Lines | Role |
| --- | --- | --- | --- |
| `index.js` | 124,824 | 2,003 | The whole mod. One IIFE, `'use strict'`, no modules, no JSX |
| `manifest.json` | 360 | 13 | Mod manifest (`id`, `version`, `main`, dependencies) |
| `README.md` | 7,757 | 77 | User guide: install, tabs, delete semantics, notes |

That is the entire tracked tree: **3 files, 132,941 bytes, 2,093 lines total** (`git ls-files | wc -l` → `3`). There is no `LICENSE`, no `CHANGELOG.md`, no `tests/`, no CI config, no lockfile, and no `.gitignore`. `git rev-list --all --count` is `1` (single commit, the release commit). The mod id trap and the no-test-runner fact both follow from this.

Not in git, and never added by this change: any license, any test runner, any build tooling, any `package.json`, any dependency. None exist here and this handbook does not add them.

---

## 3. Manifest and install

`manifest.json` (validated with `python3 -m json.tool`), every field and what breaks if it changes:

| Field | Value | What breaks if changed |
| --- | --- | --- |
| `id` | `"train-workshop"` | **Storage key.** The game keeps mod data by id. Changing it orphans every saved type and preset from 1.1.1 and earlier. 1.1.2 changed this from `com.trainworkshop.editor` to `train-workshop` specifically because Railyard requires the new form. Do not change without a migration plan (§15). |
| `name` | `"Train Workshop"` | Panel title and Mod Manager display name. Cosmetic only. |
| `version` | `"1.1.2"` | Shown to users; duplicated in `README.md`. Bump in both places when cutting a release (§16). The handbook does **not** bump it. |
| `description` | `"In-game editor for train types: …"` | Mod Manager text. Cosmetic. |
| `author.name` | `"Lezpllz, with Claude"` | Upstream credit. Do not alter (hard rule 7). |
| `main` | `"index.js"` | Entry file. Must point at the one file in the repo. |
| `dependencies.subway-builder` | `">=1.8.11"` | Minimum game version. Lowering it invites calls the game may not support; raising it blocks older installs. |

Install paths (from `README.md`), per OS:

- Windows: `%APPDATA%\metro-maker4\mods\`
- macOS: `~/Library/Application Support/metro-maker4/mods/`
- Linux: `~/.config/metro-maker4/mods/`

In-game: Settings → Advanced → Mod Manager → Open Mods Folder. Then restart, enable **Train Workshop** in the Mod Manager, and click the train icon in the top-right toolbar. The panel has three tabs: **Edit**, **Library**, **Transit corner**.

### The 1.1.1 → 1.1.2 id-change migration

From `README.md`: version 1.1.2 changed the mod id from `com.trainworkshop.editor` to `train-workshop`, which Railyard requires. Because the game stores mod data by id, saved types and presets from 1.1.1 or earlier **do not carry over by themselves**. Before updating, use **Export** (Edit tab) and **Export library** (Library tab), then import both in the new version. Also remove the old `train-workshop` folder so the two versions do not run together. Any future id change repeats this break; it belongs in hard rules / traps in full (§15).

---

## 4. Game API contract

Every `api.*` call in the tree, grouped by namespace. Counts from `grep -oE "api\.[a-zA-Z]+\.[a-zA-Z]+"`:

- **`api.trains`** (39 uses): `getTrainTypes()` (7), `getTrainType(id)` (19), `registerTrainType(def)` (6), `modifyTrainType(id, patch)` (7). The only write paths. `getTrainTypes` returns the live map of all types (used for the picker, baseline, fit checks). `getTrainType(id)` returns one record. The code assumes `modifyTrainType` merges the patch into the existing record and that `registerTrainType` accepts a full definition. Registration/modify failures are caught per type and logged; they are never fatal.
- **`api.ui`** (2): `addFloatingPanel({…})` (1) and `showNotification(msg, type, title)` (1, alias `toast`). The panel is registered once with `id: 'train-workshop'`, `icon: 'Train'`, `title: 'Train Workshop'`, `defaultWidth: 520`, `defaultHeight: 680`, `minWidth: 340`, `minHeight: 320`, `render: Workshop`.
- **`api.storage.scoped()`** (1): captured synchronously into `store` before any `await`. Provides `store.get(key, default)` (returns a promise) and `store.set(key, value)`. All three top-level keys (`saved`, `library`, `prefs`) are read and written through it.
- **`api.hooks.onGameInit(fn)`** (1): registers `applySaved()` + `fitProblems()` to run on every game start, after the async storage load has already applied once.
- **`api.utils`** (1): destructured as `const { React, components } = api.utils`. `React` supplies `createElement`, `useState`, `useEffect`, `useRef`. `components.Button` is captured (`const Button = components && components.Button;`) but **not used** — the panel builds its own `Btn` from `h('button', …)`.
- **`api.gameState`** (1): referenced only inside `countTrainsUsing` as `const gs = api.gameState;`, then accessed defensively (`gs.getTrains` / `gs.getAllTrains` as functions). If either is missing, the function returns `null`. This is best-effort and never assumed to exist.

**What happens when `SubwayBuilderAPI` is absent.** The first lines are:
```js
const api = window.SubwayBuilderAPI;
if (!api) { console.error('[Train Workshop] SubwayBuilderAPI not found'); return; }
```
The IIFE returns immediately. No panel, no storage read, no error beyond the console line. The mod silently does nothing.

**Verified in code vs assumed from README/game docs.** The code proves `api.trains.{getTrainTypes,getTrainType,registerTrainType,modifyTrainType}`, `api.ui.{addFloatingPanel,showNotification}`, `api.storage.scoped()`, `api.hooks.onGameInit`, and `api.utils` (`React`, `components`). `README.md` says the mod is "Built against Modding API 1.0.0 (`api.trains`, `api.ui.addFloatingPanel`, `api.storage`)" — that is a **README claim**, not something the code enforces; treat the exact Modding API version as UNVERIFIED (§18).

---

## 5. State and storage

Three scoped-storage keys, each loaded async at startup and followed by `notify()`:

- **`saved`** = `{ custom, overrides, deleted, installed }`.
  - `saved.custom[id]` — full definition of a type this mod created.
  - `saved.overrides[id]` — a patch over a built-in or other-mod type.
  - `saved.deleted[id]` — `{ custom: bool, def? }` for hidden types. `def` is kept only when `custom` is true (so a custom type can be re-registered on restore).
  - `saved.installed[id]` — maps a custom type id to the preset id it was installed from.
- **`library`** = `{ presets, groups, costSets }`. Presets, groups, and user cost sets live in mod storage, **never in a game save**, and do nothing until installed or applied.
- **`prefs`** = `{ speedUnit, open }`. `speedUnit` is the chosen speed unit (`kmh`/`mph`/`ms`); `open` is which editor sections are expanded.

### `normSaved` / `normLibrary` repair behavior

Both run on every load and on every import; they accept, drop, and default as follows.

- `normSaved(s)`: if `s` is not an object, returns the empty shape. For each of `custom`, `overrides`, `installed`: if it is an object, it is kept (after `sanitize`); otherwise dropped. For `deleted`: each entry must be an object; it is reduced to `{ custom: !!entry.custom }`, and `def` is kept only if `entry.custom && isObj(entry.def)`. Anything else is dropped. Result is always a 4-key object.
- `normLibrary(l)`: if not an object, returns the empty shape. `costSets` keep only entries that are objects with a string `name` and `validCostValues(values)`. `presets` keep only entries with a string `name` and `validDef(def)`. `groups` keep only entries with a string `name` and an array `presetIds`, and that array is filtered to ids that actually exist in `presets` after the load. `note` is clamped to 200 chars, `name` to 60, `saved` to a number (or 0).

### Write points and the async race

`persist()` = `store.set('saved', saved)`; `persistLib()` = `store.set('library', library)`. `prefs` is written directly via `store.set('prefs', prefs)` when the unit or a section toggle changes. The three reads at the bottom of the file are three independent `store.get(...).then(...)` calls; they resolve in unspecified order. `saved` resolves first in practice and runs `applySaved()`; `library` and `prefs` resolve separately and each calls `notify()`. The panel renders regardless and re-renders on every `notify()`. The load order therefore creates a window where the panel may mount before `library` has resolved, but nothing writes through that path until the user acts.

The baseline `window.__trainWorkshopBaseline` is captured **synchronously at module init** (lines 484–485), before any `store.get` promise is awaited:
```js
if (!window.__trainWorkshopBaseline) {
    window.__trainWorkshopBaseline = clone(api.trains.getTrainTypes());
}
```
It holds pristine copies of every type as first seen. `reloadMods` (a game action that re-runs mods but keeps registered types) would otherwise turn already-edited values into the "original", because it does not re-register types. The baseline is what `resetType` restores to. **Failure mode if captured late:** if this capture were moved to after `applySaved()` (which runs on storage load), the baseline would already include user edits, and Reset-to-original would "restore" the edited values instead of the game's. Keep it before any await.

### `applySaved` order and per-type error isolation

`applySaved()` runs after `saved` loads and again on every `api.hooks.onGameInit`. Order, each wrapped in its own `try/catch` that logs and continues:

1. For each `saved.custom[id]`: `registerTrainType(clone(saved.custom[id]))`.
2. For each `saved.deleted[id]` where `custom && isObj(def) && !saved.custom[id]`: re-register the definition with `invisible: true` (so a save using it keeps loading).
3. For each `saved.overrides[id]` where the type still exists (`getTrainType(id)`): `modifyTrainType(id, clone(saved.overrides[id]))`.

A registration or modify failure for one type cannot abort the others.

---

## 6. Field table, units, draft and patch

`SECTIONS` drives the editor form. It is an array of 4 sections with **29 fields total**; `FLAGS` is a separate array of **4** one-off boolean controls handled outside the numeric table. `ALL_FIELDS = SECTIONS.reduce(...)` is the flat 29-field list; `FIELD_BY_PATH` indexes it by path.

### Sections and field counts (counted in `SECTIONS`)

| Section | Fields | `SECTIONS[i].fields.length` |
| --- | --- | --- |
| Performance | 6 | `stats.maxSpeed`, `stats.maxSpeedLocalStation*`, `stats.maxAcceleration`, `stats.maxDeceleration`, `stats.stopTimeSeconds`, `stats.tphLimit` |
| Capacity & train length | 6 | `stats.capacityPerCar`, `stats.carLength`, `stats.minCars`, `stats.maxCars`, `stats.carsPerCarSet`, `stats.defaultCars*` |
| Track & station size | 8 | `stats.minStationLength`, `stats.maxStationLength`, `stats.trainWidth`, `stats.parallelTrackSpacing`, `stats.trackClearance`, `stats.minTurnRadius`, `stats.minStationTurnRadius*`, `stats.maxSlopePercentage` |
| Costs | 9 | `stats.carCost`, `stats.baseTrackCost`, `stats.baseStationCost`, `stats.trainOperationalCostPerHour`, `stats.carOperationalCostPerHour`, `stats.trackMaintenanceCostPerMeter`, `stats.stationMaintenanceCostPerYear`, `portalCost*`, `rampCost*` |

`*` marks an `optional` field. Field-shape facts: stored values are **SI** (m, m/s, s, %, $). `speed` fields display in the chosen unit; `min` is in stored (SI) units. `unit` is a display suffix (`m`, `m/s²`, `s`, `tph`, `$`, `%`); an empty `unit` means the field is unitless (a count). The Track & station size section carries the note `Track gauge itself is fixed by the game (1.435 m)` — gauge is a fixed game rule and is not editable here.

### `FLAGS` (4)

`allowAtGradeRoadCrossing` (Street running, tram style), `allowGradeCrossing` (Grade crossings allowed), `appearance.catenary` (Draw overhead wire), `invisible` (Hide from pickers, reversible).

### Units and conversion factors (verified in `SPEED_UNITS`)

```js
kmh:  { label: 'km/h', scale: 3.6 }                 // m/s × 3.6
mph:  { label: 'mph',  scale: 2.2369362920544 }     // m/s × 2.2369362920544
ms:   { label: 'm/s',  scale: 1 }                   // stored unit
```
Display value = `round(stored * scale)`; stored value = `display / scale`. `scaleOf(f, unit)` is 1 for non-speed fields, the unit's scale for speed fields.

### Draft and patch flow

- **`makeDraft(t, unit)`** turns a type into form strings: each `ALL_FIELDS` path becomes `String(round(cur * scaleOf(f, unit)))` (SI → display), each `FLAGS` path becomes a boolean, plus `name`, `description`, `color` (`#888888` default), `roofStyle` (`''`/`rounded`/`boxy`), and `compat` (the type's `compatibleTrackTypes` or `[t.id]`).
- **`buildPatch(d, t, unit)`** turns a draft into a minimal patch: for each field it reads the display string, rejects an empty required field (`{error}`) or a non-number (`{error}`), rejects a value below `min` in stored units (`{error}`), and skips a value that is unchanged from the current record (`disp === round(cur * scale)` or within `1e-9`). It then checks cross-field rules (min ≤ max cars, default cars in range, min ≤ max platform). `name`/`description`/`color`/`roofStyle`/`flags`/`compat` are added when they differ. Returns `{ patch, changed }` or `{ error }`.
- **`applyPatch(id, patch)`** calls `api.trains.modifyTrainType(id, patch)`; if `saved.custom[id]` exists it re-snapshots the full current definition into `saved.custom[id]`, otherwise it `deepMerge`s into `saved.overrides[id]`; then `persist()` + `notify()`.

**No-drift rule.** Untouched values convert from the exact stored number (`round(cur * scale)`), so switching units or re-saving never nudges a value you did not touch. `changeUnit` in the Edit tab applies the same rule when converting already-typed display strings.

**Validation that rejects impossible values.** `buildPatch` is the only gate that blocks a save: empty required fields, non-numbers, and below-`min` values produce an error toast and no write. The fit warning (§7) never blocks a save.

---

## 7. Fit check and hints

### `fitCheck(v)` — levels, message, one-click fixes

Inputs: `minCars`, `maxCars`, `carLength`, `maxStationLength` (stored units). Returns `null` if any is missing/non-finite or `carLength <= 0`. Otherwise:

- **ok** — `maxTrain (maxCars × carLength) ≤ maxStationLength`. Message confirms the longest train fits.
- **warn** (amber) — the longest train is too long (`maxTrain > maxStationLength`) but the shortest fits.
- **error** (red) — even the shortest train (`minCars × carLength`) exceeds the longest platform.

One-click fixes (offered in the panel, never auto-applied): `Set max platform to ⌈maxTrain⌉ m` and (when the train still fits at a lower car count) `Limit max cars to fitCars` (`⌊maxStationLength / carLength⌋`). `save` is **never blocked** by the warning — only `buildPatch`'s impossible-value checks block a save.

`fitProblems()` runs on game init and returns the names of edited/custom types (`saved.custom` ∪ `saved.overrides`, excluding deleted) whose longest train does not fit; `onGameInit` toasts those names. The check **assumes a platform must be at least as long as the train that stops at it**; `README.md` admits the game docs do not state this.

### `hintFor(path, d, unit)` — real-world comparison bubbles

Returns `{ title, lines }` or `null`. Each field path maps to a band table (`SPEED_BANDS`, `ACCEL_BANDS`, `DECEL_BANDS`, `SLOPE_BANDS`, `CARLEN_BANDS`, `TRAINLEN_BANDS`, `PLATFORM_BANDS`, `RADIUS_BANDS`, and the cost/volume bands). `pick(table, x)` returns the first row whose exclusive upper bound exceeds `x`. The bubbles are deliberately rough: `README.md` says the comparisons come from general knowledge, not exact figures, and "real projects vary a lot by country and era." Cost bubbles additionally show conversions (`$ per km`, `$ per mile`, full-length-train cost, riders per train).

### The station-upkeep per-day / per-year ambiguity

The field is `stats.stationMaintenanceCostPerYear` but its editor label is **"Station upkeep / day"**. The hint shows the yearly figure: `If charged daily: ${money(x * 365)} per year`. `README.md` states the game's docs name it "per year" in the name but describe it per day. This is an **unresolved upstream ambiguity**, documented here as such, not as a settled fact (§18).

---

## 8. Costs

The Costs section is the 9-field section; `COST_PATHS` is derived from those 9 paths and drives every cost operation. `mkCosts(...)` takes exactly 9 arguments in the order `carCost, baseTrackCost, baseStationCost, trainOperationalCostPerHour, carOperationalCostPerHour, trackMaintenanceCostPerMeter, stationMaintenanceCostPerYear, portalCost, rampCost`.

### `COST_SETS` — 8 quick sets (counted)

| id | name | provenance |
| --- | --- | --- |
| `tram` | Tram | Car, track, station and hourly costs follow the Streetcar example in `github.com/ejfox/subwaybuilder-mod` |
| `light-rail` | Light rail | Starter estimate made for this mod |
| `light-metro` | Light metro | Starter estimate made for this mod |
| `heavy-metro` | Heavy metro | Starter estimate made for this mod |
| `commuter` | Commuter rail | Starter estimate made for this mod |
| `intercity` | Intercity express | Starter estimate made for this mod |
| `high-speed` | High-speed rail | Starter estimate made for this mod |
| `maglev` | Maglev | Starter estimate made for this mod |

`README.md` is explicit: the quick sets are starter estimates, not the game's built-in values; only Tram follows the community template. Treat the numbers as rough guides, not real-world or game values (§15).

### Copy / scale / revert / user sets

- **Copy costs from a type** — `costsOfType(t)` pulls every filled numeric cost field from another type's live record (`README.md`: "takes the numbers from another type in your game").
- **Scale every cost** — `draftWithScaledCosts(d, k)` multiplies each filled cost by `k` for `k ∈ {0.5, 0.75, 1.25, 1.5, 2}`.
- **Revert costs** — restores the cost fields to the current saved type's values (cost edits only).
- **My cost sets** — `saveCostSet` stores `{name, values}` in `library.costSets` (cap `MAX_COSTSETS = 50`); `deleteCostSet` removes one.

**Form-only-until-Apply rule.** All of the above only fill the form's cost boxes. Nothing is written to the game or to storage until **Apply & save** (which calls `buildPatch` → `applyPatch` → `persist`). The panel states this next to the cost tools.

---

## 9. Types: create, delete, restore, forget

### Clone flow and id generation

`createType(id, name, baseId)` is the clone entry point. `id` comes from the form and must match `^[a-z0-9][a-z0-9-]{1,40}$` (2–41 chars, lowercase, digits, dashes). It clones the base type, sets `def.id = id`, `def.name`, `description = "Custom type based on <base>"`, `compatibleTrackTypes = [id]`, deletes `compatibleStationTrackTypes` and `trackConversions`, and `invisible = false`, then registers it and snapshots into `saved.custom[id]`. `typeIdFor(name)` (used for preset installs) slugifies a display name to a type id; `uniqueKey(map, base)` guarantees a non-colliding, `BAD_KEYS`-free key.

### New-type-is-new-track-type rule

A cloned type runs only on its own track unless other types are ticked under "Can share track with" (`compatibleTrackTypes`). Track gauge is a fixed game rule (1.435 m) and is not editable (§6, Track & station size note).

### Delete as hide (full)

The game has no unregister call, so `deleteType(id)`:
1. records `saved.deleted[id] = { custom: true, def: clone(saved.custom[id]) }` and drops `saved.custom[id]` (for custom types), or `{ custom: false }` plus an `{ invisible: true }` override (for built-ins);
2. calls `api.trains.modifyTrainType(id, { invisible: true })` — keeps it registered so existing trains, tracks, routes, and saves keep working;
3. removes it from the editor's visible list (`visibleIds` filters out `saved.deleted`).

It refuses if it is the last visible type (`visibleIds().length <= 1`) or the last usable base train (`isLastBase`).

### Restore paths

- `restoreType(id)` — for a custom deleted type, re-registers `e.def` with `invisible: false` and snapshots into `saved.custom`; for a built-in, restores its original `invisible` from `baseline` and clears the override's `invisible`. Deletes `saved.deleted[id]`.
- `restoreAll()` — undoes every delete and every "hide" on base trains (also clears `invisible` overrides), in per-type try/catch.
- `forgetDeleted(id)` — **custom types only, two clicks in the UI** (`armed` guard). Drops `saved.deleted[id]` and `saved.installed[id]` for good. The type will not be re-registered in future sessions, so a save still using it may fall back to another type; `README.md` notes the game docs do not say exactly what happens. Use only for types no save depends on.

### Last-base-train guard

`usableBase()` = types that are not custom, not deleted, and not invisible. `isLastBase(id)` = the only usable base train. `applyPatch` and `deleteType` both refuse to hide/delete the last base train ("Keep at least one base train visible").

### `countTrainsUsing(id)` — best effort

Reads `api.gameState` and calls `gs.getTrains` or `gs.getAllTrains` if either is a function; maps the result to a count of trains with `trainType === id`. Returns `null` when the game does not expose a train list (or throws). The delete confirmation box shows the count only when it is non-null. The existence of that train list in current game builds is UNVERIFIED (§18).

---

## 10. Library: presets and groups

Presets are snapshots of train types. They live in `library` (mod storage), never in a game save, and do nothing until installed or applied (`README.md`: "A preset does nothing in a game until you install or apply it").

- **`snapshotType(t, draft, unit)`** returns the full definition the form shows **including unsaved edits** — it runs `buildPatch` on the draft and `deepMerge`s the patch into a clone of `t`. `savePreset` therefore captures what you see, not just what you applied.
- **`savePreset(name, def, note)`** (cap `MAX_PRESETS = 500`) vets `def` with `validDef`, derives `typeId = typeIdFor(name)`, and drops the source type id from `compatibleTrackTypes` so installs start independent. Stored as `library.presets[id] = { id, name, note, typeId, def, saved }`.
- **Install idempotence** — `installPreset(pid)` looks the preset up by `saved.installed`, **not by the suggested type id**. If a live custom type is already installed from it, it returns `status: 'already'`; if a deleted custom type was installed from it, it restores it (`status: 'restored'`); otherwise it registers a new type (`status: 'installed'`). Installing twice does not duplicate. Installing a deleted type brings it back.
- **`presetPatch(def)`** — the Apply-to-target scope: it copies `ALL_FIELDS` plus the non-`invisible` `FLAGS` plus `appearance.color`/`appearance.roofStyle`. It leaves the target's `name`, `description`, and track links (`compatibleTrackTypes`) alone. `applyPresetToType` runs it through `applyPatch`.
- **Groups** — `createGroup` (cap `MAX_GROUPS = 100`), `addToGroup`/`removeFromGroup`, `installGroup` (installs every member, counting installed/already/restored/failed), `removeGroupTypes` (deletes/hides the types installed from the group's presets), `exportLibrary(gid)` (exports one group). Rename is inline (`NameEdit`: click name, type, Enter). Delete is two clicks (the `armed` guard).
- **Why presets never live in game saves.** They are written through `persistLib()` into `library`, a separate scoped-storage key from `saved`. A game save references train types by id; the library is the editor's own backup, included in the library export/import (§11).

---

## 11. Import/export and untrusted data

Imported data is untrusted. Every path runs it through `sanitize` (drops `__proto__`/`constructor`/`prototype` via `BAD_KEYS`), `deepMerge` (skips `BAD_KEYS`), and a validation gate (`validDef` / `validCostValues`) before anything is registered or stored.

### Type export/import (`exportJson` / `importJson`)

`exportJson` writes `{ format: 'train-workshop', version: 1, custom, overrides }`. `importJson(text)` runs these gates **in order**:

1. `JSON.parse` — else `Not valid JSON`.
2. `data.format === 'train-workshop'` — else `Not a Train Workshop export`.
3. `custom = sanitize(data.custom)` if object else `{}`; `overrides = sanitize(data.overrides)` if object else `{}`.
4. Per custom id: reject if `BAD_KEYS[id]`, not an object, `def.id !== id`, `typeof def.name !== 'string'`, `!isObj(def.stats)`, or `!isObj(def.appearance)` → `Custom type "<id>" is malformed`. (This is the custom-type shape check; it mirrors `validDef` for id/name/stats/appearance.)
5. Register each custom type, then snapshot into `saved.custom`.
6. Per override id: skip if `BAD_KEYS[id]`, not an object, the type no longer exists, or it is already a custom type; otherwise `modifyTrainType` and `deepMerge` into `saved.overrides`.
7. `persist()` + `notify()`; return counts.

Overrides are treated as patch bags and are only minimally shape-checked (object + target type exists); they are not run through `validDef`. That is by design — an override is a partial patch, not a full definition.

### Library export/import (`exportLibrary` / `importLibrary`)

`exportLibrary(gid?)` writes `{ format: 'train-workshop-library', version: 1, presets, groups, costSets }` (whole library, or one group when `gid` is given). `importLibrary(text)` runs these gates **in order**:

1. `JSON.parse` — else `Not valid JSON`.
2. `data.format === 'train-workshop-library'` — else `Not a Train Workshop library export`.
3. `sanitize` presets/groups/costSets; drop non-objects.
4. Per preset: reject if not an object, `name` not a string, `cleanName(name)` empty, or `!validDef(p.def)` → `Preset "<k>" is malformed`.
5. Per cost set: reject if not an object, `name` not a string, `cleanName(name)` empty, or `!validCostValues(c.values)` → `Cost set "<k>" is malformed`.
6. Merge: identical presets are not duplicated (keyed by `cleanName(name) + '\0' + JSON.stringify(def)`); groups with the same name are combined (their `presetIds` unioned, mapped through the imported presets); cost sets are deduplicated by `cleanName(name) + '\0' + JSON.stringify(COST_PATHS values)`.

`validDef(def)` accepts only: object with `stats` and `appearance` objects; `JSON.stringify(def).length <= 20000`; every `ALL_FIELDS` path present is a finite number; `appearance.color` (if present) is `#rrggbb`; `compatibleTrackTypes` (if present) is an array of strings. `validCostValues(v)` accepts only an object with at least one key, every key in `COST_PATHS`, every value a finite number `>= 0`.

**What a hostile/malformed file can and cannot do.** It cannot set prototypes (`BAD_KEYS` dropped at every level, `deepMerge` skips them). It cannot register a custom type whose definition is malformed (gate 4 rejects it before `registerTrainType`). It cannot import an override for a type that does not exist, or that is already a custom type (gate 6 skips it). It cannot exceed the `MAX_*` caps (the merge throws `The library is full` / `Too many groups` / `Too many cost sets`). It cannot silently overwrite an existing identical preset or same-named group — those merge instead. A malformed file is rejected wholesale at the first failed gate; a well-formed file is merged, never blindly trusted.

---

## 12. Panel UI

### `Workshop` wrapper

`Workshop(props)` holds the active tab (`'edit'` default) and a `version` counter driven by the `listeners` set (every `notify()` bumps it). It injects the `CSS` string as a `<style>` element **inside the panel root** (so the styles scope to the panel), renders the tab bar (`role="tablist"` with `Edit` / `Library (n)` / `Transit corner`), and the three panes. The credit line `Editor by Lezpllz, with Claude` is the last element (`tw-credit`).

### Tab mounting rule

All three panes stay mounted; the inactive ones use `style={{ display: 'none' }}` (the `pane()` helper). This is why unsaved edits in the Edit tab survive switching to Library or Transit corner and back.

### Tab structure

- **`EditTab`** — the type picker, speed-unit segmented control, live total tiles (train length, top speed, riders, platform, full-train cost), the four `SECTIONS` (sorted by `SECTION_ORDER`: costs, perf, cap, size), the `Name & look` / `Options` / `Presets, new types & backup` collapsible `Section`s, the fit banner, and the bottom bar (`tw-bar`) with the unsaved-changes status and **Apply & save**.
- **`LibraryTab`** — target picker, presets (rename/install/apply/delete), groups (install all / remove installed / export / delete), user cost sets, and the library export/import box.
- **`TriviaTab`** — the `TRIVIA` reader: kind filter chips (`all`/`tip`/`engineering`/`history`/`fact`/`quote`), a feature card, Prev/Next/**Surprise me**, a `i+1 / n` counter, and a scrollable list.

### Shared components

- **`Btn`** — `h('button', { className: 'tw-btn' + tone + sm })`, tone from `variant` (`outline` → plain, `danger` → danger, else primary).
- **`Chip`** — toggle-style button carrying `aria-pressed`.
- **`Section`** — collapsible block; the body is hidden via `display:none`, never unmounted (so typed values survive). Header shows a `tw-caret`, title, optional hint, optional `badge` (e.g. `"3 edited"`).
- **`NameEdit`** — inline rename: text input that commits on blur or Enter, syncing to `props.value` when it changes underneath.

### CSS and `tw-` prefix

The entire stylesheet is one template string (`const CSS`) with the class prefix `tw-` (e.g. `tw-btn`, `tw-tab`, `tw-pane`, `tw-scroll`, `tw-field`, `tw-tip`, `tw-credit`). Colors are translucent greys plus one accent (`--tw-a: #38bdf8`) so the panel reads in light and dark themes.

### Section open-state persistence and changed-field highlighting

`SECTION_IDS`/`SECTION_ORDER` map section titles to ids (`perf`/`cap`/`size`/`costs` plus `identity`/`options`/`more`). `DEFAULT_OPEN` is all-true for the four field sections, false for identity/options/more. `isOpen(id)` reads `prefs.open[id]` (falling back to `DEFAULT_OPEN`), and `toggle(id)` writes `prefs.open` through `store.set('prefs', prefs)`. A field box gets `data-dirty` when its value differs from the saved type (`valChanged`), turning its border accent-blue; the bottom bar shows `● N unsaved change(s)` via `data-status="dirty"` (or `✓ All changes saved`). The fit banner carries `data-fit="warn"`/`"error"`.

---

## 13. Console API

`window.TrainWorkshop` exposes the core functions for console/advanced use. The exact 40 exports (from the tail of `index.js`):

```
applyPatch, createType, resetType, exportJson, importJson, fitCheck, hintFor, makeDraft, buildPatch,
deleteType, restoreType, restoreAll, forgetDeleted, countTrainsUsing, visibleIds,
savePreset, snapshotType, renamePreset, deletePreset, createGroup, renameGroup, deleteGroup,
addToGroup, removeFromGroup, installPreset, installGroup, removeGroupTypes, applyPresetToType,
exportLibrary, importLibrary, saveCostSet, deleteCostSet, draftWithCosts, draftWithScaledCosts,
draftCostValues, costsOfType, COST_SETS, TRIVIA, getLibrary, getSaved
```

- **Return clones vs live state.** `getLibrary()` and `getSaved()` return **clones** (`clone(library)`, `clone(saved)`); mutating them does not change mod state. All other functions act on live state and persist as described in §5–§11.
- **Stability rule for renames.** This is a public surface. Renaming or removing an export is a breaking change for console users and for any script that calls `window.TrainWorkshop.<name>`. Do not rename an export without a migration note in the PR.

---

## 14. Testing and verification

**What actually exists.** There is **no test runner, no CI, no `tests/` directory, and no `package.json`** (verified by `git ls-files` and the repo map in §2). Do not invent one. The only checks you can run are static:

```bash
node --check index.js              # syntax of the whole mod  → exit 0
python3 -m json.tool manifest.json # manifest is valid JSON   → pretty-prints
git diff --check                   # no trailing-whitespace / blank-at-EOF issues
```

`node --check index.js` passes on this tree (run above). `python3 -m json.tool manifest.json` parses (shown in §3). `git diff --check` is clean for this change set (reported in the PR).

**Manual in-game smoke check (steps).** None of these were run for this change because the game cannot run in this environment; each is reported as **not run** in the PR. Run them after installing the mod in a real Subway Builder:

1. Put the folder in the mods dir (per OS in §3), restart, enable in Mod Manager, open the panel from the train icon.
2. Edit one stat on a type and press **Apply & save**; restart the game and confirm the edit persisted.
3. Clone a type (New train type); confirm it appears in the train and track pickers.
4. Delete a type; confirm it disappears from pickers and the editor, then **Restore** it and confirm it returns.
5. Save a preset and **Install as new type**; confirm a new type appears.
6. **Export library**, then **Import library**; confirm presets/groups/cost sets merge without duplicates.
7. Switch speed units (km/h ↔ mph ↔ m/s) on a type with a speed field; confirm an untouched field shows no drift.

A check that was not run is reported as not run — never as passed.

---

## 15. Traps

The mistakes a future editor will make:

1. **Changing the mod id and orphaning all saved data.** `manifest.json` `id` is the storage key. Any change past `train-workshop` repeats the 1.1.1 → 1.1.2 break (§3). Requires an export/import migration and removing the old folder.
2. **Assuming delete unregisters.** The game has no remove call. Delete only hides (`invisible: true`). Writing a remove/delete game API call is wrong for this mod (hard rule 6).
3. **Capturing the baseline after edits.** `window.__trainWorkshopBaseline` must be set before any `await` (§5). Moving it after `applySaved` makes Reset-to-original restore edited values.
4. **Storing display units instead of SI.** All `saved` values are SI; only the form displays in the chosen unit. Persisting a display value corrupts the type.
5. **Adding JSX or a build step.** The game loads `index.js` as-is. JSX or a bundler produces a file the game cannot load.
6. **Renaming a `window.TrainWorkshop` export.** It is a public surface; renaming breaks console users (§13).
7. **Trusting imported JSON.** Never bypass `sanitize` / `validDef` / `validCostValues`; a malformed file is rejected, not merged (§11).
8. **Editing the `saved` shape without updating `normSaved`.** Whatever you add to `saved` must be accepted, repaired, and defaulted by `normSaved`, or old saves will lose it or crash on load. Same for `normLibrary` and `library`.
9. **Running the old and new mod folders together.** Two versions sharing the mods dir double-register and fight over the panel; remove the old folder on id changes (§3).
10. **Treating hint-band numbers or quick cost sets as real-world or game values.** They are rough guides from general knowledge (`README.md` notes this). The Tram set follows a community template; the other seven are this mod's starter estimates.
11. **Treating the station-upkeep label as settled.** Its field is named "per year" but labelled "per day"; the true charge cadence is an unresolved upstream ambiguity (§7).
12. **Assuming `api.gameState` exposes a train list.** `countTrainsUsing` is best-effort and returns `null` when it does not; never depend on a non-null result (§9).

---

## 16. Playbooks

### 16.1 Add one editable field

1. Add an entry to the right `SECTIONS` section in `index.js` with `path` (dotted), `label`, `unit` (or `''`), and `min`/`optional` as needed. SI stored units.
2. Recount `SECTIONS` field totals and the per-section count in §6 of this document; update them.
3. If it is a `speed` field, the unit math already works via `SPEED_UNITS`. If it needs a hint, add a band table and a `hintFor` case.
4. Run `node --check index.js`. Then run the in-game smoke check for that field (§14). Report it as run or not run.
5. Update this handbook in the same commit (hard rule 2).

### 16.2 Add one quick cost set

1. Append an entry to `COST_SETS` in `index.js` with `id`, `name`, `blurb`, and `values: mkCosts(...)` in the 9-argument order.
2. Recount the `COST_SETS` total in §8 and this document. Note provenance in the `blurb` and in §8 (starter estimate vs community template).
3. Run `node --check index.js`. Report manual check as run or not run.
4. Update §8 here in the same commit.

### 16.3 Add one trivia entry

1. Append an object to `TRIVIA` in `index.js`: `{ k: 'tip'|'engineering'|'history'|'fact'|'quote', t: '…' }`, with `by:` for quotes you are confident are genuine (the code comment says only genuine quotes are included).
2. Recount `TRIVIA` (currently 57) in §2 / this section and update the number.
3. Run `node --check index.js`.
4. Update the count here in the same commit.

### 16.4 Sync a fork with a new upstream release

1. Diff the new upstream commit against the recorded one (`f19481f5b5407698e955f96407175cc9539f1d85`). Re-read `index.js` and recount every number this handbook states: file bytes/lines, `SECTIONS`/field counts, `FLAGS`, `COST_SETS`, `TRIVIA` (57), conversion factors, panel dimensions, the `window.TrainWorkshop` export count (40).
2. Update the provenance paragraph at the top with the new commit hash and date; keep the "documented at commit …" wording.
3. Fix any number that changed; update the repo map (§2) if files were added or removed.
4. Run `node --check index.js`, `python3 -m json.tool manifest.json`, `git diff --check`.
5. State plainly in the PR which counts changed and which stayed.

### 16.5 Cut a release

Version surfaces (grep the tree; do not guess): `manifest.json` (`version: "1.1.2"`) and `README.md` (the version appears in the updating note and the install text). Update every occurrence together. Do **not** bump the version in this handbook's PR (this is a docs-only change). When you do cut a release, update `manifest.json` and `README.md` in the same commit, run the §14 checks, and — if a `CHANGELOG.md` is later adopted — add an entry there too (hard rule 2).

---

## 17. Review checklist

- [ ] `node --check index.js` passes
- [ ] `python3 -m json.tool manifest.json` is valid
- [ ] `git diff --check` is clean
- [ ] `AGENTS.md` and any stale `README.md` text updated in this same change
- [ ] No invented numbers (every count re-verified against the tree)
- [ ] Mod id in `manifest.json` unchanged (`train-workshop`)
- [ ] Import gates intact (`sanitize` / `validDef` / `validCostValues` in §11 order)
- [ ] Delete still hides (no unregister call)
- [ ] Upstream credit intact (`Lezpllz, with Claude` in README, manifest, panel)
- [ ] Manual in-game smoke check done or explicitly **not run**

---

## 18. Open questions

Each item is something that could not be verified from the tree; listed as a question with what was checked.

1. **Exact Modding API version guarantees.** `README.md` says "Built against Modding API 1.0.0 (`api.trains`, `api.ui.addFloatingPanel`, `api.storage`)". The code uses those members but does not enforce a version. Verified: the listed members exist and are used. Unverified: the precise API contract/version the game guarantees.
2. **Station upkeep charged per day or per year.** The field is named `…PerYear` but labelled "per day"; the hint shows the yearly figure if charged daily. `README.md` says the game docs name it per year but describe it per day. Unverified which the game actually bills.
3. **What the game does with a save whose custom type was forgotten.** `forgetDeleted` drops the saved definition so the type is not re-registered; `README.md` says the game docs do not say exactly what happens to a still-dependent save. Unverified.
4. **Whether `countTrainsUsing`'s train list exists in current game builds.** It reads `api.gameState.getTrains` / `getAllTrains` if functions; both are absent in this tree's observations, so it returns `null`. Unverified whether current builds expose either.
5. **Whether `applySaved` running twice (storage load + `onGameInit`) can double-register.** It is wrapped per type in try/catch and `registerTrainType` of an existing id is swallowed; no misbehavior observed, but the exact game behavior on re-register is unverified.

---

## Verifying this document

Reproduce every count at commit `f19481f5b5407698e955f96407175cc9539f1d85`:

```bash
git ls-files                                   # index.js  manifest.json  README.md   (3 files)
git ls-files | wc -l                           # 3
wc -lc index.js manifest.json README.md        # 2003 124824 index.js / 13 360 manifest.json / 77 7757 README.md
node --check index.js && echo "node --check: OK"
python3 -m json.tool manifest.json >/dev/null && echo "manifest JSON: valid"
git rev-list --all --count                     # 1
git diff --check                               # clean for this change

# field / set / entry counts (verify against §6, §8, §11, §13)
node -e 'const s=require("fs").readFileSync("index.js","utf8");
const secs=s.match(/const SECTIONS = \[([\s\S]*?)\n    \];/)[1];
console.log("SECTIONS:",(secs.match(/title: /g)||[]).length,"fields:",(secs.match(/path: /g)||[]).length);
console.log("FLAGS:",(s.match(/const FLAGS = \[([\s\S]*?)\n    \];/)[1].match(/path: /g)||[]).length);
console.log("COST_SETS:",(s.match(/const COST_SETS = \[([\s\S]*?)\n    \];/)[1].match(/id: /g)||[]).length);
console.log("TRIVIA:",(s.match(/const TRIVIA = \[([\s\S]*?)\n    \];/)[1].match(/\{ k: /g)||[]).length);
const w=s.match(/window\.TrainWorkshop = \{([\s\S]*?)\n    \};/)[1];
console.log("TrainWorkshop exports:",w.split(",").map(x=>x.trim()).filter(Boolean).length);'
```

Expected: `SECTIONS: 4`, `fields: 29`, `FLAGS: 4`, `COST_SETS: 8`, `TRIVIA: 57`, `TrainWorkshop exports: 40`. (The `TRIVIA` count of 57 matches `README.md` line 59, "57 short tips…"; tree and README agree.)

If a number here disagrees with the tree, the tree is right: fix the document in the same commit that changed the code.

---

*Last updated 2026-12-27. Branch `arena/83aac61f-train-workshop` (platform-assigned; the task suggested `arena/agents-handbook`, which this session's branch name could not be changed to per the branch rules).*
