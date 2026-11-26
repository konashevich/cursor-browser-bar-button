import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { activeHtmlPanelUri, HTML_PREVIEW_VIEW_TYPE } from './htmlPanel';
import {
  chromiumDocumentPath,
  composeDocumentHtml,
  locateChromium,
  MARKDOWN_PREVIEW_VIEW_TYPE,
  markdownPreviewNeedsResource,
  needsFileAccess,
  pdfChromiumArgs,
  pdfSiblingPath,
  printableKind,
  printChromiumArgs,
  RICH_MARKDOWN_VIEW_TYPE,
  tabLabelMatchesFile,
  type DocumentMode,
  type PrintableKind,
} from './printDocument';

const MISSING_BROWSER = 'Print and PDF need Chrome, Edge, Brave, or Chromium on this computer.';

export type Target = {
  kind: PrintableKind;
  uri: vscode.Uri;
};

export async function printActiveEditor(resource?: unknown): Promise<void> {
  const target = await activeTarget(resource);
  if (!target) {
    void vscode.window.showWarningMessage(
      'Print works on the HTML panel, a Markdown file, or a text file.',
    );
    return;
  }
  if (target.uri.scheme !== 'file') {
    void vscode.window.showWarningMessage('Save the file, then print it.');
    return;
  }
  const binary = locateChromium();
  if (!binary) {
    void vscode.window.showWarningMessage(MISSING_BROWSER);
    return;
  }

  let tempDir: string | undefined;
  let userDataDir: string | undefined;
  try {
    const prepared = await prepareHtml(target, 'print');
    tempDir = prepared.tempDir;
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbb-print-profile-'));
    const htmlPath = chromiumDocumentPath(target.kind, 'print', target.uri.fsPath, prepared.htmlPath);
    const child = spawn(
      binary,
      printChromiumArgs(htmlPath, userDataDir, needsFileAccess(target.kind, 'print')),
      { stdio: 'ignore' },
    );
    const profile = userDataDir;
    const scratch = tempDir;
    userDataDir = undefined;
    tempDir = undefined;
    let reported = false;
    const fail = (): void => {
      if (reported) {
        return;
      }
      reported = true;
      removeQuiet(scratch);
      removeQuiet(profile);
      void vscode.window.showWarningMessage('Print did not open.');
    };
    child.on('error', fail);
    child.on('exit', (code) => {
      removeQuiet(scratch);
      removeQuiet(profile);
      if (code && code !== 0) {
        fail();
      }
    });
  } catch (error) {
    removeQuiet(tempDir);
    removeQuiet(userDataDir);
    void vscode.window.showWarningMessage(`Print did not open. ${shortError(error)}`);
  }
}

export async function saveActiveEditorPdf(resource?: unknown): Promise<void> {
  const target = await activeTarget(resource);
  if (!target) {
    void vscode.window.showWarningMessage(
      'PDF works on the HTML panel, a Markdown file, or a text file.',
    );
    return;
  }
  if (target.uri.scheme !== 'file') {
    void vscode.window.showWarningMessage('Save the file, then save the PDF beside it.');
    return;
  }
  const binary = locateChromium();
  if (!binary) {
    void vscode.window.showWarningMessage(MISSING_BROWSER);
    return;
  }

  const outPath = pdfSiblingPath(target.uri.fsPath);
  try {
    await vscode.workspace.fs.stat(vscode.Uri.file(path.dirname(outPath)));
  } catch {
    void vscode.window.showWarningMessage('That folder is not on disk, so the PDF was not saved.');
    return;
  }

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Saving PDF' },
    async () => {
      let tempDir: string | undefined;
      try {
        const prepared = await prepareHtml(target, 'pdf');
        tempDir = prepared.tempDir;
        const htmlPath = chromiumDocumentPath(
          target.kind,
          'pdf',
          target.uri.fsPath,
          prepared.htmlPath,
        );
        await runChromium(
          binary,
          pdfChromiumArgs(htmlPath, outPath, needsFileAccess(target.kind, 'pdf')),
        );
        const written = fs.statSync(outPath);
        if (!written.isFile() || written.size <= 0) {
          throw new Error('Chromium did not write the PDF.');
        }
        void vscode.window.showInformationMessage(`PDF saved: ${outPath}`);
      } catch (error) {
        void vscode.window.showWarningMessage(`PDF was not saved. ${shortError(error)}`);
      } finally {
        removeQuiet(tempDir);
      }
    },
  );
}

