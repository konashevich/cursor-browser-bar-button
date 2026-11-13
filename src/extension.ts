import * as vscode from 'vscode';
import {
  BOOKMARKS_VIEW_ID,
  FAVORITES_STORAGE_KEY,
  Favorite,
  FavoriteEntry,
  FavoriteProvider,
} from './bookmarks';
import {
  getHtmlTargetUri,
  looksLikeLocalFileTarget,
  openInEmbeddedBrowser,
} from './browser';

// Must use `editor.*` command ids so Cursor shows them in the editor tab
// title bar. Extension-contributed title actions are hidden by default unless
// the id starts with a built-in prefix (editor., workbench., git., etc.).
const OPEN_BROWSER_COMMAND_ID = 'editor.openEmbeddedBrowser';
const OPEN_HTML_COMMAND_ID = 'editor.openHtmlInBrowser';
const HTML_PREVIEW_VIEW_TYPE = 'cursorBrowserBarButton.htmlPreview';
const TEXT_FALLBACK_MS = 1500;

/**
 * Default editor for .html / .htm. A click opens this editor, which hands the
 * file to Cursor's embedded browser and then closes the placeholder.
 * It does not load the file as a text document.
 */
class HtmlPreviewEditorProvider implements vscode.CustomReadonlyEditorProvider {
  private readonly inFlight = new Set<string>();
  private readonly textFallback = new Set<string>();

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    const target = document.uri;
    const key = target.toString();
    webviewPanel.webview.options = { enableScripts: false };
    webviewPanel.webview.html =
      '<!DOCTYPE html><html><body style="background:#1e1e1e;color:#ccc;font-family:sans-serif">Opening in the browser…</body></html>';

    // A second resolve while this file is already being handed off, or while
    // we are deliberately opening the text editor, must not start another browser.
    if (this.textFallback.has(key) || this.inFlight.has(key)) {
      this.scheduleClosePreview(target, webviewPanel);
      return;
    }

    this.inFlight.add(key);
    try {
      const opened = await openInEmbeddedBrowser(target, {
        reuseExistingUrlTab: true,
      });
      if (!opened) {
        this.textFallback.add(key);
        try {
          await vscode.commands.executeCommand('vscode.openWith', target, 'default');
        } finally {
          setTimeout(() => {
            this.textFallback.delete(key);
          }, TEXT_FALLBACK_MS);
        }
      }
    } finally {
      this.inFlight.delete(key);
    }

    this.scheduleClosePreview(target, webviewPanel);
  }

  private scheduleClosePreview(uri: vscode.Uri, panel: vscode.WebviewPanel): void {
    setTimeout(() => {
      void this.closePreviewTabs(uri).then((closed) => {
        if (!closed) {
          try {
            panel.dispose();
          } catch {
            // The placeholder tab is already gone.
          }
        }
      });
    }, 50);
  }

  private async closePreviewTabs(uri: vscode.Uri): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const tabs: vscode.Tab[] = [];
      for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs) {
          const input = tab.input;
          if (
            input instanceof vscode.TabInputCustom &&
            input.viewType === HTML_PREVIEW_VIEW_TYPE &&
            input.uri.toString() === uri.toString()
          ) {
            tabs.push(tab);
          }
        }
      }
      if (tabs.length > 0) {
        await vscode.window.tabGroups.close(tabs, true);
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    return false;
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const favoriteProvider = new FavoriteProvider(context);
  const treeView = vscode.window.createTreeView(BOOKMARKS_VIEW_ID, {
    treeDataProvider: favoriteProvider,
    showCollapseAll: false,
  });

  const addFavorite = async (): Promise<void> => {
    const url = await vscode.window.showInputBox({
      prompt: 'Enter the URL of the bookmark',
      placeHolder: 'https://example.com',
      ignoreFocusOut: true,
      validateInput: (text) => (text.trim() ? null : 'URL cannot be empty'),
    });
    if (url === undefined) {
      return;
    }

    const name = await vscode.window.showInputBox({
      prompt: 'Enter a name for the bookmark',
      placeHolder: 'My Favorite Site',
      value: url,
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
    if (favorite?.url) {
      await openInEmbeddedBrowser(favorite.url);
    }
  };

  const openClipboardLocalFile = async (): Promise<void> => {
    const clipboardText = await vscode.env.clipboard.readText();

    if (!looksLikeLocalFileTarget(clipboardText)) {
      void vscode.window.showInformationMessage(
        'Clipboard does not contain an absolute local file path or a file:// URL.',
      );
      return;
    }

    await openInEmbeddedBrowser(clipboardText);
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
    // HTML-only title button + context menus: open this file in the browser.
    vscode.commands.registerCommand(OPEN_HTML_COMMAND_ID, async (uri?: vscode.Uri) => {
      const target = getHtmlTargetUri(uri);
      if (!target) {
        void vscode.window.showWarningMessage(
          'Open in Browser: no HTML file is active.',
        );
        return;
      }

      await openInEmbeddedBrowser(target);
    }),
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
      { supportsMultipleEditorsPerDocument: false },
    ),
  );
}

export function deactivate(): void {}
