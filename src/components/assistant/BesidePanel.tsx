import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Video } from 'lucide-react';
import { getStoredAccount } from '../../lib/accountSession';

const NAME_KEY = 'floatgpt_beside_name';

function readName(): string {
  try {
    const saved = localStorage.getItem(NAME_KEY)?.trim();
    if (saved) return saved.slice(0, 32);
  } catch {
    /* the account name is the fallback */
  }
  const account = getStoredAccount()?.displayName?.trim();
  if (account) return account.slice(0, 32);
  return 'Float';
}

function CodeMark({ code }: { code: string }) {
  const digits = (code || '------').replace(/\D/g, '').padEnd(6, '–').slice(0, 6);
  return (
    <p
      className="flex items-center justify-center gap-3 font-mono text-[32px] font-semibold tracking-[0.14em] text-text-primary tabular-nums"
      aria-label={`Your code ${digits}`}
    >
      <span>{digits.slice(0, 3)}</span>
      <span className="h-1 w-1 rounded-full bg-text-muted/80" aria-hidden="true" />
      <span>{digits.slice(3)}</span>
    </p>
  );
}

export function BesidePanel({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState(readName);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [opening, setOpening] = useState(false);
  const [docked, setDocked] = useState(false);
  const [problem, setProblem] = useState('');
  const [discovery, setDiscovery] = useState(true);
  const [booted, setBooted] = useState(false);
  const nameRef = useRef(name);
  nameRef.current = name;

  useEffect(() => {
    const api = window.electronAPI?.beside;
    if (!api) {
      setProblem('Beside runs in the desktop app.');
      setBooted(true);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const status = await api.lobby?.(true);
        if (!alive) return;
        if (status?.dock?.open) setDocked(true);
        const result = await api.start(nameRef.current);
        if (!alive) return;
        if (!result?.ok) setProblem(result?.error || 'Beside could not listen on this network.');
        else {
          setDiscovery(result.discovery !== false);
          if (result.code) setRoomCode(result.code);
        }
      } catch (err: unknown) {
        if (!alive) return;
        const text = err instanceof Error ? err.message : '';
        setProblem(text.includes('No handler')
          ? 'Restart FloatGPT, then open Beside again.'
          : 'Beside could not listen on this network.');
      } finally {
        if (alive) setBooted(true);
      }
    })();
    const unsub = api.onEvent((event) => {
      if (!alive) return;
      if (event.kind === 'code' && event.code) setRoomCode(event.code);
    });
    const unsubDock = api.onDock?.((status) => {
      if (!alive) return;
      setDocked(!!status.open);
    });
    return () => {
      alive = false;
      unsub();
      unsubDock?.();
      if (api.lobby) api.lobby(false).catch(() => {});
      else api.stop().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = name.trim().slice(0, 32);
      try { localStorage.setItem(NAME_KEY, next); } catch { /* private mode can refuse storage */ }
      void window.electronAPI?.beside?.setName(next)?.catch(() => {});
    }, 250);
    return () => window.clearTimeout(handle);
  }, [name]);

  const openRoom = async (action: 'host' | 'guest') => {
    const api = window.electronAPI?.beside;
    if (!api?.openDock) {
      setProblem('Restart FloatGPT, then open Beside again.');
      return;
    }
    if (opening) return;
    setProblem('');
    setOpening(true);
    try {
      const result = await api.openDock({
        action,
        code: action === 'guest' ? joinCode : undefined,
        name: name.trim() || 'Float',
      });
      if (!result?.ok) setProblem(result?.error || 'The call window did not open.');
      else {
        setDocked(true);
        if (result.code) setRoomCode(result.code);
      }
    } catch {
      setProblem('Restart FloatGPT, then open Beside again.');
    } finally {
      setOpening(false);
    }
  };

  const refreshCode = async () => {
    if (docked) return;
    setProblem('');
    try {
      const result = await window.electronAPI?.beside?.newCode();
      if (result?.code) setRoomCode(result.code);
      if (result && !result.ok && result.error) setProblem(result.error);
    } catch {
      setProblem('Restart FloatGPT, then open Beside again.');
    }
  };

  const showCall = () => {
    void window.electronAPI?.beside?.showDock?.()?.catch(() => {});
  };

  const endCall = async () => {
    setProblem('');
    try {
      await window.electronAPI?.beside?.endDock?.();
    } catch {
      /* the window is already gone */
    }
    setDocked(false);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-bg">
      <div className="flex items-center gap-2 px-3 py-3 border-b border-card-border bg-bg-secondary">
        <button
          type="button"
          onClick={onBack}
          className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-panel-hover"
          aria-label="Back to Home"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <Video className="w-4 h-4 text-accent shrink-0" />
        <h3 className="text-sm font-semibold text-text-primary leading-snug">Beside</h3>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {!booted ? (
          <p className="text-xs text-text-secondary leading-relaxed">Opening Beside…</p>
        ) : docked ? (
          <section className="space-y-4">
            <div className="rounded-2xl border border-card-border bg-card px-4 py-5 space-y-3">
              <p className="text-center text-[10px] font-semibold uppercase tracking-wider text-text-muted">Share this code</p>
              {roomCode && <CodeMark code={roomCode} />}
              <p className="text-center text-[11px] leading-relaxed text-text-secondary">The call stays on the orb until you end it.</p>
            </div>
            <button type="button" onClick={showCall} className="w-full rounded-lg border border-card-border px-3 py-2.5 text-xs font-semibold text-text-primary hover:bg-panel-hover">
              Show the call
            </button>
            <button type="button" onClick={() => endCall()} className="w-full rounded-lg bg-accent px-3 py-2.5 text-xs font-semibold text-white">
              End
            </button>
          </section>
        ) : (
          <>
            <label className="block space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Your name</span>
              <input
                value={name}
                maxLength={32}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => { if (!name.trim()) setName('Float'); }}
                className="w-full rounded-lg border border-card-border bg-bg-secondary px-3 py-2 text-xs text-text-primary focus:border-accent focus:outline-none"
              />
            </label>

            <section className="space-y-4 rounded-2xl border border-card-border bg-card px-4 py-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Your code</p>
                <button type="button" onClick={refreshCode} className="text-[10px] font-semibold text-text-muted hover:text-text-primary">New code</button>
              </div>
              <CodeMark code={roomCode} />
              <p className="text-center text-[11px] leading-relaxed text-text-secondary">Share this with the other person.</p>
              <button
                type="button"
                onClick={() => openRoom('host')}
                disabled={opening || roomCode.length !== 6}
                className="w-full rounded-lg bg-accent px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
              >
                {opening ? 'Opening' : 'Join'}
              </button>
            </section>

            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                openRoom('guest');
              }}
            >
              <div className="flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-card-border" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">or</span>
                <span className="h-px flex-1 bg-card-border" />
              </div>
              <label className="block space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Their code</span>
                <input
                  value={joinCode}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6 digits"
                  aria-label="Their 6-digit code"
                  onChange={(event) => setJoinCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-lg border border-card-border bg-bg-secondary px-3 py-2.5 text-center font-mono text-sm tracking-[0.28em] text-text-primary focus:border-accent focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={opening || joinCode.length !== 6 || roomCode.length !== 6}
                className="w-full rounded-lg border border-card-border px-3 py-2.5 text-xs font-semibold text-text-primary hover:bg-panel-hover disabled:opacity-60"
              >
                {opening ? 'Opening' : 'Join their room'}
              </button>
            </form>

            {!discovery && (
              <p className="text-[11px] leading-relaxed text-text-secondary">If Windows asks, allow FloatGPT on private networks so the code can be heard.</p>
            )}
          </>
        )}

        {problem && <p className="text-xs leading-relaxed text-text-secondary">{problem}</p>}
      </div>
    </div>
  );
}
