import {
  BoardBackdrop,
  CanvasTool,
  DrawingStroke,
  Point,
  ShapeElement,
  ShapeType,
  TextElement,
} from './drawingTypes';

export const MAX_DRAWING_ITEMS = 250;
export const MAX_HISTORY_ITEMS = 30;
export const MAX_POINTS_PER_STROKE = 3000;
export const MAX_TEXT_LENGTH = 1200;
export const MAX_SVG_PATH_LENGTH = 3000;
export const MAX_CANVAS_EXPORT_PX = 4096;

const VALID_TOOLS = new Set<CanvasTool>([
  'pointer',
  'select',
  'pen',
  'highlighter',
  'shape',
  'text',
  'laser',
  'eraser',
  'snip',
]);

export const VALID_SHAPES = new Set<ShapeType>([
  'rectangle',
  'rounded_rect',
  'circle',
  'line',
  'dashed_line',
  'arrow',
  'double_arrow',
  'curved_arrow',
  'triangle',
  'right_triangle',
  'star',
  'diamond',
  'pentagon',
  'hexagon',
  'octagon',
  'cloud',
  'speech_bubble',
  'database',
  'cube',
  'server',
  'browser',
  'phone',
  'document',
  'folder',
  'shield',
  'heart',
  'bolt',
  'check',
  'cross',
  'user',
  'lock',
  'bracket',
  'custom',
]);

const VALID_BACKDROPS = new Set<BoardBackdrop>([
  'transparent',
  'dim',
  'blackboard',
  'whiteboard',
]);

/** Window titles/apps that must never be captured & transmitted to external AI models. */
const SENSITIVE_WINDOW_RE =
  /password|bank login|otp\b|incognito|inprivate|1password|bitwarden|lastpass|keeper|dashlane|paytm|phonepe|upi pin|credit card/i;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_SVG_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/;

export function sanitizeColor(color: unknown, fallback = '#06b6d4'): string {
  if (typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function sanitizeSvgPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > MAX_SVG_PATH_LENGTH) return '';
  if (!/^[Mm]/.test(cleaned)) return '';
  if (!SAFE_SVG_PATH_RE.test(cleaned)) return '';
  return cleaned;
}

export function sanitizeId(id: unknown, prefix: string, index: number): string {
  if (typeof id === 'string') {
    const clean = id.replace(/[^a-zA-Z0-9_~-]/g, '').slice(0, 64);
    if (clean) return clean;
  }
  return `${prefix}_${index}`;
}

export function clampCoord(n: unknown): number | null {
  const num = Number(n);
  if (!Number.isFinite(num)) return null;
  return Math.max(-20000, Math.min(20000, Math.round(num * 100) / 100));
}

export function sanitizePoint(raw: unknown): Point | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const x = clampCoord(record.x);
  const y = clampCoord(record.y);
  if (x === null || y === null) return null;
  if (typeof record.p === 'number' && Number.isFinite(record.p)) {
    const p = Math.max(0.05, Math.min(1, Math.round(record.p * 1000) / 1000));
    return { x, y, p };
  }
  return { x, y };
}

export function sanitizeNoteText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, MAX_TEXT_LENGTH);
}

export function sanitizeStroke(raw: unknown, index: number): DrawingStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const tool = record.tool === 'highlighter' ? 'highlighter' : record.tool === 'eraser' ? 'eraser' : 'pen';
  const rawPoints = Array.isArray(record.points) ? record.points : [];
  const points: Point[] = [];
  for (let i = 0; i < rawPoints.length && points.length < MAX_POINTS_PER_STROKE; i++) {
    const pt = sanitizePoint(rawPoints[i]);
    if (pt) points.push(pt);
  }
  if (points.length === 0) return null;
  const sizeNum = Number(record.size);
  const size = Number.isFinite(sizeNum) ? Math.max(1, Math.min(64, sizeNum)) : 5;
  return {
    id: sanitizeId(record.id, 'stroke', index),
    tool,
    color: sanitizeColor(record.color),
    size,
    points,
    smoothInk: record.smoothInk === false ? false : tool === 'pen',
  };
}

