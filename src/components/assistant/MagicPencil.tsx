import React, { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../state/store';
import { explainMark, transcribeMark } from '../../orb/magicExplain';
import { addNote } from '../../flowtion/shelf';
import { InkCodeBlock, InkDiagram } from './InkVisuals';
import {
  focusBounds,
  hasMark,
  hasReadableText,
  hasUnderlineMark,
  inkFrame,
  kindLabel,
  tidyOcr,
  lessonHasBody,
  markBounds,
  readingSource,
  readsAsWriting,
  sheetSide,
  underlineClipRect,
  type Lesson,
  type MarkKind,
  type PencilMark,
  type PencilPoint,
  type PencilSurface,
  type PencilTool,
} from '../../orb/magicPencil';

const INK = '#ff5a1f';
const PAPER = '#f3eee2';
const INK_TEXT = '#141414';

export function OrbActionMenu({
  pencilDisabled,
  canvasDisabled,
  onTalkStart,
  onTalkEnd,
  onTalkCancel,
  onPencil,
  onCanvas,
  onDismiss,
}: {
  pencilDisabled: boolean;
  canvasDisabled?: boolean;
  onTalkStart: () => void;
  onTalkEnd: () => void;
  onTalkCancel: () => void;
  onPencil: () => void;
  onCanvas?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className="rounded-2xl border border-card-border bg-panel p-1.5"
      onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-text-primary hover:bg-panel-hover"
        onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); onTalkStart(); }}
        onMouseUp={(event) => { event.preventDefault(); onTalkEnd(); onDismiss(); }}
        onMouseLeave={onTalkCancel}
      >
        Talk
      </button>
      <button
        type="button"
        disabled={pencilDisabled}
        className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-text-primary hover:bg-panel-hover disabled:opacity-40"
        onClick={onPencil}
      >
        InkSight
      </button>
      {onCanvas && (
        <button
          type="button"
          disabled={canvasDisabled}
          className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-text-primary hover:bg-panel-hover disabled:opacity-40"
          onClick={onCanvas}
        >
          Screen Canvas
        </button>
      )}
    </div>
  );
}

