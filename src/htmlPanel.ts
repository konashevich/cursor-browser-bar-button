import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { toStoredHtmlPath, type WorkspaceRoot } from './bookmarkPath';
import { formatElementReference, isCopyElementMessage } from './elementReference';
import { decideLocalLink, htmlDocumentLinkPlan, staysInWorkspace } from './linkResolver';
import { PickController } from './pickController';
import { PREVIEW_CLIENT_SCRIPT } from './previewClient';

/** Toolbar when-clause. True while the active HTML panel is in pick mode. */
export const ELEMENT_PICKING_CONTEXT = 'cursorBrowserBarButton.elementPicking';

type PreviewSession = {
  panel: vscode.WebviewPanel;
  pick: PickController;
  uri: vscode.Uri;
};

let activePreview: PreviewSession | undefined;

/** One open HTML document, one panel. The key is the resolved file path. */
const htmlPanels = new Map<string, PreviewSession>();

/** Fragment applied when that file’s panel is created, not when it is already open. */
const pendingScroll = new Map<string, string>();

const pinningKeys = new Set<string>();
const pinAttempts = new Map<string, number>();

export function htmlPanelKey(fsPath: string): string {
  return path.resolve(fsPath);
}

function publishPicking(on: boolean): void {
  void vscode.commands.executeCommand('setContext', ELEMENT_PICKING_CONTEXT, on);
}

export function resetElementPickingContext(): void {
  publishPicking(false);
}

/**
 * Panel the toolbar acts on: the HTML panel in the active editor tab. The
 * panel’s own `active` flag is only true while it has keyboard focus, so it
 * cannot decide this. It is the fallback when the tab lookup finds nothing.
 */
function toolbarTarget(): PreviewSession | undefined {
  const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
  const file = tab ? htmlPreviewFileUri(tab) : undefined;
  if (file) {
    const session = htmlPanels.get(htmlPanelKey(file.fsPath));
    if (session) {
      return session;
    }
  }
  return activePreview;
}

/** Keeps the Select element / Cancel select toolbar slot in step with the target panel. */
export function syncPickingContext(): void {
  publishPicking(toolbarTarget()?.pick.on ?? false);
}

/** Toolbar command: turn pick mode on or off for the HTML panel in the active tab. */
export function setHtmlElementPick(on: boolean): void {
  const target = toolbarTarget();
  if (!target) {
    void vscode.window.showWarningMessage('Select element works when the HTML panel is active.');
    return;
  }
  target.pick.request(on);
}

function claimActive(session: PreviewSession): void {
  activePreview = session;
  syncPickingContext();
}

function releaseActive(session: PreviewSession): void {
  if (activePreview !== session) {
    return;
  }
  activePreview = undefined;
  syncPickingContext();
}

/** File the active HTML panel was opened on. Print and PDF use this. */
export function activeHtmlPanelUri(): vscode.Uri | undefined {
  return activePreview?.uri;
}

export const HTML_PREVIEW_VIEW_TYPE = 'cursorBrowserBarButton.htmlPreview';

/**
 * Preview face of Cursor’s markdown editor. The tab title is the file name.
 * The editor stays on Preview only when this file’s stored mode is `rich`.
 * A `.md` file with no stored mode is raw, and this view type then swaps
 * itself for the text editor before the tab is shown.
 */
const CURSOR_MARKDOWN_EDITOR_ID = 'workbench.editor.markdown';

/**
 * Application storage key Cursor’s markdown editor reads in `setInput`.
 * The value is a JSON object of `uri.toString()` → `rich` | `raw`.
 * `devGet` / `devSet` write that object through the same storage service
 * the editor reads, so the mode is rich before `openWith` shows the tab.
 */
const MARKDOWN_MODE_STORAGE_KEY = 'cursor/markdownEditorModePreferences';
const RICH_MARKDOWN_MODE = 'rich';
const GET_MARKDOWN_MODE_STORAGE = 'workbench.action.devGetApplicationStorageForTesting';
const SET_MARKDOWN_MODE_STORAGE = 'workbench.action.devSetApplicationStorageForTesting';

