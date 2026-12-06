import React from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Compass, Sparkles } from 'lucide-react';
import { useSiteMode } from '../site/siteMode';

function BlinkingLostOrb({ creative }) {
  return (
    <motion.div
      animate={{ y: [0, -8, 0] }}
      transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
      className="relative mx-auto flex h-32 w-32 items-center justify-center select-none"
      aria-hidden="true"
    >
      {/* Ambient aura */}
      {!creative && (
        <div className="pointer-events-none absolute inset-2 rounded-full bg-indigo-500/25 blur-2xl" />
      )}

      {/* Little floating question bubble */}
      <motion.div
        animate={{ y: [0, -4, 0], rotate: [-6, 6, -6] }}
        transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
        className={
          creative
            ? 'absolute -top-1 right-1 z-20 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#141414] bg-[#ffe85c] text-sm font-black text-[#141414] shadow-[2px_2px_0_#141414]'
            : 'absolute -top-1 right-1 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-indigo-400/40 bg-indigo-500/20 text-sm font-bold text-indigo-200 backdrop-blur-md shadow-lg'
        }
      >
        ?
      </motion.div>

      {/* Cute Cream-White & Glossy Visor Orb */}
      <svg viewBox="0 0 120 120" className="relative z-10 h-28 w-28 drop-shadow-xl">
        {/* Top tuft */}
        <path
          d="M46 21 C45 10, 56 6, 63 14 C66 8, 75 11, 72 22 Z"
          fill="#FFF8F0"
          stroke={creative ? '#141414' : '#E7DCD0'}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Outer shell */}
        <circle
          cx="60"
          cy="64"
          r="46"
          fill="#FFF8F0"
          stroke={creative ? '#141414' : '#EADFD4'}
          strokeWidth="3"
        />
        {/* Inner dark glossy visor */}
        <circle cx="60" cy="64" r="35" fill="#1F2230" />
        {/* Top-right specular highlight */}
        <ellipse
          cx="76"
          cy="44"
          rx="9"
          ry="4.5"
          transform="rotate(-32 76 44)"
          fill="rgba(255,255,255,0.22)"
        />

        {/* Blinking cute eyes */}
        <motion.g
          style={{ transformOrigin: '60px 60px' }}
          animate={{ scaleY: [1, 1, 0.08, 1, 1] }}
          transition={{ duration: 0.24, repeat: Infinity, repeatDelay: 3.4, times: [0, 0.35, 0.5, 0.65, 1] }}
        >
          <path
            d="M39 61 C42 54, 49 54, 52 61"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path
            d="M68 61 C71 54, 78 54, 81 61"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
        </motion.g>

        {/* Warm coral blush */}
        <g stroke="#FF8A65" strokeWidth="2.3" strokeLinecap="round" opacity="0.9">
          <line x1="36" y1="69" x2="39" y2="66" />
          <line x1="41" y1="69" x2="44" y2="66" />
          <line x1="76" y1="69" x2="79" y2="66" />
          <line x1="81" y1="69" x2="84" y2="66" />
        </g>

        {/* Curious little smile */}
        <path
          d="M54 71 Q60 76 66 71"
          fill="none"
          stroke="#FFC6A0"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
}

export const NotFound404View = ({ onGoHome }) => {
  const siteMode = useSiteMode();
  const creative = !!siteMode?.creative;

  const handleGoHome = () => {
    if (typeof onGoHome === 'function') {
      onGoHome();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  return (
    <div
      className={
        creative
          ? 'min-h-screen w-full bg-[#f3eee2] text-[#141414] flex items-center justify-center p-6 relative overflow-hidden'
          : 'min-h-screen w-full bg-bg text-text-primary flex items-center justify-center p-6 relative overflow-hidden'
      }
    >
      {!creative && (
        <>
          <div className="pointer-events-none absolute top-[18%] left-[18%] h-72 w-72 rounded-full bg-indigo-600/15 blur-[110px]" />
          <div className="pointer-events-none absolute bottom-[18%] right-[18%] h-80 w-80 rounded-full bg-violet-500/15 blur-[120px]" />
        </>
      )}

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className={
          creative
            ? 'relative z-10 max-w-md w-full rounded-[28px] border-2 border-[#141414] bg-[#fffdf6] p-8 text-center shadow-[8px_8px_0_#141414] space-y-5'
            : 'relative z-10 max-w-md w-full rounded-[28px] border border-card-border bg-panel/90 backdrop-blur-2xl p-8 text-center shadow-2xl space-y-5'
        }
      >
        <div
          className={
            creative
              ? 'inline-flex items-center gap-1.5 rounded-full border-2 border-[#141414] bg-[#ffe85c] px-3 py-1 text-[11px] font-mono font-bold uppercase tracking-widest text-[#141414]'
              : 'inline-flex items-center gap-1.5 rounded-full border border-card-border bg-bg px-3 py-1 text-[11px] font-mono font-semibold uppercase tracking-widest text-text-muted'
          }
        >
          <Compass className="h-3.5 w-3.5" />
          Error 404 · Lost in Orbit
        </div>

        <BlinkingLostOrb creative={creative} />

        <div className="space-y-2">
          <h1
            className={
              creative
                ? 'text-4xl font-black tracking-tight text-[#141414]'
                : 'text-4xl font-bold tracking-tight text-text-primary'
            }
          >
            404
          </h1>
          <p
            className={
              creative
                ? 'text-base font-bold text-[#141414]'
                : 'text-base font-semibold text-text-primary'
            }
          >
            Oops — this page floated off!
          </p>
          <p
            className={
              creative
                ? 'text-xs leading-relaxed text-[#5c5850]'
                : 'text-xs leading-relaxed text-text-secondary'
            }
          >
            We searched every orbit, but there’s nothing at this address. Let’s glide you back to safety.
          </p>
        </div>

        <div className="pt-1 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleGoHome}
            className={
              creative
                ? 'inline-flex items-center gap-2 rounded-xl border-2 border-[#141414] bg-[#ffe85c] px-5 py-2.5 text-xs font-bold text-[#141414] shadow-[4px_4px_0_#141414] hover:-translate-y-0.5 hover:shadow-[5px_5px_0_#141414] active:translate-y-0 transition-all cursor-pointer'
                : 'inline-flex items-center gap-2 rounded-xl bg-accent hover:bg-accent-hover px-5 py-2.5 text-xs font-semibold text-bg shadow-lg transition-all cursor-pointer'
            }
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Take me home
            <Sparkles className="h-3 w-3 opacity-80" />
          </button>
        </div>
      </motion.div>
    </div>
  );
};
