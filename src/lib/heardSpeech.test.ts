import assert from 'node:assert/strict';
import { chooseHeardSpeech, isUnwantedWhisperLanguage, isUrduOrArabicScript } from './heardSpeech';

const question = 'who is the president of India currently';
assert.equal(chooseHeardSpeech(question, 'Float'), question);
assert.equal(chooseHeardSpeech(question, 'Hey Float, Hey Flow, zoom in, scroll down'), question);
assert.equal(chooseHeardSpeech('', 'hey float'), '');
assert.equal(chooseHeardSpeech('hey float who is the president of India currently', ''), question);
assert.equal(chooseHeardSpeech('', 'who is the president of India currently'), question);
assert.equal(
  chooseHeardSpeech('open apps', 'open apps in settings'),
  'open apps in settings'
);
assert.equal(
  chooseHeardSpeech('open apps in settings please', 'open apps'),
  'open apps in settings please'
);
assert.equal(
  chooseHeardSpeech('', 'Open settings, apps, bluetooth, wifi. Pause the video.'),
  '',
  'Whisper echoing current command prompt is rejected'
);
assert.equal(
  chooseHeardSpeech('', 'Pause the video.'),
  '',
  'Whisper echoing prompt suffix on silence is rejected'
);
assert.equal(
  chooseHeardSpeech('', 'Thank you.'),
  '',
  'Whisper silence hallucination is rejected when no browser speech exists'
);
assert.equal(
  chooseHeardSpeech('how many folders on desktop', 'Pause the video.'),
  'how many folders on desktop',
  'Real browser speech beats Whisper prompt echo'
);
assert.equal(
  chooseHeardSpeech('aaj delhi ka temperature kitna hai', 'دلی کا ٹمپریچر کتنا ہے؟'),
  'aaj delhi ka temperature kitna hai',
  'Valid Latin browser speech is never overwritten by Urdu-script Whisper output'
);
assert.equal(isUrduOrArabicScript('دلی کا ٹمپریچر کتنا ہے؟'), true);
assert.equal(isUrduOrArabicScript('आज दिल्ली का तापमान कितना है?'), false);
assert.equal(isUnwantedWhisperLanguage('urdu'), true);
assert.equal(isUnwantedWhisperLanguage('ur'), true);
assert.equal(isUnwantedWhisperLanguage('hindi'), false);
assert.equal(isUnwantedWhisperLanguage('english'), false);

console.log('heard speech tests passed');