type ModeStorage = {
  setValue(shared: boolean, key: string, value: unknown): Thenable<void> | void;
};

let modeStorage: ModeStorage | undefined;
let modeDatabasePath: string | undefined;

/** Extension global state can reach the storage service when the dev command cannot. */
export function installMarkdownModeStorage(context: vscode.ExtensionContext): void {
  const state = context.globalState as unknown as { _storage?: ModeStorage };
  modeStorage = state._storage;
  modeDatabasePath = path.join(path.dirname(context.globalStorageUri.fsPath), 'state.vscdb');
}

/**
 * Pinned tab in the editor group that already shows the HTML panel.
 * `preview: false` keeps that panel. `ViewColumn.Active` does not split the editor.
 */
const SAME_GROUP_TAB: vscode.TextDocumentShowOptions = {
  preview: false,
  viewColumn: vscode.ViewColumn.Active,
};

const OPEN_WITH_DEFAULT_VIEWER = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.svg',
  '.zip',
  '.gz',
  '.tgz',
  '.7z',
  '.rar',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.mp3',
  '.mp4',
  '.wav',
  '.mov',
  '.webm',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.wasm',
]);

export type LinkOpenResult = {
  ok: boolean;
  how: string;
};

export class HtmlPreviewEditorProvider implements vscode.CustomReadonlyEditorProvider {
  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    attachHtmlPreview(webviewPanel, document.uri);
  }
}

/**
 * Open this HTML file in its own pinned tab, or reveal the tab already showing it.
 * Explorer, Open HTML in Browser, bookmarks, and in-page HTML links all come here.
 */
export async function openHtmlInExtensionPanel(uri: vscode.Uri, hash?: string): Promise<void> {
  const id = fragmentFromHash(hash);
  const key = uri.scheme === 'file' ? htmlPanelKey(uri.fsPath) : '';
  const existing = key ? htmlPanels.get(key) : undefined;
  if (existing) {
    let revealed = false;
    try {
      existing.panel.reveal();
      revealed = true;
    } catch {
      forgetHtmlPanel(existing);
    }
    if (revealed && htmlPanels.get(key) === existing) {
      void pinHtmlPreviewIfNeeded(uri);
      if (id) {
        void existing.panel.webview.postMessage({ type: 'scroll', id });
      }
      return;
    }
  }
  if (id && key) {
    pendingScroll.set(key, id);
  }
  try {
    await vscode.commands.executeCommand('vscode.openWith', uri, HTML_PREVIEW_VIEW_TYPE, SAME_GROUP_TAB);
  } catch (error) {
    if (key) {
      pendingScroll.delete(key);
    }
    throw error;
  }
}

function rememberHtmlPanel(session: PreviewSession): void {
  if (session.uri.scheme !== 'file') {
    return;
  }
  htmlPanels.set(htmlPanelKey(session.uri.fsPath), session);
}

function forgetHtmlPanel(session: PreviewSession): void {
  if (session.uri.scheme !== 'file') {
    return;
  }
  const key = htmlPanelKey(session.uri.fsPath);
  if (htmlPanels.get(key) === session) {
    htmlPanels.delete(key);
  }
  pinAttempts.delete(key);
}

function takePendingScroll(uri: vscode.Uri): string {
  if (uri.scheme !== 'file') {
    return '';
  }
  const key = htmlPanelKey(uri.fsPath);
  const id = pendingScroll.get(key) ?? '';
  pendingScroll.delete(key);
  return id;
}

export function installHtmlPreviewPinning(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.tabGroups.onDidChangeTabGroups(() => {
      syncPickingContext();
    }),
    vscode.window.tabGroups.onDidChangeTabs((event) => {
      syncPickingContext();
      for (const tab of event.opened) {
        const file = htmlPreviewFileUri(tab);
        if (file && tab.isPreview) {
          setTimeout(() => {
            void pinHtmlPreviewIfNeeded(file);
          }, 0);
        }
      }
    }),
  );
}

