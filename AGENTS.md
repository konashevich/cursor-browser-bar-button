# AGENTS.md — Cursor Browser Bar Button

Cursor/VS Code extension: editor title-bar buttons — always-visible **New Browser Tab** (`$(browser)`) for Cursor’s embedded browser, HTML-only **Open HTML in Browser** (`$(globe)`) when a `.html` / `.htm` file is active, **Select element** (`$(inspect)`) when the HTML panel is the active editor, and **Print** (outline SVG) plus **PDF** (`$(file-pdf)`) when the HTML panel, a `.md` file, or a `.txt` file is active. A default custom editor loads that HTML file in the extension’s own webview panel (Explorer click and the globe button). A **Browser** Activity Bar side pane keeps bookmarks. A website bookmark still opens the embedded browser. A bookmark that points at a local `.html` / `.htm` file opens the extension panel.

## Repository layout

| Path | Purpose |
|------|---------|
| `src/extension.ts` | Activation, command registration |
| `src/elementReference.ts` | Builds the Select element reference text (page path, title, tag, id, classes, DOM path, outerHTML) |
| `src/previewClient.ts` | Script injected into the HTML panel (link clicks, pick mode) |
| `src/printDocument.ts` | Print/PDF paths, Chromium arguments, preview HTML |
| `src/printActions.ts` | Editor toolbar Print and PDF commands |
| `src/browser.ts` | Embedded browser open helpers (websites, empty tab) |
| `src/htmlPanel.ts` | Extension webview panel for `.html` / `.htm`, link hand-off |
| `src/pickController.ts` | Pick-mode state shared by toolbar and page (ready handshake, confirmed state, resend) |
| `src/linkResolver.ts` | Pure relative-link and workspace-boundary checks |
| `src/bookmarks.ts` | Bookmark tree view provider |
| `src/bookmarkPath.ts` | Store and resolve a local HTML bookmark path |
| `skill/SKILL.md` | Agent skill for HTML reports (same text as the firm product skill) |
| `media/browser.svg` | Activity Bar icon |
| `media/printer-dark.svg`, `media/printer-light.svg` | Print toolbar icon (stroke-only outline, `fill="none"`, 16 px, 1.2 stroke); light and dark variants in `contributes.commands` |
| `package.json` | Extension manifest, menus, commands |
| `CHANGELOG.md` | User-facing version history |
| `VSIX/` | Packaged `.vsix` artifacts (keep **last 5** only; **tracked in git**) |
| `scripts/prune-vsix.mjs` | Deletes older VSIX files beyond the retention limit |

## Cursor-specific rules (do not regress)

1. **Title bar visibility** — Command ids must start with a built-in prefix (`editor.`, `workbench.`, `git.`, etc.). Extension ids like `cursorBrowserBarButton.*` are hidden by default in Cursor.
2. **Title-bar buttons (keep the browser actions separate)** —
   - **New Browser Tab** — `editor.openEmbeddedBrowser`, icon `$(browser)`, in `editor/title` **without** a `when` clause. Always focuses/opens an empty embedded browser; never reads the active editor or opens HTML.
   - **Open HTML in Browser** — `editor.openHtmlInBrowser`, icon `$(globe)`, in `editor/title` **with** `when`: `resourceExtname == .html || resourceExtname == .htm` (not `resourceLangId`). Opens the current HTML file in the extension webview panel (`vscode.openWith` → `cursorBrowserBarButton.htmlPreview`). Same command stays on context menus (`editor/title/context`, `explorer/context`).
   - Do **not** merge these into one “smart” title action.
   - **Print** — `editor.printActiveDocument`, icon `{light,dark}` outline SVGs (`media/printer-light.svg`, `media/printer-dark.svg`; not a font glyph), in `editor/title` when the HTML panel, a `.md` file, or a `.txt` file is active (`!isInDiffEditor` and the panel id or `resourceExtname`). Opens a headed Chromium window with `--disable-print-preview` and `window.print()` so the operating-system print dialog appears. Does not write a PDF.
   - **PDF** — `editor.saveActiveDocumentPdf`, icon `$(file-pdf)`, same when-clause. Writes `<basename>.pdf` in the open file’s folder and overwrites that PDF. HTML passes the file on disk to headless Chromium `--headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf`. Markdown renders the preview to temporary HTML first. Text uses a minimal HTML wrapper. Shows an information message with the saved path. **Select element** stays on the HTML panel only. The Preview side of `workbench.editor.markdown` is not a text editor: the tab input has no URI and `activeTextEditor` is empty. Print and PDF still accept that tab. The file is the active editor’s `.md` resource (the tab label is the file name). Do not treat a missing `activeTextEditor` as “not markdown” while that tab is active.
