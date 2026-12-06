import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, FilePlus2, MessageSquarePlus, ShieldAlert, Sparkles, X } from 'lucide-react';
import { FEATURE_FLAGS } from '../../config/featureFlags';
import { addNote } from '../../flowtion/shelf';
import { useAppStore } from '../../state/store';
import { InkCodeBlock, InkDiagram } from '../assistant/InkVisuals';
import { analyzeCanvasRegion, CanvasAiIntent, CanvasAiResult, captureCompositeCanvas } from './canvasAI';
import {
  computeDrawingBounds,
  constrainShapePoint,
  drawCanvasNote,
  drawCanvasShape,
  eraseShapes,
  eraseStrokes,
  eraseTexts,
  eraserFills,
  eraserRadius,
  hitTestCanvasItem,
  paintInk,
  RectBox,
  simplifyPoints,
} from './canvasInk';
import { MAX_CANVAS_EXPORT_PX } from './canvasSecurity';
import { useCanvasStore } from './canvasStore';
import { CanvasToolbar } from './CanvasToolbar';
import { Point } from './drawingTypes';

interface LaserTrail {
  points: Point[];
  color: string;
  size: number;
  createdAt: number;
}

interface TextEditorState {
  id?: string;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  backdrop: 'pill' | 'none';
}

const LASER_TTL_MS = 1400;

