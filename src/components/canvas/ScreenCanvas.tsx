import React, { useRef, useState, useEffect, useCallback } from 'react';
import { FEATURE_FLAGS } from '../../config/featureFlags';
import { useCanvasStore } from './canvasStore';
import { 
  ShapeType, 
  Point 
} from './drawingTypes';
import { eraseShapes, eraseStrokes, eraseTexts, eraserFills, eraserRadius, paintInk, simplifyPoints } from './canvasInk';

const bitmapScale = () => 1;

const drawContext = (canvas: HTMLCanvasElement) => {
  try {
    return canvas.getContext('2d', { alpha: true, desynchronized: true }) ?? canvas.getContext('2d', { alpha: true });
  } catch {
    return canvas.getContext('2d', { alpha: true });
  }
};

const drawSingleShape = (
  ctx: CanvasRenderingContext2D,
  shapeType: ShapeType,
  start: Point,
  end: Point,
  strokeColor: string,
  strokeSize: number,
  isDraft = false
) => {
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isDraft) ctx.setLineDash([6, 6]);
  else ctx.setLineDash([]);

  if (shapeType === 'rectangle') {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    ctx.strokeRect(x, y, w, h);
  } else if (shapeType === 'circle') {
    const radiusX = Math.abs(end.x - start.x) / 2;
    const radiusY = Math.abs(end.y - start.y) / 2;
    const centerX = Math.min(start.x, end.x) + radiusX;
    const centerY = Math.min(start.y, end.y) + radiusY;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, Math.max(1, radiusX), Math.max(1, radiusY), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shapeType === 'line') {
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (shapeType === 'arrow') {
    const headlen = Math.max(16, strokeSize * 3);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const angle = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    // Arrowhead
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headlen * Math.cos(angle - Math.PI / 6), end.y - headlen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headlen * Math.cos(angle + Math.PI / 6), end.y - headlen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else if (shapeType === 'double_arrow') {
    const headlen = Math.max(16, strokeSize * 3);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const angle = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    // End Arrowhead
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headlen * Math.cos(angle - Math.PI / 6), end.y - headlen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headlen * Math.cos(angle + Math.PI / 6), end.y - headlen * Math.sin(angle + Math.PI / 6));
    // Start Arrowhead
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(start.x + headlen * Math.cos(angle - Math.PI / 6), start.y + headlen * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(start.x + headlen * Math.cos(angle + Math.PI / 6), start.y + headlen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else if (shapeType === 'triangle') {
    const topX = (start.x + end.x) / 2;
    const topY = Math.min(start.y, end.y);
    const botY = Math.max(start.y, end.y);
    const leftX = Math.min(start.x, end.x);
    const rightX = Math.max(start.x, end.x);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(rightX, botY);
    ctx.lineTo(leftX, botY);
    ctx.closePath();
    ctx.stroke();
  } else if (shapeType === 'diamond') {
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const leftX = Math.min(start.x, end.x);
    const rightX = Math.max(start.x, end.x);
    const topY = Math.min(start.y, end.y);
    const botY = Math.max(start.y, end.y);
    ctx.beginPath();
    ctx.moveTo(midX, topY);
    ctx.lineTo(rightX, midY);
    ctx.lineTo(midX, botY);
    ctx.lineTo(leftX, midY);
    ctx.closePath();
    ctx.stroke();
  } else if (shapeType === 'star') {
    const leftX = Math.min(start.x, end.x);
    const topY = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    const cx = leftX + w / 2;
    const cy = topY + h / 2;
    const outerR = Math.max(4, Math.min(w, h) / 2);
    const innerR = outerR * 0.45;
    const spikes = 5;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / spikes - Math.PI / 2;
      const px = cx + r * Math.cos(angle);
      const py = cy + r * Math.sin(angle);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (shapeType === 'cloud') {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);
    const w = Math.max(10, maxX - minX);
    const h = Math.max(10, maxY - minY);
    ctx.beginPath();
    ctx.moveTo(minX + w * 0.2, maxY - h * 0.2);
    ctx.bezierCurveTo(minX - w * 0.05, maxY - h * 0.2, minX - w * 0.05, minY + h * 0.4, minX + w * 0.2, minY + h * 0.4);
    ctx.bezierCurveTo(minX + w * 0.1, minY - h * 0.05, minX + w * 0.5, minY - h * 0.05, minX + w * 0.5, minY + h * 0.2);
    ctx.bezierCurveTo(minX + w * 0.6, minY - h * 0.1, maxX + w * 0.05, minY + h * 0.1, maxX - w * 0.1, minY + h * 0.4);
    ctx.bezierCurveTo(maxX + w * 0.1, minY + h * 0.4, maxX + w * 0.1, maxY - h * 0.1, maxX - w * 0.2, maxY - h * 0.2);
    ctx.bezierCurveTo(maxX - w * 0.2, maxY + h * 0.05, minX + w * 0.3, maxY + h * 0.05, minX + w * 0.2, maxY - h * 0.2);
    ctx.closePath();
    ctx.stroke();
  } else if (shapeType === 'speech_bubble') {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);
    const w = Math.max(10, maxX - minX);
    const h = Math.max(10, maxY - minY);
    const r = Math.min(16, w * 0.15, h * 0.15);
    const bodyH = h * 0.8;
    ctx.beginPath();
    ctx.moveTo(minX + r, minY);
    ctx.lineTo(maxX - r, minY);
    ctx.quadraticCurveTo(maxX, minY, maxX, minY + r);
    ctx.lineTo(maxX, minY + bodyH - r);
    ctx.quadraticCurveTo(maxX, minY + bodyH, maxX - r, minY + bodyH);
    // Pointer triangle at bottom left
    ctx.lineTo(minX + w * 0.35, minY + bodyH);
    ctx.lineTo(minX + w * 0.15, maxY);
    ctx.lineTo(minX + w * 0.2, minY + bodyH);
    ctx.lineTo(minX + r, minY + bodyH);
    ctx.quadraticCurveTo(minX, minY + bodyH, minX, minY + bodyH - r);
    ctx.lineTo(minX, minY + r);
    ctx.quadraticCurveTo(minX, minY, minX + r, minY);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.setLineDash([]);
};

export const ScreenCanvas: React.FC = () => {
  const {
    isOpen,
    tool,
    shape,
    color,
    size,
    strokes,
    shapes,
    texts,
    commitStroke,
    commitShape,
    commitText,
    replaceDrawing,
    undo,
    redo,
    clear,
    setOpen,
    setTool,
    registerSaveTrigger,
    registerSnipTrigger
  } = useCanvasStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // High-performance offscreen buffer for past strokes & shapes
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterResize = useRef<() => void>(() => {});

  // Active interaction states (refs for 120fps smooth performance)
  const isDrawing = useRef(false);
  const currentStroke = useRef<Point[]>([]);
  const shapeStart = useRef<Point | null>(null);
  const shapeCurrent = useRef<Point | null>(null);
  const rafPending = useRef(false);

  const eraserPath = useRef<Point[]>([]);
  const painted = useRef(0);
  const originRef = useRef({ x: 0, y: 0 });
  const liveColor = useRef(color);
  const liveSize = useRef(size);
  const liveTool = useRef(tool);
  liveColor.current = color;
  liveSize.current = size;
  liveTool.current = tool;
  const bakedScene = useRef<{ strokes: typeof strokes; shapes: typeof shapes; texts: typeof texts } | null>(null);

  // Snip Tool Selection Box
  const [snipStart, setSnipStart] = useState<Point | null>(null);
  const [snipCurrent, setSnipCurrent] = useState<Point | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Active Text Annotation placement
  const [activeTextInput, setActiveTextInput] = useState<{ x: number; y: number; text: string } | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Keyboard Shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTextInput) {
        if (e.key === 'Escape') setActiveTextInput(null);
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

      const pick = (next: typeof tool) => setTool(tool === next ? 'pointer' : next);

      if (e.key === 'Escape') {
        if (tool !== 'pointer') setTool('pointer');
        else setOpen(false);
      } else if (e.key.toLowerCase() === 'p') {
        pick('pen');
      } else if (e.key.toLowerCase() === 'h') {
        pick('highlighter');
      } else if (e.key.toLowerCase() === 's') {
        pick('shape');
      } else if (e.key.toLowerCase() === 't') {
        pick('text');
      } else if (e.key.toLowerCase() === 'e') {
        pick('eraser');
      } else if (e.key.toLowerCase() === 'c') {
        clear();
        showToast("Canvas cleared");
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, activeTextInput, undo, redo, clear, tool, setTool, setOpen]);

  // Resize canvas with High-DPI support
  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = bitmapScale();
    const w = window.innerWidth;
    const h = window.innerHeight;

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.style.background = 'transparent';
    const ctx = drawContext(canvas);
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    // Also update/create offscreen buffer
    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement('canvas');
    }
    const offscreen = offscreenCanvasRef.current;
    offscreen.width = w * dpr;
    offscreen.height = h * dpr;
    afterResize.current();
  }, []);

  useEffect(() => {
    if (isOpen) {
      resizeCanvas();
      window.addEventListener('resize', resizeCanvas);
      return () => window.removeEventListener('resize', resizeCanvas);
    }
  }, [isOpen, resizeCanvas]);

  // Bake all static history (strokes, shapes, texts) into offscreen buffer
  const bakeOffscreenBuffer = useCallback(() => {
    const offscreen = offscreenCanvasRef.current;
    if (!offscreen) return;
    const ctx = drawContext(offscreen);
    if (!ctx) return;

    const dpr = bitmapScale();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // 1. Draw saved strokes
    strokes.forEach(s => {
      paintInk(ctx, s.points, s.color, s.size, s.tool);
    });

    // 2. Draw saved shapes
    ctx.globalCompositeOperation = 'source-over';
    shapes.forEach(sh => {
      drawSingleShape(ctx, sh.shapeType, sh.startPoint, sh.endPoint, sh.color, sh.size);
    });

    // 3. Draw saved text annotations
    texts.forEach(txt => {
      ctx.font = `600 ${txt.fontSize}px sans-serif`;
      ctx.fillStyle = txt.color;
      ctx.fillText(txt.text, txt.x, txt.y);
    });

    ctx.restore();
  }, [strokes, shapes, texts]);

  // Fast frame renderer: Blits offscreen buffer and paints active preview
  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const offscreen = offscreenCanvasRef.current;
    if (!canvas || !offscreen) return;
    const ctx = drawContext(canvas);
    if (!ctx) return;

    const dpr = bitmapScale();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Ultra-fast GPU Blit (< 0.05ms)
    ctx.drawImage(offscreen, 0, 0, window.innerWidth, window.innerHeight);

    // Render active in-progress stroke on top
    if (isDrawing.current && currentStroke.current.length > 0) {
      paintInk(ctx, currentStroke.current, color, size, tool);
    }

    // Render active shape preview on top
    if (tool === 'shape' && isDrawing.current && shapeStart.current && shapeCurrent.current) {
      ctx.globalCompositeOperation = 'source-over';
      drawSingleShape(ctx, shape, shapeStart.current, shapeCurrent.current, color, size, true);
    }

    ctx.restore();
  }, [color, size, tool, shape]);

  const blitBacking = () => {
    const canvas = canvasRef.current;
    const offscreen = offscreenCanvasRef.current;
    if (!canvas || !offscreen) return;
    const ctx = drawContext(canvas);
    if (!ctx) return;
    const dpr = bitmapScale();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.drawImage(offscreen, 0, 0, window.innerWidth, window.innerHeight);
  };

  // A new stroke is stamped on. The whole drawing is rebuilt only when ink is removed or the window changes size.
  useEffect(() => {
    if (!isOpen) {
      bakedScene.current = null;
      return;
    }
    const prev = bakedScene.current;
    const appended = !!prev
      && prev.shapes === shapes
      && prev.texts === texts
      && strokes.length === prev.strokes.length + 1
      && strokes.slice(0, -1).every((stroke, index) => stroke === prev.strokes[index]);
    if (appended) {
      const offscreen = offscreenCanvasRef.current;
      const stroke = strokes[strokes.length - 1];
      const ctx = offscreen && drawContext(offscreen);
      if (ctx && stroke) {
        const dpr = bitmapScale();
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintInk(ctx, stroke.points, stroke.color, stroke.size, stroke.tool);
        ctx.restore();
      }
      blitBacking();
    } else {
      bakeOffscreenBuffer();
      blitBacking();
    }
    bakedScene.current = { strokes, shapes, texts };
    afterResize.current = () => {
      bakedScene.current = null;
      bakeOffscreenBuffer();
      blitBacking();
      bakedScene.current = { strokes, shapes, texts };
    };
  }, [isOpen, strokes, shapes, texts, bakeOffscreenBuffer]);

  const rememberOrigin = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    originRef.current = { x: rect.left, y: rect.top };
  };

  const screenPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => ({
    x: e.clientX - originRef.current.x,
    y: e.clientY - originRef.current.y,
  });

  const paintOnScreen = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = drawContext(canvas);
    if (!ctx) return;
    const dpr = bitmapScale();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(ctx);
    ctx.restore();
  };

  const holdPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* already released */ }
  };

  const scheduleFrame = (paint: () => void) => {
    if (rafPending.current) return;
    rafPending.current = true;
    requestAnimationFrame(() => {
      rafPending.current = false;
      paint();
    });
  };

  const flushPen = () => {
    const pts = currentStroke.current;
    if (pts.length === 0) return;
    if (liveTool.current === 'highlighter') {
      blitBacking();
      paintOnScreen((ctx) => paintInk(ctx, pts, liveColor.current, liveSize.current, 'highlighter'));
      painted.current = pts.length;
      return;
    }
    if (painted.current >= pts.length) return;
    const from = Math.max(0, painted.current - 1);
    paintOnScreen((ctx) => paintInk(ctx, pts.slice(from), liveColor.current, liveSize.current, 'pen'));
    painted.current = pts.length;
  };

  const flushEraser = () => {
    const path = eraserPath.current;
    if (path.length === 0 || painted.current >= path.length) return;
    const from = Math.max(0, painted.current - 1);
    const slice = path.slice(from);
    painted.current = path.length;
    const radius = eraserRadius(liveSize.current);
    paintOnScreen((ctx) => {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = radius * 2;
      if (slice.length === 1) {
        ctx.beginPath();
        ctx.arc(slice[0].x, slice[0].y, radius, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(slice[0].x, slice[0].y);
      for (let i = 1; i < slice.length; i++) ctx.lineTo(slice[i].x, slice[i].y);
      ctx.stroke();
    });
  };

  // One paint per frame. The pen never rebuilds the drawing while the hand is moving.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'pointer' || e.button !== 0) return;
    rememberOrigin(e);
    const pt = screenPoint(e);

    if (tool === 'text') {
      setActiveTextInput({ x: pt.x, y: pt.y, text: '' });
      return;
    }
    holdPointer(e);

    if (tool === 'snip') {
      setSnipStart(pt);
      setSnipCurrent(pt);
      return;
    }

    if (tool === 'eraser') {
      eraserPath.current = [pt];
      painted.current = 0;
      flushEraser();
      return;
    }

    isDrawing.current = true;

    if (tool === 'pen' || tool === 'highlighter') {
      currentStroke.current = [pt];
      painted.current = 0;
      flushPen();
    } else if (tool === 'shape') {
      shapeStart.current = pt;
      shapeCurrent.current = pt;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = screenPoint(e);

    if (tool === 'snip' && snipStart) {
      setSnipCurrent(pt);
      return;
    }

    if (tool === 'eraser' && eraserPath.current.length > 0) {
      const last = eraserPath.current[eraserPath.current.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 2) return;
      eraserPath.current.push(pt);
      scheduleFrame(flushEraser);
      return;
    }

    if (!isDrawing.current) return;

    if (tool === 'pen' || tool === 'highlighter') {
      const lastPt = currentStroke.current[currentStroke.current.length - 1];
      if (lastPt && Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) < 1.75) return;
      currentStroke.current.push(pt);
      scheduleFrame(flushPen);
      return;
    }

    if (tool === 'shape') shapeCurrent.current = pt;

    if (!rafPending.current) {
      rafPending.current = true;
      requestAnimationFrame(() => {
        rafPending.current = false;
        renderFrame();
      });
    }
  };

  const finishStroke = () => {
    if ((tool === 'pen' || tool === 'highlighter') && currentStroke.current.length > 0) {
      const points = simplifyPoints(currentStroke.current, 1.35);
      currentStroke.current = [];
      painted.current = 0;
      commitStroke({
        id: `stroke_${Date.now()}`,
        tool: tool as 'pen' | 'highlighter',
        color,
        size,
        points,
      });
    } else if (tool === 'shape' && shapeStart.current && shapeCurrent.current) {
      if (Math.abs(shapeCurrent.current.x - shapeStart.current.x) > 3 || Math.abs(shapeCurrent.current.y - shapeStart.current.y) > 3) {
        commitShape({
          id: `shape_${Date.now()}`,
          shapeType: shape,
          color,
          size,
          startPoint: shapeStart.current,
          endPoint: shapeCurrent.current,
        });
      }
      shapeStart.current = null;
      shapeCurrent.current = null;
    }
  };

  const finishErase = () => {
    const path = simplifyPoints(eraserPath.current, 1.8);
    eraserPath.current = [];
    painted.current = 0;
    if (path.length === 0) return;
    const live = useCanvasStore.getState();
    const radius = eraserRadius(size);
    const fill = eraserFills(path);
    const remainingStrokes = eraseStrokes(live.strokes, path, radius, fill);
    const remainingShapes = eraseShapes(live.shapes, path, radius, fill);
    const remainingTexts = eraseTexts(live.texts, path, radius, fill);
    const strokeChanged = remainingStrokes.length !== live.strokes.length
      || remainingStrokes.some((stroke, index) => stroke !== live.strokes[index]);
    const shapeChanged = remainingShapes.length !== live.shapes.length;
    const textChanged = remainingTexts.length !== live.texts.length;
    if (!strokeChanged && !shapeChanged && !textChanged) {
      blitBacking();
      return;
    }
    replaceDrawing({
      strokes: remainingStrokes,
      shapes: remainingShapes,
      texts: remainingTexts,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* not captured */ }

    if (tool === 'snip' && snipStart && snipCurrent) {
      handleCompleteSnip(snipStart, snipCurrent);
      setSnipStart(null);
      setSnipCurrent(null);
      setTool('pen');
      return;
    }

    if (tool === 'eraser') {
      finishErase();
      return;
    }

    if (!isDrawing.current) return;
    isDrawing.current = false;
    finishStroke();
  };

  // Snip & Pin Complete Handler
  const handleCompleteSnip = (start: Point, end: Point) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);

    if (w < 10 || h < 10) return;

    try {
      const dpr = bitmapScale();
      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = w * dpr;
      cropCanvas.height = h * dpr;
      const cropCtx = cropCanvas.getContext('2d');
      if (cropCtx) {
        cropCtx.drawImage(
          canvas,
          x * dpr, y * dpr, w * dpr, h * dpr,
          0, 0, w * dpr, h * dpr
        );

        cropCanvas.toBlob((blob) => {
          if (blob && navigator.clipboard && window.ClipboardItem) {
            navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob })
            ]).then(() => {
              showToast("Cropped snip copied to clipboard!");
            }).catch(() => {
              downloadBlob(blob, `floatgpt-snip-${Date.now()}.png`);
              showToast("Snip saved as PNG");
            });
          }
        }, 'image/png');
      }
    } catch (err) {
      console.warn("Snip error:", err);
    }
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Save Full Canvas PNG
  const handleSaveCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, `floatgpt-canvas-${Date.now()}.png`);
        showToast("Full canvas exported to PNG!");
      }
    }, 'image/png');
  }, []);

  useEffect(() => {
    registerSaveTrigger(handleSaveCanvas);
    registerSnipTrigger(() => setTool('snip'));
  }, [registerSaveTrigger, registerSnipTrigger, handleSaveCanvas, setTool]);

  if (!FEATURE_FLAGS.screenCanvas || !isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-[90] overflow-hidden select-none"
      style={{
        pointerEvents: tool === 'pointer' ? 'none' : 'auto',
        // A fully clear window ignores the pen on Windows. This wash is invisible and makes every pixel drawable.
        background: tool === 'pointer' ? 'transparent' : 'rgba(0, 0, 0, 0.012)',
      }}
    >
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[10010] bg-panel/95 border border-card-border px-4 py-2 rounded-xl text-xs font-semibold text-text-primary shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          {toastMessage}
        </div>
      )}

      {/* Interactive Drawing Canvas Layer */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 h-full w-full bg-transparent touch-none"
        style={{
          pointerEvents: tool === 'pointer' ? 'none' : 'auto',
          cursor: tool === 'pointer' ? 'default' : tool === 'text' ? 'text' : 'crosshair',
          touchAction: 'none',
          backgroundColor: tool === 'pointer' ? 'transparent' : 'rgba(0, 0, 0, 0.012)',
        }}
      />

      {/* Active Text Input Callout */}
      {activeTextInput && (
        <div 
          style={{ left: `${activeTextInput.x}px`, top: `${activeTextInput.y}px` }}
          className="absolute z-[10000] -translate-y-1/2"
        >
          <input
            autoFocus
            type="text"
            value={activeTextInput.text}
            onChange={(e) => setActiveTextInput(prev => prev ? { ...prev, text: e.target.value } : null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (activeTextInput.text.trim()) {
                  commitText({
                    id: `text_${Date.now()}`,
                    x: activeTextInput.x,
                    y: activeTextInput.y,
                    text: activeTextInput.text,
                    color,
                    fontSize: Math.max(16, size * 3.5)
                  });
                }
                setActiveTextInput(null);
              } else if (e.key === 'Escape') {
                setActiveTextInput(null);
              }
            }}
            onBlur={() => {
              if (activeTextInput.text.trim()) {
                commitText({
                  id: `text_${Date.now()}`,
                  x: activeTextInput.x,
                  y: activeTextInput.y,
                  text: activeTextInput.text,
                  color,
                  fontSize: Math.max(16, size * 3.5)
                });
              }
              setActiveTextInput(null);
            }}
            placeholder="Type note and press Enter..."
            className="bg-panel/95 border border-accent rounded-lg px-3 py-1.5 text-sm font-semibold shadow-2xl focus:outline-none backdrop-blur-md min-w-[200px]"
            style={{ color }}
          />
        </div>
      )}

      {/* Snip Selection Box Overlay */}
      {tool === 'snip' && snipStart && snipCurrent && (
        <div
          style={{
            left: `${Math.min(snipStart.x, snipCurrent.x)}px`,
            top: `${Math.min(snipStart.y, snipCurrent.y)}px`,
            width: `${Math.abs(snipCurrent.x - snipStart.x)}px`,
            height: `${Math.abs(snipCurrent.y - snipStart.y)}px`,
          }}
          className="absolute border-2 border-dashed border-accent bg-accent/10 pointer-events-none z-[10005] rounded shadow-sm"
        />
      )}
    </div>
  );
};