function htmlPreviewFileUri(tab: vscode.Tab): vscode.Uri | undefined {
  const input = tab.input;
  if (!(input instanceof vscode.TabInputCustom)) {
    return undefined;
  }
  if (input.viewType !== HTML_PREVIEW_VIEW_TYPE) {
    return undefined;
  }
  if (input.uri.scheme !== 'file') {
    return undefined;
  }
  return input.uri;
}

/**
 * Explorer opens the custom editor as a preview tab, and the next HTML file
 * would replace that tab. Pinning keeps the document in its own tab.
 */
async function pinHtmlPreviewIfNeeded(uri: vscode.Uri): Promise<void> {
  if (uri.scheme !== 'file') {
    return;
  }
  const key = htmlPanelKey(uri.fsPath);
  if (pinningKeys.has(key)) {
    return;
  }
  const attempts = pinAttempts.get(key) ?? 0;
  if (attempts >= 2) {
    return;
  }
  const found = findHtmlPreviewTab(key);
  if (!found || !found.tab.isPreview) {
    return;
  }
  pinningKeys.add(key);
  pinAttempts.set(key, attempts + 1);
  try {
    if (found.tab.isActive && found.group.isActive) {
      await vscode.commands.executeCommand('workbench.action.keepEditor');
    }
    const again = findHtmlPreviewTab(key);
    if (again?.tab.isPreview) {
      await vscode.commands.executeCommand('vscode.openWith', uri, HTML_PREVIEW_VIEW_TYPE, {
        preview: false,
        viewColumn: again.group.viewColumn,
      });
    }
  } catch {
    // The tab can close before the pin runs.
  } finally {
    pinningKeys.delete(key);
  }
}

function findHtmlPreviewTab(key: string): { tab: vscode.Tab; group: vscode.TabGroup } | undefined {
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const file = htmlPreviewFileUri(tab);
      if (!file || htmlPanelKey(file.fsPath) !== key) {
        continue;
      }
      return { tab, group };
    }
  }
  return undefined;
}

export function attachHtmlPreview(panel: vscode.WebviewPanel, initialUri: vscode.Uri): void {
  let currentUri = initialUri;
  let disposed = false;
  let loadSeq = 0;
  let watcher: vscode.FileSystemWatcher | undefined;
  let reloadTimer: ReturnType<typeof setTimeout> | undefined;
  const pick = new PickController(
    (message) => {
      if (!disposed) {
        void panel.webview.postMessage(message);
      }
    },
    () => syncPickingContext(),
  );
  const session: PreviewSession = { panel, pick, uri: initialUri };
  rememberHtmlPanel(session);

  const load = async (uri: vscode.Uri, hash?: string): Promise<void> => {
    if (uri.scheme === 'file' && htmlPanelKey(uri.fsPath) !== htmlPanelKey(initialUri.fsPath)) {
      await openHtmlInExtensionPanel(uri, hash);
      return;
    }
    const seq = ++loadSeq;
    if (uri.scheme !== 'file') {
      panel.webview.html = errorDocument('This panel only opens a local HTML file.');
      pick.reset();
      return;
    }

    currentUri = uri;
    session.uri = uri;
    panel.title = path.basename(uri.fsPath);
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: resourceRoots(uri),
    };

    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (disposed || seq !== loadSeq) {
        return;
      }
      const html = new TextDecoder('utf-8').decode(bytes);
      const dirUri = vscode.Uri.file(path.dirname(uri.fsPath));
      const base = directoryBaseHref(panel.webview, dirUri);
      const queued = takePendingScroll(uri);
      const scrollHash = hash && hash !== '#' ? hash : queued ? `#${queued}` : hash;
      panel.webview.html = injectPreviewDocument(html, base, PREVIEW_CLIENT_SCRIPT, scrollHash);
      // The new page starts with pick mode off. The page also says `ready`
      // when its script runs, and the controller answers with the state again.
      pick.reset();
      watchFile(uri);
    } catch (error) {
      if (disposed || seq !== loadSeq) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      panel.webview.html = errorDocument(message);
    }
  };

  const watchFile = (uri: vscode.Uri): void => {
    watcher?.dispose();
    const pattern = new vscode.RelativePattern(
      vscode.Uri.file(path.dirname(uri.fsPath)),
      globEscape(path.basename(uri.fsPath)),
    );
    watcher = vscode.workspace.createFileSystemWatcher(pattern);
    watcher.onDidChange(() => {
      if (reloadTimer) {
        clearTimeout(reloadTimer);
      }
      reloadTimer = setTimeout(() => {
        void load(uri);
      }, 150);
    });
  };

  panel.webview.onDidReceiveMessage(async (message: unknown) => {
    if (disposed) {
      return;
    }
    if (pick.handleWebviewMessage(message)) {
      return;
    }
    if (await copyElementReference(message, currentUri)) {
      return;
    }
    const result = await openFromHref(message, () => currentUri, load, (id) => {
      void panel.webview.postMessage({ type: 'scroll', id });
    });
    if (!result.ok && result.how !== 'ignored') {
      void vscode.window.showWarningMessage(result.how);
      return;
    }
  });

  panel.onDidChangeViewState(() => {
    if (panel.active) {
      claimActive(session);
      return;
    }
    releaseActive(session);
  });

  panel.onDidDispose(() => {
    disposed = true;
    pick.dispose();
    forgetHtmlPanel(session);
    releaseActive(session);
    if (reloadTimer) {
      clearTimeout(reloadTimer);
    }
    watcher?.dispose();
  });

  if (panel.active) {
    claimActive(session);
  }

  void load(initialUri);
  setTimeout(() => {
    if (!disposed && initialUri.scheme === 'file') {
      void pinHtmlPreviewIfNeeded(initialUri);
    }
  }, 0);
}

