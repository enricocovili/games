#!/usr/bin/env node
// Card-image asset pipeline.
//
//   node scripts/cards/build.mjs [deckId...]
//
// Downloads public-domain / free-licensed card scans from Wikimedia Commons (cached in
// scripts/cards/.src), slices them into one image per card and writes
//   apps/web/public/cards/<deckId>/<code>.webp   (+ back.webp when the source has a back)
//   apps/web/src/cards/decks.json                 (deck list with sizes and credits)
//   scripts/cards/.out/<deckId>-sheet.png         (labelled contact sheet for review)
// See decks.config.mjs for the per-deck configuration and slicing methods.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { decks, OUTPUT_WIDTH, OUTPUT_WIDTHS, WEBP_QUALITY } from './decks.config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SRC_DIR = path.join(HERE, '.src');
const OUT_DIR = path.join(HERE, '.out');
const PUBLIC_DIR = path.join(ROOT, 'apps/web/public/cards');
const DECKS_JSON = path.join(ROOT, 'apps/web/src/cards/decks.json');

const UA = 'games-card-pipeline/0.1 (card asset build script)';
const API = 'https://commons.wikimedia.org/w/api.php';

sharp.cache(false);

// ---------------------------------------------------------------- Commons access

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeName = (title) => title.replace(/^File:/, '').replace(/[ /]/g, '_');

async function httpGet(url, { json = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) return json ? res.json() : Buffer.from(await res.arrayBuffer());
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      // upload.wikimedia.org throttles bulk downloads (Retry-After is often 600s)
      const ra = Number(res.headers.get('retry-after'));
      const wait = Math.min(900, Number.isFinite(ra) && ra > 0 ? ra : 2 * 2 ** attempt) * 1000;
      console.warn(`  HTTP ${res.status} for ${url}, retrying in ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
}

const stripHtml = (s = '') =>
  s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Fetch (cached) imageinfo for a Commons file: url, size, licence, author. */
async function fileMeta(title) {
  const cache = path.join(SRC_DIR, safeName(title) + '.meta.json');
  try {
    return JSON.parse(await fs.readFile(cache, 'utf8'));
  } catch {}
  const q = new URLSearchParams({
    action: 'query',
    prop: 'imageinfo',
    iiprop: 'extmetadata|url|size',
    format: 'json',
    formatversion: '2',
    titles: 'File:' + title.replace(/^File:/, ''),
  });
  const j = await httpGet(`${API}?${q}`, { json: true });
  const page = j.query.pages[0];
  const ii = page?.imageinfo?.[0];
  if (!ii) throw new Error(`Commons file not found: ${title}`);
  const m = ii.extmetadata ?? {};
  const meta = {
    title: page.title.replace(/^File:/, ''),
    url: ii.descriptionurl,
    fileUrl: ii.url,
    width: ii.width,
    height: ii.height,
    author: stripHtml(m.Artist?.value),
    license: stripHtml(m.LicenseShortName?.value),
    licenseUrl: stripHtml(m.LicenseUrl?.value) || ii.descriptionurl,
  };
  await fs.writeFile(cache, JSON.stringify(meta, null, 2));
  return meta;
}

const ALLOWED_LICENSE = /^(public domain|pd|cc0|cc[- ]by(-sa)? [\d.]+)/i;

/** Download (cached) the original file; returns { path, meta }. */
async function fetchFile(title) {
  const meta = await fileMeta(title);
  if (!ALLOWED_LICENSE.test(meta.license)) throw new Error(`Licence not allowed for ${title}: ${meta.license}`);
  const file = path.join(SRC_DIR, safeName(title));
  try {
    const st = await fs.stat(file);
    if (st.size > 0) return { path: file, meta };
  } catch {}
  console.log(`  downloading ${meta.title}`);
  const buf = await httpGet(meta.fileUrl);
  if (buf.subarray(0, 15).toString().includes('<!DOCTYPE html')) throw new Error(`Got HTML instead of ${title}`);
  await fs.writeFile(file, buf);
  await sleep(Number(process.env.DOWNLOAD_DELAY_MS ?? 6000)); // Commons throttles bulk downloads
  return { path: file, meta };
}

const credit = (meta) => ({
  title: meta.title,
  url: meta.url,
  author: meta.author,
  license: meta.license,
  licenseUrl: meta.licenseUrl,
});

// ---------------------------------------------------------------- image helpers

function roundedMask(w, h, r) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`,
  );
}

