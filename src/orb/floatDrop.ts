export type DropKind = 'pdf' | 'image' | 'code' | 'table' | 'text' | 'file';
export type DropAction = 'summarize' | 'flowtion' | 'bug' | 'plan';

export type DropItem = {
  name: string;
  kind: DropKind;
  file?: File;
  files?: File[];
  text?: string;
};

const CODE_EXT = /\.(tsx?|jsx?|py|go|rs|java|cs|cpp|c|h|json|css|scss|sql|sh|ps1|rb|php|swift|kt)$/i;

export function classifyDrop(name: string, mime: string, text: string): DropKind {
  const file = name.toLowerCase();
  const type = mime.toLowerCase();
  if (type === 'application/pdf' || file.endsWith('.pdf')) return 'pdf';
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file)) return 'image';
  if (file.endsWith('.csv') || file.endsWith('.tsv') || looksLikeTable(text)) return 'table';
  if (CODE_EXT.test(file) || looksLikeCode(text)) return 'code';
  if (text.trim()) return 'text';
  return 'file';
}

export function looksLikeCode(text: string): boolean {
  return /[{};]|^\s*(function|const|let|import|class|def |public |#include)\b/m.test(text);
}

export function looksLikeTable(text: string): boolean {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  const marked = lines.filter((line) => (line.match(/,/g) || []).length >= 2 || line.includes('\t')).length;
  return marked >= 2;
}

export function actionsFor(kind: DropKind): DropAction[] {
  if (kind === 'image') return ['summarize', 'flowtion', 'bug'];
  if (kind === 'code') return ['summarize', 'flowtion', 'bug', 'plan'];
  if (kind === 'file') return ['flowtion'];
  return ['summarize', 'flowtion', 'plan'];
}

export function actionLabel(action: DropAction): string {
  if (action === 'summarize') return 'Summarize';
  if (action === 'flowtion') return 'Extract to Flowtion';
  if (action === 'bug') return 'Explain Bug';
  return 'Convert to Plan';
}

export function planFromDrop(name: string, text: string): { title: string; steps: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s>*\-•\d.)]+/, '').trim())
    .filter((line) => line.length > 2 && line.length < 160);
  const title = (lines[0] || name || 'Dropped work').replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 80);
  const steps = [...new Set((lines.length > 1 ? lines.slice(1) : [`Review ${title}`]) )].slice(0, 6);
  return { title: title || 'Dropped work', steps };
}

export const DROP_CARD_W = 210;
export const DROP_CARD_H = 188;
export const DROP_CARD_GAP = 10;
export const DROP_BRIEF_MARK = '[FLOATGPT_DROP_BRIEF]';

/** The card sits on the side of the orb that still has room. */
export function dropCardSide(spaceLeft: number, spaceRight: number, cardWidth = DROP_CARD_W): 'left' | 'right' {
  const need = cardWidth + DROP_CARD_GAP;
  if (spaceRight >= need && spaceLeft < need) return 'right';
  if (spaceLeft >= need && spaceRight < need) return 'left';
  return spaceRight >= spaceLeft ? 'right' : 'left';
}

/** A reasoning model spends the wait on hidden thought. A brief only needs the lines. */
export function briefCloudModel(providerId: string, model: string, local = false): string {
  if (local || providerId !== 'groq') return model;
  if (/gpt-oss|deepseek-r1|qwen3|muse-spark/i.test(model)) return 'llama-3.3-70b-versatile';
  return model;
}

/** A word, a phrase, or a short statement. It needs an explanation, not a document brief. */
export function isShortDrop(body: string): boolean {
  const text = body.trim();
  if (!text) return true;
  const words = text.split(/\s+/).filter(Boolean);
  return text.length <= 500 && words.length <= 80;
}

export function dropBriefPrompt(action: 'summarize' | 'bug', name: string, body: string): string {
  const text = body.trim();
  const subject = name && name !== 'Selection' ? name : '';
  if (action === 'bug') {
    const lead = subject
      ? `Explain the fault in ${subject} in a few clear lines. Name the fault, then the smallest change that repairs it.`
      : 'Explain the fault in this in a few clear lines. Name the fault, then the smallest change that repairs it.';
    return `${DROP_BRIEF_MARK}\n${lead}${text ? `\n\n${excerpt(text, 2000)}` : ''}`;
  }
  if (isShortDrop(text)) {
    return `${DROP_BRIEF_MARK}\nExplain this in plain language, the way you would answer anyone who asked. The first line says what it means. The next lines add the useful detail.\n\n${text || subject || 'this'}`;
  }
  const lead = subject
    ? `A short brief of ${subject}. The first line says what it is. The other lines are the points worth keeping. Stay with what the passage says.`
    : 'A short brief of this passage. The first line says what it is. The other lines are the points worth keeping. Stay with what the passage says.';
  return `${DROP_BRIEF_MARK}\n${lead}\n\n${excerpt(text, 2000)}`;
}

export function presentBrief(text: string): string {
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/^[\-*•]\s*/, '').trim())
    .filter(Boolean);
  const joined = lines.join('\n');
  if (!joined) return 'Nothing stood out in that drop.';
  if (joined.length <= 1600) return joined;
  return `${joined.slice(0, 1597).trim()}…`;
}

export function excerpt(text: string, limit = 6000): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit)}…`;
}

export async function itemFromTransfer(data: DataTransfer | null): Promise<DropItem | null> {
  if (!data) return null;
  const files = Array.from(data.files || []);
  if (files.length > 0) {
    const file = files[0];
    const text = await textFromFile(file);
    return {
      name: file.name || 'Dropped file',
      kind: classifyDrop(file.name || '', file.type || '', text),
      file,
      files,
      text,
    };
  }
  const text = (data.getData('text/plain') || data.getData('text') || '').trim();
  if (!text) return null;
  return {
    name: 'Selection',
    kind: classifyDrop('', 'text/plain', text),
    text: text.slice(0, 12000),
  };
}

async function textFromFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/') || mime === 'application/pdf' || name.endsWith('.pdf')) return '';
  if (name.endsWith('.docx') || name.endsWith('.doc') || name.endsWith('.zip')) return '';
  if (file.size > 1_500_000) return '';
  try {
    return (await file.text()).slice(0, 12000);
  } catch {
    return '';
  }
}
