// Checks every folder in public/skins against the rules in docs/skins.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { CATS } from '../src/categories.js';

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8');

const SKIN_LIMIT = 500 * 1024; // every phone stores the whole folder
const TITLE_LIMIT = 18;        // longer titles wrap in the banner on small phones
const OPTIONAL = ['--offline', '--pending', '--ok'];

// Every value the app's stylesheets use, apart from the category colours
const used = new Set(
  [...(read('src/styles.css') + read('src/skinLayout.css')).matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])
);
used.delete('--cat');
used.delete('--on-cat');

function parse(css) {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules.map(([, selector, body]) => ({
    selector: selector.trim(),
    values: Object.fromEntries(body.split(';').filter((d) => d.trim()).map((d) => {
      const colon = d.indexOf(':');
      return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()];
    }))
  }));
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function contrast(a, b) {
  const light = (hex) => {
    const [r, g, bl] = rgb(hex).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [what, on what, least contrast]. A gradient is checked at each of its colours.
const READABLE = [
  ['--text', '--page', 4.5], ['--muted', '--page', 4.5],
  ['--text', '--surface', 4.5], ['--soft-text', '--surface', 4.5], ['--muted', '--surface', 4.5], ['--error', '--surface', 4.5],
  ['--text', '--field', 4.5], ['--placeholder', '--field', 4.5],
  ['--text', '--row', 4.5], ['--muted', '--row', 4.5], ['--qty', '--row', 4.5], ['--ticked', '--row', 4.5],
  ['--soft-text', '--page', 4.5], ['--soft-text', '--soft', 4.5], ['--danger', '--soft', 4.5],
  ['--on-button', '--button', 4.5], ['--on-swipe', '--swipe', 4.5], ['--on-swipe', '--swipe-full', 4.5],
  ['--on-tick', '--tick', 4.5], ['--box-line', '--box', 3], ['--focus', '--page', 3]
];

for (const name of readdirSync(at('public/skins')).filter((f) => !f.startsWith('.'))) {
  const dir = `public/skins/${name}`;
  const rules = parse(read(`${dir}/skin.css`));
  const root = rules.find((r) => r.selector === ':root')?.values ?? {};
  const info = JSON.parse(read(`${dir}/skin.json`));

  test(`${name}: only sets values, so the layout stays shared`, () => {
    const allowed = [':root', ...CATS.map((c) => `[data-cat="${c.key}"]`)];
    assert.deepEqual(rules.map((r) => r.selector), allowed);
    assert.doesNotMatch(read(`${dir}/skin.css`), /@import|@media|!important/);
  });

  test(`${name}: sets every value, and no misspelt ones`, () => {
    assert.deepEqual([...used].filter((v) => !(v in root) && !OPTIONAL.includes(v)), [], 'missing');
    assert.deepEqual(Object.keys(root).filter((v) => !used.has(v)), [], 'unknown');
  });

  test(`${name}: text and controls are easy to see`, () => {
    const colours = (v) => root[v]?.match(/#[0-9a-f]{6}\b/gi) ?? [];
    const faint = [];
    for (const [front, back, least] of READABLE) {
      assert.ok(colours(front).length && colours(back).length, `${front} and ${back} need six-digit # colours`);
      for (const f of colours(front)) for (const b of colours(back)) {
        if (contrast(f, b) < least) faint.push(`${front} ${f} on ${back} ${b}: ${contrast(f, b).toFixed(2)}, needs ${least}`);
      }
    }
    assert.deepEqual(faint, []);
  });

  test(`${name}: category colours can be told apart`, () => {
    const cats = rules.filter((r) => r.selector.startsWith('[data-cat')).map((r) => [r.selector, r.values['--cat']]);
    const close = [];
    cats.forEach(([a, x], i) => cats.slice(i + 1).forEach(([b, y]) => {
      if (Math.hypot(...rgb(x).map((c, k) => c - rgb(y)[k])) < 40) close.push(`${a} and ${b}`);
    }));
    assert.deepEqual(close, []);
  });

  test(`${name}: works offline and stays small`, () => {
    for (const [, url] of read(`${dir}/skin.css`).matchAll(/url\(["']?([^"')]+)/g)) {
      assert.ok(url.startsWith(`/skins/${name}/`) && existsSync(at(`public${url}`)), `${url} must be a file in this skin's folder`);
    }
    const size = readdirSync(at(dir)).reduce((sum, f) => sum + statSync(at(`${dir}/${f}`)).size, 0);
    assert.ok(size <= SKIN_LIMIT, `${Math.round(size / 1024)} KB, limit ${SKIN_LIMIT / 1024} KB`);
  });

  if (info.bannerUrl) test(`${name}: a downloaded banner is set up correctly, with its own picture to fall back on`, () => {
    assert.match(info.bannerUrl, /^https:\/\//);
    assert.match(info.bannerFit ?? '50% 50% / 100%', /^\d{1,3}% \d{1,3}% \/ [1-9]\d{2}%$/);
    assert.match(root['--banner-art'], /^url\(/);
  });

  test(`${name}: has a short title, and the browser bar matches the page`, () => {
    assert.match(name, /^[a-z0-9-]+$/);
    assert.ok(info.title.length <= TITLE_LIMIT, `"${info.title}" is over ${TITLE_LIMIT} characters`);
    assert.equal(info.themeColor.toLowerCase(), root['--page'].toLowerCase());
  });
}