export async function activeTarget(resource?: unknown): Promise<Target | undefined> {
  const tab = vscode.window.tabGroups.activeTabGroup?.activeTab;
  const input = tab?.input;
  const viewType = viewTypeOf(input);
  const commandUri = asUri(resource);
  const tabUri = uriFromTab(input);
  if (viewType === HTML_PREVIEW_VIEW_TYPE) {
    const live = activeHtmlPanelUri();
    const uri = live ?? commandUri ?? tabUri;
    return uri ? { kind: 'html', uri } : undefined;
  }
  if (commandUri) {
    const kind = printableKind({
      viewType,
      fsPath: commandUri.fsPath,
      htmlPreviewViewType: HTML_PREVIEW_VIEW_TYPE,
    });
    if (kind) {
      return { kind, uri: commandUri };
    }
  }
  if (
    (viewType === RICH_MARKDOWN_VIEW_TYPE || viewType === MARKDOWN_PREVIEW_VIEW_TYPE) &&
    tabUri
  ) {
    return { kind: 'md', uri: tabUri };
  }
  // Preview (`workbench.editor.markdown`) is not a text editor. Cursor sends
  // that tab with an empty input, so `activeTextEditor` is not this file.
  if (
    markdownPreviewNeedsResource({
      viewType,
      label: tab?.label ?? '',
      hasUri: !!tabUri,
    })
  ) {
    const label = (tab?.label ?? '').trim();
    const copiedUri = await uriOfActiveEditor();
    if (
      copiedUri &&
      path.extname(copiedUri.fsPath).toLowerCase() === '.md' &&
      tabLabelMatchesFile(label, copiedUri.fsPath)
    ) {
      return { kind: 'md', uri: copiedUri };
    }
    const openDocUri = findOpenMarkdownUriByLabel(label);
    if (openDocUri) {
      return { kind: 'md', uri: openDocUri };
    }
    return undefined;
  }
  const uri = tabUri ?? vscode.window.activeTextEditor?.document.uri;
  if (!uri) {
    return undefined;
  }
  const kind = printableKind({
    viewType,
    fsPath: uri.fsPath,
    htmlPreviewViewType: HTML_PREVIEW_VIEW_TYPE,
  });
  return kind ? { kind, uri } : undefined;
}

