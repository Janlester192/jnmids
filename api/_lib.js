import { timingSafeEqual } from 'node:crypto';
import { head, list, put, del } from '@vercel/blob';

export function isAdmin(req) {
  const expected = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers['x-admin-password'] || '');
  return checkPassword(got, expected);
}

export function checkPassword(got, expected) {
  if (!expected) return false;
  const a = Buffer.from(got), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const validId = (id) => typeof id === 'string' && /^[a-z0-9]{8,32}$/.test(id);

export async function readMeta(id) {
  try {
    const h = await head(`meta/${id}.json`);
    const r = await fetch(`${h.url}?v=${Date.now()}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function writeMeta(meta) {
  await put(`meta/${meta.id}.json`, JSON.stringify(meta), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  });
}

export async function listMetas() {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix: 'meta/', cursor, limit: 1000 });
    const rows = await Promise.all(r.blobs.map(async (b) => {
      try {
        const res = await fetch(`${b.url}?v=${Date.now()}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } });
        return res.ok ? await res.json() : null;
      } catch { return null; }
    }));
    out.push(...rows.filter(Boolean));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

export async function removeUrls(urls) {
  const list_ = urls.filter(Boolean);
  if (list_.length) await del(list_).catch(() => {});
}

export async function getStorageBytes() {
  let bytes = 0, count = 0, cursor;
  do {
    const r = await list({ cursor, limit: 1000 });
    for (const b of r.blobs) { bytes += b.size || 0; count++; }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return { bytes, count };
}

export { del };
