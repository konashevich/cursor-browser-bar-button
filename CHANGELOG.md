# Change Log

All notable changes to the **Browser Bar Button** extension are documented in this file.

## [0.4.4] - 2026-11-13

### Added

- Clicking a `.html` or `.htm` file in Explorer opens it in Cursor's embedded browser (default custom editor). The source stays available through **Open With…** and the text editor. A repeated click reuses the browser tab for that file; if the browser cannot open, the file falls back to the text editor.

### Changed

- Marketplace publisher is the existing `oleksiiko` account. The identifier is `oleksiiko.cursor-browser-bar-button`.
- Marketplace listing metadata: the extension is a UI extension, Q&A goes to the Marketplace page, and restricted mode plus virtual workspaces are declared explicitly.
- README leads with Explorer click and documents title-bar buttons, bookmarks, and Cursor-only browser commands. Stock VS Code does not provide those commands.

## [0.4.3] - 2026-10-22

### Changed

- Published the listing under Marketplace publisher `oleksiiko`.

## [0.4.2] - 2026-10-22

### Changed

- Marketplace listing metadata: the extension is a UI extension, Q&A goes to the Marketplace page, and restricted mode plus virtual workspaces are declared explicitly.
- The README states that the buttons call Cursor's embedded browser. Stock VS Code does not provide those commands.
- The extension no longer activates on every HTML file. It starts when you use a browser command or open the bookmarks view.

## [0.4.1] - 2026-09-01

### Fixed

- **New Browser Tab** / Activity Bar empty open no longer calls removed `workbench.action.focusOrOpenBrowserEditor`. Uses `workbench.action.newBrowserTab` on current Cursor, with fallbacks for older builds.

## [0.4.0] - 2026-08-08

### Changed

- Split the title bar into **two** buttons instead of one smart action:
  - **New Browser Tab** (`$(browser)`, always visible) — focuses or opens an empty embedded browser; ignores the active editor.
  - **Open HTML in Browser** (`$(globe)`, only for `.html` / `.htm`) — opens the current HTML file in the embedded browser.

## [0.3.1] - 2026-08-08

### Fixed

- Title-bar globe no longer opens a blank browser on the first click when an HTML file is active. Auto-open from the Activity Bar no longer runs during `activate()` (it raced with the globe command); empty browser opens only when the Browser side pane is revealed. HTML target resolution also checks the active editor tab, not only `activeTextEditor`.

## [0.3.0] - 2026-08-03

### Added

- Always-visible **Open Browser** globe on the editor title bar (`editor.openEmbeddedBrowser`).
- Smart open: active `.html` / `.htm` file opens in the embedded browser; otherwise focuses or opens an empty browser tab.

### Changed

- Display name shortened to **Browser Bar Button**.
- HTML-only title-bar entry removed to avoid a duplicate globe; HTML context menus kept.

## [0.2.1] - 2026-06-09

### Fixed

- Open the embedded browser in Cursor using `workbench.action.focusOrOpenBrowserEditor` instead of the VS Code-only `workbench.action.browser.open` command.

## [0.2.0] - 2026-06-09

### Added

- **Browser** Activity Bar side pane with persistent bookmarks (add, open, delete).
- Opens the embedded browser when the side pane is shown.
- **Open Local File from Clipboard** toolbar action for absolute paths and `file://` URLs.
- Explorer context menu entry to open local HTML files in the embedded browser.

## [0.1.4] - 2026-06-09

### Fixed

- Use the `$(globe)` codicon so the title-bar button matches other editor action icon colors.

## [0.1.3] - 2026-06-09

### Fixed

- Open the active HTML file using `uri.toString()` for `workbench.action.openBrowserEditor`, matching Cursor's built-in Explorer **Open in Browser** action (`filesExplorer.openFileInBrowser`).

## [0.1.2] - 2026-06-09

### Fixed

- Use command id `editor.openHtmlInBrowser` so Cursor shows the button in the editor tab title bar (Cursor hides extension title actions unless the command id starts with a built-in prefix such as `editor.`).

## [0.1.1] - 2026-06-09

### Fixed

- Show the title-bar button using `resourceExtname` instead of `resourceLangId` (matches how Cursor evaluates editor title context).
- Add the command to the editor `...` menu as a fallback.
- Use a dedicated SVG globe icon on the command.

## [0.1.0] - 2026-06-09

### Added

- Globe button in the editor title bar when an HTML file is open.
- Opens the active HTML file in Cursor's embedded browser.
- Command: **Open in Browser** (`cursorBrowserBarButton.openHtmlInBrowser`).
