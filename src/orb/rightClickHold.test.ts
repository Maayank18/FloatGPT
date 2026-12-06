import assert from 'node:assert/strict';
import { createRightClickController, RIGHT_HOLD_HINT_MS, RIGHT_HOLD_TALK_MS } from './rightClickHold';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  assert.ok(RIGHT_HOLD_HINT_MS < RIGHT_HOLD_TALK_MS && RIGHT_HOLD_TALK_MS <= 1000, 'hold threshold triggers cleanly around ~1s');
  let hints: boolean[] = [];
  let shortClicks = 0;
  let longStarts = 0;
  let longReleases = 0;

  const ctrl = createRightClickController({
    hintMs: 30,
    holdMs: 90,
    onHintChange: (v) => hints.push(v),
    onShortClick: () => { shortClicks += 1; },
    onLongHoldStart: () => { longStarts += 1; },
    onLongHoldRelease: () => { longReleases += 1; },
  });

  // 1. Immediate short right-click toggles menu without starting voice
  ctrl.press();
  assert.equal(ctrl.isActive(), true);
  ctrl.release();
  assert.equal(ctrl.isActive(), false);
  assert.equal(shortClicks, 1);
  assert.equal(longStarts, 0);
  assert.equal(longReleases, 0);

  // 2. Holding past hint threshold then cancelling on blur neither opens menu nor starts voice
  hints = [];
  ctrl.press();
  await sleep(45);
  assert.ok(hints.includes(true), 'arming hint triggers after brief hold');
  ctrl.cancel();
  await sleep(70);
  assert.equal(shortClicks, 1);
  assert.equal(longStarts, 0);
  assert.equal(hints[hints.length - 1], false);

  // 3. Holding past full hold threshold starts voice immediately, and release finishes voice (no menu toggle)
  ctrl.press();
  await sleep(110);
  assert.equal(longStarts, 1, 'long hold starts voice automatically');
  assert.equal(shortClicks, 1, 'short click did not fire during long hold');
  ctrl.release();
  assert.equal(longReleases, 1, 'releasing after long hold ends voice');
  assert.equal(shortClicks, 1, 'releasing after long hold does not toggle menu');
  assert.equal(ctrl.isActive(), false);

  console.log('right-click hold controller checks passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
