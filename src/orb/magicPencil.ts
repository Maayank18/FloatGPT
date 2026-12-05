/** InkSight (formerly Magic Pencil): mark geometry, underline intelligence, and lesson schema. */
import { CONFIDENTIALITY_RULE } from '../ai/confidentialityGuard';

export type PencilTool = 'lasso' | 'box' | 'underline' | 'pen';
export type PencilSurface = 'notebook' | 'screen';
export type MarkKind = 'math' | 'code' | 'diagram' | 'picture' | 'text' | 'files';

export interface PencilPoint {
  x: number;
  y: number;
}

export interface PencilMark {
  tool: PencilTool;
  points: PencilPoint[];
}

export interface MarkRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Lesson {
  marked: string;
  what: string;
  why: string;
  how: string;
  visual?: string;
  code?: string;
  answer: string;
  check: string;
}

export const LESSON_HEADINGS = [
  'What you marked',
  'What it is',
  'Why',
  'How',
  'Visual',
  'Code',
  'Answer',
  'Check',
] as const;

const MIN_MARK = 8;

export function kindLabel(kind: MarkKind): string {
  if (kind === 'math') return 'Worked solution';
  if (kind === 'code') return 'Code';
  if (kind === 'diagram') return 'Diagram';
  if (kind === 'picture') return 'Picture';
  if (kind === 'files') return 'Files';
  return 'Reading';
}

const FILE_NAME = /\b[\w.-]+\.(tsx|ts|jsx|js|css|scss|json|md|py|html|cjs|mjs)\b/gi;

/** Join extensions that Windows OCR splits, such as "App . tsx". */
export function tidyOcr(raw: string): string {
  let text = String(raw || '').replace(/\u0000/g, '').replace(/\r/g, '');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  text = text.replace(/(\w)\s*\.\s*(?=[A-Za-z0-9])/g, '$1.');
  text = text.replace(/\b([A-Za-z0-9_-]+)\s+\.(tsx|ts|jsx|js|css|scss|json|md|py|html|cjs|mjs)\b/gi, '$1.$2');
  return text.trim();
}

/** What the mark is, from the words on the screen. A photo with no words stays a picture. */
export function markKind(ocr: string): MarkKind {
  const text = tidyOcr(ocr).replace(/\s+/g, ' ').trim();
  if (!text) return 'picture';
  if (/\b(function|const|let|var|class|import|error|exception|traceback|undefined|syntax)\b/i.test(text) || /[{};]{2,}/.test(text)) {
    return 'code';
  }
  const files = text.match(FILE_NAME);
  const wordsCount = text.split(/\s+/).filter(Boolean).length;
  if (files && ((files.length >= 2 && wordsCount <= files.length * 3 + 2) || (files.length === 1 && wordsCount <= 3))) {
    return 'files';
  }
  const mathMarks = text.match(/[=+\-*/^√∫∑]|\\frac|\d+\s*[-+*/=]\s*\d+/g);
  const shortEquation = text.length < 48 && /[=^√∫∑]/.test(text) && /\d/.test(text);
  if ((mathMarks?.length || 0) >= 2 || shortEquation || /\b(solve|equation|integral|derivative|matrix|theorem)\b/i.test(text)) {
    return 'math';
  }
  if (text.length >= 40) return 'text';
  if (text.length >= 12) return 'diagram';
  return 'picture';
}

/** Turn a short reading into symbols, so "8x equals 2" becomes an equation. */
export function plainReading(raw: string): string {
  return tidyOcr(raw)
    .replace(/\bequals\b/gi, '=')
    .replace(/[×✕✖]/g, 'x')
    .replace(/[−–—]/g, '-')
    .trim();
}

/** Enough was read that the lesson can be written from the words alone. */
export function hasReadableText(ocr: string): boolean {
  const text = tidyOcr(ocr).replace(/\s+/g, ' ').trim();
  if (!text) return false;
  if (plainReading(text).length >= 3 && /[=^√∫∑+\-*/]/.test(plainReading(text)) && /\d/.test(plainReading(text))) return true;
  if (text.match(FILE_NAME)?.length) return true;
  return text.length >= 12 && /[A-Za-z0-9]/.test(text);
}