export function sanitizeShape(raw: unknown, index: number): ShapeElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const rawType = typeof record.shapeType === 'string' && VALID_SHAPES.has(record.shapeType as ShapeType)
    ? (record.shapeType as ShapeType)
    : 'rectangle';
  const customPath = rawType === 'custom' ? sanitizeSvgPath(record.customPath) : '';
  const shapeType: ShapeType = rawType === 'custom' && !customPath ? 'rectangle' : rawType;
  const startPoint = sanitizePoint(record.startPoint);
  const endPoint = sanitizePoint(record.endPoint);
  if (!startPoint || !endPoint) return null;
  const sizeNum = Number(record.size);
  const size = Number.isFinite(sizeNum) ? Math.max(1, Math.min(64, sizeNum)) : 5;
  const label = typeof record.shapeLabel === 'string'
    ? sanitizeNoteText(record.shapeLabel).slice(0, 40)
    : undefined;
  return {
    id: sanitizeId(record.id, 'shape', index),
    shapeType,
    color: sanitizeColor(record.color),
    size,
    startPoint,
    endPoint,
    fill: record.fill === true,
    ...(customPath ? { customPath } : {}),
    ...(label ? { shapeLabel: label } : {}),
  };
}

export function sanitizeTextElement(raw: unknown, index: number): TextElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const x = clampCoord(record.x);
  const y = clampCoord(record.y);
  const text = sanitizeNoteText(record.text);
  if (x === null || y === null || !text.trim()) return null;
  const fontNum = Number(record.fontSize);
  const fontSize = Number.isFinite(fontNum) ? Math.max(10, Math.min(96, fontNum)) : 18;
  return {
    id: sanitizeId(record.id, 'text', index),
    x,
    y,
    text,
    color: sanitizeColor(record.color, '#ffffff'),
    fontSize,
    backdrop: record.backdrop === 'none' ? 'none' : 'pill',
    bold: record.bold !== false,
  };
}

export function sanitizeCanvasDocument(raw: unknown): {
  strokes: DrawingStroke[];
  shapes: ShapeElement[];
  texts: TextElement[];
} {
  if (!raw || typeof raw !== 'object') {
    return { strokes: [], shapes: [], texts: [] };
  }
  const obj = raw as Record<string, unknown>;
  const rawStrokes = Array.isArray(obj.strokes) ? obj.strokes.slice(-MAX_DRAWING_ITEMS) : [];
  const rawShapes = Array.isArray(obj.shapes) ? obj.shapes.slice(-MAX_DRAWING_ITEMS) : [];
  const rawTexts = Array.isArray(obj.texts) ? obj.texts.slice(-MAX_DRAWING_ITEMS) : [];

  const strokes: DrawingStroke[] = [];
  for (let i = 0; i < rawStrokes.length; i++) {
    const s = sanitizeStroke(rawStrokes[i], i);
    if (s) strokes.push(s);
  }
  const shapes: ShapeElement[] = [];
  for (let i = 0; i < rawShapes.length; i++) {
    const sh = sanitizeShape(rawShapes[i], i);
    if (sh) shapes.push(sh);
  }
  const texts: TextElement[] = [];
  for (let i = 0; i < rawTexts.length; i++) {
    const t = sanitizeTextElement(rawTexts[i], i);
    if (t) texts.push(t);
  }

  return { strokes, shapes, texts };
}

export function sanitizeTool(tool: unknown, fallback: CanvasTool = 'pen'): CanvasTool {
  return typeof tool === 'string' && VALID_TOOLS.has(tool as CanvasTool)
    ? (tool as CanvasTool)
    : fallback;
}

export function sanitizeShapeType(shape: unknown, fallback: ShapeType = 'rectangle'): ShapeType {
  return typeof shape === 'string' && VALID_SHAPES.has(shape as ShapeType)
    ? (shape as ShapeType)
    : fallback;
}

export function sanitizeBackdrop(mode: unknown, fallback: BoardBackdrop = 'transparent'): BoardBackdrop {
  return typeof mode === 'string' && VALID_BACKDROPS.has(mode as BoardBackdrop)
    ? (mode as BoardBackdrop)
    : fallback;
}

export function isSensitiveWindowInfo(title?: string | null, app?: string | null): boolean {
  const combined = `${title || ''} ${app || ''}`.trim();
  if (!combined) return false;
  return SENSITIVE_WINDOW_RE.test(combined);
}
