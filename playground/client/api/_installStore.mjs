import { MongoClient } from 'mongodb';

let clientPromise = null;
let indexPromise = null;

function database() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing');
  if (!clientPromise) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    clientPromise = client.connect().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise.then((client) => client.db('floatgpt'));
}

async function installs() {
  const db = await database();
  const collection = db.collection('installs');
  if (!indexPromise) indexPromise = collection.createIndex({ installId: 1 }, { unique: true });
  await indexPromise;
  return collection;
}

let downloadIndexPromise = null;

async function downloads() {
  const db = await database();
  const collection = db.collection('downloads');
  if (!downloadIndexPromise) downloadIndexPromise = collection.createIndex({ downloadId: 1 }, { unique: true });
  await downloadIndexPromise;
  return collection;
}

export function cleanInstall(body) {
  const installId = String(body?.installId || '').trim();
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(installId)) return null;
  const raw = String(body?.platform || 'win').toLowerCase();
  const platform = raw === 'mac' || raw === 'darwin' ? 'mac' : raw === 'linux' ? 'linux' : 'win';
  const version = String(body?.version || '').replace(/[^\w.-]/g, '').slice(0, 32);
  const rawMode = String(body?.mode || 'packaged').toLowerCase();
  const mode = rawMode === 'source' ? 'source' : rawMode === 'web' ? 'web' : 'packaged';
  return { installId, platform, version, mode };
}

export function summarizeUserAgent(uaRaw) {
  const ua = String(uaRaw || '');
  if (!ua) return 'Unknown';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Macintosh|Mac OS/i.test(ua)
      ? 'macOS'
      : /Linux/i.test(ua)
        ? 'Linux'
        : 'Desktop';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  return `${os} · ${browser}`;
}

export function readBody(req) {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

// 27 Windows installer files were already downloaded from GitHub.
// 2 more people clicked Download before this route existed on the site.
// The public Windows number is this baseline plus each later click.
export const PREVIOUS_DOWNLOADS = { win: 29, mac: 4, linux: 0 };

export function combineCounts(installBy = {}, downloadBy = {}) {
  const installsWin = installBy.win || 0;
  const installsMac = installBy.mac || 0;
  const downloadsWin = downloadBy.win || 0;
  const downloadsMac = downloadBy.mac || 0;
  const linux = (installBy.linux || 0) + (downloadBy.linux || 0);
  const win = PREVIOUS_DOWNLOADS.win + downloadsWin;
  const mac = PREVIOUS_DOWNLOADS.mac + downloadsMac;
  return {
    win,
    mac,
    linux,
    total: win + mac + linux,
    previousWin: PREVIOUS_DOWNLOADS.win,
    previousMac: PREVIOUS_DOWNLOADS.mac,
    recordedWin: downloadsWin,
    recordedMac: downloadsMac,
    downloadsWin,
    downloadsMac,
    installsWin,
    installsMac,
  };
}

async function countsByPlatform(collection) {
  const rows = await collection.aggregate([{ $group: { _id: '$platform', n: { $sum: 1 } } }]).toArray();
  return Object.fromEntries(rows.map((row) => [row._id, row.n]));
}

export async function readInstallCounts() {
  const [installBy, downloadBy] = await Promise.all([
    installs().then(countsByPlatform),
    downloads().then(countsByPlatform),
  ]);
  return combineCounts(installBy, downloadBy);
}

export async function recordInstall(body) {
  const row = cleanInstall(body);
  if (!row) return { status: 400, error: 'That install id is not valid.' };
  const collection = await installs();
  const now = new Date();
  const result = await collection.updateOne(
    { installId: row.installId },
    {
      $setOnInsert: {
        installId: row.installId,
        kind: 'install',
        createdAt: now,
      },
      $set: {
        platform: row.platform,
        version: row.version,
        mode: row.mode,
        lastSeenAt: now,
      },
      $inc: { launches: 1 },
    },
    { upsert: true },
  );
  const counts = await readInstallCounts();
  return { ok: true, counted: result.upsertedCount === 1, kind: 'install', ...counts };
}

export async function recordDownload(body, meta = {}) {
  const row = cleanInstall({ ...body, installId: body?.downloadId || body?.installId });
  if (!row) return { status: 400, error: 'That download id is not valid.' };
  const collection = await downloads();
  const now = new Date();
  const doc = {
    downloadId: row.installId,
    platform: row.platform,
    version: row.version,
    kind: 'download',
    createdAt: now,
    ...(meta.userId ? { userId: String(meta.userId).slice(0, 64) } : {}),
    ...(meta.userEmail ? { userEmail: String(meta.userEmail).toLowerCase().slice(0, 120) } : {}),
    ...(meta.userName ? { userName: String(meta.userName).slice(0, 80) } : {}),
    ...(meta.device ? { device: String(meta.device).slice(0, 48) } : {}),
  };
  const result = await collection.updateOne(
    { downloadId: row.installId },
    { $setOnInsert: doc },
    { upsert: true },
  );
  const counts = await readInstallCounts();
  return { ok: true, counted: result.upsertedCount === 1, kind: 'download', ...counts };
}