/** Widths to write for a deck whose cards have `srcW` source pixels across (the base width always). */
const widthsFor = (srcW) => OUTPUT_WIDTHS.filter((x) => x === OUTPUT_WIDTH || x <= srcW * 1.05);

/**
 * Resize an image (sharp instance or buffer) to the deck size and write webp: `file` at the layout width `w`
 * and `<file>-<width>.webp` for every other width in `widths`. Returns the layout-width image (contact sheet).
 */
async function writeCard(input, file, { w, h, radius = 0, fit = 'fill', widths = [w] }) {
  const src = await (input instanceof sharp ? input.png().toBuffer() : input);
  const srcW = (await sharp(src).metadata()).width;
  let base;
  for (const ow of widths) {
    const oh = Math.round((ow * h) / w);
    const r = Math.round((radius * ow) / w);
    let img = sharp(src).resize(ow, oh, { fit, kernel: 'lanczos3' });
    // a strong downscale averages away fine lines (corner indices, outlines): a light unsharp mask restores
    // them; an upscale gets a slightly stronger one so it doesn't look out of focus
    const ratio = ow / srcW;
    if (ratio < 0.6) img = img.sharpen({ sigma: 0.5 });
    else if (ratio > 1.05) img = img.sharpen({ sigma: 0.8 });
    img = img.ensureAlpha();
    if (r > 0) img = sharp(await img.png().toBuffer()).composite([{ input: roundedMask(ow, oh, r), blend: 'dest-in' }]);
    const buf = await img.webp({ quality: WEBP_QUALITY, alphaQuality: 90, effort: 6, smartSubsample: true }).toBuffer();
    await fs.writeFile(ow === w ? file : file.replace(/\.webp$/, `-${ow}.webp`), buf);
    if (ow === w) base = buf;
  }
  return base;
}

