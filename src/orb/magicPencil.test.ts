import assert from 'node:assert/strict';
import {
  hasMark,
  hasReadableText,
  hasUnderlineMark,
  isUnderlineStroke,
  kindLabel,
  lessonInstruction,
  lessonPrompt,
  focusBounds,
  inkFrame,
  markBounds,
  markKind,
  parseLesson,
  plainReading,
  readingSource,
  readsAsWriting,
  sheetSide,
  tidyOcr,
  underlineClipRect,
} from './magicPencil';

assert.equal(markKind(''), 'picture');
assert.equal(markKind('a neuron'), 'picture');
assert.equal(markKind('input hidden output weights'), 'diagram');
assert.equal(markKind('Solve 2x + 5 = 17. Find x.'), 'math');
assert.equal(markKind('8x = 2'), 'math');
assert.equal(markKind('8x=2'), 'math');
assert.equal(hasReadableText('8x = 2'), true);
assert.equal(hasReadableText('8x=2'), true);
assert.equal(plainReading('8x equals 2'), '8x = 2');
assert.equal(hasReadableText('8x equals 2'), true);
assert.equal(markKind('function add(a, b) { return a + b }'), 'code');
assert.equal(markKind('The cell membrane lets ions cross when the channel is open, which changes the voltage of the neuron.'), 'text');
assert.equal(markKind('App.tsx electron.d.ts index.css main.tsx types.ts'), 'files');
assert.equal(markKind('App . tsx\nelectron . d . ts'), 'files');
assert.equal(markKind('Prompt & Token Budget Upgrades: Updated lessonInstruction in magicExplain.ts to support graphs.'), 'text');
assert.equal(tidyOcr('App . tsx\nelectron . d . ts'), 'App.tsx\nelectron.d.ts');
assert.equal(hasReadableText('App.tsx electron.d.ts index.css'), true);
assert.equal(hasReadableText('neuron'), false);
assert.ok(lessonInstruction('files').includes('.tsx'));
assert.ok(lessonInstruction('files').includes('TypeScript'));
assert.ok(lessonPrompt('files', 'App.tsx\nindex.css').includes('file names'));

assert.equal(kindLabel('math'), 'Worked solution');
assert.ok(lessonInstruction('math').includes('What you marked'));
assert.ok(lessonInstruction('picture').includes('Do not invent'));
assert.ok(lessonPrompt('math', '2x + 5 = 17', 'A linear equation.').includes('2x + 5 = 17'));

const pen = [{ tool: 'pen' as const, points: [{ x: 0, y: 0 }, { x: 420, y: 180 }] }];
const box = [{ tool: 'box' as const, points: [{ x: 10, y: 20 }, { x: 80, y: 90 }] }];
assert.equal(readingSource(pen), 'ink');
assert.equal(readsAsWriting(pen), true);
assert.equal(readsAsWriting(box), false);
assert.equal(readsAsWriting([{ tool: 'lasso', points: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }] }]), false);
assert.equal(readsAsWriting([{ tool: 'lasso', points: [{ x: 0, y: 40 }, { x: 30, y: 0 }, { x: 70, y: 50 }, { x: 140, y: 10 }, { x: 180, y: 40 }] }]), true);
const frame = inkFrame({ x: 0, y: 0, width: 200, height: 80 });
assert.ok(frame.width <= 480);
assert.ok(frame.height <= 220);
assert.equal(readingSource(box), 'region');
assert.equal(readingSource([...pen, ...box]), 'region');
assert.deepEqual(focusBounds([...pen, ...box]), { x: 10, y: 20, width: 70, height: 70 });
assert.deepEqual(focusBounds(pen), { x: 0, y: 0, width: 420, height: 180 });
assert.deepEqual(markBounds(box), { x: 10, y: 20, width: 70, height: 70 });
assert.equal(hasMark(box), true);
assert.equal(hasMark([{ tool: 'pen', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }]), false);
assert.equal(sheetSide({ x: 900, y: 10, width: 40, height: 40 }, 1000), 'left');
assert.equal(sheetSide({ x: 20, y: 10, width: 40, height: 40 }, 1000), 'right');

const lesson = parseLesson(`What you marked
A linear equation

What it is
An equation in one unknown

Why
The variable is trapped by the added 5

How
Subtract 5 from both sides.
Divide by 2.

Answer
x = 6

Check
What is 2 times 6, plus 5?`);

assert.equal(lesson.answer, 'x = 6');
assert.ok(lesson.how.includes('Subtract 5'));
assert.equal(lesson.check, 'What is 2 times 6, plus 5?');

const loose = parseLesson('The circled photo is a single neuron with an input arrow.');
assert.ok(loose.answer.includes('neuron'));
assert.ok(loose.how.includes('neuron'));

const shown = parseLesson(String.raw`How
1. **Identify the coefficient of x.**
- \(\displaystyle \frac{8x}{8} = \frac{2}{8}\)

Answer
\(x = \frac{1}{4}\)`);
assert.equal(shown.answer, 'x = 1/4');
assert.ok(shown.how.includes('Identify the coefficient of x.'));
assert.ok(shown.how.includes('8x/8 = 2/8'));
assert.equal(shown.how.includes('**'), false);
assert.equal(shown.how.includes('\\frac'), false);
assert.ok(lessonInstruction('math').includes('1/4'));

// Underline intelligence (both explicit underline tool and flat horizontal lasso)
const flatLasso = [{ tool: 'lasso' as const, points: [{ x: 100, y: 200 }, { x: 260, y: 203 }, { x: 420, y: 201 }] }];
const explicitUnderline = [{ tool: 'underline' as const, points: [{ x: 120, y: 300 }, { x: 380, y: 302 }] }];
assert.equal(isUnderlineStroke(flatLasso[0]), true);
assert.equal(hasUnderlineMark(flatLasso), true);
assert.equal(readsAsWriting(flatLasso), false);
assert.equal(readingSource(flatLasso), 'region');
assert.equal(readsAsWriting(explicitUnderline), false);
assert.equal(readingSource(explicitUnderline), 'region');

const underlineFocus = focusBounds(explicitUnderline);
assert.ok(underlineFocus !== null);
assert.ok(underlineFocus.y < 280, 'Underline focus bounds should expand upward to capture the sentence above the line');
assert.ok(underlineFocus.height >= 24 && underlineFocus.height <= 45, 'Underline focus bounds should tightly capture the underlined line without grabbing unrelated lines far above');

const tightClip = underlineClipRect(explicitUnderline);
assert.ok(tightClip !== null);
assert.equal(tightClip.x, 116);
assert.equal(tightClip.width, 268);
assert.ok(tightClip.y + tightClip.height <= 303, 'Underline clip rect must stop right at the underline without bleeding into the next line below');
assert.ok(lessonPrompt('text', 'React batches state updates.', '', true).includes('underlined'));

// Visual [GRAPH], [ARCH], and Code preservation in parseLesson
const richLesson = parseLesson(`What you marked
y = 2*x + 1

Visual
[GRAPH]
x: -5..5, y: -5..10
fn: 2*x + 1 | y = 2x + 1
point: (0, 1) | y-intercept

Code
const y = 2 * x + 1;

Answer
Slope is 2, intercept is 1`);
assert.ok(richLesson.visual?.includes('[GRAPH]'));
assert.ok(richLesson.visual?.includes('2*x + 1'));
assert.ok(richLesson.code?.includes('2 * x + 1'));
assert.equal(richLesson.answer, 'Slope is 2, intercept is 1');

console.log('magic pencil checks passed');
