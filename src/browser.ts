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

    // Cursor: focus an existing browser tab or open a new empty one.
    // Do not use workbench.action.browser.open — that command exists in VS Code
    // 1.109+ but is not registered in Cursor.
    await vscode.commands.executeCommand(
      'workbench.action.focusOrOpenBrowserEditor',
    );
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
