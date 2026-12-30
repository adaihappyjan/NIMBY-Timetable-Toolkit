# User guide

[English overview](../README.md) · [中文使用指南](USER_GUIDE.zh-CN.md) · [Changelog](../CHANGELOG.md)

## Start safely

Extract the complete portable release and open `NIMBYToolkit.exe`. Choose a save
in **Overview & health**. A health check reads the file without changing it.
The default **Follow system** uses Simplified Chinese on Chinese systems and
English otherwise. Select **English** or **简体中文** to keep a fixed language.
The toolkit remembers your choice across launches.
Language changes reload the interface after confirmation. Finish tasks and save
or export drafts first. Game data and player-defined names are never translated.

## Line icons and tags

For 1.20.5 or [1.20.4 saves](COMPATIBILITY_1.20.4.md), select **Line icons and tags**.
Use **Create icon pack** to import images, draw text badges or create badges from selected
line codes and colors. Build the pack, download its ZIP or install it locally.
Enable the mod in the game and save a new copy. Read that copy here to find your
pack in the icon group menu.

To edit an installed toolkit pack, select it under **Local icon packs**.
Use **Replace** to keep a filename or **Edit badge** to change text and colors.
**Save changes** updates the same folder and creates a backup. Use **Restore backup**
to undo the last save. Reload the mod in the game. Renaming or deleting an icon
can break references in existing saves.

**Delete pack** checks the loaded lines and linked depots. Recover removed packs
from **Deleted packs**. Under **Steam Workshop · Prepare for upload**, download
the JPG cover and copy the description. From the game’s main menu, open
**Options → Use Mod Uploader** and select the installed local pack.
Check Workshop icon references before sharing your save.

Select icons before renaming, replacing exact colors or applying a badge style.
Sorting and reversing apply to the whole pack. New packs share a single local
draft. A saved pack draft can be restored on the matching pack revision.

Select lines and click a local or Workshop icon or **Use default**. Repeat for
other lines. **Pending icons** keeps the assignments across filters. You can
remove individual assignments or undo a batch. Tag edits apply only to checked
independent lines. Preview everything and save one copy before reloading or
switching saves. Custom categories stay local to the toolkit.

### Game tags

Open **Line icons and tags → Game tags** on a 1.19.10, 1.20.4 or 1.20.5 save.
Enter one path per line, such as `Metro > North > Depot`. Only `>` separates
levels. Slashes are literal. Choose a parent to nest the entire batch under it.
Preview and write a copy to build a standalone library. In 1.20.4 and 1.20.5 you can also
check independent lines, choose Add, enter a path and pick an icon in one step.
Review skipped items, preview and save one copy. Continue editing that copy
and load it in the game. Filtering by a parent includes descendants.

Export custom tags as JSON and import the template in another save. Only
names and hierarchy travel. Each save keeps its own IDs, built-ins and existing
assignments. Identical paths are reused. Ambiguous siblings or conflicts with
built-ins stop the operation. The editor supports 16 levels and up to 40 UTF-8
bytes per name. It only adds tags.

## Passenger demand

In 1.20.4 and 1.20.5, click a category to edit its name, icon and routing profile. The 20 categories and four routing profiles apply across the network. Check which categories share each profile before changing it. Set minimum speed or the per-km fare cap to zero to disable the corresponding limit.

Category weights apply to one origin curve. For example, weights of 100 and 36 with all others zero give shares of 73.53% and 26.47%. Passenger settings are included automatically in the review. Save a copy before switching curves. For custom icons, create a pack with passenger category support, enable it in game and save a copy before reloading.

If the curve includes commuter data, you can adjust commuter share and return intervals by hour and weekday. Fixed intervals use minutes in the form and seconds in the save and TSV. Standalone TSV files do not include category or routing settings.

Open **Operating analysis → Passengers & demand**. Read the selected save or open
a demand TSV. Check both the curve name and ID. The population curve has key
`0x0` in the supported layouts, even if renamed. Time and distance values in linked mod curves are read-only. A custom curve changes demand only where it is used.

1. Choose origin demand, destination attraction or distance weights.
2. Select weekdays and hours, or an inclusive range of distance nodes.
   The end hour is exclusive. Multiply by a factor or set a percentage.
   Values above 100% are capped. For example, a factor of 0.85 for weekdays
   from 07:00 to 10:00 reduces 15 origin weights by 15%.
