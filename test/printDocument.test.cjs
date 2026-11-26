const assert = require('assert');
const Module = require('module');
const test = require('node:test');
const {
  absolutePathToFileUrl,
  chromiumCandidatePaths,
  chromiumCommandNames,
  chromiumDocumentPath,
  composeDocumentHtml,
  fileUrl,
  MARKDOWN_PREVIEW_VIEW_TYPE,
  markdownPreviewNeedsResource,
  needsFileAccess,
  pdfChromiumArgs,
  pdfSiblingPath,
  printChromiumArgs,
  printableKind,
  RICH_MARKDOWN_VIEW_TYPE,
  tabLabelMatchesFile,
} = require('../out/printDocument.js');

const HTML_PREVIEW = 'cursorBrowserBarButton.htmlPreview';

test('printable kind is the HTML panel, markdown, or text', () => {
  assert.strictEqual(
    printableKind({ viewType: HTML_PREVIEW, fsPath: '/work/report.html', htmlPreviewViewType: HTML_PREVIEW }),
    'html',
  );
  assert.strictEqual(
    printableKind({ fsPath: '/work/note.md', htmlPreviewViewType: HTML_PREVIEW }),
    'md',
  );
  assert.strictEqual(
    printableKind({ fsPath: '/work/plain.txt', htmlPreviewViewType: HTML_PREVIEW }),
    'txt',
  );
  assert.strictEqual(
    printableKind({ viewType: 'default', fsPath: '/work/report.html', htmlPreviewViewType: HTML_PREVIEW }),
    undefined,
  );
  assert.strictEqual(
    printableKind({ fsPath: '/work/scan.pdf', htmlPreviewViewType: HTML_PREVIEW }),
    undefined,
  );
  assert.strictEqual(
    printableKind({
      viewType: RICH_MARKDOWN_VIEW_TYPE,
      fsPath: '/work/note.md',
      htmlPreviewViewType: HTML_PREVIEW,
    }),
    'md',
  );
});

test('Preview markdown tab has no URI and still counts as markdown', () => {
  assert.strictEqual(
    markdownPreviewNeedsResource({
      viewType: RICH_MARKDOWN_VIEW_TYPE,
      label: 'probate-intake-workflow.md',
      hasUri: false,
    }),
    true,
  );
  assert.strictEqual(
    markdownPreviewNeedsResource({
      label: 'probate-intake-workflow.md',
      hasUri: false,
    }),
    true,
  );
  assert.strictEqual(
    markdownPreviewNeedsResource({
      viewType: RICH_MARKDOWN_VIEW_TYPE,
      label: 'probate-intake-workflow.md',
      hasUri: true,
    }),
    false,
  );
  assert.strictEqual(
    markdownPreviewNeedsResource({
      label: 'plain.txt',
      hasUri: false,
    }),
    false,
  );
  assert.strictEqual(
    markdownPreviewNeedsResource({
      label: 'note.md',
      hasUri: true,
    }),
    false,
  );
});

test('PDF path is the same folder and base name', () => {
  assert.strictEqual(pdfSiblingPath('/work/docs/report.html'), '/work/docs/report.pdf');
  assert.strictEqual(pdfSiblingPath('/work/docs/note.md'), '/work/docs/note.pdf');
  assert.strictEqual(pdfSiblingPath('/work/docs/plain.txt'), '/work/docs/plain.pdf');
});

test('file URL encodes spaces and keeps a Windows drive', () => {
  assert.strictEqual(absolutePathToFileUrl('/work/my report.html'), 'file:///work/my%20report.html');
  assert.strictEqual(absolutePathToFileUrl('C:\\matters\\note.md'), 'file:///C:/matters/note.md');
  assert.strictEqual(fileUrl('/work/docs'), 'file:///work/docs');
});

test('HTML PDF uses the original file; print and other kinds use the temp HTML', () => {
  assert.strictEqual(
    chromiumDocumentPath('html', 'pdf', '/work/report.html', '/tmp/document.html'),
    '/work/report.html',
  );
  assert.strictEqual(
    chromiumDocumentPath('html', 'print', '/work/report.html', '/tmp/document.html'),
    '/tmp/document.html',
  );
  assert.strictEqual(
    chromiumDocumentPath('md', 'pdf', '/work/note.md', '/tmp/document.html'),
    '/tmp/document.html',
  );
  assert.strictEqual(needsFileAccess('html', 'pdf'), false);
  assert.strictEqual(needsFileAccess('html', 'print'), true);
  assert.strictEqual(needsFileAccess('txt', 'pdf'), true);
});

