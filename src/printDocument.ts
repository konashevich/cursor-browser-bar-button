import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

export type PrintableKind = 'html' | 'md' | 'txt';
export type DocumentMode = 'print' | 'pdf';

/**
 * Cursor’s file-name markdown tab (Preview | Markdown).
 * On Preview the workbench does not send a URI to the extension:
 * the tab input is empty and `activeTextEditor` is empty.
 */
export const RICH_MARKDOWN_VIEW_TYPE = 'workbench.editor.markdown';
export const MARKDOWN_PREVIEW_VIEW_TYPE = 'markdown.preview';

const PRINT_SCRIPT =
  '<script data-bbb-print="1">window.addEventListener("load",function(){setTimeout(function(){window.print();},50);});</script>';

/**
 * Editor title buttons. The HTML panel is the custom editor. A `.html` text
 * editor is not included: Select element, Print, and PDF stay off that tab.
 */
export function printableKind(input: {
  viewType?: string;
  fsPath?: string;
  htmlPreviewViewType: string;
}): PrintableKind | undefined {
  if (input.viewType === input.htmlPreviewViewType) {
    return 'html';
  }
  if (
    input.viewType === RICH_MARKDOWN_VIEW_TYPE ||
    input.viewType === MARKDOWN_PREVIEW_VIEW_TYPE
  ) {
    return 'md';
  }
  const ext = path.extname(input.fsPath || '').toLowerCase();
  if (ext === '.md') {
    return 'md';
  }
  if (ext === '.txt') {
    return 'txt';
  }
  return undefined;
}

/**
 * Preview has no tab URI. The label is still the file name (`note.md`) or
 * `Preview note.md`. A custom input for the same view type with a URI does
 * not need a lookup.
 */
export function markdownPreviewNeedsResource(input: {
  viewType?: string;
  label: string;
  hasUri: boolean;
}): boolean {
  if (
    input.viewType === RICH_MARKDOWN_VIEW_TYPE ||
    input.viewType === MARKDOWN_PREVIEW_VIEW_TYPE
  ) {
    return !input.hasUri;
  }
  if (input.hasUri) {
    return false;
  }
  return input.label.trim().toLowerCase().endsWith('.md');
}

/**
 * Match a tab label against a file path, allowing plain basenames (`note.md`),
 * VS Code's `Preview note.md`, and disambiguated labels (`note.md — folder`).
 */
export function tabLabelMatchesFile(label: string, fsPath: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) {
    return true;
  }
  const base = path.basename(fsPath);
  if (trimmed === base || trimmed === `Preview ${base}`) {
    return true;
  }
  return trimmed.startsWith(`${base} `) || trimmed.startsWith(`Preview ${base} `);
}

/** `<name>.pdf` beside the open file. The existing PDF at that path is replaced. */
export function pdfSiblingPath(fsPath: string): string {
  const directory = path.dirname(fsPath);
  const base = path.basename(fsPath, path.extname(fsPath));
  return path.join(directory, `${base}.pdf`);
}

/**
 * PDF of an HTML file prints that file. Print, and PDF of Markdown or text,
 * use a temporary HTML document so the source file stays unchanged.
 */
export function chromiumDocumentPath(
  kind: PrintableKind,
  mode: DocumentMode,
  originalFsPath: string,
  tempHtmlPath: string,
): string {
  if (mode === 'pdf' && kind === 'html') {
    return originalFsPath;
  }
  return tempHtmlPath;
}

/** A temporary HTML file loads CSS and images from the source folder. */
export function needsFileAccess(kind: PrintableKind, mode: DocumentMode): boolean {
  return !(mode === 'pdf' && kind === 'html');
}

export function absolutePathToFileUrl(resolved: string): string {
  const normalized = resolved.replace(/\\/g, '/');
  const drive = /^([A-Za-z]:)\/(.*)$/.exec(normalized);
  if (drive) {
    const rest = drive[2].split('/').filter(Boolean).map(encodeURIComponent).join('/');
    return rest ? `file:///${drive[1]}/${rest}` : `file:///${drive[1]}/`;
  }
  const rest = normalized.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `file:///${rest}`;
}

export function fileUrl(fsPath: string): string {
  return absolutePathToFileUrl(path.resolve(fsPath));
}