function findOpenMarkdownUriByLabel(label: string): vscode.Uri | undefined {
  if (!label) {
    return undefined;
  }
  const matches: vscode.Uri[] = [];
  const seen = new Set<string>();
  const consider = (uri: vscode.Uri | undefined): void => {
    if (!uri || uri.scheme !== 'file') {
      return;
    }
    if (path.extname(uri.fsPath).toLowerCase() !== '.md') {
      return;
    }
    if (!tabLabelMatchesFile(label, uri.fsPath)) {
      return;
    }
    const key = uri.toString();
    if (!seen.has(key)) {
      seen.add(key);
      matches.push(uri);
    }
  };
  for (const editor of vscode.window.visibleTextEditors ?? []) {
    consider(editor.document.uri);
  }
  for (const doc of vscode.workspace.textDocuments ?? []) {
    consider(doc.uri);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

function viewTypeOf(input: unknown): string | undefined {
  if (
    (vscode.TabInputCustom && input instanceof vscode.TabInputCustom) ||
    (vscode.TabInputWebview && input instanceof vscode.TabInputWebview)
  ) {
    return input.viewType;
  }
  if (!input || typeof input !== 'object' || !('viewType' in input)) {
    return undefined;
  }
  const viewType = (input as { viewType?: unknown }).viewType;
  return typeof viewType === 'string' ? viewType : undefined;
}

function uriFromTab(input: unknown): vscode.Uri | undefined {
  if (!input || typeof input !== 'object') {
    return undefined;
  }
  const candidate = input as { uri?: unknown; resource?: unknown; resourceUri?: unknown };
  return asUri(candidate.uri) ?? asUri(candidate.resource) ?? asUri(candidate.resourceUri);
}

function asUri(value: unknown): vscode.Uri | undefined {
  if (vscode.Uri && value instanceof vscode.Uri) {
    return value;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const candidate = value as { scheme?: unknown; path?: unknown; fsPath?: unknown };
  if (
    typeof candidate.scheme === 'string' &&
    candidate.scheme !== 'file' &&
    typeof candidate.path === 'string'
  ) {
    return vscode.Uri.from({ scheme: candidate.scheme, path: candidate.path });
  }
  if (typeof candidate.fsPath === 'string' && candidate.fsPath) {
    return vscode.Uri.file(candidate.fsPath);
  }
  if (typeof candidate.scheme === 'string' && typeof candidate.path === 'string') {
    return vscode.Uri.from({ scheme: candidate.scheme, path: candidate.path });
  }
  return undefined;
}

/**
 * The workbench still has the Preview tab’s file. Copy Path reads that
 * resource. The previous clipboard text is put back.
 */
async function uriOfActiveEditor(): Promise<vscode.Uri | undefined> {
  let previous = '';
  try {
    previous = await vscode.env.clipboard.readText();
  } catch {
    previous = '';
  }
  const marker = `bbb-path-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await vscode.env.clipboard.writeText(marker);
    await vscode.commands.executeCommand('workbench.action.files.copyPathOfActiveFile');
    const copied = (await vscode.env.clipboard.readText()).replace(/\r/g, '').trim();
    const line = copied.split('\n')[0]?.trim() ?? '';
    if (!line || line === marker) {
      return undefined;
    }
    const uri = line.startsWith('file://') ? vscode.Uri.parse(line) : vscode.Uri.file(line);
    try {
      await vscode.workspace.fs.stat(uri);
    } catch {
      return undefined;
    }
    return uri;
  } catch {
    return undefined;
  } finally {
    try {
      await vscode.env.clipboard.writeText(previous);
    } catch {
      // The path lookup already finished.
    }
  }
}

async function prepareHtml(
  target: Target,
  mode: DocumentMode,
): Promise<{ htmlPath: string; tempDir?: string }> {
  if (mode === 'pdf' && target.kind === 'html') {
    return { htmlPath: target.uri.fsPath };
  }
  const sourceDir = path.dirname(target.uri.fsPath);
  let html: string;
  let markdownHtml: string | undefined;
  let text: string | undefined;
  if (target.kind === 'html') {
    html = await readDisk(target.uri);
  } else if (target.kind === 'md') {
    markdownHtml = await renderMarkdownPreview(target.uri);
    html = '';
  } else {
    text = await readEditorText(target.uri);
    html = '';
  }
  const document = composeDocumentHtml({
    kind: target.kind,
    sourceDir,
    html,
    markdownHtml,
    text,
    forPrint: mode === 'print',
  });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbb-doc-'));
  const htmlPath = path.join(tempDir, 'document.html');
  fs.writeFileSync(htmlPath, document, 'utf8');
  return { htmlPath, tempDir };
}

async function readDisk(uri: vscode.Uri): Promise<string> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  return new TextDecoder('utf-8').decode(bytes);
}

async function openDocumentFor(uri: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const key = uri.toString();
  const open = (vscode.workspace.textDocuments ?? []).find(
    (doc) => doc.uri.toString() === key,
  );
  if (open) {
    return open;
  }
  try {
    return await vscode.workspace.openTextDocument(uri);
  } catch {
    return undefined;
  }
}

async function readEditorText(uri: vscode.Uri): Promise<string> {
  const doc = await openDocumentFor(uri);
  if (doc) {
    return doc.getText();
  }
  return readDisk(uri);
}

/**
 * `markdown.api.render` expects a `vscode.TextDocument` or a Markdown `string`
 * (passing a `vscode.Uri` throws `Cannot read properties of undefined (reading 'toString')`
 * inside `markdown-language-features` when it accesses `document.uri.toString()`).
 */
export async function renderMarkdownPreview(uri: vscode.Uri): Promise<string> {
  const doc = await openDocumentFor(uri);
  let lastError: unknown;

  if (doc) {
    try {
      const result = await vscode.commands.executeCommand('markdown.api.render', doc);
      const html = htmlFromRender(result);
      if (html !== undefined && (html.trim() || !doc.getText().trim())) {
        return html;
      }
    } catch (error) {
      lastError = error;
    }
  }

  let markdownText: string;
  try {
    markdownText = doc ? doc.getText() : await readDisk(uri);
  } catch (error) {
    throw new Error(`Could not render the Markdown preview. ${shortError(error)}`);
  }

  try {
    const result = await vscode.commands.executeCommand('markdown.api.render', markdownText);
    const html = htmlFromRender(result);
    if (html !== undefined && (html.trim() || !markdownText.trim())) {
      return html;
    }
  } catch (error) {
    lastError = error;
  }

  if (lastError) {
    throw new Error(`Could not render the Markdown preview. ${shortError(lastError)}`);
  }
  throw new Error('Could not render the Markdown preview.');
}

function htmlFromRender(result: unknown): string | undefined {
  if (typeof result === 'string') {
    return result;
  }
  if (result && typeof result === 'object' && 'html' in result) {
    const html = (result as { html?: unknown }).html;
    if (typeof html === 'string') {
      return html;
    }
  }
  return undefined;
}

function runChromium(binary: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let settled = false;
    const finish = (error?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (error) {
        reject(error);
        return;
      }
      resolve();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('Chromium did not finish writing the PDF.'));
    }, 45000);
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 8000) {
        stderr += chunk.toString();
      }
    });
    child.on('error', (error) => finish(error));
    child.on('exit', (code) => {
      if (code === 0) {
        finish();
        return;
      }
      const tail = stderr
        .trim()
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-4)
        .join(' ');
      finish(new Error(tail || `Chromium exited with code ${code}`));
    });
  });
}

function removeQuiet(target: string | undefined): void {
  if (!target) {
    return;
  }
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    // The browser may still be releasing the folder.
  }
}

function shortError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const line = text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(-1)[0] || 'Unknown error';
  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
}