async function copyElementReference(message: unknown, currentUri: vscode.Uri): Promise<boolean> {
  if (!isCopyElementMessage(message)) {
    return false;
  }
  const text = formatElementReference({
    ...message,
    page: toStoredHtmlPath(currentUri.fsPath, workspaceRoots()),
  });
  if (!text) {
    void vscode.window.showWarningMessage('That element had no reference to copy.');
    return true;
  }
  try {
    await vscode.env.clipboard.writeText(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void vscode.window.showWarningMessage(`The element reference was not copied. ${reason}`);
    return true;
  }
  void vscode.window.showInformationMessage('Element reference copied. Paste it into chat.');
  return true;
}

export async function openFromHref(
  message: unknown,
  currentHtml: () => vscode.Uri,
  loadHtml: (uri: vscode.Uri, hash?: string) => Promise<void>,
  scrollTo?: (id: string) => void,
): Promise<LinkOpenResult> {
  if (!message || typeof message !== 'object') {
    return { ok: false, how: 'ignored' };
  }
  const body = message as { type?: unknown; href?: unknown };
  if (body.type !== 'open-link' || typeof body.href !== 'string') {
    return { ok: false, how: 'ignored' };
  }
  if (body.href.length > 8000) {
    return { ok: false, how: 'That link is too long to open.' };
  }

  const htmlUri = currentHtml();
  const hash = hashOf(body.href);
  const roots = workspaceRootPaths();
  const decision = decideLocalLink({
    htmlFileFsPath: htmlUri.fsPath,
    href: body.href,
    workspaceRoots: roots,
  });
  if (decision.action === 'ignore') {
    return { ok: false, how: 'ignored' };
  }
  if (decision.action === 'reject') {
    return {
      ok: false,
      how:
        decision.reason === 'outside-workspace'
          ? 'That link points outside the workspace, so it was not opened.'
          : 'That link does not point at a workspace file.',
    };
  }
  if (!staysInWorkspace(decision.fsPath, roots, realpathOrUndefined)) {
    return {
      ok: false,
      how: 'That link points outside the workspace, so it was not opened.',
    };
  }

  const target = vscode.Uri.file(decision.fsPath);
  let stat: vscode.FileStat;
  try {
    stat = await vscode.workspace.fs.stat(target);
  } catch {
    return { ok: false, how: `That file is not on disk: ${path.basename(decision.fsPath)}` };
  }
  if ((stat.type & vscode.FileType.Directory) !== 0) {
    return { ok: false, how: 'That link points at a folder.' };
  }

  return openWorkspaceFile(target, loadHtml, hash, htmlUri, scrollTo);
}

function hashOf(href: string): string {
  const index = href.indexOf('#');
  if (index < 0) {
    return '';
  }
  return href.slice(index);
}

async function openWorkspaceFile(
  uri: vscode.Uri,
  loadHtml: (uri: vscode.Uri, hash?: string) => Promise<void>,
  hash: string,
  currentHtml: vscode.Uri,
  scrollTo?: (id: string) => void,
): Promise<LinkOpenResult> {
  const ext = path.extname(uri.fsPath).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    const plan = htmlDocumentLinkPlan(currentHtml.fsPath, uri.fsPath, hash);
    if (plan === 'scroll') {
      const fragment = hash.startsWith('#') ? hash.slice(1) : '';
      if (scrollTo) {
        scrollTo(safeFragment(fragment));
        return { ok: true, how: 'html-panel-scroll' };
      }
    }
    if (plan === 'reload') {
      await loadHtml(uri, hash);
      return { ok: true, how: 'html-panel' };
    }
    await openHtmlInExtensionPanel(uri, hash);
    return { ok: true, how: 'html-panel-tab' };
  }
  if (ext === '.md') {
    return openMarkdownPreview(uri);
  }
  if (ext === '.pdf' || OPEN_WITH_DEFAULT_VIEWER.has(ext)) {
    await vscode.commands.executeCommand('vscode.open', uri, SAME_GROUP_TAB);
    return { ok: true, how: 'vscode.open' };
  }
  await vscode.window.showTextDocument(uri, { preview: false });
  return { ok: true, how: 'showTextDocument' };
}