export function directoryFileUrl(dirFsPath: string): string {
  const url = fileUrl(dirFsPath);
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * Headless PDF command from the report skill. An empty browser profile is not
 * added: headless Brave does not finish one. HTML files omit the extra file-access flag.
 */
export function pdfChromiumArgs(
  htmlFsPath: string,
  pdfFsPath: string,
  allowFileAccess: boolean,
): string[] {
  const args = ['--headless=new', '--disable-gpu', '--no-pdf-header-footer'];
  if (allowFileAccess) {
    args.push('--allow-file-access-from-files');
  }
  args.push(`--print-to-pdf=${pdfFsPath}`, fileUrl(htmlFsPath));
  return args;
}

/**
 * Headed Chromium. `--disable-print-preview` opens the operating-system
 * print dialog. The page calls `window.print()` on load. This does not write a PDF.
 */
export function printChromiumArgs(
  htmlFsPath: string,
  userDataDir: string,
  allowFileAccess: boolean,
): string[] {
  const args = [
    `--user-data-dir=${userDataDir}`,
    '--disable-print-preview',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--new-window',
  ];
  if (allowFileAccess) {
    args.push('--allow-file-access-from-files');
  }
  args.push(fileUrl(htmlFsPath));
  return args;
}

export function chromiumCandidatePaths(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = env.LOCALAPPDATA || '';
    return [
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      localAppData ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
      path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      localAppData
        ? path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
        : '',
      path.join(programFiles, 'Chromium', 'Application', 'chrome.exe'),
    ].filter(Boolean);
  }
  return [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/brave-browser',
    '/opt/brave.com/brave/brave',
    '/usr/bin/microsoft-edge',
    '/usr/bin/microsoft-edge-stable',
  ];
}

export function chromiumCommandNames(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    return ['chromium', 'chrome', 'msedge', 'brave'];
  }
  return [
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
    'brave-browser',
    'microsoft-edge',
  ];
}

export function locateChromium(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (candidate: string) => boolean = fs.existsSync,
): string | undefined {
  for (const candidate of chromiumCandidatePaths(platform, env)) {
    if (exists(candidate)) {
      return candidate;
    }
  }
  const lookup = platform === 'win32' ? 'where' : 'which';
  for (const name of chromiumCommandNames(platform)) {
    try {
      const output = execFileSync(lookup, [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
      const found = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      if (found && exists(found)) {
        return found;
      }
    } catch {
      // This name is not on PATH.
    }
  }
  return undefined;
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

function insertAtHead(html: string, snippet: string): string {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${snippet}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (match) => `${match}<head>${snippet}</head>`);
  }
  return `<!DOCTYPE html><html><head>${snippet}</head><body>${html}</body></html>`;
}

/** Relative CSS and images keep working when the print copy lives in a temp folder. */
export function withBaseHref(html: string, sourceDirFsPath: string): string {
  const directoryUrl = directoryFileUrl(sourceDirFsPath);
  const existing = /<base\b[^>]*href\s*=\s*(['"])(.*?)\1/i.exec(html);
  if (existing) {
    const href = existing[2];
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      return html;
    }
    const resolved = new URL(href, directoryUrl).href;
    return html.replace(existing[0], `<base href="${escapeAttr(resolved)}">`);
  }
  return insertAtHead(html, `<base href="${escapeAttr(directoryUrl)}">`);
}

export function withPrintOnLoad(html: string): string {
  if (html.includes('data-bbb-print="1"')) {
    return html;
  }
  return insertAtHead(html, PRINT_SCRIPT);
}

export function textDocumentHtml(text: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Text</title>
<style>
  html, body { margin: 0; background: #fff; color: #111; }
  pre {
    font-family: Consolas, "Courier New", monospace;
    font-size: 12pt;
    line-height: 1.45;
    white-space: pre-wrap;
    word-wrap: break-word;
    margin: 1.4cm;
  }
</style>
</head>
<body><pre>${escapeHtml(text)}</pre></body>
</html>`;
}

function isFullDocument(html: string): boolean {
  const start = html.trim().slice(0, 300).toLowerCase();
  return start.startsWith('<!doctype') || start.startsWith('<html') || start.startsWith('<head');
}

/** Rendered Markdown preview body, with a readable print stylesheet. */
export function wrapPreviewHtml(markdownHtml: string, sourceDirFsPath: string): string {
  if (isFullDocument(markdownHtml)) {
    return withBaseHref(markdownHtml, sourceDirFsPath);
  }
  const body = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body {
    font-family: "Segoe UI", "Segoe WPC", sans-serif;
    font-size: 14px;
    line-height: 1.5;
    color: #1a1a1a;
    background: #fff;
    margin: 1.4cm;
  }
  pre, code { font-family: Consolas, "Courier New", monospace; }
  pre { background: #f4f6f8; padding: 12px; white-space: pre-wrap; }
  code { background: #f4f6f8; padding: 0.1em 0.3em; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #ccc; padding: 4px 8px; }
  img { max-width: 100%; }
  blockquote { margin-left: 0; padding-left: 1em; border-left: 4px solid #ddd; }
  a { color: #0b57d0; }
</style>
</head>
<body>
${markdownHtml}
</body>
</html>`;
  return withBaseHref(body, sourceDirFsPath);
}

export function composeDocumentHtml(input: {
  kind: PrintableKind;
  sourceDir: string;
  html?: string;
  markdownHtml?: string;
  text?: string;
  forPrint: boolean;
}): string {
  let document: string;
  if (input.kind === 'html') {
    document = withBaseHref(input.html || '', input.sourceDir);
  } else if (input.kind === 'md') {
    document = wrapPreviewHtml(input.markdownHtml || '', input.sourceDir);
  } else {
    document = textDocumentHtml(input.text || '');
  }
  return input.forPrint ? withPrintOnLoad(document) : document;
}
