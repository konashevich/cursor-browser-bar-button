import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  isLocalHtmlBookmarkInput,
  resolveHtmlBookmarkInput,
  resolveStoredHtmlPath,
  toStoredHtmlPath,
  type WorkspaceRoot,
} from './bookmarkPath';
import {
  BOOKMARKS_VIEW_ID,
  FAVORITES_STORAGE_KEY,
  Favorite,
  FavoriteEntry,
  FavoriteProvider,
} from './bookmarks';
import {
  getHtmlTargetUri,
  isHtmlUri,
  looksLikeLocalFileTarget,
  normalizeBrowserTarget,
  openInEmbeddedBrowser,
} from './browser';
import {
  HTML_PREVIEW_VIEW_TYPE,
  HtmlPreviewEditorProvider,
  installHtmlPreviewPinning,
  installMarkdownModeStorage,
  openHtmlInExtensionPanel,
  resetElementPickingContext,
  setHtmlElementPick,
} from './htmlPanel';
import { printActiveEditor, saveActiveEditorPdf } from './printActions';

// Must use `editor.*` command ids so Cursor shows them in the editor tab
// title bar. Extension-contributed title actions are hidden by default unless
// the id starts with a built-in prefix (editor., workbench., git., etc.).
const OPEN_BROWSER_COMMAND_ID = 'editor.openEmbeddedBrowser';
const OPEN_HTML_COMMAND_ID = 'editor.openHtmlInBrowser';
const SELECT_ELEMENT_COMMAND_ID = 'editor.selectHtmlElement';
const CANCEL_SELECT_ELEMENT_COMMAND_ID = 'editor.cancelSelectHtmlElement';
const PRINT_COMMAND_ID = 'editor.printActiveDocument';
const PDF_COMMAND_ID = 'editor.saveActiveDocumentPdf';

async function openBrowserOrHtmlPanel(target: string): Promise<void> {
  const normalized = normalizeBrowserTarget(target);
  if (normalized) {
    try {
      const uri = vscode.Uri.parse(normalized);
      if (uri.scheme === 'file' && isHtmlUri(uri)) {
        await openHtmlInExtensionPanel(uri);
        return;
      }
    } catch {
      // Not a file URI. The embedded browser still gets websites and other targets.
    }
  }
  await openInEmbeddedBrowser(target);
}

export function activate(context: vscode.ExtensionContext): void {
  installMarkdownModeStorage(context);
  installHtmlPreviewPinning(context);
  resetElementPickingContext();
  const favoriteProvider = new FavoriteProvider(context);
  const treeView = vscode.window.createTreeView(BOOKMARKS_VIEW_ID, {
    treeDataProvider: favoriteProvider,
    showCollapseAll: false,
  });

  const addFavorite = async (): Promise<void> => {
    const raw = await askBookmarkLocation();
    if (raw === undefined) {
      return;
    }

    const url = await storedBookmarkTarget(raw);
    if (url === undefined) {
      return;
    }

    const name = await vscode.window.showInputBox({
      prompt: 'Enter a name for the bookmark',
      placeHolder: 'My Favorite Site',
      value: defaultBookmarkName(url),
      ignoreFocusOut: true,
      validateInput: (text) => (text.trim() ? null : 'Name cannot be empty'),
    });
    if (name === undefined) {
      return;
    }

    const favorites = context.globalState.get<FavoriteEntry[]>(
      FAVORITES_STORAGE_KEY,
      [],
    );
    favorites.push({ name, url });
    await context.globalState.update(FAVORITES_STORAGE_KEY, favorites);
    favoriteProvider.refresh();
  };

  const deleteFavorite = async (item: Favorite): Promise<void> => {
    const favorites = context.globalState
      .get<FavoriteEntry[]>(FAVORITES_STORAGE_KEY, [])
      .filter((f) => f.url !== item.url || f.name !== item.label);
    await context.globalState.update(FAVORITES_STORAGE_KEY, favorites);
    favoriteProvider.refresh();
  };

  const openFavorite = async (favorite: Favorite): Promise<void> => {
    if (!favorite?.url) {
      return;
    }
    if (isLocalHtmlBookmarkInput(favorite.url)) {
      await openHtmlBookmark(favorite.url);
      return;
    }
    await openInEmbeddedBrowser(favorite.url);
  };

  const openClipboardLocalFile = async (): Promise<void> => {
    const clipboardText = await vscode.env.clipboard.readText();

    if (!looksLikeLocalFileTarget(clipboardText)) {
      void vscode.window.showInformationMessage(
        'Clipboard does not contain an absolute local file path or a file:// URL.',
      );
      return;
    }

    await openBrowserOrHtmlPanel(clipboardText);
  };

  // Only open an empty browser when the user reveals the Browser side pane.
  // Do not auto-open on activate: that raced with the title-bar globe (first
  // click opened a blank tab; second click finally opened the HTML file).
  let openedForCurrentVisibility = false;

  const openFromActivityBar = async (): Promise<void> => {
    if (!treeView.visible || openedForCurrentVisibility) {
      return;
    }

    openedForCurrentVisibility = true;
    await openInEmbeddedBrowser();
  };

  context.subscriptions.push(
    treeView,
    treeView.onDidChangeVisibility((event) => {
      if (event.visible) {
        void openFromActivityBar();
        return;
      }

      openedForCurrentVisibility = false;
    }),
    // Always-visible title button: empty / focus browser only (never reads the editor).
    vscode.commands.registerCommand(OPEN_BROWSER_COMMAND_ID, () =>
      openInEmbeddedBrowser(),
    ),
    // HTML-only title button + context menus: open this file in the extension panel.
    vscode.commands.registerCommand(OPEN_HTML_COMMAND_ID, async (uri?: vscode.Uri) => {
      const target = getHtmlTargetUri(uri);
      if (!target) {
        void vscode.window.showWarningMessage(
          'Open in Browser: no HTML file is active.',
        );
        return;
      }

      await openHtmlInExtensionPanel(target);
    }),
    vscode.commands.registerCommand(SELECT_ELEMENT_COMMAND_ID, () => {
      setHtmlElementPick(true);
    }),
    vscode.commands.registerCommand(CANCEL_SELECT_ELEMENT_COMMAND_ID, () => {
      setHtmlElementPick(false);
    }),
    vscode.commands.registerCommand(PRINT_COMMAND_ID, (uri?: unknown) =>
      printActiveEditor(uri),
    ),
    vscode.commands.registerCommand(PDF_COMMAND_ID, (uri?: unknown) =>
      saveActiveEditorPdf(uri),
    ),
    vscode.commands.registerCommand(
      'cursorBrowserBarButton.openBrowser',
      openInEmbeddedBrowser,
    ),
    vscode.commands.registerCommand(
      'cursorBrowserBarButton.addFavorite',
      addFavorite,
    ),
    vscode.commands.registerCommand(
      'cursorBrowserBarButton.deleteFavorite',
      deleteFavorite,
    ),
    vscode.commands.registerCommand(
      'cursorBrowserBarButton.openFavorite',
      openFavorite,
    ),
    vscode.commands.registerCommand(
      'cursorBrowserBarButton.openClipboardLocalFile',
      openClipboardLocalFile,
    ),
    vscode.window.registerCustomEditorProvider(
      HTML_PREVIEW_VIEW_TYPE,
      new HtmlPreviewEditorProvider(),
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
      },
    ),
  );
}

