import { getStroke } from 'perfect-freehand';
import { SHAPE_CATALOG } from './shapeLibrary';
import { DrawingStroke, Point, ShapeElement, ShapeType, TextElement } from './drawingTypes';

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pathHits(point: Point, path: Point[], radius: number): boolean {
  if (path.length === 0) return false;
  if (path.length === 1) return Math.hypot(point.x - path[0].x, point.y - path[0].y) <= radius;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (distanceToSegment(point.x, point.y, a.x, a.y, b.x, b.y) <= radius) return true;
  }
  return false;
}

export function eraserRadius(size: number): number {
  return Math.max(size / 2, 1.5);
}

/** A freehand loop has an inside. A plain rub is just a line and stays a brush. */
export function eraserFills(path: Point[]): boolean {
  if (path.length < 3) return false;
  let sum = 0;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    sum += path[j].x * path[i].y - path[i].x * path[j].y;
  }
  return Math.abs(sum) / 2 >= 600;
}

export function pointInPolygon(point: Point, path: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const yi = path[i].y;
    const yj = path[j].y;
    if ((yi > point.y) === (yj > point.y)) continue;
    const x = ((path[j].x - path[i].x) * (point.y - yi)) / (yj - yi) + path[i].x;
    if (point.x < x) inside = !inside;
  }
  return inside;
}

/** Drop points that sit on a straight run. The saved line stays the same and the next stroke stays fast. */
export function simplifyPoints(points: Point[], epsilon = 1.35): Point[] {
  if (points.length < 3) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!next) break;
    const [start, end] = next;
    const a = points[start];
    const b = points[end];
    let max = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const dist = distanceToSegment(points[i].x, points[i].y, a.x, a.y, b.x, b.y);
      if (dist > max) {
        max = dist;
        index = i;
      }
    }
    if (index !== -1 && max > epsilon) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

function covered(point: Point, path: Point[], radius: number, fill: boolean): boolean {
  if (pathHits(point, path, radius)) return true;
  return fill && pointInPolygon(point, path);
}

function inkHalf(stroke: DrawingStroke): number {
  const width = stroke.tool === 'highlighter' ? stroke.size * 2.6 : stroke.size;
  return width / 2;
}

function walk(points: Point[], step: number): Point[] {
  if (points.length === 0) return [];
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / step));
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

function shapeOutline(shape: ShapeElement): Point[] {
  const a = shape.startPoint;
  const b = shape.endPoint;
  if (
    shape.shapeType === 'line' ||
    shape.shapeType === 'dashed_line' ||
    shape.shapeType === 'arrow' ||
    shape.shapeType === 'double_arrow' ||
    shape.shapeType === 'curved_arrow'
  ) {
    return [a, b];
  }
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
}

function orient(a: Point, b: Point, c: Point): number {
  const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(value) < 0.0001) return 0;
  return value > 0 ? 1 : -1;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  return orient(a, b, c) !== orient(a, b, d) && orient(c, d, a) !== orient(c, d, b);
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    distanceToSegment(a.x, a.y, c.x, c.y, d.x, d.y),
    distanceToSegment(b.x, b.y, c.x, c.y, d.x, d.y),
    distanceToSegment(c.x, c.y, a.x, a.y, b.x, b.y),
    distanceToSegment(d.x, d.y, a.x, a.y, b.x, b.y),
  );
}

function segmentHitsPath(a: Point, b: Point, path: Point[], radius: number): boolean {
  if (path.length === 1) return distanceToSegment(path[0].x, path[0].y, a.x, a.y, b.x, b.y) <= radius;
  for (let i = 1; i < path.length; i++) {
    if (segmentDistance(a, b, path[i - 1], path[i]) <= radius) return true;
  }
  return false;
}

function segmentCrossesPolygon(a: Point, b: Point, path: Point[]): boolean {
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    if (segmentsIntersect(a, b, path[j], path[i])) return true;
  }
  return false;
}

