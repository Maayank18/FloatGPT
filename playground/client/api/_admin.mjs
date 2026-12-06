import { ObjectId } from 'mongodb';
import { cleanEmail, db, readAccount } from './_account.mjs';
import { PREVIOUS_DOWNLOADS } from './_installStore.mjs';

export const ADMIN_EMAIL = 'gargmayank1805@gmail.com';
const GITHUB_REPO = 'Maayank18/FloatGPT';
const GITHUB_CACHE_MS = 60_000;

let githubCache = { fetchedAt: 0, data: null };

export function isAdminEmail(email) {
  return cleanEmail(email) === ADMIN_EMAIL;
}

export async function verifyAdminAccount(req) {
  const account = readAccount(req);
  if (!account || typeof account.id !== 'string' || !ObjectId.isValid(account.id)) {
    return { ok: false, status: 401, error: 'Sign in required to access admin console.' };
  }
  const database = await db();
  const doc = await database.collection('users').findOne(
    { _id: new ObjectId(account.id) },
    { projection: { _id: 1, email: 1, name: 1 } },
  );
  if (!doc) {
    return { ok: false, status: 401, error: 'Account session expired. Sign in again.' };
  }
  if (!isAdminEmail(doc.email)) {
    return { ok: false, status: 403, error: 'Restricted: Authorized admin account required.' };
  }
  return {
    ok: true,
    admin: {
      id: doc._id.toHexString(),
      email: cleanEmail(doc.email),
      name: String(doc.name || 'Admin'),
    },
  };
}

async function fetchGitHubStats() {
  const now = Date.now();
  if (githubCache.data && now - githubCache.fetchedAt < GITHUB_CACHE_MS) {
    return githubCache.data;
  }
  const headers = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'FloatGPT-Admin/2.3.4',
  };
  try {
    const [repoRes, relRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${GITHUB_REPO}`, { headers, signal: AbortSignal.timeout(3500) }),
      fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`, { headers, signal: AbortSignal.timeout(3500) }),
    ]);

    if (!repoRes.ok && !relRes.ok) {
      return { available: false, releases: [] };
    }

    const repoJson = repoRes.ok ? await repoRes.json() : {};
    const relJson = relRes.ok ? await relRes.json() : [];

    const releases = (Array.isArray(relJson) ? relJson : []).map((rel) => {
      const assets = (Array.isArray(rel.assets) ? rel.assets : []).map((a) => ({
        name: String(a.name || ''),
        downloadCount: Number(a.download_count) || 0,
        sizeMb: Math.round(((Number(a.size) || 0) / (1024 * 1024)) * 10) / 10,
      }));
      return {
        tag: String(rel.tag_name || ''),
        name: String(rel.name || rel.tag_name || ''),
        publishedAt: rel.published_at || null,
        totalAssetDownloads: assets.reduce((sum, a) => sum + a.downloadCount, 0),
        assets,
      };
    });

    const totalBinaryDownloads = releases.reduce((sum, r) => sum + r.totalAssetDownloads, 0);

    const result = {
      available: true,
      stars: Number(repoJson.stargazers_count) || 0,
      forks: Number(repoJson.forks_count) || 0,
      watchers: Number(repoJson.subscribers_count) || 0,
      openIssues: Number(repoJson.open_issues_count) || 0,
      totalBinaryDownloads,
      releases,
    };
    githubCache = { fetchedAt: now, data: result };
    return result;
  } catch {
    return githubCache.data || { available: false, releases: [] };
  }
}

