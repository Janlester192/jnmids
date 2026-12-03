import { handleUpload } from '@vercel/blob/client';
import { checkPassword } from './_lib.js';

// Issues short-lived upload tokens so the browser can upload images straight
// to Vercel Blob (no 4.5MB function body limit). Requires the admin password.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const json = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!checkPassword(String(clientPayload || ''), process.env.ADMIN_PASSWORD || '')) {
          throw new Error('Unauthorized');
        }
        if (!/^ids\/[a-z0-9]{8,32}\//.test(pathname)) throw new Error('Bad path');
        return {
          allowedContentTypes: ['image/*'],
          maximumSizeInBytes: 30 * 1024 * 1024,
        };
      },
      onUploadCompleted: async () => {},
    });
    return res.status(200).json(json);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
}
