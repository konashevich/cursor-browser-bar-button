# Change Log

All notable changes to the **Cursor Browser Bar Button** extension (`oleksiiko.cursor-browser-bar-button`) are documented in this file.

## [0.4.21] - 2026-12-02

### Fixed

- An HTML page without a background of its own (plain invoices, print sheets) no longer renders as black text on the panel's dark canvas. The panel now gives such a page the same default white canvas a browser shows, and darkens light text inherited from the editor theme so it stays readable on white. Pages that set their own background — dark reports, coloured styles — are unchanged.

## [0.4.20] - 2026-11-26

### Fixed

- **Print** now uses a standard editor-title image icon (`media/printer-dark.svg` white-grey outline, `media/printer-light.svg` dark outline; 16 px, 1.2 stroke, `fill="none"`) instead of the custom `bar-printer` icon font, which still appeared as a solid block in the dark theme. The font (`media/printer.ttf`) and its generator script were removed.

## [0.4.19] - 2026-11-26

### Fixed

- **Select element** now enters pick mode on the first click, including right after a fresh HTML panel opens. The toolbar used to follow the panel’s keyboard-focus flag and sent a single message that the page could miss, so the button and the page could disagree until a second click. The toolbar now acts on the HTML panel in the active tab. The page says `ready` when its script runs, the extension re-sends the current state until the page confirms it, and the Select element / Cancel select slot follows the confirmed state. A plain click on a link still follows it when pick mode is off, and a pick-mode click copies the reference without opening the link.
- **Print** shows a white outline printer (transparent inside, 1 px stroke) like the other toolbar icons, instead of a filled silhouette. `scripts/build-printer-font.py` regenerates `media/printer.ttf`.

## [0.4.18] - 2026-11-26

### Fixed

- **Print** and **PDF** on Markdown files no longer fail with `Could not render the Markdown preview. Cannot read properties of undefined (reading 'toString')`. `markdown.api.render` expects a `TextDocument` or Markdown string rather than a `vscode.Uri`; the extension now passes the open `TextDocument` and falls back to the Markdown text string if needed.
- **Print** and **PDF** now accept the resource `Uri` passed by Cursor’s editor title toolbar, support standard `markdown.preview` tabs (`Preview <file>.md`) and disambiguated tab labels, and fall back to matching open Markdown documents if clipboard path lookup fails while a Preview tab is active.

## [0.4.17] - 2026-11-26

### Fixed

- **Print** uses a theme-colored printer icon. Cursor’s icon font has no `printer` glyph, so the old `$(printer)` button was blank on a dark toolbar. **PDF** (`$(file-pdf)`) and **Select element** (`$(inspect)`) already use glyphs that follow the theme color.
- **Select element** stays in one editor-toolbar slot. Turning pick mode on changes that same slot to **Cancel select**. It does not add a second button and it does not jump to the left. Escape still leaves the mode without copying.

## [0.4.16] - 2026-11-26

### Fixed

- **PDF** and **Print** work on Cursor’s Markdown tab while it is on **Preview** (the file-name tab with the Preview / Markdown switch). That editor is not a text editor, so the button used to warn that PDF only works on the HTML panel, a Markdown file, or a text file, and it wrote nothing. The file is taken from that tab. **PDF** still saves the rendered preview as `<name>.pdf` in the same folder and shows that path.

## [0.4.15] - 2026-11-26

### Fixed

- Each HTML file keeps its own tab. Opening a second `.html` file no longer replaces the first. Explorer, **Open HTML in Browser**, an HTML bookmark, and a link from one HTML page to another open that file’s tab, or reveal it when the file is already open. The page you were reading stays put.

## [0.4.14] - 2026-11-26

### Added

- **Print** and **PDF** on the editor tab toolbar, in the same row as **Select element**, when the HTML panel, a Markdown file, or a text file is active. **Select element** stays on the HTML panel.
- **Print** opens the system print dialog. It does not save a PDF.
- **PDF** writes `<name>.pdf` in the same folder as the open file and overwrites that PDF. The HTML panel exports the page, including its CSS. Markdown exports the rendered preview. A text file exports the text. A short message shows the saved path.

