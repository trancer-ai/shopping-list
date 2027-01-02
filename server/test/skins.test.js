import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadSkin, skinPage, skinWorker } from '../src/skins.js';

// A public folder holding one skin called "party", made of these files.
function publicDir(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'skins-'));
  const skinDir = path.join(dir, 'skins', 'party');
  mkdirSync(skinDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(skinDir, name), text);
  return dir;
}
const party = { 'skin.css': '', 'skin.json': '{"title":"Party","themeColor":"#ff0000"}', 'hero.jpg': '', '.DS_Store': '' };
const html = '<html lang="en"><head><meta name="theme-color" content="#ffffff" /><title>Shopping List</title><link rel="stylesheet" href="/assets/a.css"></head>';
const worker = "const SKIN = /* __SKIN__ */ { name: 'classic', files: [] };\nrest";

function load(dir, name) {
  const warnings = [];
  return { skin: loadSkin(dir, name, (m) => warnings.push(m)), warnings };
}

test('a skin is loaded with the files it needs offline', () => {
  const { skin, warnings } = load(publicDir(party), 'party');
  assert.deepEqual(skin, {
    name: 'party', title: 'Party', themeColor: '#ff0000',
    files: ['/skins/party/hero.jpg', '/skins/party/skin.css']
  });
  assert.deepEqual(warnings, []);
});

test('a skin can name a banner picture to download', () => {
  const info = '{"title":"Party","themeColor":"#ff0000","bannerUrl":"https://example.com/a.jpg","bannerFit":"0% 63% / 170%"}';
  const { skin } = load(publicDir({ ...party, 'skin.json': info }), 'party');
  assert.equal(skin.bannerUrl, 'https://example.com/a.jpg');
  assert.equal(skin.bannerFit, '0% 63% / 170%');
});

test('spaces and capitals in the setting are forgiven', () => {
  assert.equal(load(publicDir(party), ' Party ').skin.name, 'party');
});

test('no setting, or classic, means the classic look without a warning', () => {
  for (const name of [undefined, '', 'classic', 'Classic']) {
    assert.deepEqual(load(publicDir(party), name), { skin: null, warnings: [] });
  }
});

test('an unknown or broken skin falls back to classic with a warning', () => {
  const broken = [
    [party, 'partty'],
    [party, '../skins/party'],
    [{ ...party, 'skin.json': '{oops' }, 'party'],
    [{ ...party, 'skin.json': '{"title":"No colour"}' }, 'party'],
    [{ 'skin.json': party['skin.json'] }, 'party'] // no skin.css
  ];
  for (const [files, name] of broken) {
    const { skin, warnings } = load(publicDir(files), name);
    assert.equal(skin, null);
    assert.equal(warnings.length, 1);
  }
});

test('the page gets the skin name, title, bar colour and, last, the stylesheet', () => {
  const page = skinPage(html, { name: 'party', title: 'Party', themeColor: '#ff0000', files: [] });
  assert.equal(page, '<html data-skin="party" lang="en"><head><meta name="theme-color" content="#ff0000" /><title>Party</title><link rel="stylesheet" href="/assets/a.css"><link rel="stylesheet" href="/skins/party/skin.css"></head>');
});

test('special characters in a title are shown as typed', () => {
  const page = skinPage(html, { name: 'party', title: 'A <b> & $& "c"', themeColor: '#ff0000', files: [] });
  assert.match(page, /<title>A &lt;b&gt; &amp; \$&amp; &quot;c&quot;<\/title>/);
});

test('the worker gets the skin name and files', () => {
  const out = skinWorker(worker, { name: 'party', title: '', themeColor: '', files: ['/skins/party/skin.css'] });
  assert.equal(out, 'const SKIN = {"name":"party","files":["/skins/party/skin.css"]};\nrest');
});

test('classic leaves the page and worker as built', () => {
  assert.equal(skinPage(html, null), html);
  assert.equal(skinWorker(worker, null), worker);
});
