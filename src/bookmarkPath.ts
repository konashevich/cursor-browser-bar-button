import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';

export interface WorkspaceRoot {
  name: string;
  fsPath: string;
}

const HTML_EXT = /\.html?$/i;

/**
 * True when the bookmark target is a local `.html` / `.htm` file
 * (absolute path, `file:` URL, `~/…`, or a workspace-relative path).
 * `http:` and `https:` stay website bookmarks even when the path ends in `.html`.
 */
export function isLocalHtmlBookmarkInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) {
    return false;
  }
  if (/^file:/i.test(trimmed)) {
    const fsPath = fileUrlToFsPath(trimmed);
    return !!fsPath && HTML_EXT.test(fsPath);
  }
  if (hasNonFileScheme(trimmed)) {
    return false;
  }
  return HTML_EXT.test(stripDecorations(trimmed));
}

/**
 * Resolve a pasted path or `file:` URL to an existing HTML file.
 * Workspace-relative paths are tried against each workspace root.
 */
export function resolveHtmlBookmarkInput(
  value: string,
  roots: WorkspaceRoot[],
  exists: (fsPath: string) => boolean,
  home: string = os.homedir(),
): string | undefined {
  const candidate = localHtmlFsCandidate(value, home);
  if (!candidate) {
    return undefined;
  }
  if (isAbsoluteFsPath(candidate)) {
    const normalized = normalizeAbsolute(candidate);
    return exists(normalized) ? normalized : undefined;
  }
  return candidatePaths(candidate, roots).find((item) => exists(item));
}

/**
 * Path written into bookmark storage.
 * Inside one workspace folder: path relative to that folder.
 * Inside a multi-root workspace: `folderName/relative`.
 * Otherwise the absolute path.
 */
export function toStoredHtmlPath(fsPath: string, roots: WorkspaceRoot[]): string {
  const resolved = isAbsoluteFsPath(fsPath) ? normalizeAbsolute(fsPath) : path.resolve(fsPath);
  let best: { name: string; relative: string; rootLength: number } | undefined;
  for (const root of roots) {
    const base = path.resolve(root.fsPath);
    const rel = path.relative(base, resolved);
    if (!rel || rel.split(path.sep).includes('..') || path.isAbsolute(rel)) {
      continue;
    }
    const rootLength = base.length;
    if (!best || rootLength > best.rootLength) {
      best = {
        name: root.name,
        relative: rel.split(path.sep).join('/'),
        rootLength,
      };
    }
  }
  if (!best) {
    return resolved;
  }
  if (roots.length === 1) {
    return best.relative;
  }
  return `${best.name}/${best.relative}`;
}

/**
 * Turn a stored HTML bookmark back into a filesystem path.
 * Does not check that the file is still on disk.
 */
export function resolveStoredHtmlPath(
  stored: string,
  roots: WorkspaceRoot[],
  home: string = os.homedir(),
): string | undefined {
  const candidate = localHtmlFsCandidate(stored, home);
  if (!candidate) {
    return undefined;
  }
  if (isAbsoluteFsPath(candidate)) {
    return normalizeAbsolute(candidate);
  }
  if (roots.length > 1) {
    const qualified = qualifiedPaths(candidate, roots);
    if (qualified.length > 0) {
      return qualified[0];
    }
  }
  if (roots.length === 0) {
    return undefined;
  }
  return path.resolve(roots[0].fsPath, candidate);
}

function hasNonFileScheme(value: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(value)) {
    return false;
  }
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
}

function stripDecorations(value: string): string {
  return value.split('#')[0].split('?')[0];
}

function fileUrlToFsPath(href: string): string | undefined {
  try {
    const url = new URL(stripDecorations(href));
    if (url.protocol !== 'file:') {
      return undefined;
    }
    return fileURLToPath(url);
  } catch {
    return undefined;
  }
}

function expandHome(value: string, home: string): string {
  if (value === '~') {
    return home;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(home, value.slice(2));
  }
  return value;
}

function isAbsoluteFsPath(candidate: string): boolean {
  return path.isAbsolute(candidate) || /^[A-Za-z]:[\\/]/.test(candidate);
}

function normalizeAbsolute(candidate: string): string {
  if (/^[A-Za-z]:[\\/]/.test(candidate)) {
    return path.win32.normalize(candidate);
  }
  return path.resolve(candidate);
}

function localHtmlFsCandidate(value: string, home: string): string | undefined {
  const trimmed = value.trim();
  if (!isLocalHtmlBookmarkInput(trimmed)) {
    return undefined;
  }
  if (/^file:/i.test(trimmed)) {
    return fileUrlToFsPath(trimmed);
  }
  const bare = expandHome(stripDecorations(trimmed), home);
  if (/^[A-Za-z]:[\\/]/.test(bare)) {
    return path.win32.normalize(bare);
  }
  if (path.isAbsolute(bare)) {
    return path.resolve(bare);
  }
  return bare.replace(/\\/g, '/').replace(/^\.\//, '');
}

function qualifiedPaths(relative: string, roots: WorkspaceRoot[]): string[] {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '');
  const slash = normalized.indexOf('/');
  if (slash <= 0) {
    return [];
  }
  const head = normalized.slice(0, slash);
  const rest = normalized.slice(slash + 1);
  if (!rest) {
    return [];
  }
  const list: string[] = [];
  for (const root of roots) {
    if (root.name === head) {
      list.push(path.resolve(root.fsPath, rest));
    }
  }
  return list;
}

function candidatePaths(relative: string, roots: WorkspaceRoot[]): string[] {
  const normalized = relative.replace(/\\/g, '/').replace(/^\.\//, '');
  const list = qualifiedPaths(normalized, roots);
  for (const root of roots) {
    const full = path.resolve(root.fsPath, normalized);
    if (!list.includes(full)) {
      list.push(full);
    }
  }
  return list;
}