function ringArea(points: PencilPoint[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const next = points[(i + 1) % points.length];
    sum += points[i].x * next.y - next.x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

/**
 * True when a mark is a horizontal underline/highlight sweep under a sentence
 * (either drawn with the Underline tool or as a flat horizontal Lasso stroke).
 */
export function isUnderlineStroke(mark: PencilMark): boolean {
  if (mark.tool === 'underline') return mark.points.length >= 2;
  if (mark.tool !== 'lasso' || mark.points.length < 2) return false;
  const bounds = rawPointsBounds(mark.points);
  if (!bounds) return false;
  const first = mark.points[0];
  const last = mark.points[mark.points.length - 1];
  const dx = Math.abs(last.x - first.x);
  const dy = Math.abs(last.y - first.y);
  return (
    bounds.width >= 36 &&
    bounds.height <= 28 &&
    bounds.width / Math.max(bounds.height, 1) >= 2.6 &&
    dx >= bounds.width * 0.6 &&
    dy <= bounds.width * 0.25
  );
}

export function hasUnderlineMark(marks: PencilMark[]): boolean {
  return marks.some((mark) => isUnderlineStroke(mark));
}

/**
 * Pen strokes are writing. A lasso is writing when it does not enclose a real
 * region (and is not an underline), which is what a handwritten formula looks like.
 */
export function readsAsWriting(marks: PencilMark[]): boolean {
  if (!marks.length || marks.some((mark) => mark.tool === 'box' || isUnderlineStroke(mark))) return false;
  if (marks.every((mark) => mark.tool === 'pen')) return true;
  const bounds = markBounds(marks);
  if (!bounds) return false;
  const box = bounds.width * bounds.height;
  if (box <= 0) return false;
  const area = marks.reduce((sum, mark) => sum + ringArea(mark.points), 0);
  return area / box < 0.3;
}

/** The ink picture stays small enough for the on-PC model to read it quickly. */
export function inkFrame(bounds: MarkRect): { pad: number; scale: number; width: number; height: number } {
  const pad = 18;
  const scale = Math.min(3, 480 / (bounds.width + pad * 2), 220 / (bounds.height + pad * 2));
  return {
    pad,
    scale,
    width: Math.max(32, Math.ceil((bounds.width + pad * 2) * scale)),
    height: Math.max(32, Math.ceil((bounds.height + pad * 2) * scale)),
  };
}

/** Pen writing is the ink. A lasso, box, or underline is the screen around/inside that mark. */
export function readingSource(marks: PencilMark[]): 'ink' | 'region' {
  return marks.some((mark) => mark.tool === 'lasso' || mark.tool === 'box' || mark.tool === 'underline')
    ? 'region'
    : 'ink';
}

/** Bounds of the thing that should be read. Expands upward when the mark is an underline. */
export function focusBounds(marks: PencilMark[]): MarkRect | null {
  const source = readingSource(marks);
  const chosen = marks.filter((mark) => (source === 'region' ? mark.tool !== 'pen' : mark.tool === 'pen'));
  const base = markBounds(chosen);
  if (!base) return null;
  if (source === 'region' && hasUnderlineMark(chosen) && !chosen.some((m) => m.tool === 'box')) {
    const padX = 6;
    const above = Math.max(24, Math.min(34, Math.round(base.height + 20)));
    const below = 2;
    const x = Math.max(0, base.x - padX);
    const y = Math.max(0, base.y - above);
    return {
      x,
      y,
      width: base.width + (base.x - x) + padX,
      height: base.height + (base.y - y) + below,
    };
  }
  return base;
}

/**
 * Tight screen mask for underline strokes so neighboring lines (above/below)
 * and un-underlined words on the left/right are excluded before OCR.
 */
export function underlineClipRect(marks: PencilMark[]): MarkRect | null {
  const strokes = marks.filter((mark) => isUnderlineStroke(mark));
  const base = markBounds(strokes);
  if (!base) return null;
  const padX = 4;
  const above = Math.max(22, Math.min(30, Math.round(base.height + 18)));
  const x = Math.max(0, base.x - padX);
  const y = Math.max(0, base.y - above);
  const bottom = base.y + base.height + 1;
  return {
    x,
    y,
    width: base.width + (base.x - x) + padX,
    height: Math.max(12, bottom - y),
  };
}

function rawPointsBounds(points: PencilPoint[]): MarkRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    any = true;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (!any) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(maxX - minX, 1),
    height: Math.max(maxY - minY, 1),
  };
}

