/**
 * Pick the sentence the user actually said.
 * Whisper is preferred when it heard a real sentence.
 * A short "Float" hallucination must not replace a full question.
 */

const WAKE = /^(?:hey\s+|hi\s+|ok\s+)?(?:floatgpt|float|flow)\b[,:\s]*/i;

const PROMPT_ECHOES = [
  'hey float',
  'hey flow',
  'zoom in',
  'scroll down',
  'switch tab',
  'pause video',
  'pause the video',
  'open settings',
  'bluetooth',
  'wifi',
  'take screenshot',
  'open vs code'
];

const WHISPER_NOISE = new Set([
  'thank you',
  'thank you.',
  'thanks for watching',
  'thanks for watching.',
  'thank you for watching',
  'thank you for watching.',
  'bye',
  'bye.',
  'you',
  'you.',
  'okay',
  'okay.',
  'ok',
  'ok.',
  'amara.org',
  'subtitles by the amara.org community',
]);

const URDU_ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const UNWANTED_WHISPER_LANGS = new Set([
  'ur', 'urdu', 'ar', 'arabic', 'fa', 'persian', 'sd', 'sindhi', 'ps', 'pashto', 'ug', 'uyghur'
]);

/** Returns true if Whisper output uses Perso-Arabic/Urdu script. */
export function isUrduOrArabicScript(text: string): boolean {
  return URDU_ARABIC_SCRIPT.test(String(text || ''));
}

/** Returns true when Whisper misclassifies spoken Hindi/Hinglish as Urdu/Arabic-script languages. */
export function isUnwantedWhisperLanguage(lang?: string): boolean {
  const normalized = String(lang || '').trim().toLowerCase();
  return Boolean(normalized && UNWANTED_WHISPER_LANGS.has(normalized));
}

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

export function stripWake(text: string): string {
  return String(text || '').replace(WAKE, '').trim();
}

function isPromptEcho(text: string): boolean {
  const lower = text.toLowerCase().trim();
  if (/^open settings,?\s*apps,?\s*bluetooth,?\s*wifi\.?$/i.test(lower)) return true;
  if (/^(?:floatgpt\.?\s*)?(?:open settings,?\s*apps,?\s*bluetooth,?\s*wifi\.?\s*)?pause the video\.?$/i.test(lower)) return true;
  const hits = PROMPT_ECHOES.filter((phrase) => lower.includes(phrase)).length;
  return hits >= 2;
}

function isWhisperNoise(text: string): boolean {
  const cleaned = String(text || '').trim().toLowerCase().replace(/^[\s.,!?…-]+|[\s.,!?…-]+$/g, '');
  if (!cleaned) return true;
  return WHISPER_NOISE.has(cleaned) || /^(?:thank you|thanks)(?: for watching)?$/i.test(cleaned);
}

function isWakeOnly(text: string): boolean {
  const bare = String(text || '').trim().toLowerCase().replace(/[?.!,]+$/g, '');
  return /^(?:hey\s+|hi\s+|ok\s+)?(?:floatgpt|float|flow)$/.test(bare);
}

/** Empty string means nothing usable was heard. */
export function chooseHeardSpeech(browserText: string, whisperText: string): string {
  const browser = stripWake(browserText);
  const rawWhisper = stripWake(whisperText);
  const wrongScriptWhisper = isUrduOrArabicScript(rawWhisper) && Boolean(browser);
  const whisper = (wrongScriptWhisper || isPromptEcho(whisperText) || isPromptEcho(rawWhisper) || (!browser && isWhisperNoise(rawWhisper)))
    ? ''
    : rawWhisper;

  if (isWakeOnly(browserText) && !whisper) return '';
  if (isWakeOnly(whisperText) && !browser) return '';
  if (!whisper) return isWakeOnly(browserText) ? '' : browser;
  if (!browser) return isWakeOnly(whisperText) ? '' : whisper;
  // The shorter line is the same sentence with the end cut off. Keep the full one.
  if (sharesStart(browser, whisper)) return browser;
  if (sharesStart(whisper, browser)) return whisper;
  if (words(whisper).length <= 3 && words(browser).length >= 5) return browser;
  if (words(browser).length >= words(whisper).length + 4) return browser;
  return whisper;
}

function sharesStart(longer: string, shorter: string): boolean {
  const full = words(longer).map((word) => word.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const part = words(shorter).map((word) => word.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (part.length < 2 || full.length <= part.length) return false;
  return part.every((word, index) => full[index] === word);
}