3. Apply each adjustment. For a save, review all changes and write a new copy.
   For TSV input, export a new TSV and load it in the game demand curve editor.
   Keep the original curve. Unsupported tables are blocked.
4. Load the copy in game, verify the curve and compare equivalent periods
   in Accounting exports. Boardings count transfers again. Prices, service and
   commuter return trips can change results. Global demand remains in the
   in-game company options.

## Work with timetables

Use the direct-save overview and line workspace without JSON. For fleet migration,
historical recovery, export-based analysis or extension binding, pause and save in
game, export timetable data while paused, then verify the matching save/JSON pair.
Do not substitute a toolkit map, report, plan or GeoJSON file.

Press Ctrl+K to find stops, demand, rankings, corridor planning and more.
Transfer a trial plan to a matching independent schedule with one passenger
order, no stacked entries and an existing single-stop depot candidate. Verify
the fleet shortfall and confirm depots. Review up to five start times and
train offsets. Assign trains and set depot times separately.

The full editor supports operating days, lines, entry/exit stops, timing points,
repetitions, stacked orders and offset groups. Leave new IDs blank. Existing orders
cannot be deleted in safe mode. Preview differences before writing a new save.
Drafts and undo are local; they are not game writes.

An operating day starts an order; it does not terminate an infinite loop. Explicitly
plan the final return or ending connection when stopping service on weekends.

Batch selection is limited to 100 lists. Include stacked orders when changing
their operating days. Select all nonempty sibling lists before changing shared
offsets. Confirming a depot preserves its repeat count unless you explicitly
request a single run. Check every changed field and skipped list before writing.

Run the seven-day audit with a matching export and select a train to view its
planned runs. Same-station gaps may indicate a turnback or waiting. Idle time
is inferred from confirmed depot lines. Review inter-station gaps in game.

## Depots

`Timetable garage join` relaxes shift-position matching for existing trains. It does
not build a depot, create return orders or bypass occupancy/signals. Generate the
rule pack, install/enable it in game and save before batch binding to a verified
save/export pair. The read-only diagnostic mod is separate.

Check first departure, normal service, peak transitions, final depot return and
the following day. A successful write or planned depot stay does not prove that
trains can physically enter and leave the depot.

## Automatic track laying

Choose endpoints and intermediate stops. Automatic discovery uses only built or
blueprint stations in the selected save, following railway paths rather than a
straight-line corridor. Check the order, particularly on parallel lines.

Local game map data is discovered from Steam. Custom GeoJSON can be placed in the
save folder, its `routes` subfolder or the toolkit's `routes` folder. The portable
release includes Node.js; source installations require Node.js 22+.

Choose **Single track** to build along the centerline in either direction. With **Double track**, face the destination from the start and choose which side runs forward. The default is the left side. White arrows show the blueprint direction. Changing the layout requires a new preview. Single track requires manual signals.

**Double-track signals and section speed limits** is off by default. In a 1.20.4 model 246 save with readable train and signal tables, choose path signals, add one-way signs, or include a balise at each direction’s final signal. The default target spacing is 500 m with 120 m clear at either end. Review gaps and positions in each leg before confirming. Green and white dots indicate forward and reverse path signals. Verify connections, junctions, depots and existing services in game.

Enter section speeds by leg number and metres from the trimmed start. A blank end covers the rest of the leg in both directions. Blue dashes show a preview. The manifest stores your speed plan. The game retains automatic limits for new track, and existing limits and signal scripts are unchanged.

In Advanced, search verified mod tracks by name, asset key, speed or ID. Reload the list when the save changes. Check the 5 m double-track spacing and vehicle compatibility in the game.
Set ground, bridge and tunnel track types separately. Avoidance can raise or lower
new blueprint sections around water, roads and player facilities. Station-center
protection circles approximate the area, not its building outline. Layers are not
terrain elevations. Check gradients and clearances in game.

Water and road avoidance inserts controls near crossings and structure approaches
on long edges. Review the estimated elevated and tunnel distances in the preview.
Each distance counts the route once, with level changes at control midpoints.
Choose automatic structures and turn off water and road avoidance to use only
mapped bridges and tunnels. The all-ground option ignores mapped structures.

The map highlights crossings, reversals and occupied levels. Review any
endpoint adjustment and overlap separately. Copy one section to edit its
coordinates and preview it as a custom route. Recheck structures and stops
because only the centerline coordinates are copied.

