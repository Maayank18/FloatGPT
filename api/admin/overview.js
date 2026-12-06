import { buildAdminOverview, verifyAdminAccount } from '../_admin.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Use GET.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store, private');
  try {
    const auth = await verifyAdminAccount(req);
    if (!auth.ok) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    const days = Number(req.query?.days) || 30;
    const overview = await buildAdminOverview(days);
    res.status(200).json({ ...overview, admin: auth.admin });
  } catch (err) {
    console.error('[Admin overview]', err instanceof Error ? err.message : 'failed');
    res.status(500).json({ error: 'Could not load admin telemetry.' });
  }
}
