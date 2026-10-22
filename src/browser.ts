import * as path from 'path';
import * as vscode from 'vscode';

const TRACKING_ID = 'html_bar_button';

function isAbsoluteFilePath(target: string): boolean {
  return path.isAbsolute(target) || /^[a-zA-Z]:[\\/]/.test(target);
}

export function normalizeBrowserTarget(
  target: string | vscode.Uri | undefined,
): string | undefined {
  if (!target) {
    return undefined;
  }

  if (target instanceof vscode.Uri) {
    return target.toString(true);
  }

  if (typeof target !== 'string') {
    return undefined;
  }

  const trimmedTarget = target.trim();
  if (!trimmedTarget) {
    return undefined;
  }

  if (isAbsoluteFilePath(trimmedTarget)) {
    return vscode.Uri.file(trimmedTarget).toString(true);
  }

  try {
    const parsedTarget = vscode.Uri.parse(trimmedTarget, true);
    if (parsedTarget.scheme) {
      return parsedTarget.toString(true);
    }
  } catch {
    // Leave non-URI strings unchanged and let the browser command handle them.
  }

  return trimmedTarget;
}

export function looksLikeLocalFileTarget(target: unknown): boolean {
  if (!target || typeof target !== 'string') {
    return false;
  }

  const trimmedTarget = target.trim();
  if (!trimmedTarget) {
    return false;
  }

  if (isAbsoluteFilePath(trimmedTarget)) {
    return true;
  }

  try {
    const parsedTarget = vscode.Uri.parse(trimmedTarget, true);
    return parsedTarget.scheme === 'file';
  } catch {
    return false;
  }
}

/**
 * Open / focus an empty embedded browser tab.
 * Cursor dropped `focusOrOpenBrowserEditor`; prefer `newBrowserTab`, then
 * fall back for older builds. Never use `workbench.action.browser.open` /
 * `simpleBrowser.show` — those are VS Code-only.
 */
async function openEmptyEmbeddedBrowser(): Promise<void> {
  const available = await vscode.commands.getCommands(true);

  const candidates = [
    'workbench.action.newBrowserTab',
    'workbench.action.focusOrOpenBrowserEditor',
    'workbench.action.openBrowserEditor',
  ];

  for (const commandId of candidates) {
    if (!available.includes(commandId)) {
      continue;
    }
    await vscode.commands.executeCommand(commandId);
    return;
  }

  throw new Error(
    `no embedded browser command found (tried ${candidates.join(', ')})`,
  );
}

export async function openInEmbeddedBrowser(
  target?: string | vscode.Uri,
): Promise<void> {
  const normalizedTarget = normalizeBrowserTarget(target);

  try {
    if (normalizedTarget) {
      await vscode.commands.executeCommand('workbench.action.openBrowserEditor', {
        url: normalizedTarget,
        trackingId: TRACKING_ID,
      });
      return;
    }

    await openEmptyEmbeddedBrowser();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(
      `Failed to open embedded browser: ${message}`,
    );
  }
}

function isFileUri(uri: vscode.Uri | undefined): uri is vscode.Uri {
  return uri?.scheme === 'file';
}

/**
 * Resolve the file to open. Prefer an explicit URI (explorer / title menu),
 * then the active text editor, then the active tab — title-bar clicks can run
 * while `activeTextEditor` is briefly unset (e.g. after a browser tab steal).
 */
export function getTargetUri(uri?: vscode.Uri): vscode.Uri | undefined {
  if (isFileUri(uri)) {
    return uri;
  }

  const activeEditor = vscode.window.activeTextEditor;
  if (isFileUri(activeEditor?.document.uri)) {
    return activeEditor.document.uri;
  }

  const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (activeTab?.input instanceof vscode.TabInputText && isFileUri(activeTab.input.uri)) {
    return activeTab.input.uri;
  }

  return undefined;
}

export function getHtmlTargetUri(uri?: vscode.Uri): vscode.Uri | undefined {
  const target = getTargetUri(uri);
  if (!target) {
    return undefined;
  }

  const ext = target.path.toLowerCase();
  if (ext.endsWith('.html') || ext.endsWith('.htm')) {
    return target;
  }

  return undefined;
}
