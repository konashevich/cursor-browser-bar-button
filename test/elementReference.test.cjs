const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { formatElementReference, OUTER_HTML_CAP } = require('../out/elementReference.js');
const { PREVIEW_CLIENT_SCRIPT } = require('../out/previewClient.js');

test('formats page, title, tag, id, classes, path, and outerHTML', () => {
  const text = formatElementReference({
    page: 'docs/automation/diagrams/guardrails.html',
    title: 'Guardrails',
    tag: 'a',
    id: '',
    classes: '',
    path: 'html > body.vscode-dark > main > ul > li:nth-of-type(1) > a',
    outerHTML: '<a href="guardrails_discussion.txt">notes</a>',
  });
  assert.equal(
    text,
    [
      'page: docs/automation/diagrams/guardrails.html',
      'title: Guardrails',
      'tag: a',
      'id: (none)',
      'classes: (none)',
      'path: html > body.vscode-dark > main > ul > li:nth-of-type(1) > a',
      'outerHTML:',
      '<a href="guardrails_discussion.txt">notes</a>',
    ].join('\n'),
  );
});

test('an absolute page path is kept and a blank title is explicit', () => {
  const text = formatElementReference({
    page: '/tmp/outside.html',
    title: ' \n ',
    tag: 'section',
    id: 'fees',
    classes: 'card wide',
    path: 'body > main#content > section#fees.card.wide',
    outerHTML: '<section id="fees" class="card wide">Table</section>',
  });
  assert.equal(
    text,
    [
      'page: /tmp/outside.html',
      'title: (none)',
      'tag: section',
      'id: fees',
      'classes: card wide',
      'path: body > main#content > section#fees.card.wide',
      'outerHTML:',
      '<section id="fees" class="card wide">Table</section>',
    ].join('\n'),
  );
});

test('missing id and classes stay explicit', () => {
  const text = formatElementReference({
    page: 'notes/letter.html',
    title: 'Letter',
    tag: 'a',
    id: '',
    classes: '   ',
    path: 'body > a',
    outerHTML: '<a href="scan.pdf">scan</a>',
  });
  assert.equal(
    text,
    [
      'page: notes/letter.html',
      'title: Letter',
      'tag: a',
      'id: (none)',
      'classes: (none)',
      'path: body > a',
      'outerHTML:',
      '<a href="scan.pdf">scan</a>',
    ].join('\n'),
  );
});

test('outerHTML is capped at about 2 KB', () => {
  const html = `<p>${'a'.repeat(5000)}</p>`;
  const text = formatElementReference({
    page: 'notes/big.html',
    title: 'Big',
    tag: 'p',
    id: '',
    classes: '',
    path: 'body > p',
    outerHTML: html,
  });
  assert.equal(text.startsWith('page: notes/big.html\ntitle: Big\n'), true);
  const body = text.split('outerHTML:\n')[1];
  assert.equal(body.length, OUTER_HTML_CAP + 1);
  assert.equal(body.endsWith('…'), true);
  assert.equal(text.includes('a'.repeat(OUTER_HTML_CAP)), false);
});

test('a message with no tag is not copied', () => {
  assert.equal(formatElementReference({ tag: '  ', outerHTML: '<div></div>' }), null);
  assert.equal(formatElementReference({}), null);
});

test('preview script keeps link hand-off and takes pick mode from the host', () => {
  const pickListen = PREVIEW_CLIENT_SCRIPT.indexOf("window.addEventListener('click', onPickClick, true)");
  const linkListen = PREVIEW_CLIENT_SCRIPT.indexOf("document.addEventListener('click', onActivate, true)");
  assert.ok(pickListen >= 0);
  assert.ok(linkListen > pickListen);
  assert.equal(PREVIEW_CLIENT_SCRIPT.includes('Select element'), false);
  assert.equal(PREVIEW_CLIENT_SCRIPT.includes('Cancel select'), false);
  assert.equal(PREVIEW_CLIENT_SCRIPT.includes('bbb-picker-root'), true);
  assert.match(PREVIEW_CLIENT_SCRIPT, /set-picking/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /type: 'picking'/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /document\.title/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /key === 'Escape'/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /copy-element/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /type: 'open-link'/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /isWorkspacePdf/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /\.endsWith\('\.pdf'\)/);
  assert.equal(PREVIEW_CLIENT_SCRIPT.toLowerCase().includes('</script'), false);
  assert.equal(PREVIEW_CLIENT_SCRIPT.includes('/^\\s+|\\s+$/g'), true);
  assert.equal(PREVIEW_CLIENT_SCRIPT.includes('split(/\\s+/)'), true);
});

test('Select element sits on the editor title toolbar', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'),
  );
  const commands = new Map(manifest.contributes.commands.map((item) => [item.command, item]));
  const select = commands.get('editor.selectHtmlElement');
  const cancel = commands.get('editor.cancelSelectHtmlElement');
  assert.equal(select.title, 'Select element');
  assert.equal(select.icon, '$(inspect)');
  assert.equal(cancel.title, 'Cancel select');
  assert.match(select.enablement, /activeCustomEditorId == cursorBrowserBarButton.htmlPreview/);
  assert.match(select.enablement, /!cursorBrowserBarButton.elementPicking/);
  assert.match(cancel.enablement, /cursorBrowserBarButton.elementPicking/);
  const titleMenu = manifest.contributes.menus['editor/title'];
  const selectItem = titleMenu.find((item) => item.command === 'editor.selectHtmlElement');
  const cancelItem = titleMenu.find((item) => item.command === 'editor.cancelSelectHtmlElement');
  assert.equal(selectItem.group, 'navigation@2.4');
  assert.equal(cancelItem.group, 'navigation@2.4');
  assert.match(selectItem.when, /activeCustomEditorId == cursorBrowserBarButton.htmlPreview/);
  assert.match(cancelItem.when, /cursorBrowserBarButton.elementPicking/);
  const htmlItem = titleMenu.find((item) => item.command === 'editor.openHtmlInBrowser');
  const browserItem = titleMenu.find((item) => item.command === 'editor.openEmbeddedBrowser');
  assert.equal(htmlItem.group, 'navigation@2.1');
  assert.ok(browserItem.group.startsWith('navigation'));
  const print = commands.get('editor.printActiveDocument');
  const pdf = commands.get('editor.saveActiveDocumentPdf');
  assert.equal(print.title, 'Print');
  assert.deepEqual(print.icon, {
    light: 'media/printer-light.svg',
    dark: 'media/printer-dark.svg',
  });
  assert.equal(manifest.contributes.icons, undefined);
  for (const file of Object.values(print.icon)) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', file)));
  }
  assert.equal(pdf.title, 'PDF');
  assert.equal(pdf.icon, '$(file-pdf)');
  const printItem = titleMenu.find((item) => item.command === 'editor.printActiveDocument');
  const pdfItem = titleMenu.find((item) => item.command === 'editor.saveActiveDocumentPdf');
  assert.equal(printItem.group, 'navigation@2.3');
  assert.equal(pdfItem.group, 'navigation@2.2');
  assert.match(printItem.when, /activeCustomEditorId == cursorBrowserBarButton.htmlPreview/);
  assert.match(printItem.when, /resourceExtname == \.md/);
  assert.match(printItem.when, /resourceExtname == \.txt/);
  assert.equal(pdfItem.when, printItem.when);
  assert.match(selectItem.when, /activeCustomEditorId == cursorBrowserBarButton.htmlPreview/);
  assert.equal(/resourceExtname == \.md/.test(selectItem.when), false);
});
