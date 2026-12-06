import { ObjectId } from 'mongodb';
import { db, readAccount } from '../../playground/client/api/_account.mjs';
import { readBody, recordDownload, summarizeUserAgent } from '../_installStore.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Use POST.' });
    return;
  }
  try {
    const meta = { device: summarizeUserAgent(req.headers['user-agent']) };
    const account = readAccount(req);
    if (account?.id && process.env.MONGODB_URI) {
      try {
        const database = await db();
        const user = await database.collection('users').findOne(
          { _id: new ObjectId(account.id) },
          { projection: { email: 1, name: 1 } },
        );
        if (user) {
          meta.userId = account.id;
          meta.userEmail = user.email;
          meta.userName = user.name || '';
        }
      } catch {
        meta.userId = account.id;
        meta.userEmail = account.email;
      }
    }
    const result = await recordDownload(readBody(req), meta);
    res.setHeader('Cache-Control', 'no-store');
    if (result.status) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(200).json(result);
  } catch {
    res.status(503).json({ error: 'Download count is unavailable.' });
  }
}