export function deactivate(): void {}

function workspaceRoots(): WorkspaceRoot[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
    name: folder.name,
    fsPath: folder.uri.fsPath,
  }));
}

function htmlFileExists(fsPath: string): boolean {
  try {
    return fs.existsSync(fsPath) && fs.statSync(fsPath).isFile();
  } catch {
    return false;
  }
}

/**
 * Same two-step add as a website bookmark. The first step still accepts a
 * pasted value; the folder button opens a file picker for `.html` / `.htm`.
 */
function askBookmarkLocation(): Promise<string | undefined> {
  const pick = vscode.window.createQuickPick();
  pick.title = 'Enter the URL of the bookmark, or a path to an HTML file';
  pick.placeholder = 'https://example.com';
  pick.ignoreFocusOut = true;
  const browseButton: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('folder-opened'),
    tooltip: 'Choose an HTML file',
  };
  pick.buttons = [browseButton];

  return new Promise((resolve) => {
    let settled = false;
    let browsing = false;
    const finish = (value: string | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      pick.dispose();
      resolve(value);
    };

    pick.onDidChangeValue((value) => {
      const trimmed = value.trim();
      pick.items = trimmed
        ? [{ label: trimmed, alwaysShow: true, description: 'Add this bookmark' }]
        : [];
    });

    pick.onDidTriggerButton(() => {
      browsing = true;
      void (async () => {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: false,
          title: 'Choose an HTML file',
          openLabel: 'Add bookmark',
          filters: { HTML: ['html', 'htm'] },
          defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
        });
        browsing = false;
        if (settled) {
          return;
        }
        if (!picked || picked.length === 0 || picked[0].scheme !== 'file') {
          if (picked && picked.length > 0 && picked[0].scheme !== 'file') {
            void vscode.window.showWarningMessage('Choose a local HTML file.');
          }
          pick.show();
          return;
        }
        finish(picked[0].fsPath);
      })();
    });

    pick.onDidAccept(() => {
      const value = (pick.selectedItems[0]?.label || pick.value).trim();
      if (!value) {
        return;
      }
      finish(value);
    });

    pick.onDidHide(() => {
      if (browsing) {
        return;
      }
      if (!settled) {
        settled = true;
        resolve(undefined);
      }
      pick.dispose();
    });

    pick.show();
  });
}

async function storedBookmarkTarget(raw: string): Promise<string | undefined> {
  const trimmed = raw.trim();
  if (!trimmed) {
    void vscode.window.showWarningMessage('Bookmark cannot be empty.');
    return undefined;
  }
  if (!isLocalHtmlBookmarkInput(trimmed)) {
    return trimmed;
  }

  const resolved = resolveHtmlBookmarkInput(trimmed, workspaceRoots(), htmlFileExists);
  if (!resolved) {
    void vscode.window.showWarningMessage(
      'That HTML file is not on disk. Paste a path to an existing .html or .htm file, or choose one.',
    );
    return undefined;
  }
  return toStoredHtmlPath(resolved, workspaceRoots());
}

function defaultBookmarkName(stored: string): string {
  if (!isLocalHtmlBookmarkInput(stored)) {
    return stored;
  }
  return path.basename(stored) || stored;
}

async function openHtmlBookmark(stored: string): Promise<void> {
  const resolved = resolveStoredHtmlPath(stored, workspaceRoots());
  if (!resolved) {
    void vscode.window.showWarningMessage(
      'That HTML bookmark needs the workspace that contains the file.',
    );
    return;
  }

  const uri = vscode.Uri.file(resolved);
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if ((stat.type & vscode.FileType.Directory) !== 0) {
      void vscode.window.showWarningMessage('That HTML bookmark points at a folder.');
      return;
    }
  } catch {
    void vscode.window.showWarningMessage(
      `That HTML bookmark is not on disk: ${path.basename(resolved)}`,
    );
    return;
  }

  await openHtmlInExtensionPanel(uri);
}