export function MagicPencil({ onClose }: { onClose: () => void }) {
  const [tool, setTool] = useState<PencilTool>('lasso');
  const [surface, setSurface] = useState<PencilSurface>('notebook');
  const [marks, setMarks] = useState<PencilMark[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [kind, setKind] = useState<MarkKind | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [side, setSide] = useState<'left' | 'right'>('right');

  const backRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const marksRef = useRef<PencilMark[]>([]);
  const toolRef = useRef<PencilTool>('lasso');
  const drawing = useRef<PencilPoint[] | null>(null);
  const frame = useRef(0);
  const busy = useRef(false);

  useEffect(() => { marksRef.current = marks; }, [marks]);
  useEffect(() => { toolRef.current = tool; }, [tool]);

  useEffect(() => {
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [backRef.current, liveRef.current]) {
        if (!canvas) continue;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(height * dpr));
        const ctx = canvas.getContext('2d');
        ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      paintCommitted();
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (backRef.current) observer.observe(backRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        void analyse();
        return;
      }
      const next = event.key.toLowerCase();
      if (next === 'l') setTool('lasso');
      else if (next === 'b') setTool('box');
      else if (next === 'u') setTool('underline');
      else if (next === 'p') setTool('pen');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, marks, pending]);

  const paintCommitted = () => {
    const canvas = backRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    for (const mark of marksRef.current) strokeMark(ctx, mark);
  };

  const pointerPoint = (event: React.PointerEvent): PencilPoint => {
    const canvas = liveRef.current;
    const box = canvas?.getBoundingClientRect();
    if (!box) return { x: event.clientX, y: event.clientY };
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || pending) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drawing.current = [pointerPoint(event)];
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const current = drawing.current;
    if (!current) return;
    const point = pointerPoint(event);
    const last = current[current.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1.5 && toolRef.current !== 'box') return;
    if (toolRef.current === 'box') current.splice(1, current.length - 1, point);
    else current.push(point);
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      const canvas = liveRef.current;
      const ctx = canvas?.getContext('2d');
      const stroke = drawing.current;
      if (!canvas || !ctx || !stroke) return;
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      strokeMark(ctx, { tool: toolRef.current, points: stroke });
    });
  };

  const onPointerUp = () => {
    const stroke = drawing.current;
    drawing.current = null;
    if (frame.current) {
      window.cancelAnimationFrame(frame.current);
      frame.current = 0;
    }
    const canvas = liveRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!stroke || stroke.length < 2) return;
    const mark: PencilMark = { tool: toolRef.current, points: stroke.slice() };
    if (!hasMark([mark]) && !hasMark([...marksRef.current, mark])) return;
    const next = [...marksRef.current, mark].slice(-30);
    marksRef.current = next;
    setMarks(next);
    setLesson(null);
    setKind(null);
    setError('');
    paintCommitted();
  };

  const clearMarks = () => {
    marksRef.current = [];
    setMarks([]);
    setLesson(null);
    setKind(null);
    setError('');
    paintCommitted();
    const canvas = liveRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  };

  const analyse = async () => {
    if (busy.current || !hasMark(marksRef.current)) return;
    const marks = marksRef.current;
    const writing = readsAsWriting(marks);
    const underlined = hasUnderlineMark(marks);
    const source = writing ? 'ink' : readingSource(marks);
    const bounds = writing ? markBounds(marks.filter((mark) => mark.tool !== 'box')) : focusBounds(marks);
    if (!bounds) return;
    const capture = window.electronAPI?.captureRegion;
    const readImage = window.electronAPI?.ocrImage;
    if (source === 'region' && !capture) {
      setError('Restart the desktop app to use InkSight.');
      return;
    }
    busy.current = true;
    setPending(true);
    setStatus(source === 'ink' ? 'Reading your writing…' : underlined ? 'Reading underlined text…' : 'Reading inside the mark…');
    setError('');
    setLesson(null);
    setSide(sheetSide(bounds, window.innerWidth));
    try {
      let image = '';
      if (source === 'ink') {
        image = renderInk(marks);
      } else {
        const shot = await take(capture!({
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          ocr: false,
        }), 12000, 'The screen took too long. Draw the mark again.');
        if (!shot?.ok || !shot.image) throw new Error(shot?.error || 'The mark could not be read.');
        image = await clipToBoundary(shot.image, marks, {
          x: shot.originX ?? bounds.x,
          y: shot.originY ?? bounds.y,
          width: shot.cropWidth ?? bounds.width,
          height: shot.cropHeight ?? bounds.height,
        });
      }
      const read = readImage ? await take(readImage(image), 8000, 'Reading the mark took too long.') : { ocrText: '' };
      let words = tidyOcr(read?.ocrText || '');
      if (!hasReadableText(words)) {
        setStatus(writing ? 'Reading your writing…' : 'Looking at the picture…');
        words = await transcribeMark(await shrinkDataUrl(image, 480), source, useAppStore.getState().state);
      }
      if (!hasReadableText(words) && writing) {
        throw new Error('I couldn\'t read that writing. Write it a little larger and try again.');
      }
      setStatus(hasReadableText(words) ? 'Writing the lesson…' : 'Looking at the picture…');
      const reading = await explainMark(
        useAppStore.getState().state,
        hasReadableText(words) && !underlined ? '' : await shrinkDataUrl(image, 480),
        words,
        source,
        underlined,
      );
      if (!lessonHasBody(reading.lesson)) throw new Error('The lesson came back empty. Mark it once more.');
      setKind(reading.kind);
      setLesson(reading.lesson);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The mark could not be read.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const showSheet = pending || !!error || lessonHasBody(lesson);
  const ready = hasMark(marks) && !pending;

  return (
    <div className="absolute inset-0" style={{ pointerEvents: 'auto', background: 'rgba(0,0,0,0.012)' }}>
      <canvas ref={backRef} className="absolute inset-0 h-full w-full" />
      <canvas
        ref={liveRef}
        className="absolute inset-0 h-full w-full"
        style={{ cursor: 'crosshair', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <div
        className="absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-card-border bg-panel/95 px-1.5 py-1.5"
        style={{ top: 78 }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <ToolButton label="Lasso / Circle (L)" active={tool === 'lasso'} onClick={() => setTool('lasso')}><LassoIcon /></ToolButton>
        <ToolButton label="Box (B)" active={tool === 'box'} onClick={() => setTool('box')}><BoxIcon /></ToolButton>
        <ToolButton label="Underline (U)" active={tool === 'underline'} onClick={() => setTool('underline')}><UnderlineIcon /></ToolButton>
        <ToolButton label="Pen (P)" active={tool === 'pen'} onClick={() => setTool('pen')}><PenIcon /></ToolButton>
        <span className="mx-1 h-5 w-px bg-card-border" />
        <SurfaceButton label="Notebook" active={surface === 'notebook'} onClick={() => setSurface('notebook')} />
        <SurfaceButton label="On screen" active={surface === 'screen'} onClick={() => setSurface('screen')} />
        <span className="mx-1 h-5 w-px bg-card-border" />
        <button type="button" onClick={clearMarks} className="rounded-lg px-2 py-1 text-[11px] font-medium text-text-muted hover:bg-panel-hover hover:text-text-primary">Clear</button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => { void analyse(); }}
          className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          {pending ? 'Reading…' : 'Analyse'}
        </button>
        <button type="button" onClick={onClose} aria-label="Close InkSight" className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-panel-hover hover:text-text-primary">×</button>
      </div>
      {showSheet && (
        <LessonSheet
          surface={surface}
          side={side}
          kind={kind}
          lesson={lesson}
          pending={pending}
          status={status}
          error={error}
          onClose={() => { setLesson(null); setError(''); }}
        />
      )}
    </div>
  );
}

function ToolButton({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-lg ${active ? 'bg-accent text-white' : 'text-text-muted hover:bg-panel-hover hover:text-text-primary'}`}
    >
      {children}
    </button>
  );
}

function SurfaceButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${active ? 'bg-accent text-white' : 'text-text-muted hover:bg-panel-hover hover:text-text-primary'}`}
    >
      {label}
    </button>
  );
}

function LessonSheet({
  surface,
  side,
  kind,
  lesson,
  pending,
  status,
  error,
  onClose,
}: {
  surface: PencilSurface;
  side: 'left' | 'right';
  kind: MarkKind | null;
  lesson: Lesson | null;
  pending: boolean;
  status: string;
  error: string;
  onClose: () => void;
}) {
  const [savedState, setSavedState] = useState<'idle' | 'saved' | 'error'>('idle');
  const paper = surface === 'notebook';
  const sections = lesson ? orderedSections(surface, lesson) : [];

  useEffect(() => {
    setSavedState('idle');
  }, [lesson]);

  const handleSaveToNotes = async () => {
    if (!lesson) return;
    const title = (lesson.marked || lesson.what || `InkSight · ${kind ? kindLabel(kind) : 'Note'}`).split('\n')[0].slice(0, 72);
    const body = sections.map((s) => `${s.label.toUpperCase()}\n${s.body}`).join('\n\n');
    const res = await addNote(title, body);
    setSavedState(res.ok ? 'saved' : 'error');
  };

  return (
    <aside
      className="absolute bottom-4 z-20 flex flex-col overflow-hidden"
      style={{
        top: 124,
        width: paper ? 430 : 330,
        [side]: 16,
        background: paper ? PAPER : 'var(--panel-bg)',
        color: paper ? INK_TEXT : 'var(--text-primary)',
        border: paper ? '1px solid rgba(20,20,20,0.08)' : '1px solid var(--card-border)',
        borderRadius: 18,
        backgroundImage: paper ? 'repeating-linear-gradient(transparent, transparent 27px, rgba(20,20,20,0.05) 28px)' : undefined,
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center gap-2 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-[11px] font-semibold tracking-wide" style={{ color: paper ? INK : 'inherit' }}>
          InkSight · {paper ? 'Notebook' : 'On screen'}
          {kind ? ` · ${kindLabel(kind)}` : ''}
        </p>
        {!pending && !error && lesson && (
          <button
            type="button"
            onClick={() => { void handleSaveToNotes(); }}
            className="rounded-lg px-2 py-0.5 text-[10px] font-semibold transition-colors"
            style={{
              background: savedState === 'saved' ? 'rgba(16,185,129,0.16)' : paper ? 'rgba(255,90,31,0.12)' : 'rgba(255,255,255,0.08)',
              color: savedState === 'saved' ? '#059669' : INK,
            }}
          >
            {savedState === 'saved' ? 'Saved to Notes ✓' : savedState === 'error' ? 'Shelf Full' : 'Save to Notes'}
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Close the lesson" className="flex h-6 w-6 items-center justify-center rounded-full text-[13px] opacity-60 hover:opacity-100">×</button>
      </div>
      <div className="drop-brief-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4" onWheel={(event) => event.stopPropagation()}>
        {pending && <p className="text-[13px] leading-relaxed">{status || 'Reading the mark…'}</p>}
        {!pending && error && <p className="text-[13px] leading-relaxed">{error}</p>}
        {!pending && !error && sections.map((section) => (
          <section key={section.label} className="mb-3">
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: section.label === 'Answer' ? INK : undefined, opacity: section.label === 'Answer' ? 1 : 0.55 }}>
              {section.label}
            </h3>
            {section.label === 'Visual' ? (
              <InkDiagram raw={section.body} paper={paper} />
            ) : section.label === 'Code' ? (
              <InkCodeBlock code={section.body} paper={paper} />
            ) : (
              <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed">{section.body}</p>
            )}
          </section>
        ))}
      </div>
    </aside>
  );
}

function orderedSections(surface: PencilSurface, lesson: Lesson): { label: string; body: string }[] {
  const all = [
    { label: 'What you marked', body: lesson.marked },
    { label: 'What it is', body: lesson.what },
    { label: 'Why', body: lesson.why },
    { label: 'How', body: lesson.how },
    { label: 'Visual', body: lesson.visual || '' },
    { label: 'Code', body: lesson.code || '' },
    { label: 'Answer', body: lesson.answer },
    { label: 'Check', body: lesson.check },
  ].filter((section) => section.body);
  if (surface === 'notebook') return all;
  const lead = ['Answer', 'Visual', 'Code', 'Why', 'How', 'Check'];
  return lead
    .map((label) => all.find((section) => section.label === label))
    .filter((section): section is { label: string; body: string } => Boolean(section));
}

function strokeMark(ctx: CanvasRenderingContext2D, mark: PencilMark) {
  traceMark(ctx, mark, INK);
}

function traceMark(
  ctx: CanvasRenderingContext2D,
  mark: PencilMark,
  color: string,
  place: (point: PencilPoint) => PencilPoint = (point) => point,
  width = mark.tool === 'pen' ? 2.4 : 2.1,
) {
  if (mark.points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (mark.tool === 'box') {
    const a = place(mark.points[0]);
    const b = place(mark.points[mark.points.length - 1]);
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  } else {
    mark.points.forEach((point, index) => {
      const at = place(point);
      if (index === 0) ctx.moveTo(at.x, at.y);
      else ctx.lineTo(at.x, at.y);
    });
    ctx.stroke();
  }
  ctx.restore();
}

function take<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (err) => { window.clearTimeout(timer); reject(err); },
    );
  });
}

/** The pencil's own strokes, in black on white, kept small enough to read quickly. */
function renderInk(marks: PencilMark[]): string {
  const strokes = marks.filter((mark) => mark.tool !== 'box');
  const bounds = markBounds(strokes);
  if (!bounds) return '';
  const frame = inkFrame(bounds);
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate((-bounds.x + frame.pad) * frame.scale, (-bounds.y + frame.pad) * frame.scale);
  ctx.scale(frame.scale, frame.scale);
  const width = Math.max(2.4, 7 / frame.scale);
  for (const mark of strokes) traceMark(ctx, mark, '#141414', (point) => point, width);
  return canvas.toDataURL('image/png');
}

function shrinkDataUrl(dataUrl: string, maxEdge: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const long = Math.max(image.width, image.height);
      if (long <= maxEdge) {
        resolve(dataUrl);
        return;
      }
      const scale = maxEdge / long;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => reject(new Error('The mark could not be prepared.'));
    image.src = dataUrl;
  });
}

