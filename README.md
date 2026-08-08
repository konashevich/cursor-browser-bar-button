# Browser Bar Button

Adds **two** buttons to the editor title bar for **Cursor's embedded browser**, plus a **Browser** side pane in the Activity Bar with bookmarks.

Works in **Cursor** and **VS Code** (with the built-in browser editor integration).

## Features

- **New Browser Tab** (`$(browser)`) — always visible; focuses or opens an empty embedded browser
- **Open HTML in Browser** (`$(globe)`) — only when a `.html` / `.htm` file is active; opens that file in the browser
- **Browser** Activity Bar side pane — opens the embedded browser and lists bookmarks
- Save, open, and delete bookmarked URLs (persisted across sessions)
- **Open Local File from Clipboard** — paste an absolute path or `file://` URL from the clipboard
- Explorer / tab context menu for local HTML files
- Uses the correct local file URI format for in-editor preview
- Lightweight — no settings required

## Usage

### Editor title bar

1. **New Browser Tab** (browser icon) — available on any editor; opens or focuses an empty embedded browser tab.
2. **Open HTML in Browser** (globe) — appears only for `.html` / `.htm` tabs; opens that file in the embedded browser.

Command Palette: **New Browser Tab** (`editor.openEmbeddedBrowser`) and **Open HTML in Browser** (`editor.openHtmlInBrowser`).

If either icon is hidden under `⋯` after Cursor 2.1+, use **Configure Icon Visibility** and enable the matching command.

### Browser bookmarks side pane

1. Click the **Browser** icon in the Activity Bar — the embedded browser opens when the side pane is shown.
2. Click **+** in the side pane title to add a bookmark (URL + name).
3. Click a bookmark to open it in the embedded browser.
4. Click the trash icon on a bookmark to delete it.
5. Click the clipboard icon to open a local file path copied to the clipboard.

## Requirements

- **Cursor** (recommended) or **VS Code** `1.85.0` or newer

## Extension Settings

This extension does not add any configuration settings.

## Known Limitations

- Local `file://` preview depends on Cursor's embedded browser; remote workspaces may behave differently.
- Cursor may hide title-bar icons by default (Configure Icon Visibility).

## Development

```bash
npm install
npm run compile
npm run package
```

Press **F5** in this folder to launch an Extension Development Host.

## Publish to the Marketplace

1. Create a [Visual Studio Marketplace publisher](https://marketplace.visualstudio.com/manage).
2. Create a [Personal Access Token](https://dev.azure.com/) with **Marketplace (Publish)** scope.
3. Log in: `npx @vscode/vsce login <publisher-id>`
4. Update `publisher` in `package.json` if needed.
5. Publish: `npm run publish`

For Open VSX (VSCodium / compatible editors): `npx ovsx publish *.vsix -p <token>`.

## License

[MIT](LICENSE) © Oleksii Konashevych
