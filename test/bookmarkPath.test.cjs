const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isLocalHtmlBookmarkInput,
  resolveHtmlBookmarkInput,
  resolveStoredHtmlPath,
  toStoredHtmlPath,
} = require('../out/bookmarkPath.js');

const home = '/home/alex';

test('website bookmarks stay websites, including URLs that end in .html', () => {
  assert.equal(isLocalHtmlBookmarkInput('https://example.com/page.html'), false);
  assert.equal(isLocalHtmlBookmarkInput('http://127.0.0.1:3100/client/'), false);
  assert.equal(isLocalHtmlBookmarkInput('https://console.cloud.google.com/'), false);
});

test('a local html path, file URL, or home path is an HTML bookmark', () => {
  assert.equal(isLocalHtmlBookmarkInput('/work/docs/report.html'), true);
  assert.equal(isLocalHtmlBookmarkInput('docs/report.htm'), true);
  assert.equal(isLocalHtmlBookmarkInput('file:///work/docs/report.html'), true);
  assert.equal(isLocalHtmlBookmarkInput('~/notes/page.html'), true);
  assert.equal(isLocalHtmlBookmarkInput('C:\\docs\\a.html'), true);
  assert.equal(isLocalHtmlBookmarkInput('mailto:a.html'), false);
});

test('a file inside one workspace is stored relative to that workspace and opens back to the same path', () => {
  const roots = [{ name: 'work', fsPath: '/work' }];
  const exists = (fsPath) => fsPath === '/work/docs/report.html';
  assert.equal(
    resolveHtmlBookmarkInput('docs/report.html', roots, exists, home),
    '/work/docs/report.html',
  );
  assert.equal(toStoredHtmlPath('/work/docs/report.html', roots), 'docs/report.html');
  assert.equal(resolveStoredHtmlPath('docs/report.html', roots, home), '/work/docs/report.html');
});

test('a file inside a multi-root workspace is stored as folder name plus relative path', () => {
  const roots = [
    { name: 'app', fsPath: '/work/app' },
    { name: 'docs', fsPath: '/work/docs' },
  ];
  const exists = (fsPath) => fsPath === '/work/docs/guide/a.html';
  assert.equal(
    resolveHtmlBookmarkInput('guide/a.html', roots, exists, home),
    '/work/docs/guide/a.html',
  );
  assert.equal(toStoredHtmlPath('/work/docs/guide/a.html', roots), 'docs/guide/a.html');
  assert.equal(
    resolveStoredHtmlPath('docs/guide/a.html', roots, home),
    '/work/docs/guide/a.html',
  );
});

test('overlapping workspace roots keep the longer root', () => {
  const roots = [
    { name: 'work', fsPath: '/work' },
    { name: 'docs', fsPath: '/work/docs' },
  ];
  assert.equal(toStoredHtmlPath('/work/docs/a.html', roots), 'docs/a.html');
  assert.equal(resolveStoredHtmlPath('docs/a.html', roots, home), '/work/docs/a.html');
});

test('a file outside every workspace is stored as an absolute path', () => {
  const roots = [{ name: 'work', fsPath: '/work' }];
  const exists = (fsPath) => fsPath === '/other/page.html';
  assert.equal(
    resolveHtmlBookmarkInput('/other/page.html', roots, exists, home),
    '/other/page.html',
  );
  assert.equal(toStoredHtmlPath('/other/page.html', roots), '/other/page.html');
  assert.equal(resolveStoredHtmlPath('/other/page.html', [], home), '/other/page.html');
});

test('a file URL and a home path resolve when the file exists', () => {
  const roots = [{ name: 'work', fsPath: '/work' }];
  const exists = (fsPath) =>
    fsPath === '/work/docs/my page.html' || fsPath === '/home/alex/notes/page.html';
  assert.equal(
    resolveHtmlBookmarkInput('file:///work/docs/my%20page.html#top', roots, exists, home),
    '/work/docs/my page.html',
  );
  assert.equal(
    resolveHtmlBookmarkInput('~/notes/page.html', roots, exists, home),
    '/home/alex/notes/page.html',
  );
  assert.equal(toStoredHtmlPath('/home/alex/notes/page.html', roots), '/home/alex/notes/page.html');
});

test('a missing html file is not stored, and a relative bookmark needs a workspace to open', () => {
  const roots = [{ name: 'work', fsPath: '/work' }];
  assert.equal(resolveHtmlBookmarkInput('docs/missing.html', roots, () => false, home), undefined);
  assert.equal(resolveStoredHtmlPath('docs/missing.html', [], home), undefined);
});