/** Keep the screen only inside the lasso or box. The outside of the shape is blank. */
function clipToBoundary(
  dataUrl: string,
  marks: PencilMark[],
  crop: { x: number; y: number; width: number; height: number },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const scaleX = image.width / Math.max(1, crop.width);
      const scaleY = image.height / Math.max(1, crop.height);
      ctx.save();
      const underlined = hasUnderlineMark(marks);
      const tightUnderline = underlined ? underlineClipRect(marks) : null;
      ctx.beginPath();
      let shaped = false;
      if (tightUnderline && !marks.some((m) => m.tool === 'box')) {
        shaped = true;
        ctx.rect(
          (tightUnderline.x - crop.x) * scaleX,
          (tightUnderline.y - crop.y) * scaleY,
          tightUnderline.width * scaleX,
          tightUnderline.height * scaleY,
        );
      } else {
        for (const mark of marks) {
          if (mark.tool === 'pen' || mark.points.length < 2) continue;
          shaped = true;
          if (mark.tool === 'box') {
            const a = mark.points[0];
            const b = mark.points[mark.points.length - 1];
            ctx.rect(
              (Math.min(a.x, b.x) - crop.x) * scaleX,
              (Math.min(a.y, b.y) - crop.y) * scaleY,
              Math.abs(b.x - a.x) * scaleX,
              Math.abs(b.y - a.y) * scaleY,
            );
          } else {
            mark.points.forEach((point, index) => {
              const x = (point.x - crop.x) * scaleX;
              const y = (point.y - crop.y) * scaleY;
              if (index === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.closePath();
          }
        }
      }
      if (shaped) ctx.clip();
      ctx.drawImage(image, 0, 0);
      const inkWidth = Math.max(2.4, 2.4 * Math.max(scaleX, scaleY));
      for (const mark of marks) {
        if (mark.tool !== 'pen') continue;
        traceMark(ctx, mark, '#141414', (point) => ({
          x: (point.x - crop.x) * scaleX,
          y: (point.y - crop.y) * scaleY,
        }), inkWidth);
      }
      ctx.restore();
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => reject(new Error('The mark could not be prepared.'));
    image.src = dataUrl;
  });
}

function LassoIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path d="M4 8.5c0-3 2-5.5 4.2-5.5 2.4 0 3.3 2.2 3.3 4.2 0 2.6-1.6 4.3-3.8 4.3-1.7 0-2.7-1-2.7-2.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M7.7 11.5c.8.7 1.6 1.6 1.4 2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function BoxIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <rect x="2.2" y="2.2" width="10.6" height="10.6" rx="1.4" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function UnderlineIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path d="M4.2 3v4.5a3.3 3.3 0 0 0 6.6 0V3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M2.5 12.6h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function PenIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path d="M9.2 2.6l3.2 3.2L5.2 13.1 2 13.9l.8-3.3L9.2 2.6z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}
