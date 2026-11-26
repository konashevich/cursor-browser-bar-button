const assert = require('assert');
const fs = require('fs');
const path = require('path');

exports.run = async function run() {
  const vscode = require('vscode');
  const extension = vscode.extensions.getExtension('oleksiiko.cursor-browser-bar-button');
  assert.ok(extension, 'Browser Bar Button is not loaded');
  await extension.activate();
  const { openMarkdownPreview } = require('../../out/htmlPanel.js');

  const filePath = path.join('/tmp/bbb-cursor-ws', `mode-${Date.now()}.md`);
  fs.writeFileSync(filePath, '# Preview check\n\nThis file should open on Preview.\n');
  const uri = vscode.Uri.file(filePath);
  const result = await openMarkdownPreview(uri);
  await new Promise((resolve) => setTimeout(resolve, 500));

  const editor = vscode.window.activeTextEditor;
  const activeText = editor ? editor.document.uri.toString() : '';
  const tab = vscode.window.tabGroups.activeTabGroup.tabs.find((item) => item.label === path.basename(filePath));
  const input = tab && tab.input;
  const isText = !!(vscode.TabInputText && input instanceof vscode.TabInputText);
  const report = {
    how: result.how,
    label: tab ? tab.label : '',
    activeText,
    source: activeText === uri.toString(),
    isText,
    groups: vscode.window.tabGroups.all.length,
  };
  fs.writeFileSync('/tmp/bbb-open-result.txt', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  assert.strictEqual(report.source, false, 'editor is the Markdown source text editor');
  assert.strictEqual(isText, false, 'tab input is the text editor');
  assert.strictEqual(report.label, path.basename(filePath));
  assert.ok(!report.label.startsWith('Preview '), 'tab title is the separate Preview pane');
  assert.strictEqual(report.groups, 1);
};
