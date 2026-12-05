export type ReplyLanguage = 'english' | 'hindi' | 'hinglish';

const DEVANAGARI = /[\u0900-\u097F]/g;
const LATIN = /[A-Za-z]/g;

/** Hindi words written in Latin script. Short English words are left out on purpose. */
const HINGLISH = /\b(kya|kaise|kaisa|kaisi|kyun|kyu|kyon|kyunki|kahan|kaha|kaun|kaunsa|konsa|nahi|nahin|nhi|hai|hain|hoon|hun|mujhe|mujhko|tumhe|chahiye|chahie|batao|bata|btao|samjhao|samjha|accha|achha|theek|thik|hoga|hogi|honge|raha|rahi|rahe|karo|karna|karenge|krna|krdo|kro|abhi|lekin|yaar|bhai|bilkul|zaroor|matlab|wala|wali|wale|haan|han|kal|baje|rakho|dena|dedo|likho|kholo|suno|dekho|chalo|sahi|galat|isliye)\b/gi;

function count(text: string, pattern: RegExp): number {
  return (text.match(pattern) || []).length;
}

export function classifyLanguage(text: string): ReplyLanguage {
  const sample = String(text || '');
  const devanagari = count(sample, DEVANAGARI);
  const latin = count(sample, LATIN);
  if (devanagari > 0 && latin === 0) return 'hindi';
  if (devanagari > 0 && latin > 0) return devanagari >= latin ? 'hindi' : 'hinglish';
  if ((sample.match(HINGLISH) || []).length > 0) return 'hinglish';
  return 'english';
}

/** The user's own words. A drop brief's English lead is not the question. */
export function questionLanguage(text: string): ReplyLanguage {
  const body = String(text || '').replace('[FLOATGPT_DROP_BRIEF]', '').trim();
  const blocks = body.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  if (blocks.length >= 2) {
    const lead = classifyLanguage(blocks.slice(0, -1).join('\n'));
    const asked = classifyLanguage(blocks[blocks.length - 1]);
    if (lead === 'english' && asked !== 'english') return asked;
  }
  return classifyLanguage(body);
}

export function languageRule(text: string, json = false): string {
  const kind = questionLanguage(text);
  const jsonNote = json
    ? ' JSON keys stay in English. Write the message, titles, and descriptions in this language.'
    : '';
  if (kind === 'hindi') {
    return `The user wrote in Hindi. Reply entirely in Hindi, in Devanagari. Keep code, commands, and names unchanged. Do not answer in English.${jsonNote}`;
  }
  if (kind === 'hinglish') {
    return `The user wrote in Hinglish. Reply in Hinglish: the same mix of Hindi and English words, in Latin script. Do not switch to pure English or pure Hindi. Keep code and names unchanged.${jsonNote}`;
  }
  return `The user wrote in English. Reply entirely in English.${jsonNote}`;
}

export function inUserLanguage(
  source: string,
  lines: { english: string; hindi: string; hinglish: string }
): string {
  return lines[questionLanguage(source)];
}