function boundaryFrom(outside: Point, inside: Point, path: Point[], radius: number, fill: boolean): Point {
  let lo = outside;
  let hi = inside;
  for (let i = 0; i < 8; i++) {
    const mid = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
    if (covered(mid, path, radius, fill)) hi = mid;
    else lo = mid;
  }
  return lo;
}

function hitPointOnSegment(a: Point, b: Point, path: Point[], radius: number, fill: boolean): Point {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(len / Math.max(radius, 4)));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (covered(point, path, radius, fill)) return point;
  }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The brush removes the ink it crosses. A loop also clears everything inside it. Kept ink stays sparse. */
export function eraseStrokes(strokes: DrawingStroke[], path: Point[], radius: number, fill = false): DrawingStroke[] {
  if (path.length === 0 || strokes.length === 0) return strokes;
  const slim = path.length > 180 ? simplifyPoints(path, 1.8) : path;
  const next: DrawingStroke[] = [];
  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;
    const reach = radius + inkHalf(stroke);
    const hitAt = (point: Point) => covered(point, slim, reach, fill);
    let touched = false;
    let run: Point[] = [];
    const runs: Point[][] = [];
    const flush = () => {
      if (run.length) runs.push(run);
      run = [];
    };
    if (hitAt(pts[0])) touched = true;
    else run.push(pts[0]);

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const aHit = hitAt(a);
      const bHit = hitAt(b);
      if (!aHit && !bHit && (segmentHitsPath(a, b, slim, reach) || (fill && segmentCrossesPolygon(a, b, slim)))) {
        touched = true;
        const mid = hitPointOnSegment(a, b, slim, reach, fill);
        run.push(boundaryFrom(a, mid, slim, reach, fill));
        flush();
        run.push(boundaryFrom(b, mid, slim, reach, fill), b);
      } else if (!aHit && bHit) {
        touched = true;
        run.push(boundaryFrom(a, b, slim, reach, fill));
        flush();
      } else if (aHit && !bHit) {
        touched = true;
        run.push(boundaryFrom(b, a, slim, reach, fill), b);
      } else if (aHit && bHit) {
        touched = true;
      } else {
        run.push(b);
      }
    }
    if (!touched) {
      next.push(stroke);
      continue;
    }
    flush();
    runs.forEach((points, index) => {
      next.push({ ...stroke, id: runs.length === 1 ? stroke.id : `${stroke.id}~${index}`, points });
    });
  }
  return next;
}

export function eraseShapes(shapes: ShapeElement[], path: Point[], radius: number, fill = false): ShapeElement[] {
  if (path.length === 0) return shapes;
  return shapes.filter((shape) => {
    const outline = shapeOutline(shape);
    const reach = radius + shape.size / 2;
    const samples = walk(outline, Math.max(2, reach));
    if (samples.some((point) => covered(point, path, reach, false))) return false;
    if (!fill) return true;
    const corners = outline.length > 2 ? outline.slice(0, 4) : outline;
    return !corners.every((point) => pointInPolygon(point, path));
  });
}