function bitmapScale(): number {
  if (typeof window === 'undefined') return 1;
  return Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export const ScreenCanvas: React.FC = () => {
  const {
    isOpen,
    tool,
    shape,
    customShapePath,
    customShapeLabel,
    color,
    size,
    backdrop,
    smoothInk,
    shapeFill,
    noteBackdrop,
    strokes,
    shapes,
    texts,
    commitStroke,
    commitShape,
    commitText,
    updateText,
    moveItem,
    replaceDrawing,
    undo,
    redo,
    clear,
    setOpen,
    setTool,
    registerSaveTrigger,
    registerSnipTrigger,
    registerAskAiTrigger,
  } = useCanvasStore();

  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);

  const dprRef = useRef<number>(bitmapScale());
  const isDrawingRef = useRef(false);
  const shiftHeldRef = useRef(false);
  const currentStrokeRef = useRef<Point[]>([]);
  const shapeStartRef = useRef<Point | null>(null);
  const shapeEndRef = useRef<Point | null>(null);
  const eraserPathRef = useRef<Point[]>([]);
  const eraserPaintedRef = useRef(0);
  const laserTrailsRef = useRef<LaserTrail[]>([]);
  const laserRafRef = useRef<number>(0);
  const liveRafRef = useRef<number>(0);

  // Move / Select drag state
  const selectedItemRef = useRef<{ kind: 'stroke' | 'shape' | 'text'; id: string } | null>(null);
  const dragMoveStartRef = useRef<Point | null>(null);
  const dragMoveDeltaRef = useRef<Point>({ x: 0, y: 0 });
  const hoveredItemIdRef = useRef<string | null>(null);

  // Live mirrors for zero-closure lag inside rAF/pointer handlers
  const liveColorRef = useRef(color);
  const liveSizeRef = useRef(size);
  const liveToolRef = useRef(tool);
  const liveShapeRef = useRef(shape);
  const liveCustomPathRef = useRef(customShapePath);
  const liveSmoothRef = useRef(smoothInk);
  const liveFillRef = useRef(shapeFill);
  liveColorRef.current = color;
  liveSizeRef.current = size;
  liveToolRef.current = tool;
  liveShapeRef.current = shape;
  liveCustomPathRef.current = customShapePath;
  liveSmoothRef.current = smoothInk;
  liveFillRef.current = shapeFill;

  const bakedSceneRef = useRef<{ strokes: typeof strokes; shapes: typeof shapes; texts: typeof texts } | null>(null);

  // Floating Dock Position (stays centered on fullscreen expansion, then clamps to real measured width)
  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockCustomizedRef = useRef(false);
  const [dockPos, setDockPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return { x: Math.round(w / 2), y: 86 };
  });
  const dockDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Interactive UI states
  const [activeTextInput, setActiveTextInput] = useState<TextEditorState | null>(null);
  const [snipDrag, setSnipDrag] = useState<{ start: Point; current: Point } | null>(null);
  const [pendingSnip, setPendingSnip] = useState<RectBox | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // AI Ghost Studio state
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<CanvasAiResult | null>(null);
  const [copiedAi, setCopiedAi] = useState(false);
  const [savedToNotes, setSavedToNotes] = useState<'idle' | 'saved' | 'error'>('idle');

  // Electron pointer pass-through tracking
  const interactiveHoverCountRef = useRef(0);
  const popoverOpenRef = useRef(false);

  const syncElectronPassThrough = useCallback(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.setIgnoreMouseEvents) return;
    if (!isOpen) return;
    const blockingModalOpen =
      liveToolRef.current !== 'pointer' ||
      Boolean(activeTextInput) ||
      Boolean(pendingSnip) ||
      Boolean(aiResult) ||
      aiBusy ||
      interactiveHoverCountRef.current > 0 ||
      popoverOpenRef.current ||
      Boolean(dockDragRef.current);

    if (blockingModalOpen) {
      window.electronAPI.setIgnoreMouseEvents(false);
    } else {
      window.electronAPI.setIgnoreMouseEvents(true, { forward: true });
    }
  }, [isOpen, activeTextInput, pendingSnip, aiResult, aiBusy]);

  useEffect(() => {
    syncElectronPassThrough();
  }, [tool, isOpen, activeTextInput, pendingSnip, aiResult, aiBusy, syncElectronPassThrough]);

  const handleInteractiveHover = useCallback(
    (inside: boolean) => {
      interactiveHoverCountRef.current = Math.max(0, interactiveHoverCountRef.current + (inside ? 1 : -1));
      syncElectronPassThrough();
    },
    [syncElectronPassThrough],
  );

  const handlePopoverChange = useCallback(
    (open: boolean) => {
      popoverOpenRef.current = open;
      syncElectronPassThrough();
    },
    [syncElectronPassThrough],
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2800);
  }, []);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  // Redraw all static elements onto staticCanvas
  const bakeStaticCanvas = useCallback(
    (overrideList?: {
      strokes: typeof strokes;
      shapes: typeof shapes;
      texts: typeof texts;
      skipKind?: 'stroke' | 'shape' | 'text';
      skipId?: string;
    }) => {
      const ctx = staticCtxRef.current;
      if (!ctx) return;
      const dpr = dprRef.current;
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const listStrokes = overrideList?.strokes ?? strokes;
      const listShapes = overrideList?.shapes ?? shapes;
      const listTexts = overrideList?.texts ?? texts;
      const skipKind = overrideList?.skipKind;
      const skipId = overrideList?.skipId;

      for (const s of listStrokes) {
        if (skipKind === 'stroke' && s.id === skipId) continue;
        paintInk(ctx, s.points, s.color, s.size, s.tool, s.smoothInk !== false);
      }
      ctx.globalCompositeOperation = 'source-over';
      for (const sh of listShapes) {
        if (skipKind === 'shape' && sh.id === skipId) continue;
        drawCanvasShape(ctx, sh.shapeType, sh.startPoint, sh.endPoint, sh.color, sh.size, {
          fill: sh.fill === true,
          customPath: sh.customPath,
        });
      }
      for (const txt of listTexts) {
        if (skipKind === 'text' && txt.id === skipId) continue;
        drawCanvasNote(ctx, txt, selectedItemRef.current?.kind === 'text' && selectedItemRef.current?.id === txt.id);
      }
      ctx.restore();
    },
    [strokes, shapes, texts],
  );

  // Resize both static & live canvases cleanly with HiDPI DPR
  const resizeCanvases = useCallback(() => {
    const staticCanvas = staticCanvasRef.current;
    const liveCanvas = liveCanvasRef.current;
    if (!staticCanvas || !liveCanvas) return;

    const dpr = bitmapScale();
    dprRef.current = dpr;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);

    for (const canvas of [staticCanvas, liveCanvas]) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }

    staticCtxRef.current =
      staticCanvas.getContext('2d', { alpha: true, desynchronized: true }) ??
      staticCanvas.getContext('2d', { alpha: true });
    liveCtxRef.current =
      liveCanvas.getContext('2d', { alpha: true, desynchronized: true }) ??
      liveCanvas.getContext('2d', { alpha: true });

    bakedSceneRef.current = null;
    bakeStaticCanvas();
    bakedSceneRef.current = { strokes, shapes, texts };

    const halfW = Math.ceil((dockRef.current?.offsetWidth || 560) / 2);
    const minX = Math.min(Math.round(w / 2), halfW + 12);
    const maxX = Math.max(Math.round(w / 2), w - halfW - 12);
    setDockPos((prev) => ({
      x: dockCustomizedRef.current ? Math.max(minX, Math.min(maxX, prev.x)) : Math.round(w / 2),
      y: Math.max(12, Math.min(h - 68, prev.y)),
    }));
  }, [bakeStaticCanvas, strokes, shapes, texts]);

  useEffect(() => {
    if (!isOpen) {
      bakedSceneRef.current = null;
      dockCustomizedRef.current = false;
      return;
    }
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    const dockEl = dockRef.current;
    const obs = dockEl && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => resizeCanvases())
      : null;
    if (dockEl && obs) obs.observe(dockEl);
    return () => {
      window.removeEventListener('resize', resizeCanvases);
      obs?.disconnect();
    };
  }, [isOpen, resizeCanvases]);

  // O(1) incremental append on new stroke; clean full re-bake on undo/erase/shape/text change
  useEffect(() => {
    if (!isOpen) return;
    const prev = bakedSceneRef.current;
    const appendedStroke =
      Boolean(prev) &&
      prev!.shapes === shapes &&
      prev!.texts === texts &&
      strokes.length === prev!.strokes.length + 1 &&
      strokes.slice(0, -1).every((st, i) => st === prev!.strokes[i]);

    if (appendedStroke && staticCtxRef.current) {
      const latest = strokes[strokes.length - 1];
      const ctx = staticCtxRef.current;
      const dpr = dprRef.current;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintInk(ctx, latest.points, latest.color, latest.size, latest.tool, latest.smoothInk !== false);
      ctx.restore();
    } else {
      bakeStaticCanvas();
    }
    bakedSceneRef.current = { strokes, shapes, texts };
  }, [isOpen, strokes, shapes, texts, bakeStaticCanvas]);

  // Ephemeral Laser Fade Loop
  const pumpLaserLoop = useCallback(() => {
    const ctx = liveCtxRef.current;
    if (!ctx) {
      laserRafRef.current = 0;
      return;
    }
    const now = performance.now();
    const alive = laserTrailsRef.current.filter((trail) => now - trail.createdAt < LASER_TTL_MS);
    laserTrailsRef.current = alive;

    const dpr = dprRef.current;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (const trail of alive) {
      const age = (now - trail.createdAt) / LASER_TTL_MS;
      const alpha = Math.max(0, 1 - age * age);
      if (trail.points.length < 1) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = trail.color;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = trail.color;
      ctx.shadowBlur = 14;
      ctx.lineWidth = Math.max(3, trail.size + 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(trail.points[0].x, trail.points[0].y);
      for (let i = 1; i < trail.points.length; i++) {
        ctx.lineTo(trail.points[i].x, trail.points[i].y);
      }
      ctx.stroke();
      const head = trail.points[trail.points.length - 1];
      ctx.beginPath();
      ctx.arc(head.x, head.y, Math.max(3, trail.size * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    if (alive.length > 0) {
      laserRafRef.current = requestAnimationFrame(pumpLaserLoop);
    } else {
      laserRafRef.current = 0;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (laserRafRef.current) cancelAnimationFrame(laserRafRef.current);
      if (liveRafRef.current) cancelAnimationFrame(liveRafRef.current);
    };
  }, []);

  const renderLiveLayer = useCallback(() => {
    const ctx = liveCtxRef.current;
    if (!ctx) return;
    const dpr = dprRef.current;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Live freehand stroke preview
    if (
      isDrawingRef.current &&
      (liveToolRef.current === 'pen' || liveToolRef.current === 'highlighter') &&
      currentStrokeRef.current.length > 0
    ) {
      paintInk(
        ctx,
        currentStrokeRef.current,
        liveColorRef.current,
        liveSizeRef.current,
        liveToolRef.current,
        liveSmoothRef.current,
      );
    }

    // 2. Live shape preview + crisp dimensions pill
    if (isDrawingRef.current && liveToolRef.current === 'shape' && shapeStartRef.current && shapeEndRef.current) {
      const start = shapeStartRef.current;
      const end = shiftHeldRef.current
        ? constrainShapePoint(liveShapeRef.current, start, shapeEndRef.current)
        : shapeEndRef.current;
      drawCanvasShape(ctx, liveShapeRef.current, start, end, liveColorRef.current, liveSizeRef.current, {
        isDraft: true,
        fill: liveFillRef.current,
        customPath: liveShapeRef.current === 'custom' ? liveCustomPathRef.current : undefined,
      });
      const bw = Math.round(Math.abs(end.x - start.x));
      const bh = Math.round(Math.abs(end.y - start.y));
      if (bw > 8 || bh > 8) {
        const label = `${bw} × ${bh}`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 14;
        const bx = Math.min(w - tw - 8, Math.max(8, end.x + 12));
        const by = Math.min(h - 28, Math.max(8, end.y + 12));
        ctx.fillStyle = 'rgba(15, 17, 23, 0.88)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, tw, 22, 6);
        else ctx.rect(bx, by, tw, 22);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 7, by + 11);
      }
    }

    // 3. Moved item ghost preview
    if (selectedItemRef.current && dragMoveStartRef.current) {
      const { kind, id } = selectedItemRef.current;
      const { x: dx, y: dy } = dragMoveDeltaRef.current;
      if (kind === 'text') {
        const item = texts.find((t) => t.id === id);
        if (item) drawCanvasNote(ctx, { ...item, x: item.x + dx, y: item.y + dy }, true);
      } else if (kind === 'shape') {
        const item = shapes.find((sh) => sh.id === id);
        if (item) {
          drawCanvasShape(
            ctx,
            item.shapeType,
            { x: item.startPoint.x + dx, y: item.startPoint.y + dy },
            { x: item.endPoint.x + dx, y: item.endPoint.y + dy },
            item.color,
            item.size,
            { fill: item.fill === true, isDraft: true, customPath: item.customPath },
          );
        }
      } else {
        const item = strokes.find((st) => st.id === id);
        if (item) {
          paintInk(
            ctx,
            item.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
            item.color,
            item.size,
            item.tool,
            item.smoothInk !== false,
          );
        }
      }
    }

    ctx.restore();
  }, [strokes, shapes, texts]);

  const scheduleLiveRender = useCallback(() => {
    if (liveRafRef.current) return;
    liveRafRef.current = requestAnimationFrame(() => {
      liveRafRef.current = 0;
      renderLiveLayer();
    });
  }, [renderLiveLayer]);

  const clearLiveLayer = useCallback(() => {
    const ctx = liveCtxRef.current;
    if (!ctx) return;
    const dpr = dprRef.current;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.restore();
  }, []);

  const flushEraser = useCallback(() => {
    const path = eraserPathRef.current;
    const ctx = staticCtxRef.current;
    if (!ctx || path.length === 0 || eraserPaintedRef.current >= path.length) return;
    const from = Math.max(0, eraserPaintedRef.current - 1);
    const slice = path.slice(from);
    eraserPaintedRef.current = path.length;
    const radius = eraserRadius(liveSizeRef.current);
    const dpr = dprRef.current;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = radius * 2;
    if (slice.length === 1) {
      ctx.beginPath();
      ctx.arc(slice[0].x, slice[0].y, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(slice[0].x, slice[0].y);
      for (let i = 1; i < slice.length; i++) ctx.lineTo(slice[i].x, slice[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }, []);

  // Commit floating Note Editor
  const commitActiveText = useCallback(
    (editor: TextEditorState | null) => {
      if (!editor) return;
      const trimmed = editor.text.trim();
      if (editor.id) {
        updateText(editor.id, {
          text: editor.text,
          fontSize: editor.fontSize,
          backdrop: editor.backdrop,
          color,
        });
      } else if (trimmed) {
        commitText({
          id: `text_${Date.now()}`,
          x: editor.x,
          y: editor.y,
          text: editor.text,
          color,
          fontSize: editor.fontSize,
          backdrop: editor.backdrop,
          bold: true,
        });
      }
      setActiveTextInput(null);
    },
    [color, commitText, updateText],
  );

  // Trigger AI Ghost Studio Analysis
  const runAiForRect = useCallback(
    async (rect: RectBox, intent: CanvasAiIntent = 'explain') => {
      const staticCanvas = staticCanvasRef.current;
      if (!staticCanvas || aiBusy) return;
      setAiBusy(true);
      setSavedToNotes('idle');
      try {
        const result = await analyzeCanvasRegion({
          appState: useAppStore.getState().state,
          staticCanvas,
          dpr: dprRef.current,
          rect,
          backdrop,
          texts,
          intent,
        });
        setAiResult(result);
        if (!result.ok && result.error) {
          showToast(result.error);
        }
      } catch (err) {
        setAiResult({
          ok: false,
          intent,
          title: 'Canvas AI Insight',
          summary: '',
          rawMarkdown: '',
          ocrUsed: '',
          error: err instanceof Error ? err.message : 'AI analysis failed.',
        });
      } finally {
        setAiBusy(false);
      }
    },
    [aiBusy, backdrop, showToast, texts],
  );

  const askAiWholeOrSelection = useCallback(() => {
    if (pendingSnip) {
      const rect = pendingSnip;
      setPendingSnip(null);
      void runAiForRect(rect, 'explain');
      return;
    }
    const bounds = computeDrawingBounds(strokes, shapes, texts, staticCtxRef.current);
    const pad = 48;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect: RectBox = bounds
      ? {
          x: Math.max(0, bounds.x - pad),
          y: Math.max(0, bounds.y - pad),
          width: Math.min(vw, bounds.width + pad * 2),
          height: Math.min(vh, bounds.height + pad * 2),
        }
      : { x: 0, y: 0, width: vw, height: vh };
    void runAiForRect(rect, 'explain');
  }, [pendingSnip, runAiForRect, shapes, strokes, texts]);

  // Save / Copy Composite PNG (Real Screen Underneath + Ink!)
  const exportCompositePng = useCallback(
    async (rect: RectBox, mode: 'copy' | 'download') => {
      const staticCanvas = staticCanvasRef.current;
      if (!staticCanvas) return;
      const cap = await captureCompositeCanvas({
        staticCanvas,
        rect,
        dpr: dprRef.current,
        backdrop,
        includeDesktopScreen: true,
        enforcePrivacy: true,
      });
      if (!cap.ok || !cap.imageDataUrl) {
        showToast(cap.error || 'Could not export image.');
        return;
      }
      const res = await fetch(cap.imageDataUrl);
      const blob = await res.blob();
      if (mode === 'copy' && navigator.clipboard && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          showToast(cap.hasScreenUnderneath ? 'Screen + ink copied to clipboard!' : 'Canvas snip copied to clipboard!');
          return;
        } catch {
          // Fall through to PNG download if clipboard blocked.
        }
      }
      const safeCap = Math.min(MAX_CANVAS_EXPORT_PX, Math.round(Math.max(rect.width, rect.height)));
      void safeCap;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `floatgpt-canvas-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast('Composite PNG saved!');
    },
    [backdrop, showToast],
  );

  const handleSaveCanvas = useCallback(() => {
    void exportCompositePng(
      { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
      'download',
    );
  }, [exportCompositePng]);

  useEffect(() => {
    registerSaveTrigger(handleSaveCanvas);
    registerSnipTrigger(() => setTool('snip'));
    registerAskAiTrigger(askAiWholeOrSelection);
  }, [registerSaveTrigger, registerSnipTrigger, registerAskAiTrigger, handleSaveCanvas, setTool, askAiWholeOrSelection]);

  // Keyboard Shortcuts & Shift Constraint Tracking
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        shiftHeldRef.current = true;
        if (isDrawingRef.current && liveToolRef.current === 'shape') scheduleLiveRender();
      }

      if (activeTextInput || isEditableElement(e.target)) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setActiveTextInput(null);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        askAiWholeOrSelection();
        return;
      }

      const pick = (next: typeof tool) => setTool(tool === next ? 'pointer' : next);
      const lower = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (pendingSnip) {
          setPendingSnip(null);
        } else if (aiResult) {
          setAiResult(null);
        } else if (tool !== 'pointer') {
          setTool('pointer');
        } else {
          setOpen(false);
        }
      } else if (lower === 'v') {
        setTool('pointer');
      } else if (lower === 'm') {
        pick('select');
      } else if (lower === 'p') {
        pick('pen');
      } else if (lower === 'h') {
        pick('highlighter');
      } else if (lower === 's') {
        pick('shape');
      } else if (lower === 't') {
        pick('text');
      } else if (lower === 'l') {
        pick('laser');
      } else if (lower === 'e') {
        pick('eraser');
      } else if (lower === 'x') {
        pick('snip');
      } else if (lower === 'c') {
        clear();
        showToast('Canvas cleared');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        shiftHeldRef.current = false;
        if (isDrawingRef.current && liveToolRef.current === 'shape') scheduleLiveRender();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    isOpen,
    activeTextInput,
    pendingSnip,
    aiResult,
    undo,
    redo,
    clear,
    tool,
    setTool,
    setOpen,
    showToast,
    scheduleLiveRender,
    askAiWholeOrSelection,
  ]);

  // Dock Dragging Handlers
  const handleDockGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dockCustomizedRef.current = true;
    dockDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: dockPos.x,
      origY: dockPos.y,
    };
    const onMove = (ev: PointerEvent) => {
      if (!dockDragRef.current) return;
      const dx = ev.clientX - dockDragRef.current.startX;
      const dy = ev.clientY - dockDragRef.current.startY;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const halfW = Math.ceil((dockRef.current?.offsetWidth || 560) / 2);
      const minX = Math.min(Math.round(w / 2), halfW + 12);
      const maxX = Math.max(Math.round(w / 2), w - halfW - 12);
      setDockPos({
        x: Math.max(minX, Math.min(maxX, dockDragRef.current.origX + dx)),
        y: Math.max(12, Math.min(h - 68, dockDragRef.current.origY + dy)),
      });
    };
    const onUp = () => {
      dockDragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      syncElectronPassThrough();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Pointer helpers
  const pointFromNative = (ev: MouseEvent | PointerEvent): Point => {
    const rect = liveCanvasRef.current?.getBoundingClientRect();
    const x = ev.clientX - (rect?.left ?? 0);
    const y = ev.clientY - (rect?.top ?? 0);
    const pe = ev as PointerEvent;
    const rawPressure = typeof pe.pressure === 'number' && pe.pointerType === 'pen' && pe.pressure > 0 ? pe.pressure : undefined;
    return rawPressure !== undefined ? { x, y, p: rawPressure } : { x, y };
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tool !== 'select' && tool !== 'text') return;
    const hit = hitTestCanvasItem(
      { x: e.clientX, y: e.clientY },
      strokes,
      shapes,
      texts,
      staticCtxRef.current,
    );
    if (hit && hit.kind === 'text') {
      const note = texts[hit.index];
      if (!note) return;
      setActiveTextInput({
        id: note.id,
        x: note.x,
        y: note.y,
        text: note.text,
        fontSize: note.fontSize,
        backdrop: note.backdrop === 'none' ? 'none' : 'pill',
      });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'pointer' || e.button !== 0) return;

    if (pendingSnip) setPendingSnip(null);

    const pt = pointFromNative(e.nativeEvent);

    if (tool === 'text') {
      if (activeTextInput) {
        commitActiveText(activeTextInput);
        return;
      }
      const hit = hitTestCanvasItem(pt, [], [], texts, staticCtxRef.current);
      if (hit && hit.kind === 'text') {
        const note = texts[hit.index];
        if (note) {
          setActiveTextInput({
            id: note.id,
            x: note.x,
            y: note.y,
            text: note.text,
            fontSize: note.fontSize,
            backdrop: note.backdrop === 'none' ? 'none' : 'pill',
          });
          return;
        }
      }
      setActiveTextInput({
        x: Math.min(window.innerWidth - 260, Math.max(16, pt.x)),
        y: Math.min(window.innerHeight - 120, Math.max(24, pt.y)),
        text: '',
        fontSize: Math.max(15, Math.min(34, size * 2.8)),
        backdrop: noteBackdrop,
      });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore release race */
    }

    if (tool === 'select') {
      const hit = hitTestCanvasItem(pt, strokes, shapes, texts, staticCtxRef.current);
      if (hit) {
        selectedItemRef.current = { kind: hit.kind, id: hit.id };
        dragMoveStartRef.current = pt;
        dragMoveDeltaRef.current = { x: 0, y: 0 };
        bakeStaticCanvas({
          strokes,
          shapes,
          texts,
          skipKind: hit.kind,
          skipId: hit.id,
        });
        scheduleLiveRender();
      } else {
        selectedItemRef.current = null;
        dragMoveStartRef.current = null;
      }
      return;
    }

    if (tool === 'snip') {
      setSnipDrag({ start: pt, current: pt });
      return;
    }

    if (tool === 'laser') {
      isDrawingRef.current = true;
      laserTrailsRef.current.push({
        points: [pt],
        color,
        size,
        createdAt: performance.now(),
      });
      if (!laserRafRef.current) laserRafRef.current = requestAnimationFrame(pumpLaserLoop);
      return;
    }

    if (tool === 'eraser') {
      isDrawingRef.current = true;
      eraserPathRef.current = [pt];
      eraserPaintedRef.current = 0;
      flushEraser();
      return;
    }

    isDrawingRef.current = true;
    if (tool === 'pen' || tool === 'highlighter') {
      currentStrokeRef.current = [pt];
      scheduleLiveRender();
    } else if (tool === 'shape') {
      shapeStartRef.current = pt;
      shapeEndRef.current = pt;
      scheduleLiveRender();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = pointFromNative(e.nativeEvent);

    if (tool === 'select') {
      if (selectedItemRef.current && dragMoveStartRef.current) {
        dragMoveDeltaRef.current = {
          x: pt.x - dragMoveStartRef.current.x,
          y: pt.y - dragMoveStartRef.current.y,
        };
        scheduleLiveRender();
        return;
      }
      const hit = hitTestCanvasItem(pt, strokes, shapes, texts, staticCtxRef.current);
      const nextHover = hit?.id ?? null;
      if (nextHover !== hoveredItemIdRef.current) {
        hoveredItemIdRef.current = nextHover;
        e.currentTarget.style.cursor = hit ? 'grab' : 'default';
      }
      return;
    }

    if (tool === 'snip' && snipDrag) {
      setSnipDrag((prev) => (prev ? { ...prev, current: pt } : null));
      return;
    }

    if (!isDrawingRef.current) return;

    const native = e.nativeEvent as PointerEvent;
    const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : null;
    const samples = coalesced && coalesced.length > 0 ? coalesced.map(pointFromNative) : [pt];

    if (tool === 'laser') {
      const currentTrail = laserTrailsRef.current[laserTrailsRef.current.length - 1];
      if (currentTrail) {
        for (const s of samples) {
          const last = currentTrail.points[currentTrail.points.length - 1];
          if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 1.5) {
            currentTrail.points.push(s);
          }
        }
        currentTrail.createdAt = performance.now();
        if (!laserRafRef.current) laserRafRef.current = requestAnimationFrame(pumpLaserLoop);
      }
      return;
    }

    if (tool === 'eraser') {
      let pushed = false;
      for (const s of samples) {
        const last = eraserPathRef.current[eraserPathRef.current.length - 1];
        if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 2) {
          eraserPathRef.current.push(s);
          pushed = true;
        }
      }
      if (pushed) requestAnimationFrame(flushEraser);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      let pushed = false;
      for (const s of samples) {
        const last = currentStrokeRef.current[currentStrokeRef.current.length - 1];
        if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 1.5) {
          currentStrokeRef.current.push(s);
          pushed = true;
        }
      }
      if (pushed) scheduleLiveRender();
      return;
    }

    if (tool === 'shape') {
      shapeEndRef.current = pt;
      scheduleLiveRender();
    }
  };

  const finishErase = () => {
    const path = simplifyPoints(eraserPathRef.current, 1.8);
    eraserPathRef.current = [];
    eraserPaintedRef.current = 0;
    if (path.length === 0) return;

    const live = useCanvasStore.getState();
    const radius = eraserRadius(size);
    const fill = eraserFills(path);
    const remainingStrokes = eraseStrokes(live.strokes, path, radius, fill);
    const remainingShapes = eraseShapes(live.shapes, path, radius, fill);
    const remainingTexts = eraseTexts(live.texts, path, radius, fill);
    const strokeChanged =
      remainingStrokes.length !== live.strokes.length ||
      remainingStrokes.some((st, i) => st !== live.strokes[i]);
    const shapeChanged = remainingShapes.length !== live.shapes.length;
    const textChanged = remainingTexts.length !== live.texts.length;

    if (!strokeChanged && !shapeChanged && !textChanged) {
      bakeStaticCanvas();
      return;
    }
    replaceDrawing({
      strokes: remainingStrokes,
      shapes: remainingShapes,
      texts: remainingTexts,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }

    if (tool === 'select') {
      const active = selectedItemRef.current;
      const delta = dragMoveDeltaRef.current;
      dragMoveStartRef.current = null;
      dragMoveDeltaRef.current = { x: 0, y: 0 };
      clearLiveLayer();
      if (active && (Math.abs(delta.x) >= 1 || Math.abs(delta.y) >= 1)) {
        moveItem(active.kind, active.id, delta.x, delta.y);
      } else {
        bakeStaticCanvas();
      }
      return;
    }

    if (tool === 'snip' && snipDrag) {
      const box: RectBox = {
        x: Math.min(snipDrag.start.x, snipDrag.current.x),
        y: Math.min(snipDrag.start.y, snipDrag.current.y),
        width: Math.abs(snipDrag.current.x - snipDrag.start.x),
        height: Math.abs(snipDrag.current.y - snipDrag.start.y),
      };
      setSnipDrag(null);
      if (box.width >= 14 && box.height >= 14) {
        setPendingSnip(box);
      }
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    if (tool === 'laser') return;

    if (tool === 'eraser') {
      finishErase();
      return;
    }

    clearLiveLayer();

    if ((tool === 'pen' || tool === 'highlighter') && currentStrokeRef.current.length > 0) {
      const points = simplifyPoints(currentStrokeRef.current, 1.3);
      currentStrokeRef.current = [];
      commitStroke({
        id: `stroke_${Date.now()}`,
        tool,
        color,
        size,
        points,
        smoothInk: tool === 'pen' ? smoothInk : false,
      });
    } else if (tool === 'shape' && shapeStartRef.current && shapeEndRef.current) {
      const start = shapeStartRef.current;
      const end = shiftHeldRef.current
        ? constrainShapePoint(shape, start, shapeEndRef.current)
        : shapeEndRef.current;
      shapeStartRef.current = null;
      shapeEndRef.current = null;
      if (Math.hypot(end.x - start.x, end.y - start.y) > 4) {
        commitShape({
          id: `shape_${Date.now()}`,
          shapeType: shape,
          color,
          size,
          startPoint: start,
          endPoint: end,
          fill: shapeFill,
          ...(shape === 'custom' && customShapePath
            ? { customPath: customShapePath, shapeLabel: customShapeLabel }
            : {}),
        });
      }
    }
  };

  const handleSendAiToChat = () => {
    if (!aiResult?.rawMarkdown) return;
    const store = useAppStore.getState();
    const userMsg = {
      id: `canvas_u_${Date.now()}`,
      role: 'user' as const,
      content: `[Screen Canvas · ${aiResult.title}]${aiResult.ocrUsed ? `\n${aiResult.ocrUsed.slice(0, 400)}` : ''}`,
      timestamp: Date.now(),
    };
    const botMsg = {
      id: `canvas_a_${Date.now() + 1}`,
      role: 'assistant' as const,
      content: aiResult.rawMarkdown,
      timestamp: Date.now() + 1,
    };
    store.setState((prev) => ({
      ...prev,
      messages: [...(prev.messages || []), userMsg, botMsg],
    }));
    const openChat = useCanvasStore.getState().onOpenChatTrigger;
    if (openChat) {
      setOpen(false);
      openChat();
    } else {
      showToast('Added Canvas insight to Chat!');
    }
  };

  const handleSaveAiToNotes = async () => {
    if (!aiResult?.rawMarkdown) return;
    const res = await addNote(aiResult.title, aiResult.rawMarkdown);
    setSavedToNotes(res.ok ? 'saved' : 'error');
  };

  if (!FEATURE_FLAGS.screenCanvas || !isOpen) return null;

  const backdropCss =
    backdrop === 'whiteboard'
      ? '#f8f6f0'
      : backdrop === 'blackboard'
        ? '#0f1117'
        : backdrop === 'dim'
          ? 'rgba(0, 0, 0, 0.45)'
          : tool === 'pointer'
            ? 'transparent'
            : 'rgba(0, 0, 0, 0.012)';

  const interactiveCapture =
    tool !== 'pointer' || Boolean(activeTextInput) || Boolean(pendingSnip);

  return (
    <div
      className="fixed inset-0 z-[900] overflow-hidden select-none"
      style={{
        pointerEvents: interactiveCapture ? 'auto' : 'none',
        background: backdropCss,
        transition: 'background 180ms ease',
      }}
    >
      {/* Static committed ink canvas */}
      <canvas
        ref={staticCanvasRef}
        className="absolute inset-0 h-full w-full pointer-events-none"
      />

      {/* High-FPS Live interactive canvas */}
      <canvas
        ref={liveCanvasRef}
        onDoubleClick={handleCanvasDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 h-full w-full bg-transparent touch-none"
        style={{
          pointerEvents: tool === 'pointer' ? 'none' : 'auto',
          cursor:
            tool === 'pointer'
              ? 'default'
              : tool === 'text'
                ? 'text'
                : tool === 'select'
                  ? 'default'
                  : 'crosshair',
          touchAction: 'none',
        }}
      />

      {/* Draggable Floating Canvas Studio Dock */}
      <div
        ref={dockRef}
        className="fixed z-[960]"
        style={{
          left: `${dockPos.x}px`,
          top: `${dockPos.y}px`,
          transform: 'translateX(-50%)',
          pointerEvents: 'auto',
        }}
      >
        <CanvasToolbar
          openDownward={dockPos.y < window.innerHeight * 0.55}
          onGripPointerDown={handleDockGripDown}
          onInteractiveHover={handleInteractiveHover}
          onPopoverOpenChange={handlePopoverChange}
          aiBusy={aiBusy}
          onClose={() => setOpen(false)}
        />
      </div>

      {/* Multi-line Floating Screen Note Editor */}
      {activeTextInput && (
        <div
          data-canvas-interactive="true"
          style={{
            left: `${activeTextInput.x}px`,
            top: `${activeTextInput.y}px`,
            pointerEvents: 'auto',
          }}
          className="fixed z-[970] rounded-xl border border-accent/60 bg-panel/96 p-2 shadow-2xl backdrop-blur-xl min-w-[230px] max-w-[380px]"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={() => handleInteractiveHover(true)}
          onMouseLeave={() => handleInteractiveHover(false)}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-text-muted">
            <span>{activeTextInput.id ? 'Edit Note' : 'Screen Note'}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setActiveTextInput((prev) =>
                    prev ? { ...prev, fontSize: Math.max(12, prev.fontSize - 2) } : null,
                  )
                }
                className="rounded px-1.5 py-0.5 hover:bg-card-border/40 text-text-primary cursor-pointer"
                title="Smaller text"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveTextInput((prev) =>
                    prev ? { ...prev, fontSize: Math.min(48, prev.fontSize + 2) } : null,
                  )
                }
                className="rounded px-1.5 py-0.5 hover:bg-card-border/40 text-text-primary cursor-pointer"
                title="Larger text"
              >
                A+
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveTextInput((prev) =>
                    prev ? { ...prev, backdrop: prev.backdrop === 'pill' ? 'none' : 'pill' } : null,
                  )
                }
                className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                  activeTextInput.backdrop === 'pill'
                    ? 'bg-accent/20 text-accent'
                    : 'bg-bg-secondary text-text-muted'
                }`}
              >
                {activeTextInput.backdrop === 'pill' ? 'Pill' : 'Plain'}
              </button>
            </div>
          </div>
          <textarea
            autoFocus
            rows={Math.min(6, Math.max(1, activeTextInput.text.split('\n').length))}
            value={activeTextInput.text}
            onChange={(e) =>
              setActiveTextInput((prev) => (prev ? { ...prev, text: e.target.value } : null))
            }
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitActiveText(activeTextInput);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setActiveTextInput(null);
              }
            }}
            placeholder="Write on screen… (Shift+Enter for new line)"
            className="w-full resize-y bg-transparent text-sm font-semibold focus:outline-none leading-snug"
            style={{ color, fontSize: `${Math.min(24, activeTextInput.fontSize)}px` }}
          />
          <div className="mt-1.5 flex items-center justify-between border-t border-card-border/70 pt-1.5 text-[10px] text-text-muted">
            <span>Enter save · Esc cancel</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTextInput(null)}
                className="rounded px-2 py-0.5 hover:bg-card-border/40 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => commitActiveText(activeTextInput)}
                className="rounded bg-accent px-2 py-0.5 font-semibold text-white cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Snip Drag Box */}
      {tool === 'snip' && snipDrag && (
        <div
          style={{
            left: `${Math.min(snipDrag.start.x, snipDrag.current.x)}px`,
            top: `${Math.min(snipDrag.start.y, snipDrag.current.y)}px`,
            width: `${Math.abs(snipDrag.current.x - snipDrag.start.x)}px`,
            height: `${Math.abs(snipDrag.current.y - snipDrag.start.y)}px`,
          }}
          className="fixed border-2 border-dashed border-accent bg-accent/10 pointer-events-none z-[940] rounded-lg shadow-lg"
        />
      )}

      {/* Pending Snip Quick Action Bar */}
      {pendingSnip && (
        <>
          <div
            style={{
              left: `${pendingSnip.x}px`,
              top: `${pendingSnip.y}px`,
              width: `${pendingSnip.width}px`,
              height: `${pendingSnip.height}px`,
            }}
            className="fixed border-2 border-accent bg-accent/5 pointer-events-none z-[940] rounded-lg"
          />
          <div
            data-canvas-interactive="true"
            style={{
              left: `${Math.max(12, Math.min(window.innerWidth - 430, pendingSnip.x))}px`,
              top: `${
                pendingSnip.y + pendingSnip.height + 54 < window.innerHeight
                  ? pendingSnip.y + pendingSnip.height + 10
                  : Math.max(12, pendingSnip.y - 46)
              }px`,
              pointerEvents: 'auto',
            }}
            className="fixed z-[975] flex items-center gap-1 rounded-xl border border-card-border bg-panel/96 p-1.5 shadow-2xl backdrop-blur-xl"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseEnter={() => handleInteractiveHover(true)}
            onMouseLeave={() => handleInteractiveHover(false)}
          >
            <button
              type="button"
              onClick={() => {
                const box = pendingSnip;
                setPendingSnip(null);
                void runAiForRect(box, 'explain');
              }}
              className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer hover:opacity-95"
            >
              <Sparkles className="w-3 h-3" />
              Explain
            </button>
            <button
              type="button"
              onClick={() => {
                const box = pendingSnip;
                setPendingSnip(null);
                void runAiForRect(box, 'diagram');
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-text-primary hover:bg-card-border/40 cursor-pointer"
            >
              To Diagram/Code
            </button>
            <button
              type="button"
              onClick={() => {
                const box = pendingSnip;
                setPendingSnip(null);
                void runAiForRect(box, 'notes');
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-text-primary hover:bg-card-border/40 cursor-pointer"
            >
              Clean Notes
            </button>
            <div className="w-px h-4 bg-card-border mx-0.5" />
            <button
              type="button"
              onClick={() => {
                const box = pendingSnip;
                setPendingSnip(null);
                void exportCompositePng(box, 'copy');
              }}
              className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-card-border/40 cursor-pointer"
              title="Copy screen + ink PNG"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const box = pendingSnip;
                setPendingSnip(null);
                void exportCompositePng(box, 'download');
              }}
              className="p-1.5 rounded-lg text-text-muted hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
              title="Save PNG"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPendingSnip(null)}
              className="p-1.5 rounded-lg text-text-muted hover:text-rose-400 cursor-pointer"
              title="Cancel selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}

      {/* AI Ghost Studio Result Sheet */}
      {aiResult && (
        <aside
          data-canvas-interactive="true"
          style={{
            top: Math.max(84, Math.min(dockPos.y + 56, 150)),
            right: 20,
            maxHeight: 'calc(100vh - 170px)',
            width: Math.min(390, Math.max(280, window.innerWidth - 36)),
            pointerEvents: 'auto',
          }}
          className="fixed z-[980] flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#10131a]/95 text-zinc-100 shadow-[0_20px_60px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseEnter={() => handleInteractiveHover(true)}
          onMouseLeave={() => handleInteractiveHover(false)}
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3 bg-white/[0.04]">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-accent">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">{aiResult.title}</p>
                {aiResult.foregroundApp && (
                  <p className="truncate text-[10px] text-zinc-400">Context: {aiResult.foregroundApp}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAiResult(null)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close AI insight"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 space-y-3" onWheel={(e) => e.stopPropagation()}>
            {!aiResult.ok || aiResult.error ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiResult.error || 'Could not analyze canvas.'}</span>
              </div>
            ) : (
              <>
                {aiResult.visual && (
                  <div className="rounded-xl border border-white/10 bg-black/30 p-2">
                    <InkDiagram raw={aiResult.visual} paper={false} />
                  </div>
                )}
                <div className="prose prose-invert prose-xs max-w-none text-xs leading-relaxed text-zinc-200 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:mb-2 [&_strong]:text-white [&_code]:rounded [&_code]:bg-white/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[11px]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiResult.summary}</ReactMarkdown>
                </div>
                {aiResult.code && <InkCodeBlock code={aiResult.code} paper={false} />}
              </>
            )}
          </div>

          {aiResult.ok && (
            <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2.5 bg-white/[0.03]">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(aiResult.rawMarkdown).then(() => {
                    setCopiedAi(true);
                    setTimeout(() => setCopiedAi(false), 1400);
                  }).catch(() => {});
                }}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                {copiedAi ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAi ? 'Copied' : 'Copy'}</span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { void handleSaveAiToNotes(); }}
                  className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>{savedToNotes === 'saved' ? 'Saved ✓' : savedToNotes === 'error' ? 'Full' : 'Flowtion'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendAiToChat}
                  className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Send to Chat</span>
                </button>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[990] bg-panel/95 border border-card-border px-4 py-2 rounded-xl text-xs font-semibold text-text-primary shadow-2xl backdrop-blur-md">
          {toastMessage}
        </div>
      )}
    </div>
  );
};