export async function openMarkdownPreview(uri: vscode.Uri): Promise<LinkOpenResult> {
  let how = `vscode.openWith:${CURSOR_MARKDOWN_EDITOR_ID}`;
  try {
    const modeHow = await rememberRichMarkdownMode(uri);
    how = `${modeHow} then ${how}`;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    how = `${how} (mode left unchanged: ${reason})`;
  }

  try {
    await openCursorMarkdownEditor(uri);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await openMarkdownLikeExplorer(uri, SAME_GROUP_TAB);
    how = `vscode.open because vscode.openWith:${CURSOR_MARKDOWN_EDITOR_ID} failed (${reason}).`;
  }
  return { ok: true, how };
}

/**
 * Cursor keeps Preview vs Markdown per file in application storage.
 * Writing `rich` here happens before `openWith`. The editor then shows
 * Preview on the file-name tab. `markdownEditor.toggleMode` is not used:
 * it only runs while the rich pane is already active, and a later call
 * would switch Preview back to Markdown.
 */
async function rememberRichMarkdownMode(uri: vscode.Uri): Promise<string> {
  const id = uri.toString();
  try {
    const current = await vscode.commands.executeCommand(
      GET_MARKDOWN_MODE_STORAGE,
      MARKDOWN_MODE_STORAGE_KEY,
    );
    const map = parseMarkdownModeMap(current);
    map[id] = RICH_MARKDOWN_MODE;
    await vscode.commands.executeCommand(
      SET_MARKDOWN_MODE_STORAGE,
      MARKDOWN_MODE_STORAGE_KEY,
      map,
    );
    return `${SET_MARKDOWN_MODE_STORAGE}:${MARKDOWN_MODE_STORAGE_KEY}`;
  } catch {
    // A normal Cursor window rejects the dev storage command.
  }
  if (await rememberRichMarkdownModeInStorage(id)) {
    return `storage:${MARKDOWN_MODE_STORAGE_KEY}`;
  }
  throw new Error(`${SET_MARKDOWN_MODE_STORAGE} is not available in this window`);
}

async function rememberRichMarkdownModeInStorage(id: string): Promise<boolean> {
  if (!modeStorage || !modeDatabasePath || !fs.existsSync(modeDatabasePath)) {
    return false;
  }
  const current = readMarkdownModeMap(modeDatabasePath);
  current[id] = RICH_MARKDOWN_MODE;
  await modeStorage.setValue(true, MARKDOWN_MODE_STORAGE_KEY, current);
  return true;
}