export function markBounds(marks: PencilMark[]): MarkRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const mark of marks) {
    const points = mark.tool === 'box' ? boxCorners(mark.points) : mark.points;
    for (const point of points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      any = true;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!any) return null;
  const width = maxX - minX;
  const height = maxY - minY;
  if (width < MIN_MARK && height < MIN_MARK) return null;
  return { x: minX, y: minY, width: Math.max(width, 1), height: Math.max(height, 1) };
}

function boxCorners(points: PencilPoint[]): PencilPoint[] {
  if (points.length < 2) return points;
  const a = points[0];
  const b = points[points.length - 1];
  return [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }];
}

export function hasMark(marks: PencilMark[]): boolean {
  return markBounds(marks) !== null;
}

/** The sheet sits on the side that leaves the mark in view. */
export function sheetSide(rect: MarkRect | null, viewWidth: number): 'left' | 'right' {
  if (!rect || viewWidth <= 0) return 'right';
  const center = rect.x + rect.width / 2;
  return center > viewWidth / 2 ? 'left' : 'right';
}

export function lessonInstruction(kind: MarkKind): string {
  const focus = {
    math: 'This is a numerical or a written formula. How is the full working, each step on its own line in clear words, with the reason for that step. Write a fraction as 1/4 and an equation as 8x = 2. Answer is the final result, such as x = 1/4. Whenever a graph or curve helps visualize the math (functions, lines, parabolas, roots, intersections), include a Visual section with a [GRAPH] block.',
    code: 'This is code or an error. Explain what it does or why it fails, then the exact repair. Answer is the core takeaway in one or two lines. Include a Visual section with an [ARCH] flow diagram when control/data flow clarifies the logic, and a Code section with a clean runnable/fixed snippet.',
    diagram: 'This is a diagram, a drawing, or a formula. Name the parts you can see, how a value or signal moves, and when it is used. Include a Visual section with an [ARCH] diagram to redraw or clarify the flow.',
    picture: 'This is a picture. Describe what is shown, then why it matters. Do not invent objects that are not visible.',
    text: 'This is an underlined sentence, paragraph, or note. Explain the core point clearly in your own words, unpack any technical terms, and explain why it matters in context. Do not merely copy the lines. If it describes a process, architecture, or cause-effect relationship, include a Visual section with an [ARCH] diagram.',
    files: 'This is a list of file names. Say that file names are what was marked. In How, give one general, high-level software-engineering sentence for each name based strictly on its extension and general naming convention (never describe or speculate about FloatGPT internal codebase behavior). .tsx is a TypeScript file that can contain React markup. .ts is TypeScript. .d.ts is a TypeScript declaration file. .jsx is JavaScript with React markup. .js is JavaScript. .css is a style sheet. .json is structured data. .md is a written note. Mention an extension only when that name is in the mark.',
  }[kind];
  return [
    'You are FloatGPT InkSight. Write a crisp, deeply explanatory study note about the region or underlined sentence the user marked.',
    focus,
    'What you marked names only what is actually there.',
    'What it is, Why, and How teach the idea in clear, authoritative sentences.',
    'In prose sections (What you marked, What it is, Why, How, Answer, Check), do not use markdown stars, backticks, or LaTeX; write maths with normal characters.',
    'Optional Visual section format (use ONLY when a graph or diagram genuinely helps):',
    'For math graphs, start with [GRAPH] then lines like `x: -5..5, y: -2..10`, `fn: x^2 | y = x^2`, `point: (0, 0) | vertex`.',
    'For architecture/concept drawings, start with [ARCH] then lines like `[Client] --request--> [API] -> [Database]`.',
    'Optional Code section (use ONLY when code helps): write clean, concise code without wrapping in triple backticks.',
    'You may explain what a real file extension, formula, symbol, or term means in general software/science terms. Do not add a file, number, or label that is not in the mark.',
    'Write these headings, each alone on its own line (omit Visual or Code if not needed):',
    LESSON_HEADINGS.join('\n'),
    'Check is one short question the user can answer to verify understanding. No greeting and no title before the first heading.',
    CONFIDENTIALITY_RULE,
  ].join(' ');
}

