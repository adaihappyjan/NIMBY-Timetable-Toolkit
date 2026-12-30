# NIMBY Timetable Toolkit

[简体中文](README.zh-CN.md) · [Download for Windows](https://github.com/adaihappyjan/NIMBY-Timetable-Toolkit/releases/latest) · [Changelog](CHANGELOG.md) · [User guide](docs/USER_GUIDE.md)

A local toolkit by **adaihappyjan** for planning services, editing timetables and building railway blueprints in **NIMBY Rails**.

## Quick start

1. Download the **portable ZIP** for Windows 10/11 x64 from [Releases](https://github.com/adaihappyjan/NIMBY-Timetable-Toolkit/releases/latest).
2. Extract the entire archive and run **NIMBYToolkit.exe**. The package includes Python and Node.js.
3. Select a save in **Overview & health** and wait for the automatic checks. No JSON export is needed.

[v2.8.0](docs/RELEASE_2.8.0.txt) supports 1.20.5 saves and adds editing for 20 passenger categories, four routing profiles, commuter shares and return intervals. Icon packs can now include passenger categories.

[v2.7.1](docs/RELEASE_2.7.1.txt) fixes Auto Track routing near isolated spurs. Compare the two snap points in the preview and confirm a change to a nearby through track.

[v2.7.0](docs/RELEASE_2.7.0.txt) adds station ownership, batch train names and short codes, depot path checks, terminal wait screening and timetable comparisons for 1.20.4 saves. Auto Track also offers optional double-track signals and a preview of section speed limits.

[v2.6.0](docs/RELEASE_2.6.0.txt) Station connections, bridge/tunnel checks, route extensions, full cycle timing, weekly departures and deadlock diagrams.

[v2.5.3](docs/RELEASE_2.5.3.txt) detects isolated tracks, preserves results across tabs, and supports batch selection and parallel express services on metro maps.

[v2.4.2](docs/RELEASE_2.4.2.txt) supports tagged stations. To report a problem, use **Copy feedback log** in the error panel or **Line workspace → Tasks and verification**. You can also download a TXT file. The last 100 entries stay on this device until you choose to share them.

In [v2.4.1](docs/RELEASE_2.4.1.txt), press **Ctrl+K** to search 33 commands. In a narrow window, hover over a sidebar icon to see its name or use the toggle at the top to expand the menu.

The [v2.4.0 notes](docs/RELEASE_2.4.0.txt) cover mod tracks and large saves. In Auto Track, expand Advanced to find verified tracks by name, asset key, speed or ID.

The [v2.3.0 notes](docs/RELEASE_2.3.0.txt) cover single-copy tag and icon edits, time-band transfer, routing from map points and source checks.

See the [v2.2.0 notes](docs/RELEASE_2.2.0.txt) for ORM cache engine 3, offline coverage and game overlay settings.

**Edits create a new save.** Keep a backup and check dispatch, depot access and track connections in game. The source build supports 1.20.5, [1.20.4](docs/COMPATIBILITY_1.20.4.md) and [1.19.10](docs/COMPATIBILITY_1.19.10.md) saves. Other formats are read-only.

The interface follows your system language, with English as the fallback. The header lets you select English or 简体中文 and check for updates. If startup fails, run `Diagnostics.exe` or see [START HERE.txt](START%20HERE.txt).

## Features

| Area | What you can do |
| --- | --- |
| Timetables | Edit and stack orders, set operating days and headways, adjust dwell times and preview batch changes. |
| [Line icons and tags](docs/COMPATIBILITY_1.20.4.md) | Create and edit local icon packs, assign local or Workshop icons in bulk on 1.20.4 and 1.20.5, create game tag trees and transfer custom tags between saves. |
| [Passenger demand](docs/USER_GUIDE.md#passenger-demand) | Edit passenger categories and shared routing profiles in saves. Adjust demand and commuter curves in saves or TSV files. Compare boarding counts in accounting exports. |
| Operations | Check fleet assignments, depot joins and weekly connections. Compare exports and estimate train requirements. |
| Track planning | Route through existing or planned stations, preview conflicts and generate track blueprints. Connect stations and place signals in game. |
| Maps | Draw route diagrams, export SVG or JSON, compare tracks with real railways and cache map tiles. |
| Mods | Build vehicle and NimbyScript mods or use the [MCP server](docs/MCP_SERVER.md). |
| Files | Follow new saves, protect selected copies and preview cleanup. |

For tools that require a **Timetable Export**, pause the game, save and export the timetable without resuming play. Verify the matching pair in the toolkit.

## Run from source

Use Python 3.10+ and Node.js 22+ for automatic routing.

```powershell
python -m pip install -r requirements.txt
python toolkit_webapp.py
```

[Documentation](docs/INDEX.md) · [Automatic updates](docs/AUTO_UPDATE.md) · [Localization](docs/LOCALIZATION.md) · [About the author](README.zh-CN.md#关于作者)

## Credits and license

Copyright © 2026 **adaihappyjan**. The [MIT License](LICENSE) requires retaining the copyright and license notices.

The [author portrait](web/assets/author-adaihappyjan.png) is from [“水着ルビー”](https://www.pixiv.net/artworks/110183004) by [PoLa](https://www.pixiv.net/users/26489227) and is excluded from the MIT License. See [NOTICE](NOTICE) for map data and third-party credits.

This unofficial community project is not affiliated with or endorsed by NIMBY Rails or Weird and Wry. Software is provided as-is, without warranty.
