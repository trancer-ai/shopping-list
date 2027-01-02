import test from 'node:test';
import assert from 'node:assert/strict';
import { createBanner, MAX_BYTES } from '../src/banner.js';
import { skinPage, skinWorker } from '../src/skins.js';

const picture = (body = 'picture', type = 'image/jpeg', status = 200) =>
  async () => new Response(body, { status, headers: { 'Content-Type': type } });

async function load(options) {
  const log = [];
  const banner = createBanner({ url: 'https://example.com/a.jpg', warn: (m) => log.push(m), retryMs: 0, ...options });
  await banner.load();
  return { banner, log };
}

test('the picture is downloaded once and kept', async () => {
  const { banner, log } = await load({ fetchImage: picture() });
  assert.equal(banner.current.body.toString(), 'picture');
  assert.equal(banner.current.type, 'image/jpeg');
  assert.match(banner.current.path, /^\/skin-banner\/[0-9a-f]{12}$/);
  assert.deepEqual(log, []);
});

test('a different picture gets a different address, so phones fetch it', async () => {
  const a = await load({ fetchImage: picture('one') });
  const b = await load({ fetchImage: picture('two') });
  assert.notEqual(a.banner.current.path, b.banner.current.path);
});

test('no setting means no download and no warning', async () => {
  for (const url of [undefined, '', ' ']) {
    const { banner, log } = await load({ url, fetchImage: () => assert.fail('downloaded') });
    assert.equal(banner.current, null);
    assert.deepEqual(log, []);
  }
});

test('anything that is not a usable picture keeps the skin\'s own, with a warning', async () => {
  const bad = [
    { fetchImage: picture('<html>', 'text/html') },
    { fetchImage: picture('<svg>', 'image/svg+xml') },
    { fetchImage: picture('gone', 'image/jpeg', 404) },
    { fetchImage: picture('') },
    { fetchImage: picture(Buffer.alloc(MAX_BYTES + 1)) },
    { fetchImage: async () => { throw new Error('no network'); } },
    { url: 'file:///etc/passwd', fetchImage: () => assert.fail('downloaded') },
    { url: 'not an address', fetchImage: () => assert.fail('downloaded') }
  ];
  for (const options of bad) {
    const { banner, log } = await load(options);
    assert.equal(banner.current, null);
    assert.equal(log.length, 1);
  }
});

test('a failed download is tried again later', async () => {
  let tries = 0;
  const fetchImage = async () => {
    if (++tries === 1) throw new Error('no network');
    return picture()();
  };
  const { banner } = await load({ fetchImage, retryMs: 5 });
  assert.equal(banner.current, null);
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(banner.current);
  assert.equal(tries, 2);
});

test('the framing is used when valid, and ignored with a warning when not', async () => {
  const good = await load({ fit: ' 0% 63% / 170% ', fetchImage: picture() });
  assert.deepEqual(good.banner.current.fit, { position: '0% 63%', size: '170%' });
  const bad = await load({ fit: '0% 63%; } body { display: none', fetchImage: picture() });
  assert.equal(bad.banner.current.fit, null);
  assert.equal(bad.log.length, 1);
});

test('the page and the offline copy use the picture', () => {
  const skin = { name: 'party', title: 'Party', themeColor: '#ff0000', files: ['/skins/party/skin.css'] };
  const art = { path: '/skin-banner/abc', fit: { position: '0% 63%', size: '170%' } };
  const page = skinPage('<html><head></head>', skin, art);
  assert.ok(page.includes('--banner-art:url(/skin-banner/abc)'));
  assert.ok(page.includes('--banner-position:0% 63%;--banner-position-wide:0% 63%;--banner-size:170%'));
  assert.ok(page.indexOf('/skin-banner/abc') > page.indexOf('skin.css'), 'after the skin, so it wins');
  const worker = skinWorker("const SKIN = /* __SKIN__ */ { name: 'classic', files: [] };", skin, art);
  assert.ok(worker.includes('"files":["/skins/party/skin.css","/skin-banner/abc"]'));
  assert.ok(!skinPage('<html><head></head>', skin, null).includes('banner-art'));
});
