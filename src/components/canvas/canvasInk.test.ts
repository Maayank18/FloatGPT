import assert from 'node:assert/strict';
import {
  computeDrawingBounds,
  constrainShapePoint,
  eraseShapes,
  eraseStrokes,
  eraseTexts,
  eraserFills,
  hitTestCanvasItem,
  measureNoteBox,
  simplifyPoints,
} from './canvasInk';
import {
  isSensitiveWindowInfo,
  sanitizeBackdrop,
  sanitizeCanvasDocument,
  sanitizeColor,
  sanitizeNoteText,
  sanitizeShape,
  sanitizeSvgPath,
} from './canvasSecurity';
import { findInstantTypedVector, searchShapePresets } from './shapeLibrary';
import { DrawingStroke, ShapeElement, TextElement } from './drawingTypes';

const stroke: DrawingStroke = {
  id: 's1',
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 80, y: 0 },
    { x: 120, y: 0 },
  ],
};

const left = eraseStrokes([stroke], [{ x: 40, y: 0 }], 8);
assert.equal(left.length, 2, 'the eraser splits a stroke instead of deleting it');
assert.ok(left[0].points.every((point) => point.x < 40));
assert.ok(left[1].points.every((point) => point.x > 40));
assert.equal(left[0].points[0].x, 0);
assert.equal(left[1].points[left[1].points.length - 1].x, 120);

const kept = eraseStrokes([stroke], [{ x: 400, y: 400 }], 8);
assert.equal(kept.length, 1, 'a miss leaves the stroke');
assert.equal(kept[0].id, 's1');
assert.equal(kept[0].points.length, stroke.points.length);

const sparse: DrawingStroke = {
  id: 'line',
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: [
    { x: 0, y: 50 },
    { x: 200, y: 50 },
  ],
};
const cut = eraseStrokes([sparse], [{ x: 100, y: 0 }, { x: 100, y: 100 }], 6);
assert.equal(cut.length, 2, 'a line is cut where the eraser crosses it');
assert.ok(cut[0].points.every((point) => point.x < 100));
assert.ok(cut[1].points.every((point) => point.x > 100));

const loop = [
  { x: 10, y: 10 },
  { x: 100, y: 10 },
  { x: 100, y: 100 },
  { x: 10, y: 100 },
];
assert.equal(eraserFills(loop), true);
assert.equal(eraserFills([{ x: 0, y: 0 }, { x: 80, y: 1 }]), false);

const boxed: DrawingStroke = {
  id: 'box',
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: [
    { x: 40, y: 40 },
    { x: 60, y: 40 },
    { x: 60, y: 60 },
    { x: 40, y: 60 },
    { x: 40, y: 40 },
  ],
};
assert.equal(eraseStrokes([boxed], loop, 2, true).length, 0, 'ink inside the freehand boundary is erased');

const outside: DrawingStroke = {
  id: 'out',
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: [
    { x: 300, y: 300 },
    { x: 340, y: 300 },
  ],
};
const still = eraseStrokes([outside], loop, 2, true);
assert.equal(still.length, 1);
assert.equal(still[0].id, 'out');

const insideShape: ShapeElement = {
  id: 'in',
  shapeType: 'rectangle',
  color: '#000000',
  size: 2,
  startPoint: { x: 30, y: 30 },
  endPoint: { x: 50, y: 50 },
};
const wideShape: ShapeElement = {
  id: 'wide',
  shapeType: 'rectangle',
  color: '#000000',
  size: 2,
  startPoint: { x: 0, y: 0 },
  endPoint: { x: 400, y: 400 },
};
const shapes = eraseShapes([insideShape, wideShape], loop, 2, true);
assert.deepEqual(shapes.map((shape) => shape.id), ['wide']);

const straight = Array.from({ length: 300 }, (_, index) => ({ x: index * 0.5, y: 0 }));
assert.ok(simplifyPoints(straight, 1.2).length <= 3, 'a straight stroke collapses');

const dense: DrawingStroke = {
  id: 'dense',
  tool: 'pen',
  color: '#000000',
  size: 4,
  points: Array.from({ length: 400 }, (_, index) => ({ x: index, y: 0 })),
};
const opened = eraseStrokes([dense], [{ x: 200, y: 0 }], 6);
const keptPoints = opened.reduce((count, piece) => count + piece.points.length, 0);
assert.ok(keptPoints <= dense.points.length + 4, 'erasing does not add a point for every pixel');