test('PDF arguments are the headless Chromium command', () => {
  const args = pdfChromiumArgs('/work/report.html', '/work/report.pdf', false);
  assert.deepStrictEqual(args.slice(0, 3), ['--headless=new', '--disable-gpu', '--no-pdf-header-footer']);
  assert.ok(args.some((arg) => arg.startsWith('--print-to-pdf=/work/report.pdf')));
  assert.strictEqual(args.at(-1), 'file:///work/report.html');
  assert.ok(!args.includes('--disable-print-preview'));
  assert.ok(!args.some((arg) => arg.startsWith('--user-data-dir=')));
  const temp = pdfChromiumArgs('/tmp/document.html', '/work/note.pdf', true);
  assert.ok(temp.includes('--allow-file-access-from-files'));
});

test('Print arguments open the system dialog and do not write a PDF', () => {
  const args = printChromiumArgs('/tmp/document.html', '/tmp/profile', true);
  assert.ok(args.includes('--disable-print-preview'));
  assert.ok(!args.some((arg) => arg.includes('headless')));
  assert.ok(!args.some((arg) => arg.startsWith('--print-to-pdf')));
  assert.ok(!args.some((arg) => arg.includes('kiosk-printing')));
  assert.strictEqual(args.at(-1), 'file:///tmp/document.html');
});

test('Chromium lookup prefers Chromium, then Chrome, then Edge and Brave', () => {
  const linux = chromiumCandidatePaths('linux', {});
  assert.ok(linux[0].endsWith('/chromium'));
  assert.ok(linux.some((item) => item.includes('google-chrome')));
  assert.ok(linux.some((item) => item.includes('brave')));
  const windows = chromiumCandidatePaths('win32', {
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    LOCALAPPDATA: 'C:\\Users\\Alex\\AppData\\Local',
  });
  assert.ok(windows[0].endsWith('chrome.exe'));
  assert.ok(windows.some((item) => item.endsWith('msedge.exe')));
  assert.deepStrictEqual(chromiumCommandNames('win32'), ['chromium', 'chrome', 'msedge', 'brave']);
});

test('HTML print copy keeps CSS via a base URL and calls window.print', () => {
  const html = composeDocumentHtml({
    kind: 'html',
    sourceDir: '/work/docs',
    html: '<!DOCTYPE html><html><head><link rel="stylesheet" href="report.css"></head><body><h1>Report</h1></body></html>',
    forPrint: true,
  });
  assert.match(html, /<base href="file:\/\/\/work\/docs\/">/);
  assert.match(html, /window\.print\(\)/);
  assert.match(html, /report\.css/);
  const pdfCopy = composeDocumentHtml({
    kind: 'html',
    sourceDir: '/work/docs',
    html: '<!DOCTYPE html><html><head></head><body><h1>Report</h1></body></html>',
    forPrint: false,
  });
  assert.doesNotMatch(pdfCopy, /window\.print\(\)/);
});

test('Markdown PDF is the rendered preview, and text is the text', () => {
  const markdown = composeDocumentHtml({
    kind: 'md',
    sourceDir: '/work/docs',
    markdownHtml: '<h1>Intake</h1><p>Call the client.</p>',
    forPrint: false,
  });
  assert.match(markdown, /<h1>Intake<\/h1>/);
  assert.doesNotMatch(markdown, /^# Intake/m);
  assert.match(markdown, /<base href="file:\/\/\/work\/docs\/">/);
  const text = composeDocumentHtml({
    kind: 'txt',
    sourceDir: '/work/docs',
    text: 'Line one\n<script>alert(1)</script>',
    forPrint: true,
  });
  assert.match(text, /Line one\n&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(text, /white-space:\s*pre-wrap/);
  assert.match(text, /window\.print\(\)/);
});

test('tabLabelMatchesFile handles plain names, Preview prefix, and disambiguated labels', () => {
  assert.strictEqual(
    tabLabelMatchesFile('probate-intake-workflow.md', '/work/docs/probate-intake-workflow.md'),
    true,
  );
  assert.strictEqual(
    tabLabelMatchesFile(
      'Preview probate-intake-workflow.md',
      '/work/docs/probate-intake-workflow.md',
    ),
    true,
  );
  assert.strictEqual(
    tabLabelMatchesFile(
      'probate-intake-workflow.md — automation',
      '/work/docs/probate-intake-workflow.md',
    ),
    true,
  );
  assert.strictEqual(
    tabLabelMatchesFile('other.md', '/work/docs/probate-intake-workflow.md'),
    false,
  );
  assert.strictEqual(
    printableKind({
      viewType: MARKDOWN_PREVIEW_VIEW_TYPE,
      fsPath: '/work/note.md',
      htmlPreviewViewType: HTML_PREVIEW,
    }),
    'md',
  );
  assert.strictEqual(
    markdownPreviewNeedsResource({
      viewType: MARKDOWN_PREVIEW_VIEW_TYPE,
      label: 'Preview note.md',
      hasUri: false,
    }),
    true,
  );
});

function createMockUri(fsPath, scheme = 'file') {
  return {
    scheme,
    fsPath,
    path: fsPath,
    toString: () => `${scheme}://${fsPath}`,
  };
}

function loadPrintActions(vscodeMock) {
  const original = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'vscode') {
      return vscodeMock;
    }
    return original.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve('../out/htmlPanel.js')];
  delete require.cache[require.resolve('../out/printActions.js')];
  try {
    return require('../out/printActions.js');
  } finally {
    Module._load = original;
  }
}

