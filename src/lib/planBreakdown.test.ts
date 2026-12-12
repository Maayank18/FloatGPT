import assert from 'node:assert/strict';
import { breakDown } from './planBreakdown';
import { mergePlanDraft, planFromRequest } from './planFromRequest';
import { getSeverityAndText } from './time';
import { autoPlanIntent } from '../ai/router';
import { normalizeAddedTasks } from './relativeTime';
import { SyncMerger } from '../sync/merger';
import { INITIAL_STATE } from '../types';
import { emergencyStageForRemaining } from './guardian';

const now = new Date(2026, 10, 1, 12, 0, 0);
const hack = breakDown('if got selected i have a hackathon on the 3rd november so gotch prepare adn rehearse for it', now);

assert.equal(hack.title, 'Hackathon');
assert.equal(hack.steps[0].title, 'Confirm you are selected');
assert.ok(hack.steps.some((step) => step.title === 'Rehearse it once out loud'));
const event = hack.steps[hack.steps.length - 1];
assert.equal(event.title, 'Present at the hackathon');
assert.ok(event.deadlineAt);
const when = new Date(event.deadlineAt as number);
assert.equal(when.getFullYear(), 2026);
assert.equal(when.getMonth(), 10);
assert.equal(when.getDate(), 3);

const interview = breakDown('interview with Priya tomorrow', now);
assert.equal(interview.steps[0].title, 'Read what the interview is for');
assert.ok(interview.steps.length >= 3);

const plain = breakDown('clean the desk', now);
assert.ok(plain.steps.length >= 2);
assert.equal(plain.steps[0].title.includes('clean the desk') || plain.title.toLowerCase().includes('clean'), true);

const friday = breakDown('Launch product sprint by Friday at 5pm', now);
assert.ok(friday.deadlineAt, 'detects Friday weekday and clock deadline');
const fridayDate = new Date(friday.deadlineAt as number);
assert.equal(fridayDate.getDay(), 5);
assert.equal(fridayDate.getHours(), 17);

const tomorrow = breakDown('Submit pitch deck tomorrow at 10:30 am', now);
assert.ok(tomorrow.deadlineAt);
assert.equal(new Date(tomorrow.deadlineAt as number).getDate(), 2);
assert.equal(new Date(tomorrow.deadlineAt as number).getHours(), 10);
assert.equal(new Date(tomorrow.deadlineAt as number).getMinutes(), 30);

const relDeck = breakDown('Submit pitch deck 12 minutes from now', now);
assert.equal(relDeck.deadlineAt, now.getTime() + 12 * 60_000);
assert.equal(relDeck.title.toLowerCase().includes('minutes'), false);

const meetingDraft = planFromRequest(
  ['Schedule meeting with Elon Musk for the acquisition of FloatGPT 12 minutes from now'],
  now,
);
assert.ok(meetingDraft, 'meeting request with relative deadline generates a plan draft');
assert.equal(meetingDraft!.deadlineAt, now.getTime() + 12 * 60_000);
assert.equal(meetingDraft!.title.toLowerCase().includes('12 minutes'), false);
assert.equal(meetingDraft!.steps.length, 4);
const meetingStep = meetingDraft!.steps[meetingDraft!.steps.length - 1];
assert.equal(meetingStep.deadlineAt, now.getTime() + 12 * 60_000);

const placed = mergePlanDraft(
  { goals: [], projects: [], tasks: [] },
  meetingDraft!,
  { goalId: 'g1', projectId: 'p1', taskIds: ['t1', 't2', 't3', 't4'] },
);
assert.equal(placed.tasks.length, 4);
const scheduledTask = placed.tasks[placed.tasks.length - 1];
assert.equal(getSeverityAndText(scheduledTask, now.getTime()).state, 'CRITICAL');
assert.equal(getSeverityAndText(scheduledTask, now.getTime() + 2 * 60_000).state, 'EMERGENCY');
assert.equal(getSeverityAndText(scheduledTask, now.getTime() + 2 * 60_000).isEmergency, true);

const repairedTasks = normalizeAddedTasks(
  [
    { id: 't-prep', title: 'Check the time is free' },
    { id: 't-main', title: 'Meeting with Elon Musk', deadlineAt: 'not-a-valid-date' },
  ],
  new Set(),
  'Schedule meeting with Elon Musk 12 minutes from now',
  now,
);
assert.equal(repairedTasks[1].deadlineAt, now.getTime() + 12 * 60_000);

const followUp = planFromRequest(['Finish demo', 'in 15 mins'], now);
assert.ok(followUp?.deadlineAt);
assert.equal(followUp!.deadlineAt, now.getTime() + 15 * 60_000);

assert.equal(
  autoPlanIntent('Schedule meeting with Elon Musk for the acquisition of FloatGPT 12 minutes from now'),
  'plan_create',
);
assert.equal(autoPlanIntent('remind me in 12 minutes to join the call'), 'plan_create');

const localPlanActive = {
  ...INITIAL_STATE,
  settings: {
    ...INITIAL_STATE.settings,
    aiConfig: {
      ...INITIAL_STATE.settings.aiConfig,
      isPlanMode: true,
      planModeDefaultMigrated: true,
    },
  },
};
const mergedFromStaleSnapshot = SyncMerger.merge(localPlanActive, {
  messages: [],
  settings: { aiConfig: { isPlanMode: false } },
});
assert.equal(mergedFromStaleSnapshot.settings.aiConfig.isPlanMode, true);

const mergedFromMessagesOnly = SyncMerger.merge(localPlanActive, {
  messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1000 }],
});
assert.equal(mergedFromMessagesOnly.settings.aiConfig.isPlanMode, true);

assert.equal(emergencyStageForRemaining(12 * 60_000), undefined);
assert.equal(emergencyStageForRemaining(10 * 60_000), '10m');
assert.equal(emergencyStageForRemaining(5 * 60_000), '5m');
assert.equal(emergencyStageForRemaining(60_000), '1m');
assert.equal(emergencyStageForRemaining(-60_000), '1m');
assert.equal(emergencyStageForRemaining(-6 * 60_000), undefined);

console.log('plan breakdown tests passed');