## [0.4.13] - 2026-11-25

### Changed

- Display name is **Cursor Browser Bar Button**. The extension id is unchanged.

### Fixed

- A Markdown link from the HTML panel opens on **Preview** before the tab is shown. Cursor stores that choice per file in `cursor/markdownEditorModePreferences` (`rich` or `raw`). A `.md` file with no entry is raw, and `workbench.editor.markdown` then swaps itself for the text editor. `markdownEditor.toggleMode` does not run in that state, so calling it during a second open left the source editor in place. The link now writes `rich` for that file first, then opens the same file-name tab in the same editor group (`preview: false`). It does not open a tab titled `Preview <file>.md`.

## [0.4.12] - 2026-11-25

### Fixed

- A Markdown link from the HTML panel opens on **Preview** in the same editor group. The view type is `workbench.editor.markdown` (file-name tab, Preview | Markdown switch). That view type stays on Preview only after the file’s mode is rich. `markdownEditor.toggleMode` selects Preview while the rich pane is opening; calling it after the source editor is already showing does not. The link does not open a second tab titled `Preview <file>.md`.

## [0.4.11] - 2026-11-25

### Fixed

- A Markdown link from the HTML panel opens a new tab in the **same** editor group (`viewColumn: Active`, `preview: false`). The panel stays open, and the editor does not split. The file still opens in Cursor’s editor with the Preview / Markdown switch (`vscode.openWith` → `workbench.editor.markdown`), on Preview when that editor is in source mode. A `.pdf` link uses the same column: a new tab in that group, and the HTML panel stays open.

## [0.4.10] - 2026-11-25

### Changed

- **Select element** is on the editor tab toolbar, in the same row as **Open Changes**, **Open HTML in Browser**, and **New Browser Tab**, while the HTML panel is active. It is no longer drawn on the page. Clicking it turns pick mode on. While pick mode is on, that toolbar item reads **Cancel select**. Escape still leaves the mode without copying.
- The copied reference starts with `page:` (the workspace-relative path of the HTML file, or an absolute path when the file is outside the workspace) and `title:` (the document title). Tag, id, classes, the CSS path, and outerHTML follow, with outerHTML still trimmed to about 2 KB.

## [0.4.9] - 2026-11-25

### Added

- **Select element** on the HTML panel. The extension draws the button over the page. Turn it on, hover to highlight an element, then click. The click does not follow a link. A short plain-text reference (tag, id, classes, a CSS path, and outerHTML trimmed to about 2 KB) is copied to the clipboard, and Cursor shows a message to paste it into chat. Click **Cancel select** or press Escape to leave the mode without copying. With the mode off, `.md`, `.txt`, `.html`, and `.pdf` links are unchanged.

## [0.4.8] - 2026-11-25

### Fixed

- A Markdown link from the HTML panel opens the file in Cursor’s editor with the Preview / Markdown switch (`vscode.openWith` → `workbench.editor.markdown`). The tab is named after the file. It does not open the separate pane titled `Preview <file>.md`.

## [0.4.7] - 2026-11-25

### Added

- A bookmark can point at a local `.html` or `.htm` file. Paste a path or use the folder button on **Add Bookmark** to choose the file. The path is stored relative to the workspace when the file is inside it, and as an absolute path otherwise. Clicking that bookmark opens the extension HTML panel (the same panel as Explorer and **Open HTML in Browser**). Website `http:` / `https:` bookmarks still open in Cursor’s embedded browser.

## [0.4.6] - 2026-11-25

### Fixed

- A `.pdf` link in the HTML panel opens in a new editor tab (`vscode.open` with `preview: false` and `viewColumn: Beside`). The click is intercepted, so the webview does not navigate to the PDF, and the HTML panel stays open.

## [0.4.5] - 2026-11-25

### Changed

- Clicking a `.html` or `.htm` file, and **Open HTML in Browser**, loads the page in the extension’s own webview panel. Local file links stay in the workspace: Markdown opens in preview, text opens in the editor, another HTML page stays in the same panel, and a PDF uses Cursor’s viewer. **New Browser Tab** still opens Cursor’s browser for a website.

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