async function contactSheet(deckId, cards, w, h) {
  const tw = 150;
  const th = Math.round((tw * h) / w);
  const cols = cards.length > 45 ? 13 : 10;
  const pad = 12;
  const label = 22;
  const rows = Math.ceil(cards.length / cols);
  const W = pad + cols * (tw + pad);
  const H = pad + rows * (th + label + pad);
  const comps = [];
  for (let i = 0; i < cards.length; i++) {
    const { code, buf } = cards[i];
    const x = pad + (i % cols) * (tw + pad);
    const y = pad + Math.floor(i / cols) * (th + label + pad);
    comps.push({ input: await sharp(buf).resize(tw, th).png().toBuffer(), left: x, top: y });
    comps.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${label}"><text x="${tw / 2}" y="17" font-family="sans-serif" font-size="16" font-weight="bold" fill="#fff" text-anchor="middle">${code}</text></svg>`,
      ),
      left: x,
      top: y + th,
    });
  }
  await fs.mkdir(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${deckId}-sheet.png`);
  await sharp({ create: { width: W, height: H, channels: 3, background: '#2f5d3a' } })
    .composite(comps)
    .png()
    .toFile(file);
  return file;
}

// ---------------------------------------------------------------- frame detection

/** Dark-pixel map (luma < T) of an RGB(A) raw buffer, dilated by `r` px (box). */
function darkMap(data, W, H, channels, T, r) {
  const d0 = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < W * H; i++, p += channels) {
    const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    if (l < T) d0[i] = 1;
  }
  if (!r) return d0;
  // separable box dilation
  const d1 = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!d0[y * W + x]) continue;
      for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++) d1[y * W + xx] = 1;
    }
  const d2 = new Uint8Array(W * H);
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++) {
      if (!d1[y * W + x]) continue;
      for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++) d2[yy * W + x] = 1;
    }
  return d2;
}

/**
 * Best rectangle outline in a dark map. Positions are the line coordinates (x..x+w, y..y+h).
 * Score = fraction of outline pixels that are dark (1 = perfect frame).
 */
function matchRect(
  dark,
  W,
  H,
  { w: [wMin, wMax], h: [hMin, hMax], x: [xMin, xMax] = [0, W], y: [yMin, yMax] = [0, H], nominal = [(wMin + wMax) / 2, (hMin + hMax) / 2] },
) {
  const colCum = new Int32Array(W * (H + 1));
  for (let x = 0; x < W; x++) {
    let s = 0;
    const b = x * (H + 1);
    for (let y = 0; y < H; y++) colCum[b + y + 1] = s += dark[y * W + x];
  }
  const rowCum = new Int32Array(H * (W + 1));
  for (let y = 0; y < H; y++) {
    let s = 0;
    const b = y * (W + 1);
    for (let x = 0; x < W; x++) rowCum[b + x + 1] = s += dark[y * W + x];
  }
  const v = (x, y0, y1) => colCum[x * (H + 1) + y1 + 1] - colCum[x * (H + 1) + y0];
  const hz = (y, x0, x1) => rowCum[y * (W + 1) + x1 + 1] - rowCum[y * (W + 1) + x0];
  let best = { score: -1 };
  for (let w = wMin; w <= wMax; w++)
    for (let x = Math.max(0, xMin); x <= Math.min(xMax, W - 1 - w); x++)
      for (let h = hMin; h <= hMax; h++)
        for (let y = Math.max(0, yMin); y <= Math.min(yMax, H - 1 - h); y++) {
          const l = v(x, y, y + h);
          if (l < h * 0.5 && best.score > 0.5) continue; // quick reject
          const s = (l + v(x + w, y, y + h) + hz(y, x, x + w) + hz(y + h, x, x + w)) / (2 * (w + h + 2));
          // ties (common on dilated maps) go to the size closest to the nominal frame size
          const dist = Math.abs(w - nominal[0]) + Math.abs(h - nominal[1]);
          if (s > best.score + 1e-9 || (s > best.score - 1e-9 && dist < best.dist)) best = { x, y, w, h, score: s, dist };
        }
  return best;
}

async function rotatedRaw(buf, w, h, angle, background) {
  return sharp(buf, { raw: { width: w, height: h, channels: 3 } })
    .rotate(angle, { background })
    .raw()
    .toBuffer({ resolveWithObject: true });
}

/**
 * Locate the printed frame of every card in a grid scan, allowing for small rotations.
 * For each grid cell: coarse search on a heavily dilated dark map (tolerates rotation), then
 * refine position/size for each candidate angle on the de-rotated cell.
 * Returns per card the de-rotated RGB cell crop and the frame rectangle inside it.
 */
async function detectFrames(file, cfg) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const T = cfg.darkThreshold ?? 170;
  const white = cfg.white ?? [255, 255, 255];
  const bg = { r: white[0], g: white[1], b: white[2] };
  const { rows, cols, order } = cfg;
  const box = cfg.box ?? { x: 0, y: 0, w: W, h: H };
  const cw = box.w / cols;
  const ch = box.h / rows;
  const slack = cfg.slack ?? 30;
  const maxAngle = cfg.maxAngle ?? 2;
  const angleStep = cfg.angleStep ?? 0.2;
  const found = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const code = order[r][c];
      if (!code) continue;
      const X0 = Math.max(0, Math.round(box.x + c * cw - slack));
      const X1 = Math.min(W, Math.round(box.x + (c + 1) * cw + slack));
      const Y0 = Math.max(0, Math.round(box.y + r * ch - slack));
      const Y1 = Math.min(H, Math.round(box.y + (r + 1) * ch + slack));
      const cwid = X1 - X0;
      const chei = Y1 - Y0;
      const crop = Buffer.alloc(cwid * chei * 3);
      for (let y = 0; y < chei; y++)
        data.copy(crop, y * cwid * 3, ((Y0 + y) * W + X0) * 3, ((Y0 + y) * W + X1) * 3);

      // 1. coarse
      const R = 5;
      const fw = [cfg.frame.w[0] - R, cfg.frame.w[1] + R];
      const fh = [cfg.frame.h[0] - R, cfg.frame.h[1] + R];
      const nominal = cfg.frame.nominal ?? [(cfg.frame.w[0] + cfg.frame.w[1]) / 2, (cfg.frame.h[0] + cfg.frame.h[1]) / 2];
      const coarse = matchRect(darkMap(crop, cwid, chei, 3, T, R), cwid, chei, { w: fw, h: fh, nominal });
      const ccx = coarse.x + coarse.w / 2 - cwid / 2; // centre relative to crop centre
      const ccy = coarse.y + coarse.h / 2 - chei / 2;

      // 2. refine per angle
      let best = { score: -1 };
      for (let a = -maxAngle; a <= maxAngle + 1e-9; a += angleStep) {
        const angle = Math.round(a * 100) / 100;
        const rot = await rotatedRaw(crop, cwid, chei, angle, bg);
        const rw = rot.info.width;
        const rh = rot.info.height;
        // where the coarse centre lands after rotation (sharp rotates clockwise for +angle)
        const t = (angle * Math.PI) / 180;
        const px = rw / 2 + ccx * Math.cos(t) - ccy * Math.sin(t);
        const py = rh / 2 + ccx * Math.sin(t) + ccy * Math.cos(t);
        const m = matchRect(darkMap(rot.data, rw, rh, rot.info.channels, T, 1), rw, rh, {
          w: [Math.max(cfg.frame.w[0], coarse.w - 12), Math.min(cfg.frame.w[1], coarse.w + 12)],
          h: [Math.max(cfg.frame.h[0], coarse.h - 12), Math.min(cfg.frame.h[1], coarse.h + 12)],
          nominal,
          x: [Math.round(px - coarse.w / 2 - 14), Math.round(px - coarse.w / 2 + 14)],
          y: [Math.round(py - coarse.h / 2 - 14), Math.round(py - coarse.h / 2 + 14)],
        });
        if (m.score > best.score + 1e-6) best = { ...m, angle, rot };
      }
      found.push({ code, ...best, origin: [X0, Y0] });
    }
  return found;
}

const median = (a) => {
  const s = [...a].sort((p, q) => p - q);
  return s[Math.floor(s.length / 2)];
};

// ---------------------------------------------------------------- deck builders

async function buildFiles(deckId, cfg, outDir) {
  const sources = [];
  const fetched = [];
  for (const f of cfg.files) fetched.push({ code: f.code, ...(await fetchFile(f.title)) });
  const first = await sharp(fetched[0].path).metadata();
  const w = OUTPUT_WIDTH;
  const h = Math.round((w * first.height) / first.width);
  const radius = Math.round((cfg.cornerRadius ?? 0) * w);
  const widths = widthsFor(first.width);
  const cards = [];
  for (const f of fetched) {
    const m = await sharp(f.path).metadata();
    if (Math.abs(m.width / m.height - first.width / first.height) > 0.01)
      console.warn(`  ${f.code}: aspect ${m.width}x${m.height} differs from ${first.width}x${first.height}`);
    const buf = await writeCard(sharp(f.path).rotate(), path.join(outDir, `${f.code}.webp`), { w, h, radius, widths });
    cards.push({ code: f.code, buf });
  }
  const metas = fetched.map((f) => f.meta);
  const same = metas.every((m) => m.author === metas[0].author && m.license === metas[0].license);
  if (cfg.credit?.collapse && same) {
    sources.push({ ...credit(metas[0]), title: cfg.credit.title, url: cfg.credit.url });
  } else sources.push(...metas.map(credit));

  let hasBack = false;
  if (cfg.back) {
    const b = await fetchFile(cfg.back.title);
    // trim scanner background if any, then cover-fit to the card size
    const buf = await writeCard(sharp(b.path).rotate(), path.join(outDir, 'back.webp'), { w, h, radius, fit: 'cover', widths });
    cards.push({ code: 'back', buf });
    sources.push(credit(b.meta));
    hasBack = true;
  }
  return { w, h, widths, hasBack, sources, cards };
}

async function buildFrames(deckId, cfg, outDir) {
  const src = await fetchFile(cfg.title);
  const frames = await detectFrames(src.path, cfg);
  const fw = median(frames.map((f) => f.w));
  const fh = median(frames.map((f) => f.h));
  for (const f of frames) {
    const flag = f.score < 0.85 || Math.abs(f.w - fw) > 6 || Math.abs(f.h - fh) > 6 ? '  <-- CHECK' : '';
    if (flag || process.env.VERBOSE)
      console.log(
        `  ${f.code.padEnd(4)} frame cell@${f.origin} x=${f.x} y=${f.y} w=${f.w} h=${f.h} angle=${f.angle} score=${f.score.toFixed(3)}${flag}`,
      );
  }
  const { x: mx, y: my } = cfg.margin;
  const keep = cfg.keep ?? 5;
  const bwMed = fw + 2 * mx;
  const bhMed = fh + 2 * my;
  const w = OUTPUT_WIDTH;
  const h = Math.round((w * bhMed) / bwMed);
  const radius = Math.round((cfg.cornerRadius ?? 0) * w);
  const widths = widthsFor(bwMed);
  const cards = [];
  for (const f of frames) {
    const { data, info } = f.rot; // de-rotated cell crop
    const RW = info.width;
    const RH = info.height;
    const ch = info.channels;
    // Optional per-card white balance: the card stock just outside the frame line (a ring
    // `whiteBalance.from`..`to` px outside it) is scaled to pure white, so scans with tinted
    // or uneven paper come out consistent and the repainted border matches the card.
    let gain = [1, 1, 1];
    if (cfg.whiteBalance) {
      const { from, to } = cfg.whiteBalance;
      const px = [[], [], []];
      for (let y = f.y - to; y <= f.y + f.h + to; y++)
        for (let x = f.x - to; x <= f.x + f.w + to; x++) {
          const inner = x > f.x - from && x < f.x + f.w + from && y > f.y - from && y < f.y + f.h + from;
          if (inner || x < 0 || y < 0 || x >= RW || y >= RH) continue;
          const i = (y * RW + x) * ch;
          for (let k = 0; k < 3; k++) px[k].push(data[i + k]);
        }
      gain = px.map((a) => 255 / Math.max(180, median(a)));
    }
    const white = cfg.white ?? [255, 255, 255];
    // crop box of the median frame size, centred on this card's frame (or, with
    // perCardScale, of this card's own frame size: normalises perspective in photos)
    const bw = cfg.perCardScale ? f.w + 2 * mx : bwMed;
    const bh = cfg.perCardScale ? f.h + 2 * my : bhMed;
    const left = Math.round(f.x + f.w / 2 - bw / 2);
    const top = Math.round(f.y + f.h / 2 - bh / 2);
    // only this card's frame + `keep` px is copied from the scan; the rest is card white
    const kx0 = f.x - keep;
    const ky0 = f.y - keep;
    const kx1 = f.x + f.w + keep;
    const ky1 = f.y + f.h + keep;
    const out = Buffer.alloc(bw * bh * 3);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const sx = left + x;
        const sy = top + y;
        const o = (y * bw + x) * 3;
        if (sx >= kx0 && sx <= kx1 && sy >= ky0 && sy <= ky1 && sx >= 0 && sy >= 0 && sx < RW && sy < RH) {
          const i = (sy * RW + sx) * ch;
          out[o] = Math.min(255, Math.round(data[i] * gain[0]));
          out[o + 1] = Math.min(255, Math.round(data[i + 1] * gain[1]));
          out[o + 2] = Math.min(255, Math.round(data[i + 2] * gain[2]));
        } else {
          out[o] = white[0];
          out[o + 1] = white[1];
          out[o + 2] = white[2];
        }
      }
    const img = sharp(out, { raw: { width: bw, height: bh, channels: 3 } });
    const buf = await writeCard(img, path.join(outDir, `${f.code}.webp`), { w, h, radius, widths });
    cards.push({ code: f.code, buf });
  }
  return { w, h, widths, hasBack: false, sources: [credit(src.meta)], cards };
}

async function buildSvgGrid(deckId, cfg, outDir) {
  const src = await fetchFile(cfg.title);
  const scale = cfg.density / 72;
  const { data, info } = await sharp(src.path, { density: cfg.density, limitInputPixels: false })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raster = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
  const cw = Math.round(cfg.cell.w * scale);
  const ch = Math.round(cfg.cell.h * scale);
  const w = OUTPUT_WIDTH;
  const h = Math.round((w * cfg.cell.h) / cfg.cell.w);
  const widths = widthsFor(cw);
  const cards = [];
  let hasBack = false;
  for (let r = 0; r < cfg.order.length; r++)
    for (let c = 0; c < cfg.order[r].length; c++) {
      const code = cfg.order[r][c];
      if (!code) continue;
      const cell = raster.clone().extract({ left: c * cw, top: r * ch, width: cw, height: ch });
      const buf = await writeCard(cell, path.join(outDir, `${code}.webp`), { w, h, widths });
      cards.push({ code, buf });
      if (code === 'back') hasBack = true;
    }
  return { w, h, widths, hasBack, sources: [credit(src.meta)], cards };
}

// ---------------------------------------------------------------- main

const builders = { files: buildFiles, frames: buildFrames, 'svg-grid': buildSvgGrid };

async function main() {
  const requested = process.argv.slice(2);
  const ids = requested.length ? requested : Object.keys(decks);
  for (const id of ids) if (!decks[id]) throw new Error(`Unknown deck "${id}". Known: ${Object.keys(decks).join(', ')}`);
  await fs.mkdir(SRC_DIR, { recursive: true });

  let manifest = [];
  try {
    manifest = JSON.parse(await fs.readFile(DECKS_JSON, 'utf8'));
  } catch {}

  for (const id of ids) {
    const cfg = decks[id];
    console.log(`[${id}] ${cfg.method}`);
    const outDir = path.join(PUBLIC_DIR, id);
    await fs.rm(outDir, { recursive: true, force: true });
    await fs.mkdir(outDir, { recursive: true });
    const res = await builders[cfg.method](id, cfg, outDir);
    // upstream works the source was derived from (metadata only, not downloaded)
    for (const t of cfg.alsoCredit ?? []) res.sources.push(credit(await fileMeta(t)));
    const faces = res.cards.filter((c) => c.code !== 'back');
    const sheet = await contactSheet(id, res.cards, res.w, res.h);
    console.log(`  ${faces.length} cards${res.hasBack ? ' + back' : ''}, ${res.w}x${res.h} (widths ${res.widths.join('/')}) -> ${path.relative(ROOT, outDir)}; sheet ${path.relative(ROOT, sheet)}`);
    const entry = {
      id,
      name: cfg.name,
      family: cfg.family,
      width: res.w,
      height: res.h,
      widths: res.widths,
      hasBack: res.hasBack,
      source: res.sources,
    };
    const i = manifest.findIndex((d) => d.id === id);
    if (i >= 0) manifest[i] = entry;
    else manifest.push(entry);
  }
  // keep manifest in config order, and only decks still configured
  const orderIds = Object.keys(decks);
  manifest = manifest.filter((d) => decks[d.id]).sort((a, b) => orderIds.indexOf(a.id) - orderIds.indexOf(b.id));
  await fs.mkdir(path.dirname(DECKS_JSON), { recursive: true });
  await fs.writeFile(DECKS_JSON, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`wrote ${path.relative(ROOT, DECKS_JSON)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
