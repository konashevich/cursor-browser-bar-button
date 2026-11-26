import * as path from 'path';
import * as vscode from 'vscode';

const TRACKING_ID = 'html_bar_button';

export interface OpenBrowserOptions {
  reuseExistingUrlTab?: boolean;
}

type BrowserTabList = {
  tabs?: unknown[];
  headlessTabs?: unknown[];
};

type FocusResult = {
  success?: boolean;
};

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

const rememberedBrowserTabIds = new Map<string, string>();

function tabIdOf(entry: unknown): string | undefined {
  if (typeof entry === 'string' && entry.trim()) {
    return entry;
  }
  if (entry && typeof entry === 'object' && 'id' in entry) {
    const id = (entry as { id?: unknown }).id;
    if (typeof id === 'string' && id.trim()) {
      return id;
    }
  }
  return undefined;
}

function canonicalTargetKey(target: string): string {
  try {
    const uri = vscode.Uri.parse(target);
    if (uri.scheme === 'file') {
      return `file:${uri.fsPath}`;
    }
    return uri.toString(true);
  } catch {
    return target;
  }
}

function sameBrowserTarget(left: string, right: string): boolean {
  return canonicalTargetKey(left) === canonicalTargetKey(right);
}

function isBlankBrowserUrl(url: string | undefined): boolean {
  if (!url) {
    return true;
  }
  const trimmed = url.trim().toLowerCase();
  return trimmed === '' || trimmed === 'about:blank' || trimmed === 'cursor://blank';
}

async function listVisibleBrowserTabIds(): Promise<string[]> {
  const listed = await vscode.commands.executeCommand<BrowserTabList>(
    'cursor.browserView.listTabs',
  );
  const headless = new Set(
    (listed?.headlessTabs ?? [])
      .map(tabIdOf)
      .filter((id): id is string => !!id),
  );
  return (listed?.tabs ?? [])
    .map(tabIdOf)
    .filter((id): id is string => !!id && !headless.has(id));
}

async function browserTabUrl(id: string): Promise<string | undefined> {
  try {
    const url = await vscode.commands.executeCommand<unknown>(
      'cursor.browserView.getURL',
      id,
    );
    return typeof url === 'string' ? url : undefined;
  } catch {
    return undefined;
  }
}

async function focusBrowserTab(id: string): Promise<boolean> {
  try {
    const result = await vscode.commands.executeCommand<FocusResult>(
      'cursor.browserView.focusOrShowTab',
      id,
    );
    return result?.success === true;
  } catch {
    return false;
  }
}

async function tryReuseBrowserTab(targetUrl: string): Promise<boolean> {
  const key = canonicalTargetKey(targetUrl);
  const rememberedId = rememberedBrowserTabIds.get(key);
  if (rememberedId) {
    const current = await browserTabUrl(rememberedId);
    const stillThisFile =
      isBlankBrowserUrl(current) ||
      (!!current && sameBrowserTarget(current, targetUrl));
    if (stillThisFile && (await focusBrowserTab(rememberedId))) {
      return true;
    }
    rememberedBrowserTabIds.delete(key);
  }

  let ids: string[] = [];
  try {
    ids = await listVisibleBrowserTabIds();
  } catch {
    return false;
  }

  for (const id of ids) {
    const current = await browserTabUrl(id);
    if (!current || !sameBrowserTarget(current, targetUrl)) {
      continue;
    }
    rememberedBrowserTabIds.set(key, id);
    if (await focusBrowserTab(id)) {
      return true;
    }
  }
  return false;
}

async function rememberOpenedBrowserTab(
  targetUrl: string,
  before: Set<string>,
): Promise<void> {
  let after: string[] = [];
  try {
    after = await listVisibleBrowserTabIds();
  } catch {
    return;
  }

  const created = after.filter((id) => !before.has(id));
  if (created.length === 0) {
    return;
  }

  const key = canonicalTargetKey(targetUrl);
  for (const id of created) {
    const current = await browserTabUrl(id);
    if (current && sameBrowserTarget(current, targetUrl)) {
      rememberedBrowserTabIds.set(key, id);
      return;
    }
  }
  for (const id of created) {
    if (isBlankBrowserUrl(await browserTabUrl(id))) {
      rememberedBrowserTabIds.set(key, id);
      return;
    }
  }
  if (created.length === 1) {
    rememberedBrowserTabIds.set(key, created[0]);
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
  options?: OpenBrowserOptions,
): Promise<boolean> {
  const normalizedTarget = normalizeBrowserTarget(target);

  try {
    if (normalizedTarget) {
      if (options?.reuseExistingUrlTab && (await tryReuseBrowserTab(normalizedTarget))) {
        return true;
      }

      let before: Set<string> | undefined;
      if (options?.reuseExistingUrlTab) {
        try {
          before = new Set(await listVisibleBrowserTabIds());
        } catch {
          before = undefined;
        }
      }

      await vscode.commands.executeCommand('workbench.action.openBrowserEditor', {
        url: normalizedTarget,
        trackingId: TRACKING_ID,
        ...(options?.reuseExistingUrlTab ? { reuseExistingUrlTab: true } : {}),
      });

      if (before) {
        await rememberOpenedBrowserTab(normalizedTarget, before);
      }
      return true;
    }

    await openEmptyEmbeddedBrowser();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(
      `Failed to open embedded browser: ${message}`,
    );
    return false;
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

  const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
  const input = activeTab?.input;
  if (
    (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) &&
    isFileUri(input.uri)
  ) {
    return input.uri;
  }

  const activeEditor = vscode.window.activeTextEditor;
  if (isFileUri(activeEditor?.document.uri)) {
    return activeEditor.document.uri;
  }

  return undefined;
}

export function isHtmlUri(uri: vscode.Uri): boolean {
  const ext = uri.path.toLowerCase();
  return ext.endsWith('.html') || ext.endsWith('.htm');
}

export function getHtmlTargetUri(uri?: vscode.Uri): vscode.Uri | undefined {
  const target = getTargetUri(uri);
  if (!target || !isHtmlUri(target)) {
    return undefined;
  }

  return target;
}