function createPrintHost(options = {}) {
  let clipboardText = options.clipboardInitial ?? 'keep-me';
  const renderCalls = [];
  const openDocs = options.textDocuments ?? [];
  const visibleEditors = options.visibleTextEditors ?? [];
  const diskFiles = options.diskFiles ?? new Map();
  const activeTab = options.activeTab;

  class MockUri {
    constructor(scheme, fsPath) {
      this.scheme = scheme;
      this.fsPath = fsPath;
      this.path = fsPath;
    }
    toString() {
      return `${this.scheme}://${this.fsPath}`;
    }
    static file(fsPath) {
      return new MockUri('file', fsPath);
    }
    static from({ scheme, path: p }) {
      return new MockUri(scheme, p);
    }
    static parse(raw) {
      if (raw.startsWith('file://')) {
        return new MockUri('file', raw.slice('file://'.length));
      }
      return new MockUri('file', raw);
    }
  }

  const vscodeMock = {
    Uri: MockUri,
    TabInputCustom: class TabInputCustom {
      constructor(uri, viewType) {
        this.uri = uri;
        this.viewType = viewType;
      }
    },
    TabInputWebview: class TabInputWebview {
      constructor(viewType) {
        this.viewType = viewType;
      }
    },
    ViewColumn: { Active: -1, Beside: -2 },
    env: {
      clipboard: {
        async readText() {
          return clipboardText;
        },
        async writeText(text) {
          clipboardText = text;
        },
      },
    },
    window: {
      activeTextEditor: options.activeTextEditor,
      visibleTextEditors: visibleEditors,
      tabGroups: {
        activeTabGroup: {
          activeTab,
        },
      },
    },
    workspace: {
      textDocuments: openDocs,
      async openTextDocument(uri) {
        if (options.failOpenTextDocument) {
          throw new Error('openTextDocument unavailable');
        }
        const text = diskFiles.get(uri.fsPath) ?? '# Title\n\nBody';
        return {
          uri,
          getText: () => text,
        };
      },
      fs: {
        async stat(uri) {
          if (options.missingOnDisk && options.missingOnDisk.has(uri.fsPath)) {
            throw new Error('ENOENT');
          }
          return { type: 1 };
        },
        async readFile(uri) {
          const text = diskFiles.get(uri.fsPath) ?? '# Title\n\nBody';
          return Buffer.from(text, 'utf8');
        },
      },
    },
    commands: {
      async executeCommand(command, arg) {
        if (command === 'workbench.action.files.copyPathOfActiveFile') {
          if (options.copyPathResult !== undefined) {
            clipboardText = options.copyPathResult;
          }
          return;
        }
        if (command === 'markdown.api.render') {
          renderCalls.push(arg);
          if (options.onRender) {
            return options.onRender(arg);
          }
          // Mirror Cursor/VS Code markdown-language-features: non-string input
          // MUST be a TextDocument with `.uri.toString()` (passing a Uri throws!).
          if (typeof arg === 'string') {
            return `<p>${arg}</p>`;
          }
          const key = arg.uri.toString();
          return `<h1>${key}</h1><p>${arg.getText()}</p>`;
        }
        return undefined;
      },
    },
  };

  return {
    vscodeMock,
    renderCalls,
    getClipboard: () => clipboardText,
  };
}