export function measureNoteBox(
  text: TextElement,
  ctx?: CanvasRenderingContext2D | null,
): RectBox & { lines: string[]; lineHeight: number; padX: number; padY: number } {
  const lines = String(text.text || '').split('\n');
  const lineHeight = Math.round(text.fontSize * 1.32);
  const padX = text.backdrop === 'none' ? 4 : 12;
  const padY = text.backdrop === 'none' ? 2 : 8;
  let maxLineWidth = 18;
  if (ctx) {
    ctx.save();
    ctx.font = `${text.bold === false ? '500' : '600'} ${text.fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    for (const line of lines) {
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line || ' ').width);
    }
    ctx.restore();
  } else {
    for (const line of lines) {
      maxLineWidth = Math.max(maxLineWidth, line.length * text.fontSize * 0.56);
    }
  }
  const width = Math.max(28, maxLineWidth + padX * 2);
  const height = Math.max(lineHeight + padY * 2, lines.length * lineHeight + padY * 2);
  return {
    x: text.x,
    y: text.y,
    width,
    height,
    lines,
    lineHeight,
    padX,
    padY,
  };
}

export function eraseTexts(texts: TextElement[], path: Point[], radius: number, fill = false): TextElement[] {
  if (path.length === 0) return texts;
  return texts.filter((text) => {
    const box = measureNoteBox(text);
    const minX = box.x - radius;
    const maxX = box.x + box.width + radius;
    const minY = box.y - radius;
    const maxY = box.y + box.height + radius;
    const expanded: Point[] = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
    // Any tap/drag point inside the note bounds hits it; fast slashes crossing its diagonals or outline also hit it.
    if (path.some((pt) => pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY)) return false;
    if (fill && expanded.every((pt) => pointInPolygon(pt, path))) return false;
    const outline = [...expanded, expanded[0]];
    return !walk(outline, Math.max(6, radius)).some((pt) => covered(pt, path, radius, fill));
  });
}

function drawSmoothFreehandPolygon(ctx: CanvasRenderingContext2D, outline: number[][]) {
  if (outline.length < 3) return;
  ctx.beginPath();
  const [firstX, firstY] = outline[0];
  ctx.moveTo(firstX, firstY);
  for (let i = 1; i < outline.length - 1; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[i + 1];
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  ctx.closePath();
  ctx.fill();
}

export function paintInk(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
  size: number,
  tool: string,
  smoothInk = true,
) {
  if (points.length === 0) return;
  const highlighter = tool === 'highlighter';
  const width = Math.max(1, highlighter ? size * 2.6 : size);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.globalAlpha = highlighter ? 0.34 : 1;

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Calligraphic tapered variable-width stroke for smooth handwriting on screen.
  if (!highlighter && smoothInk && points.length >= 2) {
    const hasExplicitPressure = points.some((pt) => typeof pt.p === 'number' && pt.p > 0);
    const input = points.map((pt) => [pt.x, pt.y, pt.p ?? 0.5]);
    const outline = getStroke(input, {
      size: Math.max(2, width * 1.15),
      thinning: hasExplicitPressure ? 0.55 : 0.42,
      smoothing: 0.55,
      streamline: 0.48,
      simulatePressure: !hasExplicitPressure,
      start: { taper: 0, cap: true },
      end: { taper: Math.min(width * 1.4, 14), cap: true },
    });
    if (outline.length >= 3) {
      drawSmoothFreehandPolygon(ctx, outline);
      ctx.restore();
      return;
    }
  }

  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Snap proportions (1:1 aspect ratio for shapes, 45deg angles for lines/arrows) when Shift is held. */
export function constrainShapePoint(shapeType: ShapeType, start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (
    shapeType === 'line' ||
    shapeType === 'dashed_line' ||
    shapeType === 'arrow' ||
    shapeType === 'double_arrow'
  ) {
    const len = Math.hypot(dx, dy);
    if (len < 1) return end;
    const step = Math.PI / 4;
    const snapped = Math.round(Math.atan2(dy, dx) / step) * step;
    return {
      x: start.x + Math.cos(snapped) * len,
      y: start.y + Math.sin(snapped) * len,
    };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: start.x + (dx >= 0 ? side : -side),
    y: start.y + (dy >= 0 ? side : -side),
  };
}

function drawArrowHead(ctx: CanvasRenderingContext2D, tipX: number, tipY: number, angle: number, headlen: number) {
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - headlen * Math.cos(angle - Math.PI / 6), tipY - headlen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(tipX - headlen * Math.cos(angle + Math.PI / 6), tipY - headlen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

export function drawCanvasShape(
  ctx: CanvasRenderingContext2D,
  shapeType: ShapeType,
  start: Point,
  end: Point,
  strokeColor: string,
  strokeSize: number,
  options?: { isDraft?: boolean; fill?: boolean; customPath?: string },
) {
  const isDraft = options?.isDraft === true;
  const fill = options?.fill === true;
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = strokeSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(isDraft ? [6, 6] : []);

  const strokeAndMaybeFill = () => {
    if (fill) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  };

  if (shapeType === 'rectangle') {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    const r = Math.min(10, w * 0.12, h * 0.12);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    strokeAndMaybeFill();
  } else if (shapeType === 'circle') {
    const radiusX = Math.abs(end.x - start.x) / 2;
    const radiusY = Math.abs(end.y - start.y) / 2;
    const centerX = Math.min(start.x, end.x) + radiusX;
    const centerY = Math.min(start.y, end.y) + radiusY;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, Math.max(1, radiusX), Math.max(1, radiusY), 0, 0, Math.PI * 2);
    strokeAndMaybeFill();
  } else if (shapeType === 'line') {
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (shapeType === 'arrow') {
    const headlen = Math.max(14, strokeSize * 2.8);
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const lineEndX = end.x - Math.cos(angle) * (headlen * 0.65);
    const lineEndY = end.y - Math.sin(angle) * (headlen * 0.65);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(lineEndX, lineEndY);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowHead(ctx, end.x, end.y, angle, headlen);
  } else if (shapeType === 'double_arrow') {
    const headlen = Math.max(14, strokeSize * 2.8);
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const sx = start.x + Math.cos(angle) * (headlen * 0.65);
    const sy = start.y + Math.sin(angle) * (headlen * 0.65);
    const ex = end.x - Math.cos(angle) * (headlen * 0.65);
    const ey = end.y - Math.sin(angle) * (headlen * 0.65);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowHead(ctx, end.x, end.y, angle, headlen);
    drawArrowHead(ctx, start.x, start.y, angle + Math.PI, headlen);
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
    strokeAndMaybeFill();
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
    strokeAndMaybeFill();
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
    strokeAndMaybeFill();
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
    strokeAndMaybeFill();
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
    ctx.lineTo(minX + w * 0.35, minY + bodyH);
    ctx.lineTo(minX + w * 0.15, maxY);
    ctx.lineTo(minX + w * 0.2, minY + bodyH);
    ctx.lineTo(minX + r, minY + bodyH);
    ctx.quadraticCurveTo(minX, minY + bodyH, minX, minY + bodyH - r);
    ctx.lineTo(minX, minY + r);
    ctx.quadraticCurveTo(minX, minY, minX + r, minY);
    ctx.closePath();
    strokeAndMaybeFill();
  } else if (shapeType === 'dashed_line') {
    ctx.setLineDash([strokeSize * 2.5, strokeSize * 2]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (shapeType === 'curved_arrow') {
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const ctrlX = midX - dy * 0.3;
    const ctrlY = midY + dx * 0.3;
    const angle = Math.atan2(end.y - ctrlY, end.x - ctrlX);
    const headlen = Math.max(14, strokeSize * 2.8);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.quadraticCurveTo(ctrlX, ctrlY, end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowHead(ctx, end.x, end.y, angle, headlen);
  } else {
    const presetPath =
      shapeType === 'custom'
        ? options?.customPath
        : SHAPE_CATALOG.find((item) => item.type === shapeType)?.svgPath;
    if (presetPath && typeof Path2D !== 'undefined') {
      const minX = Math.min(start.x, end.x);
      const minY = Math.min(start.y, end.y);
      const w = Math.max(8, Math.abs(end.x - start.x));
      const h = Math.max(8, Math.abs(end.y - start.y));
      const transformed = new Path2D();
      const rawPath = new Path2D(presetPath);
      if (typeof DOMMatrix !== 'undefined') {
        transformed.addPath(rawPath, new DOMMatrix().translate(minX, minY).scale(w / 100, h / 100));
        if (fill) {
          ctx.save();
          ctx.globalAlpha = 0.14;
          ctx.fill(transformed);
          ctx.restore();
        }
        ctx.stroke(transformed);
      } else {
        ctx.translate(minX, minY);
        ctx.scale(w / 100, h / 100);
        if (fill) {
          ctx.save();
          ctx.globalAlpha = 0.14;
          ctx.fill(rawPath);
          ctx.restore();
        }
        ctx.stroke(rawPath);
      }
    }
  }
  ctx.restore();
}

export function drawCanvasNote(ctx: CanvasRenderingContext2D, note: TextElement, isSelected = false) {
  const box = measureNoteBox(note, ctx);
  ctx.save();
  if (note.backdrop !== 'none') {
    const darkInk = note.color === '#18181b';
    ctx.fillStyle = darkInk ? 'rgba(248, 250, 252, 0.92)' : 'rgba(15, 17, 23, 0.84)';
    ctx.strokeStyle = isSelected ? '#06b6d4' : darkInk ? 'rgba(24, 24, 27, 0.22)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(box.x, box.y, box.width, box.height, 10);
    } else {
      ctx.rect(box.x, box.y, box.width, box.height);
    }
    ctx.fill();
    ctx.stroke();
  } else if (isSelected) {
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4);
  }

  ctx.font = `${note.bold === false ? '500' : '600'} ${note.fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = note.color;
  ctx.textBaseline = 'top';
  if (note.backdrop === 'none') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 4;
  }
  box.lines.forEach((line, idx) => {
    ctx.fillText(line, box.x + box.padX, box.y + box.padY + idx * box.lineHeight);
  });
  ctx.restore();
}

export type CanvasHitTarget =
  | { kind: 'text'; id: string; index: number }
  | { kind: 'shape'; id: string; index: number }
  | { kind: 'stroke'; id: string; index: number };

export function hitTestCanvasItem(
  point: Point,
  strokes: DrawingStroke[],
  shapes: ShapeElement[],
  texts: TextElement[],
  ctx?: CanvasRenderingContext2D | null,
): CanvasHitTarget | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const box = measureNoteBox(texts[i], ctx);
    if (
      point.x >= box.x - 6 &&
      point.x <= box.x + box.width + 6 &&
      point.y >= box.y - 6 &&
      point.y <= box.y + box.height + 6
    ) {
      return { kind: 'text', id: texts[i].id, index: i };
    }
  }
  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    const outline = shapeOutline(sh);
    if (pathHits(point, outline, Math.max(8, sh.size + 4))) {
      return { kind: 'shape', id: sh.id, index: i };
    }
    const minX = Math.min(sh.startPoint.x, sh.endPoint.x);
    const maxX = Math.max(sh.startPoint.x, sh.endPoint.x);
    const minY = Math.min(sh.startPoint.y, sh.endPoint.y);
    const maxY = Math.max(sh.startPoint.y, sh.endPoint.y);
    if (sh.fill && point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY) {
      return { kind: 'shape', id: sh.id, index: i };
    }
  }
  for (let i = strokes.length - 1; i >= 0; i--) {
    const st = strokes[i];
    if (pathHits(point, st.points, Math.max(8, inkHalf(st) + 5))) {
      return { kind: 'stroke', id: st.id, index: i };
    }
  }
  return null;
}

export function computeDrawingBounds(
  strokes: DrawingStroke[],
  shapes: ShapeElement[],
  texts: TextElement[],
  ctx?: CanvasRenderingContext2D | null,
): RectBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  const expand = (x: number, y: number, pad = 0) => {
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad);
    maxX = Math.max(maxX, x + pad);
    maxY = Math.max(maxY, y + pad);
    count += 1;
  };

  for (const s of strokes) {
    const pad = Math.max(6, inkHalf(s) + 4);
    for (const pt of s.points) expand(pt.x, pt.y, pad);
  }
  for (const sh of shapes) {
    const pad = Math.max(8, sh.size + 4);
    expand(sh.startPoint.x, sh.startPoint.y, pad);
    expand(sh.endPoint.x, sh.endPoint.y, pad);
  }
  for (const t of texts) {
    const box = measureNoteBox(t, ctx);
    expand(box.x, box.y, 4);
    expand(box.x + box.width, box.y + box.height, 4);
  }

  if (count === 0) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(12, maxX - minX),
    height: Math.max(12, maxY - minY),
  };
}
