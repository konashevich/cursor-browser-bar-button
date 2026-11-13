# AGENTS.md — Browser Bar Button

Cursor/VS Code extension: **two** editor title-bar buttons for the embedded browser — always-visible **New Browser Tab** (`$(browser)`), plus HTML-only **Open HTML in Browser** (`$(globe)`) when a `.html` / `.htm` file is active — a default custom editor so a File Explorer click on `.html` / `.htm` opens the embedded browser, and a **Browser** Activity Bar side pane with bookmarks.

## Repository layout

| Path | Purpose |
|------|---------|
| `src/extension.ts` | Activation, command registration |
| `src/browser.ts` | Embedded browser open helpers |
| `src/bookmarks.ts` | Bookmark tree view provider |
| `media/browser.svg` | Activity Bar icon |
| `package.json` | Extension manifest, menus, commands |
| `CHANGELOG.md` | User-facing version history |
| `VSIX/` | Packaged `.vsix` artifacts (keep **last 5** only; **tracked in git**) |
| `scripts/prune-vsix.mjs` | Deletes older VSIX files beyond the retention limit |

## Cursor-specific rules (do not regress)

1. **Title bar visibility** — Command ids must start with a built-in prefix (`editor.`, `workbench.`, `git.`, etc.). Extension ids like `cursorBrowserBarButton.*` are hidden by default in Cursor.
2. **Two title-bar buttons (keep separate)** —
   - **New Browser Tab** — `editor.openEmbeddedBrowser`, icon `$(browser)`, in `editor/title` **without** a `when` clause. Always focuses/opens an empty embedded browser; never reads the active editor or opens HTML.
   - **Open HTML in Browser** — `editor.openHtmlInBrowser`, icon `$(globe)`, in `editor/title` **with** `when`: `resourceExtname == .html || resourceExtname == .htm` (not `resourceLangId`). Opens the current HTML file via `workbench.action.openBrowserEditor`. Same command stays on context menus (`editor/title/context`, `explorer/context`).
   - Do **not** merge these into one “smart” title action.
3. **Browser URL** — Pass the file URI string directly, matching Explorer **Open in Browser** (`filesExplorer.openFileInBrowser`):
   ```ts
   await vscode.commands.executeCommand('workbench.action.openBrowserEditor', {
     url: uri.toString(true),
     trackingId: 'html_bar_button',
   });
   ```
   Do **not** use `vscode.env.asExternalUri` or `vscode-file://` conversion (breaks with `https://cursor:workspace?file://...`).
   To open an empty browser tab (New Browser Tab / Activity Bar), prefer `workbench.action.newBrowserTab`, then fall back to `workbench.action.focusOrOpenBrowserEditor` (older Cursor) or `workbench.action.openBrowserEditor` with no URL. Do **not** use `workbench.action.browser.open` or `simpleBrowser.show` — those are VS Code commands and are not registered in Cursor.
   Open the empty browser from the Activity Bar **only** on `onDidChangeVisibility` → visible (user reveals the side pane). Do **not** call that open at the end of `activate()` — it races with title-bar commands on cold start.
4. **Icons** — Use distinct codicons only (`$(browser)` vs `$(globe)`). Custom SVG/png icons on title commands render with wrong colors.
5. **Explorer click** — Keep custom editor `cursorBrowserBarButton.htmlPreview` as the default for `*.html` / `*.htm`. A click hands the file to the embedded browser, reuses an existing tab for that URL, then closes the placeholder. If the browser fails, fall back to the text editor. Do not drop this editor for Marketplace metadata. Source is available through **Open With…**.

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

The Marketplace publisher is **`oleksiiko`**. That is the only publisher. `package.json` `"publisher"` must be `oleksiiko`. The listing id is `oleksiiko.cursor-browser-bar-button`.

If `"publisher"` is anything else (`konashevich`, a GitHub username, a new invented id), change it to `oleksiiko` before packaging or publishing. Do not create a second Marketplace publisher. Do not ask the user whether to create one. GitHub remotes may stay `konashevich/cursor-browser-bar-button`; that is the git host, not the Marketplace publisher.

Listing: `https://marketplace.visualstudio.com/items?itemName=oleksiiko.cursor-browser-bar-button`

The public README must say this extension targets **Cursor's embedded browser**. Do not describe it as working in stock VS Code. Keep `extensionKind` as `["ui"]`. Keep `qna` as `"marketplace"`.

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
