import { X } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { StatusCloud as StatusCloudInfo } from '../../lib/guardian';

const CLOUD_PATH =
  'M 64 142 C 34 146, 12 128, 16 102 C 14 74, 34 52, 62 52 C 68 24, 102 10, 134 22 C 150 6, 194 8, 212 36 C 242 36, 266 58, 264 88 C 272 116, 250 146, 218 142 C 192 154, 158 154, 140 146 C 118 156, 86 154, 64 142 Z';

export function StatusCloudBubble({
  cloud,
  style,
  align = 'left',
  placement = 'above',
  onOpen,
  onDismiss,
  onEnter,
  onLeave,
}: {
  cloud: StatusCloudInfo;
  style?: CSSProperties;
  align?: 'left' | 'right';
  placement?: 'above' | 'below';
  onOpen: () => void;
  onDismiss: () => void;
  onEnter?: () => void;
  onLeave?: () => void;
}) {
  const warm = cloud.band === 'WARNING';
  const emergency = cloud.band === 'EMERGENCY';
  const fillHex = warm ? '#d97706' : '#b91c1c';
  const tailBg = warm ? 'bg-amber-600' : 'bg-red-700';
  const dropGlow = warm
    ? 'drop-shadow(0 8px 18px rgba(180, 83, 9, 0.45))'
    : emergency
      ? 'drop-shadow(0 10px 22px rgba(185, 28, 28, 0.58))'
      : 'drop-shadow(0 8px 18px rgba(185, 28, 28, 0.45))';
  const subInk = warm ? 'text-amber-100/95' : 'text-red-100/95';
  const stageBadge = emergency
    ? (cloud.stage === '1m' ? 'Final Minute' : cloud.stage === '5m' ? '5 Min Left' : '10 Min Left')
    : '';
  const tail = align === 'right' ? 'right-7' : 'left-7';
  const tailTip = align === 'right' ? 'right-4' : 'left-4';
  const below = placement === 'below';

  return (
    <div
      className="absolute z-50 electron-no-drag w-[256px] cursor-pointer select-none"
      style={{ pointerEvents: 'auto', filter: dropGlow, ...style }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={onOpen}
      title={cloud.title}
    >
      <div className={`relative w-[256px] min-h-[152px] flex flex-col items-center justify-center px-9 ${stageBadge ? 'pt-9 pb-6' : 'pt-10 pb-6'}`}>
        <svg
          viewBox="0 0 280 168"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <path d={CLOUD_PATH} fill={fillHex} />
        </svg>

        {below && (
          <>
            <span className={`pointer-events-none absolute -top-2.5 h-2.5 w-2.5 rounded-full ${tailBg} ${tailTip}`} />
            <span className={`pointer-events-none absolute top-0.5 h-3.5 w-3.5 rounded-full ${tailBg} ${tail}`} />
          </>
        )}

        <button
          type="button"
          onMouseDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            onDismiss();
          }}
          className="absolute top-8 right-8 z-20 w-4.5 h-4.5 flex items-center justify-center rounded-full bg-black/25 hover:bg-black/45 text-white cursor-pointer transition-colors"
          style={{ WebkitAppRegion: 'no-drag', pointerEvents: 'auto' } as CSSProperties}
          title="Hide this note"
        >
          <X className="w-2.5 h-2.5" />
        </button>

        <div className="relative z-10 w-full text-center text-white">
          {stageBadge && (
            <span className="inline-flex items-center gap-1.5 mb-1 px-2 py-0.5 rounded-full bg-black/25 text-[9px] font-semibold tracking-wider uppercase text-white">
              <span className="relative flex h-1.5 w-1.5">
                <span
                  className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-80"
                  style={{ animationDuration: cloud.stage === '1m' ? '0.65s' : '1.1s' }}
                />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
              </span>
              {stageBadge}
            </span>
          )}
          <span className="block text-[12px] font-semibold leading-snug line-clamp-2">{cloud.title}</span>
          <span className={`block text-[11px] font-medium mt-0.5 ${subInk}`}>{cloud.timeText}</span>
        </div>

        {!below && (
          <>
            <span className={`pointer-events-none absolute bottom-0 h-3.5 w-3.5 rounded-full ${tailBg} ${tail}`} />
            <span className={`pointer-events-none absolute -bottom-3 h-2 w-2 rounded-full ${tailBg} ${tailTip}`} />
          </>
        )}
      </div>
    </div>
  );
}
