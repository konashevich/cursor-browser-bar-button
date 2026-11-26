const test = require('node:test');
const assert = require('node:assert/strict');
const { PickController, PICK_RETRY_MS, PICK_MAX_RETRIES } = require('../out/pickController.js');
const { PREVIEW_CLIENT_SCRIPT } = require('../out/previewClient.js');

/** Manual clock so retries run without waiting. */
function fakeTimers() {
  const queue = [];
  let next = 1;
  return {
    set(callback) {
      const id = next++;
      queue.push({ id, callback });
      return id;
    },
    clear(id) {
      const index = queue.findIndex((item) => item.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    pending: () => queue.length,
    fire() {
      const item = queue.shift();
      if (item) item.callback();
    },
  };
}

/**
 * Stand-in for the page script. It follows the same rules as
 * PREVIEW_CLIENT_SCRIPT: ignore a lower epoch, apply the state, answer with
 * a `picking` message, and say `ready` once its script runs.
 */
class FakeWebview {
  constructor(controller) {
    this.controller = controller;
    this.picking = false;
    this.pickEpoch = 0;
    this.loaded = false;
    this.dropped = 0;
    this.dropNext = 0;
  }
  receive(message) {
    if (!this.loaded || this.dropNext > 0) {
      if (this.dropNext > 0) this.dropNext -= 1;
      this.dropped += 1;
      return;
    }
    if (message.type !== 'set-picking') return;
    if (typeof message.epoch === 'number') {
      if (message.epoch < this.pickEpoch) return;
      this.pickEpoch = message.epoch;
    }
    this.picking = !!message.on;
    this.controller.handleWebviewMessage({ type: 'picking', on: this.picking, epoch: this.pickEpoch });
  }
  loadScript() {
    this.loaded = true;
    this.controller.handleWebviewMessage({ type: 'ready' });
  }
  userEscape() {
    this.picking = false;
    this.controller.handleWebviewMessage({ type: 'picking', on: false, epoch: this.pickEpoch });
  }
}

function openPanel() {
  const timers = fakeTimers();
  const posted = [];
  const contexts = [];
  let view;
  const controller = new PickController(
    (message) => {
      posted.push(message);
      view.receive(message);
    },
    (on) => contexts.push(on),
    timers,
  );
  view = new FakeWebview(controller);
  return { controller, view, posted, contexts, timers };
}

test('first toggle after a fresh panel open turns pick mode on in page and toolbar', () => {
  const { controller, view, posted, contexts } = openPanel();
  controller.reset(); // load() posts before the page script exists
  view.loadScript(); // script runs later and says ready
  controller.request(true);
  assert.equal(view.picking, true);
  assert.equal(controller.on, true);
  assert.equal(controller.confirmed, true);
  assert.deepEqual(posted[posted.length - 1], { type: 'set-picking', on: true, epoch: controller.epoch });
  assert.equal(contexts[contexts.length - 1], true);
});

test('second toggle turns pick mode off, and the next first toggle turns it on again', () => {
  const { controller, view, contexts } = openPanel();
  controller.reset();
  view.loadScript();
  controller.request(true);
  assert.equal(view.picking, true);
  controller.request(false);
  assert.equal(view.picking, false);
  assert.equal(controller.on, false);
  assert.equal(contexts[contexts.length - 1], false);
  controller.request(true);
  assert.equal(view.picking, true);
  assert.equal(controller.on, true);
});

test('a request sent before the page script exists is applied when the script says ready', () => {
  const { controller, view } = openPanel();
  controller.reset();
  controller.request(true);
  assert.equal(view.picking, false);
  assert.equal(controller.on, true);
  assert.equal(controller.confirmed, false);
  view.loadScript();
  assert.equal(view.picking, true);
  assert.equal(controller.confirmed, true);
});

test('a dropped request is posted again until the page confirms it', () => {
  const { controller, view, timers } = openPanel();
  controller.reset();
  view.loadScript();
  view.dropNext = 2;
  controller.request(true);
  assert.equal(view.picking, false);
  assert.equal(timers.pending(), 1);
  timers.fire();
  assert.equal(view.picking, false);
  timers.fire();
  assert.equal(view.picking, true);
  assert.equal(controller.confirmed, true);
  assert.equal(timers.pending(), 0);
});

test('retries stop after the limit', () => {
  const { controller, view, timers, posted } = openPanel();
  controller.reset();
  view.dropNext = 1000;
  controller.request(true);
  const before = posted.length;
  for (let i = 0; i < PICK_MAX_RETRIES + 5; i += 1) timers.fire();
  assert.equal(posted.length - before, PICK_MAX_RETRIES);
  assert.equal(timers.pending(), 0);
  assert.ok(PICK_RETRY_MS > 0);
});

test('a page reload resets pick mode and the toolbar', () => {
  const { controller, view, contexts } = openPanel();
  controller.reset();
  view.loadScript();
  controller.request(true);
  assert.equal(controller.on, true);
  view.loaded = false;
  view.picking = false;
  view.pickEpoch = 0;
  controller.reset();
  view.loadScript();
  assert.equal(controller.on, false);
  assert.equal(view.picking, false);
  assert.equal(contexts[contexts.length - 1], false);
  controller.request(true);
  assert.equal(view.picking, true);
});

test('a stale answer from an older epoch changes nothing', () => {
  const { controller, view } = openPanel();
  controller.reset();
  view.loadScript();
  controller.request(true);
  controller.handleWebviewMessage({ type: 'picking', on: false, epoch: controller.epoch - 1 });
  assert.equal(controller.on, true);
});

test('Escape or a pick click in the page turns the toolbar state off', () => {
  const { controller, view, contexts } = openPanel();
  controller.reset();
  view.loadScript();
  controller.request(true);
  view.userEscape();
  assert.equal(controller.on, false);
  assert.equal(contexts[contexts.length - 1], false);
  controller.request(true);
  assert.equal(view.picking, true);
});

test('requesting on while already on posts again instead of doing nothing', () => {
  const { controller, view, posted } = openPanel();
  controller.reset();
  view.loadScript();
  controller.request(true);
  const count = posted.length;
  controller.request(true);
  assert.equal(posted.length, count + 1);
  assert.equal(view.picking, true);
});

test('the page script announces ready and answers every set-picking', () => {
  assert.match(PREVIEW_CLIENT_SCRIPT, /api\.postMessage\(\{ type: 'ready' \}\)/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /api\.postMessage\(\{ type: 'picking', on: picking, epoch: pickEpoch \}\)/);
  assert.match(PREVIEW_CLIENT_SCRIPT, /if \(epoch < pickEpoch\) return;/);
});
