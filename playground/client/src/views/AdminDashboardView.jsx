import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Clock,
  Code2,
  DownloadCloud,
  FileSpreadsheet,
  GitFork,
  Laptop,
  Mail,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import { NotFound404View } from './NotFound404View';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export const ADMIN_EMAIL = 'gargmayank1805@gmail.com';

export function isAdminUser(user) {
  return String(user?.email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function relativeTime(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 'just now';
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function csvSafeCell(value) {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportCsv(filename, headers, rows) {
  const lines = [headers.map(csvSafeCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvSafeCell).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function StatCard({ icon: Icon, label, value, sub, badge }) {
  return (
    <div className="rounded-2xl border border-card-border bg-panel/90 p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">{label}</span>
        <div className="flex items-center gap-1.5">
          {badge && (
            <span className="rounded-full bg-accent/15 border border-accent/25 px-2 py-0.5 text-[10px] font-semibold text-accent">
              {badge}
            </span>
          )}
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-bg border border-card-border text-accent">
            <Icon className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>
      <div>
        <div className="text-2xl font-bold tracking-tight text-text-primary tabular-nums">{value}</div>
        {sub && <p className="mt-1 text-[11px] text-text-secondary truncate">{sub}</p>}
      </div>
    </div>
  );
}

export const AdminDashboardView = ({ user, onBack }) => {
  const allowed = isAdminUser(user);
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState('downloads');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async (span = days) => {
    if (!allowed) return;
    const token = localStorage.getItem('floatgpt_account_token') || '';
    if (!token) {
      setError('Session token missing. Sign in again.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/overview?days=${span}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `Request failed (${res.status})`);
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin telemetry.');
    } finally {
      setLoading(false);
    }
  }, [allowed, days]);

  useEffect(() => {
    void loadOverview(days);
  }, [days, loadOverview]);

  const query = search.trim().toLowerCase();

  const filteredDownloads = useMemo(() => {
    const list = data?.downloads || [];
    if (!query) return list;
    return list.filter((d) =>
      `${d.userName} ${d.userEmail} ${d.platform} ${d.version} ${d.device}`.toLowerCase().includes(query),
    );
  }, [data, query]);

  const filteredUsers = useMemo(() => {
    const list = data?.users || [];
    if (!query) return list;
    return list.filter((u) => `${u.name} ${u.email} ${u.provider}`.toLowerCase().includes(query));
  }, [data, query]);

  const filteredInstalls = useMemo(() => {
    const list = data?.installs || [];
    if (!query) return list;
    return list.filter((i) =>
      `${i.installId} ${i.mode} ${i.platform} ${i.version}`.toLowerCase().includes(query),
    );
  }, [data, query]);

  if (!allowed) {
    return <NotFound404View onGoHome={onBack} />;
  }

  const s = data?.summary || {};
  const gh = data?.github || {};

  const handleExportCurrentCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'downloads') {
      exportCsv(
        `floatgpt-downloads-${stamp}.csv`,
        ['Name', 'Email', 'Platform', 'Version', 'Device', 'Downloaded At'],
        filteredDownloads.map((d) => [d.userName, d.userEmail, d.platform, d.version, d.device, d.createdAt || '']),
      );
    } else if (tab === 'users') {
      exportCsv(
        `floatgpt-users-${stamp}.csv`,
        ['Name', 'Email', 'Provider', 'Joined At', 'Last Login', 'Downloads', 'Tasks', 'Sessions'],
        filteredUsers.map((u) => [
          u.name,
          u.email,
          u.provider,
          u.createdAt || '',
          u.lastLoginAt || '',
          u.downloadsCount,
          u.tasksCount,
          u.sessionsCount,
        ]),
      );
    } else if (tab === 'installs') {
      exportCsv(
        `floatgpt-installs-${stamp}.csv`,
        ['Install ID', 'Mode', 'Platform', 'Version', 'Launches', 'First Seen', 'Last Seen'],
        filteredInstalls.map((i) => [
          i.installId,
          i.mode,
          i.platform,
          i.version,
          i.launches,
          i.createdAt || '',
          i.lastSeenAt || '',
        ]),
      );
    }
  };

  return (
    <div className="custom-scrollbar flex-1 overflow-y-auto bg-bg px-4 py-6 md:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header Bar */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between rounded-2xl border border-card-border bg-panel/90 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 border border-accent/30 text-accent">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-text-primary tracking-tight">FloatGPT Admin Command Center</h1>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  Verified Owner
                </span>
              </div>
              <p className="mt-0.5 text-xs text-text-secondary">
                Signed in as <span className="font-mono text-text-primary">{user?.email}</span>
                {data?.generatedAt && ` · Updated ${relativeTime(data.generatedAt)} (${fmtDateTime(data.generatedAt)})`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-card-border bg-bg p-0.5 text-[11px]">
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                    days === d ? 'bg-accent text-white' : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadOverview(days)}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-xl border border-card-border bg-bg px-3 py-1.5 text-xs font-semibold text-text-primary hover:border-accent/50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {tab !== 'releases' && (
              <button
                type="button"
                onClick={handleExportCurrentCsv}
                disabled={!data}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <StatCard
            icon={DownloadCloud}
            label="Site Downloads"
            value={s.totalDownloadsWithBaseline ?? '—'}
            badge={s.downloadsLast24h ? `+${s.downloadsLast24h} / 24h` : undefined}
            sub={`${s.siteRecordedDownloads ?? 0} tracked + ${s.baselineDownloads ?? 33} baseline`}
          />
          <StatCard
            icon={Package}
            label="GitHub Releases"
            value={gh.available ? gh.totalBinaryDownloads : '—'}
            sub={gh.available ? `Across ${(gh.releases || []).length} release tags` : 'GitHub API offline'}
          />
          <StatCard
            icon={Laptop}
            label="Desktop Installs"
            value={s.totalInstalls ?? '—'}
            sub={`${s.packagedInstalls ?? 0} packaged · ${s.sourceInstalls ?? 0} source`}
          />
          <StatCard
            icon={Activity}
            label="Active Apps (DAU)"
            value={s.dau24h ?? '—'}
            badge={`${s.wau7d ?? 0} WAU`}
            sub={`${s.totalLaunches ?? 0} total launches recorded`}
          />
          <StatCard
            icon={Users}
            label="Registered Users"
            value={s.totalUsers ?? '—'}
            badge={s.newUsers7d ? `+${s.newUsers7d} / 7d` : undefined}
            sub={`${s.googleUsers ?? 0} Google · ${s.emailUsers ?? 0} Email`}
          />
          <StatCard
            icon={Star}
            label="GitHub Repo"
            value={gh.available ? gh.stars : '—'}
            sub={gh.available ? `${gh.forks} forks · ${s.engagedWorkspaces ?? 0} active syncs` : 'GitHub API unavailable'}
          />
        </div>

        {/* Analytics Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-2xl border border-card-border bg-panel/90 p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-text-primary">Daily Signups, Downloads & App Installs</h2>
                <p className="text-[11px] text-text-muted">Last {days} days across Playground and Desktop Orb</p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-text-secondary">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#6366f1]" />Downloads</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10b981]" />Signups</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#f59e0b]" />Installs</span>
              </div>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data?.dailySeries || []} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dlGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="suGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} minTickGap={16} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f131c',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area type="monotone" dataKey="downloads" stroke="#6366f1" fillOpacity={1} fill="url(#dlGrad)" strokeWidth={2} />
                  <Area type="monotone" dataKey="signups" stroke="#10b981" fillOpacity={1} fill="url(#suGrad)" strokeWidth={2} />
                  <Area type="monotone" dataKey="installs" stroke="#f59e0b" fillOpacity={0} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-card-border bg-panel/90 p-5">
            <div className="mb-4">
              <h2 className="text-sm font-semibold text-text-primary">Version Distribution</h2>
              <p className="text-[11px] text-text-muted">Recorded downloads & active clients by release</p>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(data?.versionBreakdown || []).slice(0, 6)} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="version" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f131c',
                      borderColor: 'rgba(255,255,255,0.12)',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="downloads" fill="#6366f1" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="installs" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Detailed Records Explorer */}
        <div className="rounded-2xl border border-card-border bg-panel/90 overflow-hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-card-border px-4 py-3 bg-bg/40">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'downloads', label: `Downloads (${filteredDownloads.length})`, icon: DownloadCloud },
                { id: 'users', label: `Users (${filteredUsers.length})`, icon: Users },
                { id: 'installs', label: `Installs & Source (${filteredInstalls.length})`, icon: Code2 },
                { id: 'releases', label: `GitHub Releases (${(gh.releases || []).length})`, icon: GitFork },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      tab === t.id
                        ? 'bg-accent text-white shadow-sm'
                        : 'text-text-secondary hover:bg-bg hover:text-text-primary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {tab !== 'releases' && (
              <label className="flex items-center gap-2 rounded-xl border border-card-border bg-bg px-3 py-1.5 text-xs focus-within:border-accent/60">
                <Search className="w-3.5 h-3.5 text-text-muted shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter name, email, version, platform..."
                  className="bg-transparent text-text-primary placeholder:text-text-muted focus:outline-none w-56"
                />
              </label>
            )}
          </div>

          <div className="overflow-x-auto">
            {tab === 'downloads' && (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-card-border bg-bg/30 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-4 py-3">User Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Platform</th>
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3">Device / Browser</th>
                    <th className="px-4 py-3">Download Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-card-border/60">
                  {filteredDownloads.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-text-muted">No recorded downloads match this filter yet.</td></tr>
                  ) : (
                    filteredDownloads.map((d) => (
                      <tr key={d.downloadId} className="hover:bg-bg/40 transition-colors">
                        <td className="px-4 py-2.5 font-medium text-text-primary">{d.userName}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-text-secondary">{d.userEmail}</td>
                        <td className="px-4 py-2.5">
                          <span className="rounded-md bg-bg border border-card-border px-2 py-0.5 text-[10px] font-semibold uppercase text-text-primary">
                            {d.platform}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-accent">v{d.version}</td>
                        <td className="px-4 py-2.5 text-text-secondary">{d.device}</td>
                        <td className="px-4 py-2.5 text-text-secondary whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-text-muted" />
                            {fmtDateTime(d.createdAt)}
                            <span className="text-[10px] text-text-muted">({relativeTime(d.createdAt)})</span>
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'users' && (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-card-border bg-bg/30 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Auth</th>
                    <th className="px-4 py-3">Downloads</th>
                    <th className="px-4 py-3">Tasks / Sessions</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-card-border/60">
                  {filteredUsers.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-text-muted">No users found.</td></tr>
                  ) : (
                    filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-bg/40 transition-colors">
                        <td className="px-4 py-2.5 font-medium text-text-primary">{u.name}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-text-secondary">{u.email}</td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            u.provider === 'google'
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                              : 'bg-bg border border-card-border text-text-secondary'
                          }`}>
                            <Mail className="w-2.5 h-2.5" />
                            {u.provider}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums font-semibold text-text-primary">{u.downloadsCount}</td>
                        <td className="px-4 py-2.5 tabular-nums text-text-secondary">
                          {u.tasksCount} tasks · {u.sessionsCount} sessions
                        </td>
                        <td className="px-4 py-2.5 text-text-secondary whitespace-nowrap">{fmtDateTime(u.createdAt)}</td>
                        <td className="px-4 py-2.5 text-text-secondary whitespace-nowrap">
                          {u.lastLoginAt ? `${fmtDateTime(u.lastLoginAt)} (${relativeTime(u.lastLoginAt)})` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'installs' && (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-card-border bg-bg/30 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-4 py-3">Install ID</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3">Platform</th>
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3">Launches</th>
                    <th className="px-4 py-3">First Seen</th>
                    <th className="px-4 py-3">Last Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-card-border/60">
                  {filteredInstalls.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-text-muted">No desktop installs recorded yet.</td></tr>
                  ) : (
                    filteredInstalls.map((i, idx) => (
                      <tr key={`${i.installId}-${idx}`} className="hover:bg-bg/40 transition-colors">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-text-secondary">{i.installId}…</td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            i.mode === 'source'
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-accent/15 text-accent border border-accent/25'
                          }`}>
                            {i.mode === 'source' ? 'Open Source (dev)' : 'Packaged Installer'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 uppercase font-semibold text-text-primary">{i.platform}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-text-primary">v{i.version}</td>
                        <td className="px-4 py-2.5 tabular-nums font-semibold text-text-primary">{i.launches}</td>
                        <td className="px-4 py-2.5 text-text-secondary whitespace-nowrap">{fmtDateTime(i.createdAt)}</td>
                        <td className="px-4 py-2.5 text-text-secondary whitespace-nowrap">
                          {fmtDateTime(i.lastSeenAt)} <span className="text-[10px] text-text-muted">({relativeTime(i.lastSeenAt)})</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {tab === 'releases' && (
              <div className="divide-y divide-card-border/60">
                {(gh.releases || []).length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-text-muted">No GitHub release telemetry available.</p>
                ) : (
                  (gh.releases || []).map((rel) => (
                    <div key={rel.tag} className="p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-text-primary">{rel.tag}</span>
                          <span className="text-xs text-text-secondary">{rel.name}</span>
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                            {rel.totalAssetDownloads} downloads
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-text-muted">Published {fmtDateTime(rel.publishedAt)}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(rel.assets || []).map((asset) => (
                          <span
                            key={asset.name}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-card-border bg-bg px-2.5 py-1 text-[11px]"
                          >
                            <ArrowUpRight className="w-3 h-3 text-accent" />
                            <span className="font-mono text-text-primary">{asset.name}</span>
                            <span className="text-text-muted">({asset.sizeMb} MB · <strong className="text-text-primary">{asset.downloadCount}</strong>)</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