export function captionInstruction(): string {
  return 'Transcribe every number, symbol, word, and label you can see in this marked region. Then describe the figure in two sentences. Do not solve it and do not add facts that are not visible.';
}

export function lessonPrompt(kind: MarkKind, ocr: string, caption = '', underlined = false): string {
  const text = clip(ocr);
  const seen = clip(caption, 1200);
  const lines = [
    kind === 'files'
      ? 'The mark is a list of file names.'
      : underlined
        ? `The user underlined a sentence/phrase (marked in orange) inside this ${kindLabel(kind).toLowerCase()}. Explain the underlined part specifically using the surrounding text as context.`
        : `The mark is a ${kindLabel(kind).toLowerCase()}.`,
  ];
  if (text) lines.push(`Extracted text:\n"""\n${text}\n"""`);
  else lines.push('Extracted text: none.');
  if (seen) lines.push(`What the picture shows:\n${seen}`);
  lines.push('Write the lesson.');
  return lines.join('\n\n');
}

function clip(text: string, max = 4000): string {
  const body = String(text || '').trim();
  if (body.length <= max) return body;
  return `${body.slice(0, max)}\n…`;
}

const HEADING = new RegExp(`^(?:#{1,3}\\s*)?(${LESSON_HEADINGS.join('|')})\\s*$`, 'gim');

/** Turn markdown and LaTeX into words the notebook can show as written. */
export function plainNote(raw: string): string {
  let text = String(raw || '').replace(/\r/g, '');
  text = text.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
  text = text.replace(/\\(?:displaystyle|text|mathrm|left|right|bigl|bigr)\b/g, '');
  text = text.replace(/\\times\b/g, '×').replace(/\\cdot\b/g, '×').replace(/\\div\b/g, '÷');
  text = text.replace(/\\\(|\\\)|\\\[|\\\]/g, '');
  text = text.replace(/\$/g, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1');
  text = text.replace(/^\s*[-*]\s+/gm, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function cleanBlock(raw: string): string {
  return String(raw || '')
    .replace(/\r/g, '')
    .replace(/^```[\w-]*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
}

export function parseLesson(raw: string): Lesson {
  const text = String(raw || '').replace(/\r/g, '');
  const hits: { slot: keyof Lesson; at: number; from: number }[] = [];
  HEADING.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = HEADING.exec(text))) {
    const slot = slotFor(match[1]);
    if (!slot) continue;
    hits.push({ slot, at: match.index, from: match.index + match[0].length });
  }
  if (!hits.length) {
    const cleaned = plainNote(text);
    const first = cleaned.split('\n').map((line) => line.trim()).find(Boolean) || '';
    return { marked: '', what: '', why: '', how: cleaned, answer: first, check: '' };
  }
  const found: Partial<Lesson> = {};
  hits.forEach((hit, index) => {
    const end = index + 1 < hits.length ? hits[index + 1].at : text.length;
    const slice = text.slice(hit.from, end);
    found[hit.slot] = hit.slot === 'visual' || hit.slot === 'code' ? cleanBlock(slice) : plainNote(slice);
  });
  return {
    marked: found.marked || '',
    what: found.what || '',
    why: found.why || '',
    how: found.how || '',
    visual: found.visual || '',
    code: found.code || '',
    answer: found.answer || '',
    check: found.check || '',
  };
}

function slotFor(heading: string): keyof Lesson | null {
  const name = heading.toLowerCase();
  if (name.startsWith('what you')) return 'marked';
  if (name.startsWith('what it')) return 'what';
  if (name === 'why') return 'why';
  if (name === 'how') return 'how';
  if (name === 'visual') return 'visual';
  if (name === 'code') return 'code';
  if (name === 'answer') return 'answer';
  if (name === 'check') return 'check';
  return null;
}

export function lessonHasBody(lesson: Lesson | null): boolean {
  if (!lesson) return false;
  return Boolean(lesson.answer || lesson.how || lesson.why || lesson.what || lesson.marked || lesson.visual || lesson.code);
}