function isoDay(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export async function buildAdminOverview(days = 30) {
  const span = Math.max(7, Math.min(90, Number(days) || 30));
  const database = await db();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const cutoff24h = new Date(now - dayMs);
  const cutoff7d = new Date(now - 7 * dayMs);

  const [usersRaw, downloadsRaw, installsRaw, profileStatsRaw, github] = await Promise.all([
    database
      .collection('users')
      .find({}, { projection: { _id: 1, name: 1, email: 1, provider: 1, createdAt: 1, lastLoginAt: 1 } })
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray(),
    database
      .collection('downloads')
      .find({}, { projection: { _id: 0, downloadId: 1, platform: 1, version: 1, userId: 1, userEmail: 1, userName: 1, device: 1, createdAt: 1 } })
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray(),
    database
      .collection('installs')
      .find({}, { projection: { _id: 0, installId: 1, platform: 1, version: 1, mode: 1, launches: 1, createdAt: 1, lastSeenAt: 1 } })
      .sort({ lastSeenAt: -1, createdAt: -1 })
      .limit(500)
      .toArray(),
    database
      .collection('profiles')
      .aggregate([
        {
          $project: {
            _id: 0,
            userId: 1,
            updatedAt: 1,
            tasksCount: { $size: { $ifNull: ['$profile.tasks', []] } },
            goalsCount: { $size: { $ifNull: ['$profile.goals', []] } },
            sessionsCount: { $size: { $ifNull: ['$profile.pastSessions', []] } },
          },
        },
      ])
      .toArray(),
    fetchGitHubStats(),
  ]);

  const profileByUserId = new Map();
  for (const p of profileStatsRaw) {
    if (p?.userId) profileByUserId.set(String(p.userId), p);
  }

  const downloadsByEmail = new Map();
  const downloadsByUserId = new Map();
  for (const dl of downloadsRaw) {
    if (dl.userId) downloadsByUserId.set(dl.userId, (downloadsByUserId.get(dl.userId) || 0) + 1);
    if (dl.userEmail) downloadsByEmail.set(cleanEmail(dl.userEmail), (downloadsByEmail.get(cleanEmail(dl.userEmail)) || 0) + 1);
  }

  let googleUsers = 0;
  let emailUsers = 0;
  let newUsers24h = 0;
  let newUsers7d = 0;

  const users = usersRaw.map((u) => {
    const id = u._id.toHexString();
    const email = cleanEmail(u.email);
    const provider = u.provider === 'google' ? 'google' : 'email';
    if (provider === 'google') googleUsers += 1;
    else emailUsers += 1;
    const createdAt = u.createdAt ? new Date(u.createdAt) : null;
    if (createdAt && createdAt >= cutoff24h) newUsers24h += 1;
    if (createdAt && createdAt >= cutoff7d) newUsers7d += 1;
    const prof = profileByUserId.get(id);
    const dlCount = downloadsByUserId.get(id) || downloadsByEmail.get(email) || 0;
    return {
      id,
      name: String(u.name || '—'),
      email,
      provider,
      createdAt: createdAt ? createdAt.toISOString() : null,
      lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      lastSyncedAt: prof?.updatedAt ? new Date(prof.updatedAt).toISOString() : null,
      downloadsCount: dlCount,
      tasksCount: Number(prof?.tasksCount) || 0,
      goalsCount: Number(prof?.goalsCount) || 0,
      sessionsCount: Number(prof?.sessionsCount) || 0,
    };
  });

  const downloads = downloadsRaw.map((d) => ({
    downloadId: String(d.downloadId || ''),
    platform: String(d.platform || 'win'),
    version: String(d.version || '—'),
    userId: d.userId ? String(d.userId) : null,
    userName: d.userName ? String(d.userName) : 'Guest Visitor',
    userEmail: d.userEmail ? cleanEmail(d.userEmail) : '—',
    device: String(d.device || 'Web'),
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
  }));

  let packagedInstalls = 0;
  let sourceInstalls = 0;
  let dau24h = 0;
  let wau7d = 0;
  let totalLaunches = 0;

  const installs = installsRaw.map((ins) => {
    const mode = ins.mode === 'source' ? 'source' : ins.mode === 'web' ? 'web' : 'packaged';
    if (mode === 'source') sourceInstalls += 1;
    else packagedInstalls += 1;
    const lastSeen = ins.lastSeenAt || ins.createdAt;
    const lastDate = lastSeen ? new Date(lastSeen) : null;
    if (lastDate && lastDate >= cutoff24h) dau24h += 1;
    if (lastDate && lastDate >= cutoff7d) wau7d += 1;
    const launches = Math.max(1, Number(ins.launches) || 1);
    totalLaunches += launches;
    return {
      installId: String(ins.installId || '').slice(0, 14),
      platform: String(ins.platform || 'win'),
      version: String(ins.version || '—'),
      mode,
      launches,
      createdAt: ins.createdAt ? new Date(ins.createdAt).toISOString() : null,
      lastSeenAt: lastDate ? lastDate.toISOString() : null,
    };
  });

  // Build daily trend buckets over the requested span
  const dayMap = new Map();
  for (let i = span - 1; i >= 0; i--) {
    const dateKey = isoDay(new Date(now - i * dayMs));
    dayMap.set(dateKey, { date: dateKey, label: dateKey.slice(5), signups: 0, downloads: 0, installs: 0 });
  }
  for (const u of users) {
    const key = isoDay(u.createdAt);
    if (dayMap.has(key)) dayMap.get(key).signups += 1;
  }
  for (const d of downloads) {
    const key = isoDay(d.createdAt);
    if (dayMap.has(key)) dayMap.get(key).downloads += 1;
  }
  for (const ins of installs) {
    const key = isoDay(ins.createdAt);
    if (dayMap.has(key)) dayMap.get(key).installs += 1;
  }

  // Build version adoption distribution
  const versionMap = new Map();
  const bumpVersion = (ver, field) => {
    const clean = ver && ver !== '—' ? ver : 'Unknown';
    if (!versionMap.has(clean)) versionMap.set(clean, { version: clean, downloads: 0, installs: 0 });
    versionMap.get(clean)[field] += 1;
  };
  for (const d of downloads) bumpVersion(d.version, 'downloads');
  for (const ins of installs) bumpVersion(ins.version, 'installs');
  const versionBreakdown = [...versionMap.values()].sort((a, b) => b.downloads + b.installs - (a.downloads + a.installs));

  const siteRecordedDownloads = downloads.length;
  const baselineDownloads = PREVIOUS_DOWNLOADS.win + PREVIOUS_DOWNLOADS.mac + PREVIOUS_DOWNLOADS.linux;

  return {
    ok: true,
    generatedAt: new Date(now).toISOString(),
    summary: {
      totalUsers: users.length,
      googleUsers,
      emailUsers,
      newUsers24h,
      newUsers7d,
      siteRecordedDownloads,
      totalDownloadsWithBaseline: baselineDownloads + siteRecordedDownloads,
      baselineDownloads,
      downloadsLast24h: downloads.filter((d) => d.createdAt && new Date(d.createdAt) >= cutoff24h).length,
      totalInstalls: installs.length,
      packagedInstalls,
      sourceInstalls,
      dau24h,
      wau7d,
      totalLaunches,
      engagedWorkspaces: profileStatsRaw.filter((p) => (p.tasksCount || 0) > 0 || (p.sessionsCount || 0) > 0).length,
    },
    dailySeries: [...dayMap.values()],
    versionBreakdown,
    downloads: downloads.slice(0, 150),
    users: users.slice(0, 200),
    installs: installs.slice(0, 150),
    github,
  };
}