// ─── Upgraded Studio Geometry & Notes Checks ───────────────────
const squareSnap = constrainShapePoint('rectangle', { x: 100, y: 100 }, { x: 190, y: 130 });
assert.equal(squareSnap.x, 190);
assert.equal(squareSnap.y, 190, 'Shift snap locks rectangle to square');

const lineSnap = constrainShapePoint('line', { x: 0, y: 0 }, { x: 100, y: 12 });
assert.ok(Math.abs(lineSnap.y) < 1e-6, 'Shift snap flattens near-horizontal line');

const note: TextElement = {
  id: 'note_1',
  x: 100,
  y: 120,
  text: 'Line one\nLine two',
  color: '#ffffff',
  fontSize: 18,
  backdrop: 'pill',
};
const noteBox = measureNoteBox(note);
assert.ok(noteBox.lines.length === 2 && noteBox.height > 50, 'multi-line note box scales vertically');
assert.equal(eraseTexts([note], [{ x: 115, y: 135 }], 8).length, 0, 'eraser removes hit multi-line note');

const hitNote = hitTestCanvasItem({ x: 115, y: 135 }, [], [wideShape], [note]);
assert.equal(hitNote?.kind, 'text', 'topmost note wins hit-test over background shape');

const bounds = computeDrawingBounds([], [insideShape], [note]);
assert.ok(bounds && bounds.x <= 30 && bounds.y <= 30 && bounds.width > 80);

// ─── Security & Sanitization Checks ───────────────────────────
assert.equal(sanitizeColor('url(javascript:alert(1))', '#06b6d4'), '#06b6d4', 'malicious CSS color rejected');
assert.equal(sanitizeColor('#FF5A1F'), '#ff5a1f', 'valid hex normalized cleanly');
assert.equal(sanitizeBackdrop('evil-mode', 'transparent'), 'transparent');
assert.equal(sanitizeNoteText('hi\u0000\u0007\nworld'), 'hi\nworld', 'control bytes stripped while preserving newlines');

const sanitized = sanitizeCanvasDocument({
  strokes: [
    { id: 'ok$1', tool: 'pen', color: 'bad', size: 999, points: [{ x: NaN, y: 5 }, { x: 10, y: 20, p: 2 }] },
  ],
  shapes: [{ id: 'sh1', shapeType: 'unknown', color: '#10b981', size: -3, startPoint: { x: 0, y: 0 }, endPoint: { x: 50, y: 50 } }],
  texts: [{ id: 't1', x: 10, y: 10, text: '   ', fontSize: 16 }],
});
assert.equal(sanitized.strokes.length, 1);
assert.equal(sanitized.strokes[0].color, '#06b6d4');
assert.equal(sanitized.strokes[0].size, 64);
assert.equal(sanitized.strokes[0].points.length, 1, 'NaN point dropped cleanly');
assert.equal(sanitized.strokes[0].points[0].p, 1, 'pressure clamped cleanly');
assert.equal(sanitized.shapes[0].shapeType, 'rectangle');
assert.equal(sanitized.shapes[0].size, 1);
assert.equal(sanitized.texts.length, 0, 'blank note dropped during sanitization');

assert.equal(isSensitiveWindowInfo('HDFC NetBanking - Bank Login', 'msedge'), true);
assert.equal(isSensitiveWindowInfo('1Password Vault', '1password.exe'), true);
assert.equal(isSensitiveWindowInfo('ScreenCanvas.tsx - Visual Studio Code', 'Code'), false);

// ─── Typed & Custom Vector Shape Checks ───────────────────────
assert.ok(searchShapePresets('cylinder').some((s) => s.type === 'database'), 'searching cylinder finds Database');
assert.ok(searchShapePresets('api').some((s) => s.type === 'hexagon'), 'searching api finds Hexagon');
assert.ok(findInstantTypedVector('rocket')?.path.startsWith('M'), 'instant typed rocket yields valid vector path');
assert.equal(sanitizeSvgPath('<script>alert(1)</script>'), '', 'unsafe SVG script payload rejected');
assert.equal(sanitizeSvgPath('L 10 20 Z'), '', 'path not starting with Move command rejected');
assert.equal(sanitizeSvgPath('M 10 10 L 90 90 Z'), 'M 10 10 L 90 90 Z', 'valid SVG path accepted');
const customBad = sanitizeShape(
  { id: 'c1', shapeType: 'custom', customPath: 'javascript:alert(1)', color: '#06b6d4', size: 4, startPoint: { x: 0, y: 0 }, endPoint: { x: 40, y: 40 } },
  0,
);
assert.equal(customBad?.shapeType, 'rectangle', 'invalid custom shape path falls back safely to rectangle');

console.log('canvas ink & security checks passed');