Preview every section. Partial generation requires explicit confirmation and leaves
failed sections empty. Removing a stop is different: it changes adjacency and needs
a new preview. The output is a new test save. Check endpoint gaps, signals and switches in game. Original saves are not overwritten.

## Station connections and mountain routes

Via stops determine order. Review the direction, platform index, endpoint ID, gap and angle for each track in the preview. Save indices can differ from custom names. Enable platform connections and preview again. Select tracks individually when several are eligible. Green links are proposed connections.

Only traceable two-node platforms with ground-level open ends are eligible. Connectors must be 12–1000 m long, within 28° and spaced 4.5–5.5 m apart for double track. Endpoints cannot be reused. Through tracks must match on both sides of each stop. Disable connections to leave gaps. Check the new copy in the game before building.

Review the location before joining an isolated tunnel and bridge with coincident endpoints, layers −1 and +1 and a tangent difference of at most 15°. Red rings mark breaks and direct jumps. Grades use twice the assumed level height divided by horizontal distance. Check terrain and lengthen steep transitions in the game.

## Station departures and route extensions

Choose a timetable JSON on Overview, then filter Station departures by station, schedule and next stop. The default service day starts at 04:00 in each schedule's time zone. Choose UTC for multiple zones. Headways belong to the hour of the later departure. The first departure each day has no headway. Counts reflect scheduled service.

Extend line supports standalone mirrored routes with one continuous cycle-based repeat order and reproducible station indices. Select a return platform at the former terminus and add 1–40 stops. Choose separate platforms for each direction except at the new terminus. Check turnouts, short platforms, stop selectors, fleet and weekly trips before creating a copy.

Travel estimates use distances, bends and original line speed with assumed acceleration of 0.2 m/s² and braking at 0.5 m/s². Game recalculation may push a service over 84 hours, reducing two weekly cycles to one. Load and resave the copy, then check the timetable panel for full cycle, weekly loops, margin and distributed slack.

## Deadlock check

Save while traffic is stalled. Select the 1.20.4 save, open **Deadlock check** under operations analysis, then click **Check selected save**. The scan is read-only and requires no timetable export.

1. Start with a possible loop. Solid arrows show train bodies and direction, dashes show routes ahead, and rings mark possible obstructions. Click a train or **Follow** to trace the queue. Search by train, nearest station or internal signal number.
2. Check whether the route ends under another train’s tail or a stopped train blocks a crossing. In the four-train example, **Try moving signal 756** illustrates how shortening the blue train’s route can break a loop. The button changes only the example.
3. Test changes in a copy, run the game for a few minutes, save again and scan the new file. A train ahead can indicate ordinary queuing. An unconfirmed wait means the scan could not identify a blocking train.

The diagram rotates and expands local track spacing. Nearby stations are geographic hints only. Check estimated overlaps in the game, especially those below one metre. Daily totals cover all signal stops for that train. The last day may be incomplete.

## Station ownership and fleet naming

Select a 1.20.4 or 1.20.5 save (model 246) in **Overview & health**. Open either tool under **Line management** and choose **Read selected save**.

- **Station ownership** uses an existing tag tree. Select a root such as a country. Suggestions use assigned services and their scheduled stop ranges. Automatic fill applies only to filtered stations with no owner where all recognized services agree on one leaf. Assign shared stations, idle stations and depots manually. Changes replace tags in the selected tree and preserve other trees and built-in tags.
- **Fleet naming** lets you filter by system, line or model resource ID. Select trains and enter `EX {n}` as the short code template with a starting number of 1 and three digits for EX 001, EX 002 and so on. Empty templates keep the original field. Use `{name}` and `{code}` for original values. Resolve new duplicate names or codes by full train ID before saving.

Selections persist across pages. Review all changes and save a verified copy. To combine edits, select that new copy as the source for the next operation. Check the result in game.

## Service checks

Open **Operating analysis → Service checks**. These read-only tools use 1.20.4 or 1.20.5 saves without a timetable export.