test('renderMarkdownPreview passes a TextDocument (not bare Uri) to markdown.api.render', async () => {
  const mdPath = '/work/docs/probate-intake-workflow.md';
  const host = createPrintHost({
    diskFiles: new Map([[mdPath, '# Intake Workflow\n\nSteps here.']]),
  });
  const { renderMarkdownPreview } = loadPrintActions(host.vscodeMock);
  const uri = host.vscodeMock.Uri.file(mdPath);

  const html = await renderMarkdownPreview(uri);
  assert.match(html, /Intake Workflow/);
  assert.strictEqual(host.renderCalls.length, 1);
  // Must have `.uri` and `.getText`, NOT be a bare Uri (which lacks `.uri` and throws on `.uri.toString()`).
  assert.ok(host.renderCalls[0].uri, 'markdown.api.render must receive a TextDocument, not a Uri');
  assert.strictEqual(host.renderCalls[0].uri.fsPath, mdPath);
});

test('renderMarkdownPreview falls back to Markdown string if TextDocument render fails', async () => {
  const mdPath = '/work/docs/probate-intake-workflow.md';
  const host = createPrintHost({
    diskFiles: new Map([[mdPath, '# Fallback Heading']]),
    onRender(arg) {
      if (typeof arg !== 'string') {
        throw new Error("Cannot read properties of undefined (reading 'toString')");
      }
      return `<h1>${arg.replace(/^#\s*/, '')}</h1>`;
    },
  });
  const { renderMarkdownPreview } = loadPrintActions(host.vscodeMock);
  const uri = host.vscodeMock.Uri.file(mdPath);

  const html = await renderMarkdownPreview(uri);
  assert.strictEqual(html, '<h1>Fallback Heading</h1>');
  assert.strictEqual(host.renderCalls.length, 2);
  assert.strictEqual(typeof host.renderCalls[1], 'string');
});

test('activeTarget resolves Markdown Preview tab via command URI even with empty tab input', async () => {
  const mdPath = '/work/docs/probate-intake-workflow.md';
  const host = createPrintHost({
    activeTab: { label: 'probate-intake-workflow.md', input: undefined },
    activeTextEditor: undefined,
    copyPathResult: undefined, // clipboard copy fails
  });
  const { activeTarget } = loadPrintActions(host.vscodeMock);
  const resource = host.vscodeMock.Uri.file(mdPath);

  const target = await activeTarget(resource);
  assert.ok(target);
  assert.strictEqual(target.kind, 'md');
  assert.strictEqual(target.uri.fsPath, mdPath);
});

test('activeTarget resolves Markdown Preview tab via open textDocuments when clipboard copy fails', async () => {
  const mdPath = '/work/docs/probate-intake-workflow.md';
  const docUri = createMockUri(mdPath);
  const host = createPrintHost({
    activeTab: {
      label: 'probate-intake-workflow.md',
      input: { viewType: RICH_MARKDOWN_VIEW_TYPE },
    },
    activeTextEditor: undefined,
    copyPathResult: undefined, // simulates focus on toast / copyPath failing
    textDocuments: [{ uri: docUri, getText: () => '# Intake' }],
  });
  const { activeTarget } = loadPrintActions(host.vscodeMock);

  const target = await activeTarget();
  assert.ok(target);
  assert.strictEqual(target.kind, 'md');
  assert.strictEqual(target.uri.fsPath, mdPath);
  assert.strictEqual(host.getClipboard(), 'keep-me');
});

test('activeTarget resolves standard VS Code markdown.preview tab with Preview prefix', async () => {
  const mdPath = '/work/docs/probate-intake-workflow.md';
  const host = createPrintHost({
    activeTab: {
      label: 'Preview probate-intake-workflow.md',
      input: { viewType: MARKDOWN_PREVIEW_VIEW_TYPE },
    },
    activeTextEditor: undefined,
    copyPathResult: mdPath,
  });
  const { activeTarget } = loadPrintActions(host.vscodeMock);

  const target = await activeTarget();
  assert.ok(target);
  assert.strictEqual(target.kind, 'md');
  assert.strictEqual(target.uri.fsPath, mdPath);
});

test('activeTarget rejects plain text HTML editor even when command URI is passed', async () => {
  const htmlPath = '/work/docs/report.html';
  const host = createPrintHost({
    activeTab: {
      label: 'report.html',
      input: { uri: createMockUri(htmlPath) },
    },
  });
  const { activeTarget } = loadPrintActions(host.vscodeMock);

  const target = await activeTarget(host.vscodeMock.Uri.file(htmlPath));
  assert.strictEqual(target, undefined);
});
