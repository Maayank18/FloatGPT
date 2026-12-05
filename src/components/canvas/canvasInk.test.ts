import assert from 'node:assert/strict';
import { eraseShapes, eraseStrokes, eraserFills, simplifyPoints } from './canvasInk';
import { DrawingStroke, ShapeElement } from './drawingTypes';

const stroke: DrawingStroke = {
  id: 's1',
  tool: 'pen',
  color: '#000',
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
  color: '#000',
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
  color: '#000',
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
  color: '#000',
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
  color: '#000',
  size: 2,
  startPoint: { x: 30, y: 30 },
  endPoint: { x: 50, y: 50 },
};
const wideShape: ShapeElement = {
  id: 'wide',
  shapeType: 'rectangle',
  color: '#000',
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
  color: '#000',
  size: 4,
  points: Array.from({ length: 400 }, (_, index) => ({ x: index, y: 0 })),
};
const opened = eraseStrokes([dense], [{ x: 200, y: 0 }], 6);
const keptPoints = opened.reduce((count, piece) => count + piece.points.length, 0);
assert.ok(keptPoints <= dense.points.length + 4, 'erasing does not add a point for every pixel');

console.log('canvas ink checks passed');
