import React, { useState } from 'react';
import { signInWithEmail, signInWithGoogleAccount, signUpWithEmail } from '../../../../src/lib/accountSession';
import { authErrorMessage } from '../../../../src/lib/authErrors';
import { GoogleMark } from '../../../../src/components/GoogleMark';
import { useSiteMode } from '../site/siteMode';
import { ModeToggle } from '../site/ModeToggle';

export const AuthView = ({ initialError = '' }) => {
  const siteMode = useSiteMode();
  const creative = !!siteMode?.creative;

  const [authMode, setAuthMode] = useState('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordUnlocked, setPasswordUnlocked] = useState(false);
  const [authError, setAuthError] = useState(initialError);
  const [authNotice, setAuthNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const unlockPassword = () => {
    if (!passwordUnlocked) setPasswordUnlocked(true);
  };

  const switchMode = (nextMode) => {
    setAuthMode(nextMode);
    setPassword('');
    setAuthError('');
    setAuthNotice('');
  };

  const handleGoogle = async () => {
    setAuthError('');
    setAuthNotice('');
    setBusy(true);
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      setAuthError(err?.code ? authErrorMessage(err.code, 'signin') : (err?.message || 'Google sign-in did not finish. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();
    if (!trimmedEmail || !password) {
      setAuthError('Enter both your email address and password.');
      return;
    }
    setBusy(true);
    try {
      if (authMode === 'signup') {
        if (password.length < 6) {
          setAuthError('Use a password of at least 6 characters.');
          return;
        }
        await signUpWithEmail(trimmedEmail, password, trimmedName);
      } else {
        await signInWithEmail(trimmedEmail, password);
      }
      setPassword('');
    } catch (err) {
      setAuthError(err?.message || 'Sign-in did not finish. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = creative
    ? 'w-full bg-[#fffdf6] border-2 border-[#141414] rounded-xl px-4 py-3 text-[16px] sm:text-[14px] text-[#141414] placeholder:text-[#6b6860] focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/40 focus:border-[#ff5a1f] transition-all'
    : 'w-full bg-bg/80 border border-card-border rounded-xl px-4 py-3 text-[16px] sm:text-[14px] text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all placeholder:text-text-muted/70';

  return (
    <div
      className={
        creative
          ? 'creative-auth dotgrid min-h-[100dvh] w-full overflow-y-auto overflow-x-hidden flex flex-col items-center justify-center px-4 py-5 sm:p-6 font-sans relative'
          : 'min-h-[100dvh] w-full overflow-y-auto overflow-x-hidden bg-[#050505] flex flex-col items-center justify-center px-4 py-5 sm:p-6 font-sans relative'
      }
    >
      {creative ? (
        <>
          {/* Editorial poster-print FLOATGPT watermark + subtle ink doodles */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden select-none flex items-center justify-center">
            <div className="relative rotate-[-6deg] flex items-center justify-center">
              <span
                aria-hidden="true"
                className="font-display font-black tracking-[-0.06em] leading-none text-[84px] sm:text-[145px] lg:text-[190px] text-[#ffe85c]/45 translate-x-1.5 translate-y-1.5 sm:translate-x-2.5 sm:translate-y-2.5"
              >
                FLOATGPT
              </span>
              <span
                aria-hidden="true"
                className="absolute font-display font-black tracking-[-0.06em] leading-none text-[84px] sm:text-[145px] lg:text-[190px] text-transparent"
                style={{ WebkitTextStroke: '2.5px rgba(20, 20, 20, 0.14)' }}
              >
                FLOATGPT
              </span>
            </div>
          </div>

          {/* Subtle corner ink rings & desktop studio notes */}
          <div className="pointer-events-none hidden sm:block absolute -top-24 -left-24 w-72 h-72 rounded-full border-2 border-dashed border-[#141414]/15" />
          <div className="pointer-events-none hidden sm:block absolute -bottom-28 -right-24 w-80 h-80 rounded-full border-2 border-[#141414]/12 bg-[#ffe85c]/20" />
          <div className="pointer-events-none hidden lg:flex absolute top-14 left-12 items-center gap-2 -rotate-3 rounded-lg border-2 border-[#141414]/25 bg-[#fffdf6]/80 px-3 py-1.5 text-[12px] font-mono font-bold text-[#141414]/55 shadow-[2px_2px_0_rgba(20,20,20,0.18)]">
            <span className="h-2 w-2 rounded-full bg-[#ff5a1f]/70" />
            ctrl + shift + space
          </div>
          <div className="pointer-events-none hidden lg:block absolute bottom-12 right-14 rotate-3 font-hand text-2xl font-bold text-[#141414]/45">
            ambient desktop orb ✦
          </div>
        </>
      ) : (
        <>
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_65%_65%_at_50%_50%,#000_65%,transparent_100%)]" />
          <div className="pointer-events-none absolute top-[18%] left-[14%] w-72 h-72 sm:w-96 sm:h-96 bg-blue-600/20 rounded-full blur-[120px] mix-blend-screen animate-pulse" />
          <div className="pointer-events-none absolute bottom-[18%] right-[14%] w-72 h-72 sm:w-[30rem] sm:h-[30rem] bg-cyan-500/15 rounded-full blur-[120px] mix-blend-screen animate-pulse" style={{ animationDelay: '2s' }} />

          {/* Responsive FLOATGPT background watermark + orbital ring */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center select-none overflow-hidden">
            <div className="text-[78px] sm:text-[145px] lg:text-[185px] font-black tracking-tighter text-white/[0.045] leading-none rotate-[-5deg]">
              FLOATGPT
            </div>
          </div>
          <div className="pointer-events-none hidden sm:block absolute -top-28 -left-28 w-80 h-80 rounded-full border border-sky-400/10" />
          <div className="pointer-events-none hidden sm:block absolute -bottom-32 -right-28 w-96 h-96 rounded-full border border-indigo-400/10" />
          <div className="pointer-events-none hidden lg:flex absolute top-14 left-12 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] backdrop-blur-md px-3.5 py-1.5 font-mono text-[11px] font-semibold tracking-wider text-sky-300/80 uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            ambient desktop orb · ctrl+shift+space
          </div>
          <div className="pointer-events-none hidden lg:block absolute bottom-12 right-14 font-mono text-[11px] tracking-widest text-white/35 uppercase">
            local-first · zero-tab overlay
          </div>
        </>
      )}

      {/* Mode toggle cleanly positioned above card on mobile, top-right on desktop */}
      <div className="w-full max-w-[440px] sm:max-w-none flex justify-end mb-3 sm:mb-0 sm:fixed sm:top-5 sm:right-6 z-20">
        <ModeToggle />
      </div>

      <div
        className={
          creative
            ? 'creative-auth-card w-full max-w-[440px] px-5 py-7 sm:px-9 sm:py-10 relative z-10 animate-in fade-in zoom-in-95 duration-300'
            : 'bg-[#0b0f1c]/90 backdrop-blur-3xl border border-white/12 px-5 py-7 sm:px-9 sm:py-10 rounded-[24px] sm:rounded-[32px] shadow-[0_24px_80px_rgba(0,0,0,0.65)] max-w-[440px] w-full relative z-10 animate-in fade-in zoom-in-95 duration-300'
        }
      >
        <div className="flex justify-center mb-4 sm:mb-5">
          <img
            src="/logo-2-chat-circular.png"
            alt="FloatGPT Logo"
            className={
              creative
                ? 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl creative-mark p-1 bg-white'
                : 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl shadow-lg border border-white/10'
            }
          />
        </div>

        <h2
          className={
            creative
              ? 'font-display text-2xl sm:text-[26px] font-extrabold text-[#141414] text-center mb-1.5 tracking-tight'
              : 'text-xl sm:text-2xl font-semibold text-text-primary text-center mb-1.5 tracking-tight'
          }
        >
          Welcome to FloatGPT
        </h2>
        <p
          className={
            creative
              ? 'text-[13px] sm:text-[14px] text-[#6b6860] text-center mb-5 leading-relaxed'
              : 'text-[13px] sm:text-[14px] text-text-muted text-center mb-5 leading-relaxed'
          }
        >
          Log in with Google or email. Chats stay private on your device.
        </p>

        {authError && (
          <div
            className={
              creative
                ? 'mb-4 p-3 bg-[#ffe8e8] border-2 border-[#141414] text-[#991b1b] text-xs font-medium rounded-xl text-center leading-relaxed shadow-[2px_2px_0_#141414]'
                : 'mb-4 p-3 bg-red-500/10 border border-red-500/20 text-red-400 text-xs rounded-xl text-center leading-relaxed'
            }
          >
            {authError}
          </div>
        )}
        {authNotice && (
          <div
            className={
              creative
                ? 'mb-4 p-3 bg-[#e6ffef] border-2 border-[#141414] text-[#14532d] text-xs font-medium rounded-xl text-center leading-relaxed shadow-[2px_2px_0_#141414]'
                : 'mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs rounded-xl text-center leading-relaxed'
            }
          >
            {authNotice}
          </div>
        )}

        <div className="space-y-3.5 sm:space-y-4">
          <div
            className={
              creative
                ? 'flex bg-[#f3eee2] p-1 rounded-xl border-2 border-[#141414]'
                : 'flex bg-bg/50 p-1.5 rounded-xl border border-card-border'
            }
          >
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={
                creative
                  ? `flex-1 text-[13px] sm:text-[14px] py-2 rounded-lg font-bold transition-all cursor-pointer ${
                      authMode === 'signin'
                        ? 'bg-[#ffe85c] text-[#141414] border-2 border-[#141414] shadow-[2px_2px_0_#141414]'
                        : 'text-[#6b6860] hover:text-[#141414] border-2 border-transparent'
                    }`
                  : `flex-1 text-[13px] sm:text-[14px] py-2 rounded-lg font-medium transition-all cursor-pointer ${
                      authMode === 'signin' ? 'bg-panel text-text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'
                    }`
              }
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={
                creative
                  ? `flex-1 text-[13px] sm:text-[14px] py-2 rounded-lg font-bold transition-all cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-[#ffe85c] text-[#141414] border-2 border-[#141414] shadow-[2px_2px_0_#141414]'
                        : 'text-[#6b6860] hover:text-[#141414] border-2 border-transparent'
                    }`
                  : `flex-1 text-[13px] sm:text-[14px] py-2 rounded-lg font-medium transition-all cursor-pointer ${
                      authMode === 'signup' ? 'bg-panel text-text-primary shadow-sm' : 'text-text-muted hover:text-text-secondary'
                    }`
              }
            >
              Create Account
            </button>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy}
            className={
              creative
                ? 'w-full min-h-[46px] py-2.5 bg-white text-[#141414] border-2 border-[#141414] shadow-[3px_3px_0_#141414] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[4px_4px_0_#141414] active:translate-x-0 active:translate-y-0 disabled:opacity-60 rounded-xl text-[14px] font-bold transition-all flex items-center justify-center gap-2.5 cursor-pointer'
                : 'w-full min-h-[46px] py-2.5 bg-white text-[#1f1f1f] hover:bg-white/90 disabled:opacity-60 rounded-xl text-[14px] font-medium transition-colors flex items-center justify-center gap-2.5 cursor-pointer'
            }
          >
            <GoogleMark />
            Continue with Google
          </button>

          <div
            className={
              creative
                ? 'flex items-center gap-3 text-[11px] font-mono font-bold uppercase tracking-wider text-[#6b6860]'
                : 'flex items-center gap-3 text-[11px] uppercase tracking-wider text-text-muted'
            }
          >
            <div className={creative ? 'h-[1.5px] flex-1 bg-[#141414]/20' : 'h-px flex-1 bg-card-border'} />
            or email
            <div className={creative ? 'h-[1.5px] flex-1 bg-[#141414]/20' : 'h-px flex-1 bg-card-border'} />
          </div>

          <form onSubmit={handleLogin} autoComplete="off" className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <input
                  name="name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full Name"
                  autoComplete="off"
                  className={inputClass}
                />
              </div>
            )}
            <div>
              <input
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                required
                autoComplete="off"
                className={inputClass}
              />
            </div>
            <div>
              <input
                name="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={unlockPassword}
                onPointerDown={unlockPassword}
                readOnly={!passwordUnlocked}
                placeholder={authMode === 'signup' ? 'Password (min 6 characters)' : 'Password'}
                required
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className={
                creative
                  ? 'w-full min-h-[48px] py-3 mt-2 bg-[#ff5a1f] hover:bg-[#e24a14] text-white border-2 border-[#141414] shadow-[4px_4px_0_#141414] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_#141414] active:translate-x-0 active:translate-y-0 disabled:opacity-60 rounded-xl text-[15px] font-bold transition-all cursor-pointer'
                  : 'w-full min-h-[48px] py-3 mt-2 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white rounded-xl text-[14px] font-semibold transition-colors shadow-lg shadow-blue-600/25 cursor-pointer'
              }
            >
              {authMode === 'signin' ? 'Sign In to Workspace' : 'Create Account'}
            </button>
          </form>

          <div
            className={
              creative
                ? 'pt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-mono font-semibold text-[#6b6860]'
                : 'pt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-mono text-white/45'
            }
          >
            <span>Local-First</span>
            <span>·</span>
            <span>BYOK + Offline Ollama</span>
            <span>·</span>
            <span>Desktop Orb</span>
          </div>
        </div>
      </div>
    </div>
  );
};
