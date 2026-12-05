import assert from 'node:assert/strict';
import { actionsFor, briefCloudModel, classifyDrop, dropBriefPrompt, dropCardSide, isShortDrop, planFromDrop, presentBrief } from './floatDrop';

assert.equal(classifyDrop('notes.pdf', 'application/pdf', ''), 'pdf');
assert.equal(classifyDrop('error.png', 'image/png', ''), 'image');
assert.equal(classifyDrop('app.tsx', 'text/plain', 'export const x = 1;'), 'code');
assert.equal(classifyDrop('rows.csv', 'text/csv', 'a,b,c\n1,2,3'), 'table');
assert.equal(classifyDrop('', 'text/plain', 'A short paragraph about the launch.'), 'text');

assert.deepEqual(actionsFor('image'), ['summarize', 'flowtion', 'bug']);
assert.deepEqual(actionsFor('pdf'), ['summarize', 'flowtion', 'plan']);
assert.ok(actionsFor('code').includes('bug'));

const plan = planFromDrop('launch.txt', 'Ship the Windows build\n- Check the installer\n- Write the note');
assert.equal(plan.title, 'Ship the Windows build');
assert.deepEqual(plan.steps, ['Check the installer', 'Write the note']);

assert.equal(dropCardSide(400, 80), 'left');
assert.equal(dropCardSide(40, 500), 'right');
assert.equal(dropCardSide(900, 1200), 'right');
assert.equal(presentBrief('- One\n- Two\n- Three\n- Four\n- Five\n- Six'), 'One\nTwo\nThree\nFour\nFive\nSix');
assert.equal(briefCloudModel('groq', 'openai/gpt-oss-120b'), 'llama-3.3-70b-versatile');
assert.equal(briefCloudModel('groq', 'llama-3.3-70b-versatile'), 'llama-3.3-70b-versatile');
assert.equal(briefCloudModel('groq', 'openai/gpt-oss-20b', true), 'openai/gpt-oss-20b');

assert.equal(isShortDrop('speed'), true);
const word = dropBriefPrompt('summarize', 'Selection', 'speed');
assert.ok(word.includes('Explain this in plain language'));
assert.ok(word.includes('speed'));
assert.equal(word.includes('on Selection'), false);
assert.equal(word.includes('Use only'), false);
const passage = dropBriefPrompt('summarize', 'notes.pdf', 'A'.repeat(900));
assert.ok(passage.includes('short brief of notes.pdf'));
assert.ok(passage.includes('Stay with what the passage says'));

console.log('float drop checks passed');