function readMarkdownModeMap(databasePath: string): Record<string, string> {
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (filename: string, options?: { readOnly?: boolean }) => {
      prepare(sql: string): { get(key: string): { value?: string | Uint8Array } | undefined };
      close(): void;
    };
  };
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = database.prepare('SELECT value FROM ItemTable WHERE key = ?').get(MARKDOWN_MODE_STORAGE_KEY);
    if (!row || row.value == null) {
      return {};
    }
    const text = typeof row.value === 'string' ? row.value : Buffer.from(row.value).toString('utf8');
    return parseMarkdownModeMap(text);
  } finally {
    database.close();
  }
}

export function parseMarkdownModeMap(raw: unknown): Record<string, string> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, string>) };
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...(parsed as Record<string, string>) };
    }
  } catch {
    return {};
  }
  return {};
}

function openCursorMarkdownEditor(uri: vscode.Uri): Thenable<unknown> {
  return vscode.commands.executeCommand(
    'vscode.openWith',
    uri,
    CURSOR_MARKDOWN_EDITOR_ID,
    SAME_GROUP_TAB,
  );
}

async function openMarkdownLikeExplorer(
  uri: vscode.Uri,
  options: vscode.TextDocumentShowOptions,
): Promise<void> {
  try {
    await vscode.commands.executeCommand('vscode.open', uri, options);
  } catch {
    await vscode.window.showTextDocument(uri, options);
  }
}

function workspaceRootPaths(): string[] {
  return workspaceRoots().map((folder) => folder.fsPath);
}

function workspaceRoots(): WorkspaceRoot[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
    name: folder.name,
    fsPath: folder.uri.fsPath,
  }));
}

function resourceRoots(fileUri: vscode.Uri): vscode.Uri[] {
  const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri);
  const dir = vscode.Uri.file(path.dirname(fileUri.fsPath));
  return [...folders, dir];
}

function directoryBaseHref(webview: vscode.Webview, dir: vscode.Uri): string {
  const text = webview.asWebviewUri(dir).toString();
  return text.endsWith('/') ? text : `${text}/`;
}

function realpathOrUndefined(candidate: string): string | undefined {
  try {
    return fs.realpathSync(candidate);
  } catch {
    return undefined;
  }
}

function globEscape(name: string): string {
  return name.replace(/([*?[\]{}])/g, '[$1]');
}

export function injectPreviewDocument(
  html: string,
  baseHref: string,
  script: string,
  hash?: string,
): string {
  const scriptTag = `<script>${script}</script>${scrollSnippet(hash)}`;
  const hasBase = /<base\s/i.test(html);
  const baseTag = hasBase ? '' : `<base href="${escapeAttr(baseHref)}">`;
  const headInsert = `${baseTag}${scriptTag}`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${headInsert}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (match) => `${match}<head>${headInsert}</head>`);
  }
  return `<!DOCTYPE html><html><head>${headInsert}</head><body>${html}</body></html>`;
}

function errorDocument(message: string): string {
  return `<!DOCTYPE html><html><body style="background:#1e1e1e;color:#ccc;font-family:sans-serif;padding:16px">${escapeText(message)}</body></html>`;
}

function scrollSnippet(hash: string | undefined): string {
  if (!hash || !hash.startsWith('#') || hash === '#') {
    return '';
  }
  const id = safeFragment(hash.slice(1));
  if (!id) {
    return '';
  }
  const literal = JSON.stringify(id).replace(/</g, '\\u003c');
  return `<script>addEventListener('DOMContentLoaded',function(){var id=${literal};var el=document.getElementById(id)||document.getElementsByName(id)[0];if(el&&el.scrollIntoView)el.scrollIntoView();});</script>`;
}

function fragmentFromHash(hash: string | undefined): string {
  if (!hash || !hash.startsWith('#') || hash === '#') {
    return '';
  }
  return safeFragment(hash.slice(1));
}

function safeFragment(fragment: string): string {
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    decoded = fragment;
  }
  return decoded.replace(/[<>"'`\\]/g, '');
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
