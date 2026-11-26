import * as path from 'path';
import { fileURLToPath } from 'url';

export type LinkDecision =
  | { action: 'ignore' }
  | { action: 'reject'; reason: 'unresolved' | 'outside-workspace' }
  | { action: 'open'; fsPath: string };

const IGNORED_SCHEME = /^(https?|mailto|tel|data|javascript):/i;

/**
 * The same HTML file stays in its panel (scroll when the link has a fragment).
 * A different HTML file opens or reveals its own tab.
 */
export function htmlDocumentLinkPlan(
  currentFsPath: string,
  targetFsPath: string,
  hash: string,
): 'scroll' | 'reload' | 'tab' {
  const sameFile = path.resolve(currentFsPath) === path.resolve(targetFsPath);
  const fragment = hash.startsWith('#') ? hash.slice(1) : '';
  if (sameFile && fragment) {
    return 'scroll';
  }
  if (sameFile) {
    return 'reload';
  }
  return 'tab';
}

/**
 * Decide what a clicked href should do.
 * Relative links resolve against the HTML file's own folder.
 * http(s) and in-page hashes are left to the webview.
 * A file is openable only when the resolved path stays inside a workspace root.
 */
export function decideLocalLink(options: {
  htmlFileFsPath: string;
  href: string;
  workspaceRoots: string[];
}): LinkDecision {
  const href = options.href.trim();
  if (!href || href.startsWith('#') || href.startsWith('//') || IGNORED_SCHEME.test(href)) {
    return { action: 'ignore' };
  }

  const resolved = resolveHrefToFsPath(options.htmlFileFsPath, href);
  if (!resolved) {
    return { action: 'reject', reason: 'unresolved' };
  }
  if (!isInsideWorkspace(resolved, options.workspaceRoots)) {
    return { action: 'reject', reason: 'outside-workspace' };
  }
  return { action: 'open', fsPath: resolved };
}

/**
 * Lexical "no path escape" check. `candidate` and `workspaceRoots` are filesystem paths.
 * A sibling folder that only shares a prefix (`/work` vs `/work-extra`) is outside.
 */
export function isInsideWorkspace(candidate: string, workspaceRoots: string[]): boolean {
  const target = path.resolve(candidate);
  for (const root of workspaceRoots) {
    const base = path.resolve(root);
    if (target === base) {
      return true;
    }
    const prefix = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
    if (target.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

/**
 * When the file exists, its real path (after symlinks) must sit inside a real workspace root.
 * When it does not exist yet, the lexical path from `decideLocalLink` is the check.
 */
export function staysInWorkspace(
  fsPath: string,
  workspaceRoots: string[],
  realpath: (candidate: string) => string | undefined,
): boolean {
  const realFile = realpath(fsPath);
  if (realFile) {
    const realRoots = workspaceRoots.map((root) => realpath(root) ?? path.resolve(root));
    return isInsideWorkspace(realFile, realRoots);
  }
  return isInsideWorkspace(fsPath, workspaceRoots);
}

function resolveHrefToFsPath(htmlFileFsPath: string, href: string): string | undefined {
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(href);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === 'file') {
      return fileUrlToFsPath(href);
    }
    if (name === 'cursor' || name === 'vscode') {
      return editorUriToFsPath(href);
    }
    return undefined;
  }

  const bare = href.split('#')[0].split('?')[0];
  if (!bare) {
    return undefined;
  }

  let decoded = bare;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    decoded = bare;
  }
  decoded = decoded.replace(/\\/g, '/');
  if (!decoded || decoded.includes('\0')) {
    return undefined;
  }

  if (isAbsoluteFsPath(decoded)) {
    return path.normalize(decoded);
  }

  const htmlDir = path.dirname(path.resolve(htmlFileFsPath));
  return path.resolve(htmlDir, decoded);
}

function editorUriToFsPath(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }

  for (const key of ['file', 'url', 'path']) {
    const value = url.searchParams.get(key);
    if (!value) {
      continue;
    }
    if (/^file:/i.test(value)) {
      const fromFile = fileUrlToFsPath(value);
      if (fromFile) {
        return fromFile;
      }
    }
    const asPath = value.replace(/\\/g, '/');
    if (isAbsoluteFsPath(asPath)) {
      return path.normalize(asPath);
    }
  }

  if (url.hostname === 'file' || url.hostname === '') {
    const fromPath = pathnameToFsPath(url.pathname);
    if (fromPath) {
      return fromPath;
    }
  }

  const embedded = href.match(/file:\/\/[^\s"'<>]+/i);
  if (embedded) {
    return fileUrlToFsPath(embedded[0]);
  }

  return undefined;
}

function fileUrlToFsPath(href: string): string | undefined {
  try {
    const url = new URL(href);
    if (url.protocol !== 'file:') {
      return undefined;
    }
    return fileURLToPath(url);
  } catch {
    return undefined;
  }
}

function pathnameToFsPath(pathname: string): string | undefined {
  if (!pathname || pathname === '/') {
    return undefined;
  }
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = pathname;
  }
  if (/^\/[A-Za-z]:\//.test(decoded)) {
    decoded = decoded.slice(1);
  }
  if (!isAbsoluteFsPath(decoded)) {
    return undefined;
  }
  return path.normalize(decoded);
}

function isAbsoluteFsPath(candidate: string): boolean {
  return path.isAbsolute(candidate) || /^[A-Za-z]:[\\/]/.test(candidate);
}