3. **Website browser URL** — HTML files do not use this path. For a website, bookmark, or empty tab, pass the URL string directly:
   ```ts
   await vscode.commands.executeCommand('workbench.action.openBrowserEditor', {
     url: uri.toString(true),
     trackingId: 'html_bar_button',
   });
   ```
   Do **not** use `vscode.env.asExternalUri` or `vscode-file://` conversion (breaks with `https://cursor:workspace?file://...`).
   To open an empty browser tab (New Browser Tab / Activity Bar), prefer `workbench.action.newBrowserTab`, then fall back to `workbench.action.focusOrOpenBrowserEditor` (older Cursor) or `workbench.action.openBrowserEditor` with no URL. Do **not** use `workbench.action.browser.open` or `simpleBrowser.show` — those are VS Code commands and are not registered in Cursor.
   Open the empty browser from the Activity Bar **only** on `onDidChangeVisibility` → visible (user reveals the side pane). Do **not** call that open at the end of `activate()` — it races with title-bar commands on cold start.
   An HTML bookmark is not a website. Store a workspace-relative path when the file is inside a workspace folder (`folderName/relative` when there is more than one folder), otherwise an absolute path. Opening that bookmark calls `openHtmlInExtensionPanel` (`vscode.openWith` → `cursorBrowserBarButton.htmlPreview`). Do not send it to `workbench.action.openBrowserEditor`.
4. **Icons** — Use distinct codicons only (`$(browser)` vs `$(globe)`). Custom SVG/png icons on title commands render with wrong colors. **Print** uses per-theme outline SVG files (`icon: {light, dark}`) because the `printer` codicon is missing from Cursor’s font and the custom icon font still showed solid. **PDF** stays `$(file-pdf)` and **Select element** stays `$(inspect)`; both glyphs exist and follow the theme color.
5. **Explorer click** — Keep custom editor `cursorBrowserBarButton.htmlPreview` as the default for `*.html` / `*.htm`. The panel loads the file and injects a click script. Do not hand that file to Simple Browser or `workbench.action.openBrowserEditor`, and do not close the panel after open. Local links (`file:`, `cursor:`, `vscode:`, and relative paths) are intercepted; `http:` and `https:` stay in the panel. Resolve a relative link against the HTML file’s folder and open it only when the path stays inside the workspace. `.md` is a new pinned tab in the same editor group (`preview: false`, `viewColumn: Active`), starting on Preview. The view type is `workbench.editor.markdown` (file-name tab, Preview | Markdown switch). That view type stays on Preview only when the per-file mode is `rich`. Cursor stores that mode in application storage `cursor/markdownEditorModePreferences` (`uri.toString()` → `rich` or `raw`). A `.md` file with no entry is raw, and the editor then swaps to the text editor before the tab is shown. Before `openWith`, read that object and write this file as `rich`. Prefer `workbench.action.devGetApplicationStorageForTesting` / `workbench.action.devSetApplicationStorageForTesting` (they update the live map). When that command is refused, read the current map from application `state.vscdb` and write the same key through the extension storage service, keeping every other file’s entry. Do not call `markdownEditor.toggleMode`: it does nothing while the source editor is showing, and after Preview is showing it switches back to Markdown. Do not pass `ViewColumn.Beside` for Markdown. If that view type cannot open, use `vscode.open` / `showTextDocument`. Do not call `markdown.showPreview` (that tab is titled `Preview <file>.md`). `.txt`, `.mdc`, and other plain text use `showTextDocument`. Another `.html` / `.htm` opens or reveals its own pinned tab (`preview: false`, same editor group) and does not reload this panel. One panel per file path; dispose removes it. Explorer, **Open HTML in Browser**, an HTML bookmark, and an in-page HTML link share that map. A file that is already open is revealed. A preview tab is pinned so the next HTML file does not replace it. `.pdf` is `preventDefault`’d, then `vscode.open` with `{ preview: false, viewColumn: ViewColumn.Active }` so a new tab opens in the same group and the HTML panel stays open. Do not pass `ViewColumn.Beside`. Do not drop this editor for Marketplace metadata. Source is available through **Open With…**.
6. **Select element** — The command is on the editor title toolbar (`editor/title`, group `navigation`), in the same row as **Open HTML in Browser** and **New Browser Tab**, only while the HTML panel is the active custom editor (`activeCustomEditorId == cursorBrowserBarButton.htmlPreview`). Command ids start with `editor.` so Cursor shows them. **Select element** (`editor.selectHtmlElement`, `$(inspect)`) turns pick mode on. While it is on, that same toolbar slot is **Cancel select** (`editor.cancelSelectHtmlElement`, `$(debug-stop)`). Both menu entries use `navigation@2.4` (Cursor reads the number after `@` as the order and ignores a separate `order` field). They are the only items at that order, so the slot does not move. Do not put them back on a shared order with Print or PDF: equal orders are tie-broken by title, and “Cancel select” then jumps to the left. The page does not draw this button. Hover highlights the element under the cursor; a click copies a short plain-text reference and turns the mode off. The reference starts with `page:` (workspace-relative path, or an absolute path when the file is outside the workspace; same shape as an HTML bookmark path) and `title:` (the document title), then tag, id, classes, CSS path, and outerHTML capped at about 2 KB. Do not claim the reference is inserted into chat. **Cancel select** or Escape leaves the mode without copying. With the mode off, `.md`, `.txt`, `.html`, and `.pdf` handling stays as in rule 5.

