import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import express from 'express';

// Reads a skin from public/skins/<name>/. Returns null for the classic look,
// which is built into the app. A bad setting warns but never stops the server.
export function loadSkin(publicDir, setting, warn = console.warn) {
  const name = (setting || '').trim().toLowerCase();
  if (!name || name === 'classic') return null;
  try {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('not a valid skin name');
    const dir = path.join(publicDir, 'skins', name);
    const { title, themeColor, ...banner } = JSON.parse(readFileSync(path.join(dir, 'skin.json'), 'utf8'));
    if (!title || !themeColor) throw new Error('skin.json needs a title and a themeColor');
    const files = readdirSync(dir).filter((f) => f !== 'skin.json' && !f.startsWith('.')).sort();
    if (!files.includes('skin.css')) throw new Error('skin.css is missing');
    return { ...banner, name, title, themeColor, files: files.map((f) => `/skins/${name}/${f}`) };
  } catch (e) {
    warn(`Skin "${name}" can't be used, so the classic look is on: ${e.message}`);
    return null;
  }
}

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Points the banner at the downloaded picture (see banner.js).
function bannerStyle({ path: url, fit }) {
  const framing = fit ? `;--banner-position:${fit.position};--banner-position-wide:${fit.position};--banner-size:${fit.size}` : '';
  return `<style>:root{--banner-art:url(${url})${framing}}</style>`;
}

// The skin's stylesheet goes last so that it overrides the app's own.
export function skinPage(html, skin, art) {
  if (!skin) return html;
  return html
    .replace('<html', () => `<html data-skin="${skin.name}"`)
    .replace(/<title>.*?<\/title>/, () => `<title>${escapeHtml(skin.title)}</title>`)
    .replace(/(<meta name="theme-color" content=")[^"]*/, (_, start) => start + escapeHtml(skin.themeColor))
    .replace('</head>', () => `<link rel="stylesheet" href="/skins/${skin.name}/skin.css">${art ? bannerStyle(art) : ''}</head>`);
}

// Changes the service worker with the skin, so phones refresh their offline copy.
export function skinWorker(source, skin, art) {
  if (!skin) return source;
  const value = JSON.stringify({ name: skin.name, files: art ? [...skin.files, art.path] : skin.files });
  return source.replace(/\/\* __SKIN__ \*\/ \{.*?\};/, () => `${value};`);
}

// Serves the two files that depend on the skin. Mount before express.static.
export function createSkinRouter({ publicDir, skin, banner }) {
  const router = express.Router();
  const serve = (routes, file, type, fill) => {
    const source = path.join(publicDir, file);
    if (!existsSync(source)) return; // the client hasn't been built
    const text = readFileSync(source, 'utf8');
    // Filled in for each request, because the banner can arrive after the server starts
    router.get(routes, (_, res) => res.set('Cache-Control', 'no-cache').type(type).send(fill(text, skin, banner?.current)));
  };
  serve(['/', '/index.html'], 'index.html', 'html', skinPage);
  serve('/sw.js', 'sw.js', 'js', skinWorker);
  router.get('/skin-banner/:id', (req, res) => {
    const art = banner?.current;
    if (art?.path !== req.path) return res.sendStatus(404);
    res.set({ 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }).type(art.type).send(art.body);
  });
  return router;
}
