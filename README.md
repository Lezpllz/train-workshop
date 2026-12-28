# Train Workshop (Subway Builder mod)

An in-game editor for train types, with one-click cost sets and a preset library.

*Editor by Lezpllz, with Claude*

*Contributors: see [`AGENTS.md`](AGENTS.md) for the engineering handbook (maintainers, contributors, and AI coding agents).*

## Updating from 1.1.1 or earlier
Version 1.1.2 changes the mod id from `com.trainworkshop.editor` to `train-workshop`, which Railyard requires. The game stores mod data by id, so saved types and presets do not carry over by themselves. Before updating, use **Export** (Edit tab) and **Export library** (Library tab), then import both in the new version. Remove the old `train-workshop` folder so the two versions don't run together.

## Install
1. Put this whole `train-workshop` folder inside your Subway Builder mods folder:
   - Windows: `%APPDATA%\metro-maker4\mods\`
   - macOS: `~/Library/Application Support/metro-maker4/mods/`
   - Linux: `~/.config/metro-maker4/mods/`
   (In game: Settings > Advanced > Mod Manager > Open Mods Folder)
2. Restart the game, then enable **Train Workshop** in the Mod Manager.
3. Click the train icon in the top-right toolbar. The panel has three tabs: **Edit**, **Library** and **Transit corner**.

## Edit tab
The top of the tab has the type picker, unit buttons and live totals (train length, top speed, riders, platform, full train cost). Sections below open and close with a click, and the panel remembers which ones you left open. Changed boxes turn blue, and the bar at the bottom counts unsaved changes next to **Apply & save**.

### Cost shortcuts
All of these only fill in the boxes. Press **Apply & save** to keep the result.
- **Quick cost sets**: Tram, Light rail, Light metro, Heavy metro, Commuter rail, Intercity express, High-speed rail, Maglev. Each fills all nine cost fields.
- **Copy costs from a type**: takes the numbers from another type in your game.
- **Scale every cost**: ×0.5, ×0.75, ×1.25, ×1.5 or ×2. **Revert costs** undoes just the cost edits.
- **My cost sets**: save the current costs under a name. They are stored outside your save games and included in the library backup.

The quick sets are starter estimates made for this mod, not the game's built-in values. The Tram car, track, station and hourly costs follow the Streetcar example in the community mod template (github.com/ejfox/subwaybuilder-mod).

### Editing
- **Edit any type**: speed, acceleration, braking, capacity, car counts and length, all cost fields (including tunnel portal and ramp cost), colors, street-running / grade-crossing flags, and which other track types it can share track with.
- **Track & station size**: min/max platform length, train body width, gap between parallel tracks, side clearance, min turn radius, min station turn radius and max slope. (Track gauge is a fixed game rule, 1.435 m.)
- **Fit warning**: a banner above the bottom bar stays in view while you edit and checks the longest train (max cars × car length) against the longest platform.
  - Amber: the longest train is too long for the longest platform. Red: even the shortest train is too long.
  - One-click fixes: "Set max platform to N m" or "Limit max cars to N".
  - Saving is never blocked by this warning (only impossible values are rejected).
- **Hint bubbles**: click into or hover over almost any number and a small bubble says what real-world thing it resembles. Covers speed, acceleration, braking, slope, turn radius, car length, car counts, platform length, riders per car, dwell time, trains per hour, train width, track spacing, clearance, cars per set, and every cost field (car price, track cost per meter, station cost, operating and maintenance costs, portal and ramp cost). Cost bubbles also show conversions such as $ per km and $ per mile, the cost of a full-length train, and the yearly figure for upkeep.
- **Speed units**: km/h, mph or m/s (remembered). Values are always stored in m/s.
- **New train type** (under **Presets, new types & backup**, with Save to library and Export / Import): clones an existing type under a new id.
- **Delete type…**: hides a type from every picker and removes it from the editor. See "How delete works" below. Deleted types are listed under **Presets, new types & backup** with **Restore** buttons.
- **Reset to original**: undoes saved edits to a built-in type.
- **Save to library**: saves what the form shows right now (including edits you haven't applied yet) as a preset.
- **Export / Import**: copy your types as JSON to share or back up.

## Library tab
Presets are stored in this mod's own storage, **not in your save games**. A preset does nothing in a game until you install or apply it, so you can keep a big collection and only bring in what a given save needs.

- **Presets**: each preset can be renamed (click the name, type, press Enter), installed as a new type, applied onto an existing type, or deleted (two clicks).
  - *Install as new type* registers the preset under its own id. Installing the same preset again does not make a copy; if you deleted the type it brings it back.
  - *Apply to target* copies stats, costs, colors and flags onto the type chosen under "Target for Apply to target". The target keeps its own name and description.
- **Groups**: named bundles of presets (e.g. "Bullet network", "Tram fleet"). Use "Add to group…" on a preset, then:
  - *Install all* installs every preset in the group in one click.
  - *Remove installed* deletes the types that were installed from the group.
  - *Export group* puts the group and its presets in the box at the bottom for sharing.
- **Library backup**: *Export library* / *Import library* move the whole library between computers. Importing merges: identical presets are not duplicated and groups with the same name are combined.

## Transit corner
57 short tips, engineering notes, history, facts and quotes. Filter by kind, step through them, or press **Surprise me**.

## How delete works
The game has no way to remove a train type once it is registered, only to hide it. So **Delete** does three things: hides the type from every picker (buy trains, routes, construction, map key), removes it from this editor, and keeps it registered but invisible so existing trains, tracks, routes and saves that use it keep working.

- **Restore** brings a deleted type back at any time, including in later sessions.
- **Forget forever** (custom types only, needs two clicks) drops its saved definition. It will not be registered in future sessions, so a save that still uses it may fall back to another type. The game's docs don't say exactly what happens, so only use it for types no save depends on.
- The last base train can't be deleted or hidden.
- **Restore all trains** (under **Presets, new types & backup**) undoes every delete and hide at once.

## Notes
- Costs are in dollars. Lengths are in meters.
- The cost and real-world comparisons in hint bubbles are rough guides from general knowledge, not exact figures. Real projects vary a lot by country and era.
- The game's docs call station upkeep "per year" in its name but describe it per day. The label here says per day; the hint bubble shows the yearly figure if it is charged daily.
- The fit check assumes a platform must be at least as long as the train that stops at it. The docs only say platform length is bounded by min and max.
- The "trains in your current game use it" line in the delete box is best effort and only appears if the game exposes a train list to mods.
- New types are also new track types: a new type only runs on its own track unless you tick other types under "Can share track with".
- Console access: `window.TrainWorkshop` exposes the editing, delete, cost set and library functions (for example `savePreset`, `installGroup`, `exportLibrary`).
- Built against Modding API 1.0.0 (`api.trains`, `api.ui.addFloatingPanel`, `api.storage`).
