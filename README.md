# Home Inventory

**Where everything is: rooms, furniture and boxes as a tree, with photos, search and QR labels**

![Node 26](https://img.shields.io/badge/Node_26-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white) ![lit-html](https://img.shields.io/badge/lit--html-324FFF?style=flat-square&logo=lit&logoColor=white) ![no build step](https://img.shields.io/badge/no_build_step-555555?style=flat-square) [![Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue?style=flat-square)](LICENSE)

[What it does](#what-it-does) · [Features](#features) · [How it is built](#how-it-is-built) · [Run](#run) · [Security](#security) · [Credits](#credits-and-licence)

<img src="docs/screenshots/home-inventory.png" width="900" alt="Home Inventory">

## What it does

- "Where is my X" search across every room and box.
- QR labels per box, a 3D room view and photos.
- Suggests where a new thing belongs.
- A floor plan of your home from a DXF drawing, in 2D and turnable 3D.

Screenshots use an invented flat, profile `jane-doe`; dark theme.

<details>
<summary><b>More screenshots (2)</b></summary>
<br>

Wide screens: the same page at 1440 and 3840 wide.

<img src="docs/screenshots/home-inventory-1440.png" width="900" alt="Home Inventory">

<img src="docs/screenshots/home-inventory-3840.png" width="900" alt="Home Inventory">

</details>

## Features

| Feature | What you get |
| --- | --- |
| **Rooms, furniture and boxes as a tree** | A room holds furniture, furniture holds boxes (shelf, drawer, box), and boxes can hold boxes. Each place has a name, a photo, tags, a position ("top shelf, left") and a note. |
| **Where is my X** | Type a word: things and places that match every word come back with their full path (Study › Bookshelf › Cable box). "What is in this box" is the place page. |
| **Add a thing, with a suggestion** | Typing a name asks the chest sorter where it would fit, and one button puts it there. |
| **Chest sorter** | Tell a box what it is for (cables, tools, documents). The sorter then suggests where a new thing goes and lists things that sit in a box that does not fit while another box clearly does. |
| **Labels with QR codes** | A label per box with a QR code that opens the page on that box, ready to print (the print view shows only the labels). |
| **3D room view** | Each room drawn as blocks: furniture stands on the floor, boxes sit on top of what holds them and nested boxes stack. Turn it with the buttons, the arrow keys or by dragging; click a block to open its place page. |
| **Floor plan** | Import a DXF drawing (ASCII, up to 2 MB): walls, doors, windows and rooms with their areas. 2D or 3D (drag to turn and tilt, wheel to zoom, keys, top view). Each door is open, closed or removed; wall, door and window heights are yours to set. Furniture boxes can be added, and things kept in a room or a box. Only room names, areas and shapes are taken from the drawing, and it stays in your data folder. |
| **Photos** | PNG, JPEG or WebP, up to 2 MB. The type is read from the file's first bytes, not from what the browser says; larger pictures are made smaller in the browser first. Pictures nobody uses any more are removed. |
| **Profiles and your own data** | A fresh clone needs no real data: with no home saved yet the page opens the example profile **jane-doe** (a made-up flat with invented things, shipped in the code). |

<details>
<summary><b>Feature screenshots (5)</b></summary>
<br>

**Where is my X**

<img src="docs/screenshots/f1-where-is-my.png" width="900" alt="Where is my X">

**Add a thing, with a suggestion**

<img src="docs/screenshots/f4-add-thing.png" width="900" alt="Add a thing, with a suggestion">

**Chest sorter**

<img src="docs/screenshots/f2-chest-sorter.png" width="900" alt="Chest sorter">

**Labels with QR codes**

<img src="docs/screenshots/f3-qr-labels.png" width="900" alt="Labels with QR codes">

**3D room view**

<img src="docs/screenshots/f5-3d-view.png" width="900" alt="3D room view">

</details>

## How it is built

<img src="docs/diagrams/how-it-works.svg" width="900" alt="How Home Inventory works">

| Layer | How |
| --- | --- |
| **Front end** | Plain ES modules drawn with lit-html; Trusted Types and a strict Content-Security-Policy; styling from the shared library only; flat theme, English and Dutch |
| **Back end** | Personal suite server on port 8780, plain `node:http`, no packages |
| **Data** | One versioned JSON file per profile with migrations and a daily backup; photos in a folder beside it |
| **Speed** | Fingerprinted files cached for a year, ETag revalidation (304), gzip and brotli |
| **Safety** | Shared server guard: security headers, cross-site write check, rate limit with timed blocks; uploads checked by content and size and given random names |
| **Quality** | `node:test` files next to the code; type check, lint, raw-HTML and secret scan before every release |

<details>
<summary><b>Coding notes</b></summary>
<br>

- **Rules without a server or a screen.** `lib/model.mjs` holds the tree rules (no loops, furniture never inside a box), search, move and the sorter, tested alone (`tests/model.test.mjs`).
- **Floor plan.** The DXF reader, the plan builder and the viewer are in `shared/js` (`dxf.mjs`, `floorplan-*.mjs`, no packages); `lib/plan.mjs` checks every change (`tests/plan.test.mjs`).
- **Route table.** `lib/routes.mjs` lists every route with its method, path, size limit and body shape; the same list feeds the API docs. Every input is checked on the server, lists are paged and capped, and only declared fields leave.
- **Storage.** `lib/store.mjs`: one versioned JSON file per profile (schema, migrations, atomic write, one backup copy a day) and a photos folder, inside the Personal user data folder. Writes run one at a time.
- **No build step, no packages:** lit-html through `shared/js/view.mjs`, the shared loader (ring, percent, time left, what it is reading) and data states, `css/home-inventory.css` for what shared does not have.

</details>

## Run

Needs Windows 11 or any OS with **Node 26**, inside the [web apps checkout](https://github.com/or1n/or1ns-web-apps) (it provides `shared/`).

Double-click `Start Home Inventory.cmd`, or start the Personal suite, then open `http://localhost:8780/home-inventory/`:

```powershell
node personal/tray/server.mjs
```

## Security

Listens on this PC only; writes need the app's own header and a local Origin. Your data is saved outside the repository.

Report a problem privately through this repository's GitHub security advisories.

## Related

**Personal suite:** [Planner](https://github.com/or1n/or1ns-web-personal-planner) · [Resume Builder](https://github.com/or1n/or1ns-web-personal-resume) · [Invoices](https://github.com/or1n/or1ns-web-personal-invoices) · [Expense Splitter](https://github.com/or1n/or1ns-web-personal-splitter) · [App Inventory](https://github.com/or1n/or1ns-web-personal-app-inventory) · [Tray](https://github.com/or1n/or1ns-web-personal-tray)

[All repositories](https://github.com/or1n/or1ns-web-apps) · [Shared UI library](https://github.com/or1n/or1ns-web-shared)

## Credits and licence

Code and design by or1n, under the [Apache License 2.0](LICENSE) ([NOTICE](NOTICE)). Third-party material is listed in [CREDITS.md](CREDITS.md) and keeps its own terms.

<!-- shared:begin -->
> [!NOTE]
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself.
<!-- shared:end -->
