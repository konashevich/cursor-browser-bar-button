const test = require('node:test');
const assert = require('node:assert/strict');
const {
  decideLocalLink,
  htmlDocumentLinkPlan,
  isInsideWorkspace,
  staysInWorkspace,
} = require('../out/linkResolver.js');

const root = '/work';
const html = '/work/docs/report.html';

function decide(href, workspaceRoots = [root], htmlFileFsPath = html) {
  return decideLocalLink({ htmlFileFsPath, href, workspaceRoots });
}

test('relative skill, note, html, and pdf resolve against the HTML file folder', () => {
  assert.deepEqual(decide('skills/foo/SKILL.md'), {
    action: 'open',
    fsPath: '/work/docs/skills/foo/SKILL.md',
  });
  assert.deepEqual(decide('notes/letter.txt'), {
    action: 'open',
    fsPath: '/work/docs/notes/letter.txt',
  });
  assert.deepEqual(decide('./pack/other.html'), {
    action: 'open',
    fsPath: '/work/docs/pack/other.html',
  });
  assert.deepEqual(decide('scan.pdf#page=2'), {
    action: 'open',
    fsPath: '/work/docs/scan.pdf',
  });
});

test('a relative link may climb inside the workspace and no further', () => {
  assert.deepEqual(decide('../notes/a.txt'), {
    action: 'open',
    fsPath: '/work/notes/a.txt',
  });
  assert.deepEqual(decide('../../outside.md'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
  assert.deepEqual(decide('skills/%2e%2e/%2e%2e/outside.md'), {
    action: 'open',
    fsPath: '/work/outside.md',
  });
  assert.deepEqual(decide('skills/%2e%2e/%2e%2e/%2e%2e/outside.md'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
  assert.deepEqual(decide('..\\..\\outside.md'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
});

test('a prefix lookalike of the workspace root is outside', () => {
  assert.equal(isInsideWorkspace('/work-extra/file.md', ['/work']), false);
  assert.deepEqual(decide('/work-extra/file.md'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
});

test('http and https links are left to the webview', () => {
  assert.deepEqual(decide('https://example.com/skills/foo/SKILL.md'), { action: 'ignore' });
  assert.deepEqual(decide('http://example.com/a'), { action: 'ignore' });
  assert.deepEqual(decide('#section'), { action: 'ignore' });
  assert.deepEqual(decide('mailto:lawyer@example.com'), { action: 'ignore' });
});

test('file, cursor, and vscode links open only inside the workspace', () => {
  assert.deepEqual(decide('file:///work/docs/skills/foo/SKILL.md'), {
    action: 'open',
    fsPath: '/work/docs/skills/foo/SKILL.md',
  });
  assert.deepEqual(decide('file:///etc/passwd'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
  assert.deepEqual(decide('cursor://file/work/docs/notes/letter.txt'), {
    action: 'open',
    fsPath: '/work/docs/notes/letter.txt',
  });
  assert.deepEqual(decide('vscode://file/work/docs/pack/other.html'), {
    action: 'open',
    fsPath: '/work/docs/pack/other.html',
  });
  assert.deepEqual(decide('vscode://file?path=/etc/passwd'), {
    action: 'reject',
    reason: 'outside-workspace',
  });
  assert.deepEqual(decide('cursor://command/do-something'), {
    action: 'reject',
    reason: 'unresolved',
  });
});

test('an empty workspace rejects local files', () => {
  assert.deepEqual(decide('skills/foo/SKILL.md', []), {
    action: 'reject',
    reason: 'outside-workspace',
  });
});

test('a second workspace root is allowed', () => {
  assert.deepEqual(
    decide('/other/pack/scan.pdf', ['/work', '/other']),
    { action: 'open', fsPath: '/other/pack/scan.pdf' },
  );
});

test('a symlink whose real path leaves the workspace is rejected', () => {
  const realpath = (candidate) => {
    if (candidate === '/work/docs/link.md') {
      return '/etc/passwd';
    }
    if (candidate === '/work') {
      return '/work';
    }
    return undefined;
  };
  assert.equal(staysInWorkspace('/work/docs/link.md', ['/work'], realpath), false);
  assert.equal(
    staysInWorkspace('/work/docs/missing.md', ['/work'], () => undefined),
    true,
  );
});

test('a different HTML file is its own tab; the same file scrolls or reloads', () => {
  assert.equal(htmlDocumentLinkPlan('/work/a.html', '/work/b.html', ''), 'tab');
  assert.equal(htmlDocumentLinkPlan('/work/a.html', '/work/b.html', '#part'), 'tab');
  assert.equal(htmlDocumentLinkPlan('/work/a.html', '/work/a.html', '#part'), 'scroll');
  assert.equal(htmlDocumentLinkPlan('/work/a.html', '/work/a.html', ''), 'reload');
  assert.equal(
    htmlDocumentLinkPlan('/work/docs/a.html', '/work/docs/../docs/a.html', '#x'),
    'scroll',
  );
});
