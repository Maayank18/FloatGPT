import assert from 'node:assert/strict';
import { languageRule, questionLanguage } from './language';

assert.equal(questionLanguage('What is speed?'), 'english');
assert.equal(questionLanguage('speed kya hota hai'), 'hinglish');
assert.equal(questionLanguage('गति क्या है'), 'hindi');
assert.equal(questionLanguage('FloatGPT क्या है'), 'hinglish');
assert.equal(questionLanguage('kal 5 baje meeting rakho'), 'hinglish');
assert.equal(
  questionLanguage('[FLOATGPT_DROP_BRIEF]\nExplain this in plain language.\n\nगति क्या है'),
  'hindi'
);
assert.ok(languageRule('speed kya hai').includes('Hinglish'));
assert.ok(languageRule('make a plan', true).includes('JSON keys stay in English'));

console.log('language match checks passed');
