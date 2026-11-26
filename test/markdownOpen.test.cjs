const assert = require('assert');
const Module = require('module');
const test = require('node:test');

const RICH = 'rich';
const RAW = 'raw';
const STORAGE_KEY = 'cursor/markdownEditorModePreferences';
const GET = 'workbench.action.devGetApplicationStorageForTesting';
const SET = 'workbench.action.devSetApplicationStorageForTesting';
const OPEN_WITH = 'vscode.openWith';
const TOGGLE = 'markdownEditor.toggleMode';
const VIEW = 'workbench.editor.markdown';

function createHost() {
  const modes = new Map();
  const calls = [];
  let active = null;

  function modeOf(uri) {
    return modes.get(uri.toString()) || RAW;
  }

  const vscode = {
    ViewColumn: { Active: -1, Beside: -2 },
    Uri: {
      file(fsPath) {
        return { fsPath, scheme: 'file', toString: () => `file://${fsPath}` };
      },
    },
    window: {
      get activeTextEditor() {
        return active && active.kind === 'text'
          ? { document: { uri: active.uri } }
          : undefined;
      },
      showTextDocument: async () => {},
    },
    commands: {
      async getCommands() {
        return [OPEN_WITH, TOGGLE, GET, SET, 'vscode.open'];
      },
      async executeCommand(command, ...args) {
        calls.push(command);
        if (command === GET) {
          return JSON.stringify(Object.fromEntries(modes));
        }
        if (command === SET) {
          const map = args[1];
          for (const [key, value] of Object.entries(map)) {
            modes.set(key, value);
          }
          return;
        }
        if (command === OPEN_WITH) {
          const uri = args[0];
          const viewType = args[1];
          const sampled = modeOf(uri);
          await Promise.resolve();
          if (viewType === VIEW && sampled === RICH) {
            active = { kind: 'markdown', uri };
          } else {
            active = { kind: 'text', uri };
          }
          return;
        }
        if (command === TOGGLE) {
          if (active && active.kind === 'markdown') {
            const next = modeOf(active.uri) === RICH ? RAW : RICH;
            modes.set(active.uri.toString(), next);
            active = { kind: next === RICH ? 'markdown' : 'text', uri: active.uri };
          }
        }
      },
    },
  };
  return { vscode, calls, modes, get active() { return active; } };
}

function loadPanel(vscode) {
  const original = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'vscode') {
      return vscode;
    }
    return original.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve('../out/htmlPanel.js')];
  try {
    return require('../out/htmlPanel.js');
  } finally {
    Module._load = original;
  }
}

async function openWithToggleRace(vscode, uri) {
  await vscode.commands.executeCommand(OPEN_WITH, uri, VIEW, { preview: false });
  const opening = vscode.commands.executeCommand(OPEN_WITH, uri, VIEW, { preview: false });
  const toggling = vscode.commands.executeCommand(TOGGLE, uri);
  await Promise.all([opening, toggling]);
}

test('the old toggle sequence leaves the Markdown source editor', async () => {
  const host = createHost();
  const uri = host.vscode.Uri.file('/tmp/note.md');
  await openWithToggleRace(host.vscode, uri);
  assert.strictEqual(host.active.kind, 'text');
  assert.ok(host.calls.includes(TOGGLE));
  assert.strictEqual(host.modes.get(uri.toString()), undefined);
});

test('setting rich before openWith shows Preview and does not toggle', async () => {
  const host = createHost();
  const { openMarkdownPreview } = loadPanel(host.vscode);
  const uri = host.vscode.Uri.file('/tmp/note.md');
  const result = await openMarkdownPreview(uri);
  assert.strictEqual(host.active.kind, 'markdown');
  assert.strictEqual(host.modes.get(uri.toString()), RICH);
  assert.deepStrictEqual(host.calls, [GET, SET, OPEN_WITH]);
  assert.ok(result.how.includes(SET));
  assert.ok(result.how.includes(OPEN_WITH));
  assert.ok(!result.how.includes(TOGGLE));
});

test('a stored map is kept when one file is set to rich', () => {
  const { parseMarkdownModeMap } = loadPanel(createHost().vscode);
  const parsed = parseMarkdownModeMap('{"file:///keep.md":"raw"}');
  parsed['file:///next.md'] = RICH;
  assert.strictEqual(parsed['file:///keep.md'], RAW);
  assert.strictEqual(parsed['file:///next.md'], RICH);
});
