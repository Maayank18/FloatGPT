import { DrawingStroke, Point, ShapeElement, TextElement } from './drawingTypes';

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
  if (shape.shapeType === 'line' || shape.shapeType === 'arrow' || shape.shapeType === 'double_arrow') {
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

export function eraseTexts(texts: TextElement[], path: Point[], radius: number, fill = false): TextElement[] {
  if (path.length === 0) return texts;
  return texts.filter((text) => {
    const width = Math.max(12, text.text.length * text.fontSize * 0.55);
    const height = Math.max(12, text.fontSize);
    const box = [
      { x: text.x, y: text.y },
      { x: text.x + width, y: text.y },
      { x: text.x + width, y: text.y - height },
      { x: text.x, y: text.y - height },
    ];
    return !box.some((point) => covered(point, path, radius, fill));
  });
}

export function paintInk(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
  size: number,
  tool: string,
) {
  if (points.length === 0) return;
  const highlighter = tool === 'highlighter';
  const width = Math.max(1, highlighter ? size * 2.6 : size);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.globalAlpha = highlighter ? 0.35 : 1;
  ctx.lineWidth = width;
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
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
