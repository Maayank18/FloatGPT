/**
 * Animates the browser tab favicon (/tab-orb.png) with natural 3-4s eye blinks in web mode.
 */

const VISOR_COLOR = '#1b1925';
const SIZE = 64;

function buildFrame(img: HTMLImageElement, stage: 'open' | 'squint' | 'closed'): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.drawImage(img, 0, 0, SIZE, SIZE);

  if (stage === 'open') {
    return canvas.toDataURL('image/png');
  }

  const eyes = [
    { x: SIZE * 0.2, y: SIZE * 0.466, w: SIZE * 0.236, h: SIZE * 0.194 },
    { x: SIZE * 0.6, y: SIZE * 0.466, w: SIZE * 0.206, h: SIZE * 0.194 },
  ];

  ctx.save();
  ctx.fillStyle = VISOR_COLOR;
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const eye of eyes) {
    const rx = eye.w / 2;
    const cx = eye.x + rx;

    if (stage === 'squint') {
      const topH = eye.h * 0.56;
      ctx.beginPath();
      ctx.ellipse(cx, eye.y + topH / 2, rx, topH / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const ry = eye.h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, eye.y + ry, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      const cy = eye.y + eye.h * 0.56;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(eye.x + eye.w * 0.18, cy);
      ctx.quadraticCurveTo(cx, cy + 2.4, eye.x + eye.w * 0.82, cy);
      ctx.stroke();
    }
  }

  ctx.restore();
  return canvas.toDataURL('image/png');
}

export function startBlinkingTabFavicon(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  if ((window as unknown as { electronAPI?: unknown }).electronAPI) return () => {};
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {};

  let link = (document.querySelector('#floatgpt-tab-icon') ||
    document.querySelector('link[rel*="icon"]')) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.id = 'floatgpt-tab-icon';
    link.rel = 'icon';
    link.type = 'image/png';
    document.head.appendChild(link);
  }

  const staticOpenHref = '/tab-orb.png';
  let stopped = false;
  let timer = 0;

  const img = new Image();
  img.crossOrigin = 'anonymous';

  img.onload = () => {
    if (stopped) return;
    const openHref = buildFrame(img, 'open') || staticOpenHref;
    const squintHref = buildFrame(img, 'squint');
    const closedHref = buildFrame(img, 'closed');
    if (!squintHref || !closedHref) return;

    const setHref = (href: string) => {
      if (!stopped && link) link.href = href;
    };

    const runBlinkSequence = (onDone: () => void) => {
      setHref(squintHref);
      timer = window.setTimeout(() => {
        setHref(closedHref);
        timer = window.setTimeout(() => {
          setHref(squintHref);
          timer = window.setTimeout(() => {
            setHref(openHref);
            onDone();
          }, 55);
        }, 150);
      }, 55);
    };

    const scheduleNext = () => {
      if (stopped) return;
      const delay = 3000 + Math.round(Math.random() * 1000);
      timer = window.setTimeout(() => {
        if (stopped) return;
        runBlinkSequence(() => {
          if (stopped) return;
          if (Math.random() < 0.2) {
            timer = window.setTimeout(() => runBlinkSequence(scheduleNext), 140);
          } else {
            scheduleNext();
          }
        });
      }, delay);
    };

    setHref(openHref);
    timer = window.setTimeout(() => runBlinkSequence(scheduleNext), 900);
  };

  img.src = staticOpenHref;

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    if (link) link.href = staticOpenHref;
  };
}
