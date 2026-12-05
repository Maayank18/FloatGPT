import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

interface WorkspaceStatus {
  enabled: boolean;
  connected: boolean;
  email?: string;
  error?: string;
}

const EMPTY: WorkspaceStatus = { enabled: false, connected: false };

export function WorkspaceMcpCard() {
  const api = typeof window !== 'undefined' ? window.electronAPI?.mcp : undefined;
  const [status, setStatus] = useState<WorkspaceStatus>(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!api) return;
    api.getWorkspaceStatus().then((next) => {
      if (next) {
        setStatus(next);
        window.dispatchEvent(new CustomEvent('floatgpt-workspace'));
      }
    }).catch(() => {});
  }, [api]);

  const refresh = async () => {
    if (!api) return;
    const next = await api.getWorkspaceStatus();
    if (next) setStatus(next);
    window.dispatchEvent(new CustomEvent('floatgpt-workspace'));
  };

  const toggle = async () => {
    if (!api) return;
    setBusy(true);
    try {
      const next = await api.toggleWorkspace(!status.enabled);
      if (next) setStatus(next);
      window.dispatchEvent(new CustomEvent('floatgpt-workspace'));
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!api) return;
    setBusy(true);
    setNote('');
    try {
      const result = await api.connectWorkspace({ clientId, clientSecret });
      setClientSecret('');
      if (!result?.ok) {
        setNote(result?.error || 'Google did not connect.');
        return;
      }
      setOpen(false);
      setClientId('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!api) return;
    setBusy(true);
    try {
      await api.disconnectWorkspace();
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const pill = busy ? 'Syncing' : status.connected ? 'Connected' : 'Disconnected';

  return (
    <div className="bg-card border border-card-border rounded-2xl p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-card-border bg-bg text-sm font-semibold text-text-primary">G</span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary">Google Workspace</p>
              <p className="text-[11px] text-text-secondary leading-relaxed">Turn this on to use /gmail, /drive, /docs, and /workspace. Off, those commands stay out of chat.</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={!api || busy}
          aria-pressed={status.enabled}
          className={`relative mt-1 h-5 w-9 shrink-0 overflow-hidden rounded-full transition-colors duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${status.enabled ? 'bg-accent' : 'bg-card-border'}`}
        >
          <span
            className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[left] duration-300"
            style={{ left: status.enabled ? 18 : 2 }}
          />
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${status.connected ? 'border-accent/40 text-accent' : 'border-card-border text-text-muted'}`}>
          {pill}{status.email ? ` · ${status.email}` : ''}
        </span>
        {api && (
          status.connected ? (
            <button type="button" onClick={disconnect} className="text-[11px] font-semibold text-text-secondary hover:text-text-primary">Disconnect</button>
          ) : (
            <button type="button" onClick={() => { setNote(''); setOpen(true); }} className="text-[11px] font-semibold text-accent">Connect</button>
          )
        )}
      </div>
      {!api && (
        <p className="mt-2 text-[11px] text-text-muted">Google Workspace connects in the desktop app.</p>
      )}
      {status.error && <p className="mt-2 text-[11px] text-text-secondary">{status.error}</p>}

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="mt-3 rounded-xl border border-card-border bg-bg p-3"
          >
            <p className="text-[11px] text-text-secondary leading-relaxed">
              Use a Google Cloud OAuth client. Add this redirect: <span className="text-text-primary">http://127.0.0.1:47821/callback</span>
            </p>
            <input
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder="Client id"
              autoComplete="off"
              className="mt-2 w-full rounded-lg border border-card-border bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
            />
            <input
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
              placeholder="Client secret"
              type="password"
              autoComplete="off"
              className="mt-2 w-full rounded-lg border border-card-border bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
            />
            {note && <p className="mt-2 text-[11px] text-text-secondary">{note}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-text-secondary">Cancel</button>
              <button type="button" onClick={connect} disabled={busy} className="rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">Authorize</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
