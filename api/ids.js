import { randomBytes } from 'node:crypto';
import { head } from '@vercel/blob';
import { isAdmin, validId, readMeta, writeMeta, listMetas, removeUrls, getStorageBytes, del } from './_lib.js';

const isBlobUrl = (u) => typeof u === 'string' && /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(u);
const cleanColor = (c, d) => (/^#[0-9a-f]{6}$/i.test(c) ? c : d);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const id = String(req.query.id || '');

  // Public: the QR viewer loads a single ID by its (unguessable) id.
  if (req.method === 'GET' && id) {
    if (!validId(id)) return res.status(404).json({ error: 'Not found' });
    const m = await readMeta(id);
    if (!m) return res.status(404).json({ error: 'Not found' });
    return res.status(200).json({
      id: m.id,
      name: m.name,
      front: m.front,
      back: m.back || null,
      phone: m.phone || '',
      emergencyName: m.emergencyName || '',
      emergencyPhone: m.emergencyPhone || '',
    });
  }

  // Everything below is admin only.
  if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ error: 'ADMIN_PASSWORD is not set on the server' });
  if (!isAdmin(req)) return res.status(401).json({ error: 'Unauthorized' });

  try {
    if (req.method === 'GET') {
      if (req.query.stats) return res.status(200).json(await getStorageBytes());
      return res.status(200).json(await listMetas());
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      let mid = b.id;
      if (mid) { if (!validId(mid)) return res.status(400).json({ error: 'Bad id' }); }
      else mid = randomBytes(8).toString('hex').slice(0, 12);
      if (!isBlobUrl(b.front) || (b.back && !isBlobUrl(b.back))) return res.status(400).json({ error: 'Bad image url' });

      const old = await readMeta(mid);
      const meta = {
        id: mid,
        name: String(b.name || 'ID').slice(0, 120),
        phone: String(b.phone || '').trim().slice(0, 40),
        emergencyName: String(b.emergencyName || '').trim().slice(0, 120),
        emergencyPhone: String(b.emergencyPhone || '').trim().slice(0, 40),
        front: b.front,
        back: b.back || null,
        qr: {
          fg: cleanColor(b.qr && b.qr.fg, '#000000'),
          bg: cleanColor(b.qr && b.qr.bg, '#ffffff'),
          transparent: !!(b.qr && b.qr.transparent),
        },
        ts: (old && old.ts) || Date.now(),
      };
      await writeMeta(meta);
      if (old) await removeUrls([old.front !== meta.front && old.front, old.back && old.back !== meta.back && old.back]);
      return res.status(200).json(meta);
    }

    if (req.method === 'DELETE') {
      if (!validId(id)) return res.status(400).json({ error: 'Bad id' });
      const old = await readMeta(id);
      if (old) await removeUrls([old.front, old.back]);
      try { const h = await head(`meta/${id}.json`); await del(h.url); } catch {}
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