## Development

```bash
npm install
npm run compile
npm run watch   # optional
```

Press **F5** in this folder to run an Extension Development Host.

## After every functional update

When code or manifest changes are complete, **always** produce a release artifact:

1. **Bump version** in `package.json` (semver) and add a `CHANGELOG.md` entry.
2. **Build and package** into `VSIX/`:
   ```bash
   npm run package:vsix
   ```
   This runs `compile`, creates `VSIX/cursor-browser-bar-button-<version>.vsix`, then prunes old files.
3. **Retention** — Keep **at most 5** `.vsix` files in `VSIX/`. The prune script removes older versions automatically (by semver, newest kept). Do not leave stray `.vsix` files in the repo root.
4. **Git** — `VSIX/` and its `.vsix` files are **not** gitignored; commit them with the release.
5. Tell the user the new version and path, e.g. `VSIX/cursor-browser-bar-button-0.1.5.vsix`.

Install locally:

```bash
cursor --install-extension "VSIX/cursor-browser-bar-button-<version>.vsix" --force
```

Then **Developer: Reload Window**.

## Publishing (Marketplace)

The Marketplace publisher is **`oleksiiko`**. That is the only publisher. `package.json` `"publisher"` must be `oleksiiko`. The listing id is `oleksiiko.cursor-browser-bar-button`. The display name is **Cursor Browser Bar Button**. Do not change `"name"` or the id.

If `"publisher"` is anything else (`konashevich`, a GitHub username, a new invented id), change it to `oleksiiko` before packaging or publishing. Do not create a second Marketplace publisher. Do not ask the user whether to create one. GitHub remotes may stay `konashevich/cursor-browser-bar-button`; that is the git host, not the Marketplace publisher.

Listing: `https://marketplace.visualstudio.com/items?itemName=oleksiiko.cursor-browser-bar-button`

The public README must say website tabs use **Cursor's embedded browser**, and that HTML files open in the extension panel. Do not describe it as working in stock VS Code. Keep `extensionKind` as `["ui"]`. Keep `qna` as `"marketplace"`.

Load `VSCE_PAT` from `/mnt/merged_ssd/IDE Extensions/account.env` (or this repo's gitignored `.env`). Do not create a second token from Azure Portal. Then:

```bash
set -a && source "/mnt/merged_ssd/IDE Extensions/account.env" && set +a
npm run publish
```

Do not pass a version to `vsce publish` (that would bump `package.json` again). Publish the version already set in `package.json`.

## Scope

- Keep changes minimal; this extension is title-bar commands + menu contributions + bookmarks.
- Do not commit secrets, `.env`, or `node_modules/`.
- Only create git commits when the user asks.