1. **Depot paths** checks passenger legs and access between each bay and terminal for recognized mirrored services. Look up route numbers for opposing movements and crossings within 2 km of the bays. Inspect signals inside conflict areas first. Candidate paths cannot predict real-time reservations. Save during a jam to follow trains in **Deadlock check**.
2. **Terminal waits** flags gaps of at least 60 minutes by default between estimated passenger arrival and a scheduled depot departure. Proposed arrival deadlines include the depot travel allowance and roll over weekdays. Only matched single runs are screened. Check actual travel times, assignment offsets and delays before using the preview.
3. **Compare two saves** uses the planned copy as the source and the in-game resave as the second file. Review changed lines marked Δ and turnarounds marked ↩. Each stop includes the incoming leg, including the closing leg at the origin. Dwell margin subtracts a verified manual minimum when available. Skipped lines have unmatched IDs, different stop sequences or incomplete cycles.

## Maps and reference data

Read the save directly or load a game timetable export. Send 2–40 ordered map
pins to Auto Track as waypoints and review the route before writing a blueprint.

Use **Filter by line tags** to narrow both the map and exports. The picker
lists tags assigned to lines and their parent categories. It includes child
tags by default. For a city and a service type, choose **Match all tags**.
Use **Match any tag** to combine several cities. Clear the filter to restore
the previous selections outside the current scope. **Clear all lines**
clears every check, including those outside the filter. Untagged lines and
lines with unreadable tag data are separate. If tag data is unavailable,
select lines manually. Stations without stored names keep their markers.
Enable **Show unnamed station IDs** to see their IDs.

Select lines, then draw a geographic, octolinear, metro,
grid or strip map. Search/sort does not cancel hidden selections. Branch grouping
merges shared sections of the same line, not unrelated lines with the same origin.
Override groups if needed. Interchanges require matching station IDs.

Quick selection changes trigger a single redraw. Maps with over 180 lines or
a draw time above 650 ms default to batch selection. Click **Update map**
once or enable **Redraw after selection changes**. Station search and export
refresh the map first. After a failed or cancelled read, use the page's read
button to retry. Switching tabs keeps results for the same save.

Metro maps default to **Draw express services alongside local lines**.
When both services stop at the same two stations and one serves additional
stops along a nearly straight path between them, the local stops set the
spacing. The express line passes beside the skipped stations. This is
inferred from stops and coordinates. Turn it off if services take separate
routes. Exported JSON preserves the original stops.

Geographic, octolinear and metro maps stack recognized Chinese and English
names by default. Choose the original or a preferred language under Station
labels. Crowded maps may expand beyond the minimum canvas size. The count
above the map shows how many requested names fit. Hover over any station for
its full name, or search by name or ID. Press Enter again to cycle through
matches. Drag the background to pan. The highlight and zoom stay out of SVG
exports. Timetable waypoints do not create extra stations.

Export SVG for printing, or route-map JSON to preserve selected source data and
drawing settings. Set the export folder on the map page. This JSON cannot replace
a game timetable export or a track-laying GeoJSON route.

Start the local ORM cache from the cache panel or reference map. Restart an older
service once to load engine 3. The game and reference map share the same rail
tiles. Only requested tiles are stored. Eligible older tiles appear immediately
while the service checks for updates. The coverage map is local and works with
the service stopped. Select a layer and zoom to see coverage. Freshness and hit
rate measure different things. Offline mode pauses online base maps and shows only
available rail tiles. Station search and imports still need a connection.
The cache panel can adjust or restore the two opacity endpoints of the unique
local standard game layer after the game exits. It backs up usermap.json first.
Retain attribution and follow the online providers' usage policies.

## Files and cleanup

Follow-latest checks stable files from the same project. It defers switching while
tasks or edits are active. Newest does not mean the save and export match.

Preview cleanup and protect copies worth retaining. Only unchanged toolkit outputs
with matching creation records are eligible automatically. Modified or unrecorded
copies are skipped. Icon, tag, demand and custom timetable copies as well as JSON exports require manual selection and are never deleted
by startup cleanup. Eligible files move to Recycle Bin on Windows. Protected copies
use a same-name `.keep` file; retain it when moving the save.

## Updates and diagnostics

Use **Check for updates**, then confirm installation. SHA-256 and per-file checks
run before replacement. Failed updates attempt rollback; if recovery is incomplete,
stop using the app, retain logs/backups and extract a complete release again.

Run `Diagnostics.exe` if startup fails. Read the report and
`%LOCALAPPDATA%/NIMBY_Timetable_Toolkit/logs/startup.log`. Redact private paths before
sharing. A passing runtime self-test does not certify in-game operation.

Stable updates exclude prereleases. 3D features are being developed separately.
