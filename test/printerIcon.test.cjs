const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('the Print button uses light and dark outline SVG icons', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const print = manifest.contributes.commands.find((c) => c.command === 'editor.printActiveDocument');
  assert.deepEqual(print.icon, {
    light: 'media/printer-light.svg',
    dark: 'media/printer-dark.svg',
  });
  assert.equal(manifest.contributes.icons, undefined);
  const expected = { light: '#424242', dark: '#cccccc' };
  for (const theme of ['light', 'dark']) {
    const svg = fs.readFileSync(path.join(root, print.icon[theme]), 'utf8');
    assert.match(svg, /viewBox="0 0 16 16"/);
    assert.match(svg, /<svg[^>]*\sfill="none"/);
    assert.ok(svg.includes(`stroke="${expected[theme]}"`));
    assert.match(svg, /stroke-width="1\.2"/);
    // Stroke only: no shape may be filled.
    assert.doesNotMatch(svg, /fill="(?!none")/);
  }
});
