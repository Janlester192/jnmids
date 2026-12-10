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

async function findMetaBlobs(id) {
  const blobs = [];
  let cursor;
  do {
    const r = await list({ prefix: `meta/${id}/`, cursor, limit: 100 });
    blobs.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  try {
    const h = await head(`meta/${id}.json`);
    if (h) blobs.push(h);
  } catch {}
  return blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
}

export async function readMeta(id) {
  try {
    const blobs = await findMetaBlobs(id);
    if (!blobs.length) return null;
    const r = await fetch(blobs[0].url, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function writeMeta(meta) {
  const old = await findMetaBlobs(meta.id);
  await put(`meta/${meta.id}/${Date.now()}.json`, JSON.stringify(meta), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
  });
  await removeUrls(old.map((b) => b.url));
}

export async function deleteMeta(id) {
  const old = await findMetaBlobs(id);
  await removeUrls(old.map((b) => b.url));
}

export async function listMetas() {
  const byId = new Map();
  let cursor;
  do {
    const r = await list({ prefix: 'meta/', cursor, limit: 1000 });
    for (const b of r.blobs) {
      const m = b.pathname.match(/^meta\/([a-z0-9]{8,32})(?:\/|\.)/);
      if (!m) continue;
      const id = m[1];
      const prev = byId.get(id);
      if (!prev || new Date(b.uploadedAt) > new Date(prev.uploadedAt)) {
        byId.set(id, b);
      }
    }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);

  const rows = await Promise.all([...byId.values()].map(async (b) => {
    try {
      const res = await fetch(b.url, { cache: 'no-store' });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }));
  return rows.filter(Boolean).sort((a, b) => (a.ts || 0) - (b.ts || 0));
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
