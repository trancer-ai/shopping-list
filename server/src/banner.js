import { createHash } from 'node:crypto';

// A banner picture kept out of the project: bannerUrl in skin.json is its web address.
// The server downloads it once and hands it to phones itself. Until that works,
// the skin shows the picture from its own folder.
export const MAX_BYTES = 2 * 1024 * 1024; // every phone stores it
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const WAIT_MS = 8000;
const RETRY_MS = 60 * 1000;

async function download(url, fetchImage) {
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('the address must start with https://');
  const res = await fetchImage(url, { headers: { Accept: TYPES.join(', ') }, signal: AbortSignal.timeout(WAIT_MS) });
  if (!res.ok) throw new Error(`the site answered ${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES.includes(type)) throw new Error('it must be a JPEG, PNG or WebP picture');
  const tooBig = (size) => { if (size > MAX_BYTES) throw new Error(`it is over ${MAX_BYTES / 1024 / 1024} MB`); };
  tooBig(Number(res.headers.get('content-length')));
  const body = Buffer.from(await res.arrayBuffer());
  tooBig(body.length);
  if (!body.length) throw new Error('it is empty');
  return { type, body, path: `/skin-banner/${createHash('sha256').update(body).digest('hex').slice(0, 12)}` };
}

// bannerFit is "across down / zoom", such as "0% 63% / 170%".
// The zoom is for phones; wider screens show the picture's full width.
function parseFit(text, warn) {
  if (!text?.trim()) return null;
  const [, position, size] = text.trim().match(/^(\d{1,3}% \d{1,3}%) ?\/ ?([1-9]\d{2}%)$/) ?? [];
  if (!position) warn('The skin\'s bannerFit is ignored: it should look like "0% 63% / 170%"');
  return position ? { position, size } : null;
}

export function createBanner({ url, fit, warn = console.warn, fetchImage = fetch, retryMs = RETRY_MS }) {
  const address = url?.trim();
  const banner = {
    current: null,
    async load() {
      if (!address) return;
      try {
        const picture = await download(address, fetchImage);
        banner.current = { ...picture, fit: parseFit(fit, warn) };
      } catch (e) {
        warn(`The skin's banner picture can't be downloaded yet, so its stand-in is on: ${e.message}`);
        if (retryMs) setTimeout(banner.load, retryMs).unref();
      }
    }
  };
  return banner;
}
