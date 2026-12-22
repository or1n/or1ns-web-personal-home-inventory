# Home Inventory (or1ns-web-personal-home-inventory)

**Where everything is in the apartment: rooms, furniture and boxes as a tree, with photos, tags, search and a QR label per box**

<!-- shared:begin -->
> **How this is made.** I'm a software developer (or1n). I build and learn in the open and use AI coding assistants, mainly Claude (Anthropic), to draft, review and explain code. I design, test and decide every change myself. This is stated openly.
<!-- shared:end -->

<!-- showcase:begin -->

**MSClassic:** [Hub (Wiki)](https://github.com/or1n/or1ns-web-msclassic-hub) · [Sin Builder](https://github.com/or1n/or1ns-web-msclassic-sin-builder) · [Scroll Lab](https://github.com/or1n/or1ns-web-msclassic-scroll-lab) · [Market](https://github.com/or1n/or1ns-web-msclassic-market) · [NX Portfolio](https://github.com/or1n/or1ns-web-msclassic-nx-portfolio) · [Chrome extension](https://github.com/or1n/or1ns-web-msclassic-market-chromium-extension) · [Tray](https://github.com/or1n/or1ns-web-msclassic-tray)  
**Personal:** [Planner](https://github.com/or1n/or1ns-web-personal-planner) · [Resume Builder](https://github.com/or1n/or1ns-web-personal-resume) · [Invoices](https://github.com/or1n/or1ns-web-personal-invoices) · [Expense Splitter](https://github.com/or1n/or1ns-web-personal-splitter) · [App Inventory](https://github.com/or1n/or1ns-web-personal-app-inventory) · Home Inventory · [Tray](https://github.com/or1n/or1ns-web-personal-tray)  
**Monoframe:** [Monoframe site](https://github.com/or1n/or1ns-web-monoframe)  
**Shared base:** [Shared UI/UX library](https://github.com/or1n/or1ns-web-shared)

**Theme.** A flat, non-pixel theme with its own loading screen (percent, time left). The pixel-art style is only for the MapleStory Classic web apps, MWatch and the Chrome extension.

### How Home Inventory works

![How Home Inventory works](docs/diagrams/how-it-works.svg)

![Home Inventory with the example home](docs/screenshots/00-app.png)

All screenshots use the built-in example profile "jane-doe": a made-up flat with invented things. It opens by default on a fresh clone; "+ Profile" makes your own.

**Stack.** Front end: plain ES modules drawn with lit-html (Trusted Types and a strict CSP, no inline styles), flat non-pixel theme. Back end: the Personal suite server (Node 26, `node:http`) on port 8780, saving to a versioned local JSON file.

**Coding methods.** A place tree with counts that include nested places, search that matches every word, QR labels drawn in the browser and a versioned JSON file per profile; opens through the suite loader.

<!-- showcase:end -->

Know where everything is without searching. Open http://localhost:8780/home-inventory/ (the Personal suite; `Start Home Inventory.cmd` starts it).

## Screenshots

Dark theme, menu on the left, 1440 x 900. Demo profile jane-doe only; example email addresses are covered with black boxes.

Home Inventory: rooms and things of the demo profile jane-doe.

<img src="docs/screenshots/home-inventory.png" width="900" alt="Home Inventory">

Wide screens: the same page at 1440 and 3840 wide.

<img src="docs/screenshots/home-inventory-1440.png" width="900" alt="Home Inventory at 1440 wide">

<img src="docs/screenshots/home-inventory-3840.png" width="900" alt="Home Inventory at 3840 wide">

## Features

### Rooms, furniture and boxes as a tree
A room holds furniture, furniture holds boxes (shelf, drawer, box), and boxes can hold boxes. Each place has a name, a photo, tags, a position ("top shelf, left") and a note. Counts show how many things are inside, nested places included.

### Where is my X
Type a word: things and places that match every word come back with their full path (Study › Bookshelf › Cable box). "What is in this box" is the place page. Moving things is one action: tick several things and press Move, or let the chest sorter move one.

<img src="docs/screenshots/f1-where-is-my.png" width="900" alt="Where is my charger">

### Add a thing, with a suggestion
Typing a name asks the chest sorter where it would fit, and one button puts it there.

<img src="docs/screenshots/f4-add-thing.png" width="900" alt="Add a thing">

### Chest sorter
Tell a box what it is for (cables, tools, documents). The sorter then suggests where a new thing goes and lists things that sit in a box that does not fit while another box clearly does. It is a plain rules list (word match plus groups such as cables, tools, kitchen), not a model.

<img src="docs/screenshots/f2-chest-sorter.png" width="900" alt="Chest sorter">

### Labels with QR codes
A label per box with a QR code that opens the page on that box, ready to print (the print view shows only the labels). The QR maker is `shared/js/qr.mjs`, a small zero-dependency encoder (byte mode, level M, versions 1 to 10), checked in tests by reading the codes back.

<img src="docs/screenshots/f3-qr-labels.png" width="900" alt="QR labels">

### 3D room view
Each room drawn as blocks: furniture stands on the floor, boxes sit on top of what holds them and nested boxes stack. Turn it with the buttons, the arrow keys or by dragging; click a block to open its place page. Plain CSS 3D transforms, no libraries and no canvas; the blocks are real buttons, so the keyboard and screen readers work. The layout rules are in `js/layout3d.mjs` and tested.

<img src="docs/screenshots/f5-3d-view.png" width="900" alt="3D room view of the study">

### Photos
PNG, JPEG or WebP, up to 2 MB. The type is read from the file's first bytes, not from what the browser says; larger pictures are made smaller in the browser first. Pictures nobody uses any more are removed.

### Profiles and your own data
A fresh clone needs no real data: with no home saved yet the page opens the example profile **jane-doe** (a made-up flat with invented things, shipped in the code). "+ Profile" makes your own; `?profile=<name>` opens a profile directly (`?profile=main` is the first profile you save into). Your own homes and photos are saved in the Personal user data folder on your computer (outside this repository, `data/` is git-ignored) and are never part of the repo; a test (`tests/profile-guard.test.mjs`) fails if a tracked file looks like saved profile data.

## How it works and how it is coded
- **Rules without a server or a screen.** `lib/model.mjs` holds the tree rules (no loops, furniture never inside a box), search, move and the sorter, tested alone (`tests/model.test.mjs`).
- **Route table.** `lib/routes.mjs` lists every route with its method, path, size limit and body shape; the same list feeds the API docs. Every input is checked on the server, lists are paged and capped, and only declared fields leave.
- **Storage.** `lib/store.mjs`: one versioned JSON file per profile (schema, migrations, atomic write, one backup copy a day) and a photos folder, inside the Personal user data folder. Writes run one at a time.
- **No build step, no packages:** lit-html through `shared/js/view.mjs`, the shared loader (ring, percent, time left, what it is reading) and data states, `css/home-inventory.css` for what shared does not have.

## Run
Needs Node 26 and the web-apps monorepo (the shared UI library). Part of the Personal suite (port 8780): the Personal tray or `personal/tray/Start Personal.cmd`, then open http://localhost:8780/home-inventory/. `node server.mjs` on its own only prints where to go.

## Tests
`npm test` (`tests/`), or `node scripts/test-all.mjs` from `web-apps` for everything.

## Security
Writes need the `x-home-inventory-app` header and a local Origin; static files come from an allow-list that excludes `lib/`, `tests/`, `docs/`, `server.mjs` and `package*.json`. Picture uploads are checked by content and size, and the picture names are random.

## License
Attribution License (custom), see `LICENSE`.

Layout: page width and breakpoints come from the shared library; the app sets no width of its own.

Language: the page text is in `js/i18n-strings.mjs` (English and Dutch, one key per string) and drawn with `t("key")` on the shared i18n module; the language is the suite's (`suite_lang` cookie, set before first paint by `/shared/js/boot-prefs.js`). `tests/i18n.test.mjs` checks that every key exists in both languages with the same placeholders, that none is unused, and that no new hard-coded English appears in the templates (`tests/i18n-allowlist.json`, may only shrink). Your own data is never translated.
