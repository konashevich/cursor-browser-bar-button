const test = require('node:test');
const assert = require('node:assert/strict');
const { PREVIEW_CLIENT_SCRIPT } = require('../out/previewClient.js');

function element() {
  return {
    style: {
      props: {},
      setProperty(key, value) {
        this.props[key] = value;
      },
    },
    setAttribute() {},
    appendChild() {},
  };
}

function runScript({ htmlStyle = {}, bodyStyle = {} } = {}) {
  const html = element();
  const body = element();
  const styles = new Map([
    [html, htmlStyle],
    [body, bodyStyle],
  ]);
  const documentStub = {
    documentElement: html,
    body,
    head: element(),
    readyState: 'complete',
    getElementById: () => null,
    createElement: () => element(),
    addEventListener: () => {},
  };
  const windowStub = {
    addEventListener: () => {},
    getComputedStyle: (el) => styles.get(el) || {},
  };
  const posted = [];
  const acquireVsCodeApi = () => ({ postMessage: (msg) => posted.push(msg) });
  const run = new Function('acquireVsCodeApi', 'window', 'document', PREVIEW_CLIENT_SCRIPT);
  run(acquireVsCodeApi, windowStub, documentStub);
  return { html, body, posted };
}

test('a page with no background gets a white canvas, dark text is left alone', () => {
  const { html, body, posted } = runScript({
    bodyStyle: { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(0, 0, 0)' },
  });
  assert.equal(html.style.props.background, '#ffffff');
  assert.equal(body.style.props.color, undefined);
  assert.ok(posted.some((m) => m.type === 'ready'));
});

test('a page with its own dark background is untouched', () => {
  const { html, body } = runScript({
    bodyStyle: { backgroundColor: 'rgb(30, 30, 32)', backgroundImage: 'none', color: 'rgb(220, 220, 220)' },
  });
  assert.equal(html.style.props.background, undefined);
  assert.equal(body.style.props.color, undefined);
});

test('light text inherited from the theme becomes dark on the white canvas', () => {
  const { html, body } = runScript({
    bodyStyle: { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(220, 220, 220)' },
  });
  assert.equal(html.style.props.background, '#ffffff');
  assert.equal(body.style.props.color, '#1a1a1a');
});

test('a background image counts as a background and is left alone', () => {
  const { html } = runScript({
    bodyStyle: { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'url("bg.png")', color: 'rgb(0, 0, 0)' },
  });
  assert.equal(html.style.props.background, undefined);
});

test('a background on html counts too', () => {
  const { html, body } = runScript({
    htmlStyle: { backgroundColor: 'rgb(255, 255, 255)', backgroundImage: 'none' },
    bodyStyle: { backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(0, 0, 0)' },
  });
  assert.equal(html.style.props.background, undefined);
  assert.equal(body.style.props.color, undefined);
});
