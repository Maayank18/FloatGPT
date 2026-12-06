import { AppState, INITIAL_STATE } from '../../types';
import { getAvailableProviderPool } from '../../ai/config/keyPool';
import { getProvider } from '../../ai/providers/registry';
import { inspectLocalModel, LOCAL_MODEL_ID, resolveChatRoute } from '../../ai/providers/localModel';
import { PdfContentBlock } from './pdfEngine';

const GROQ_MODELS = new Set([
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'deepseek-r1-distill-llama-70b',
  'gemma2-9b-it',
  'mixtral-8x7b-32768',
]);

/** Text that follows /pdf, /doc, "make a pdf:", or "create pdf:". */
export function pdfBody(raw: string): string {
  return raw
    .replace(/^\s*\/(?:pdf|doc)\b[:\s]*/i, '')
    .replace(/^\s*(?:make a pdf|create pdf)\s*:\s*/i, '')
    .trim();
}

/**
 * A short instruction such as "create a pdf on india" asks for a document.
 * A pasted note, or anything with several sentences, is the document itself.
 */
export function isPdfTopic(body: string): boolean {
  const text = body.trim();
  if (!text || text.includes('\n') || text.length > 220) return false;
  const sentences = text.split(/[.!?]+/).filter((part) => part.trim().length > 0);
  if (sentences.length > 1) return false;
  return /^(please\s+)?(create|make|write|generate|draft|prepare|build)\b/i.test(text)
    || /\b(about|regarding|covering)\b/i.test(text)
    || /\b(pdf|document|report|brief|summary)\s+(on|about)\b/i.test(text)
    || /^(on|about)\s+\S/i.test(text);
}

export function pdfTopic(body: string): string {
  const topic = body
    .replace(/^(please\s+)?(create|make|write|generate|draft|prepare|build)\s+(me\s+)?(a\s+|an\s+)?/i, '')
    .replace(/^(pdf|document|report|brief|summary)\s*/i, '')
    .replace(/^(on|about|regarding|covering)\s+/i, '')
    .replace(/^(a|an|the)\s+/i, '')
    .replace(/[.?!]+$/g, '')
    .trim();
  return topic || body.trim();
}

export function titleFromTopic(topic: string): string {
  return topic.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function blocksFromDraft(raw: string, fallbackTitle: string): { title: string; blocks: PdfContentBlock[] } {
  const source = raw
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '')
    .trim();
  const lines = source.split(/\r?\n/);
  let title = fallbackTitle;
  const blocks: PdfContentBlock[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];

  const flushParagraph = () => {
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    paragraph = [];
    if (text) blocks.push({ type: 'paragraph', text });
  };
  const flushBullets = () => {
    if (bullets.length > 0) blocks.push({ type: 'bullet', items: [...bullets] });
    bullets = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushBullets();
      continue;
    }
    const titled = trimmed.match(/^TITLE:\s*(.+)$/i);
    if (titled) {
      title = titled[1].trim();
      continue;
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      flushParagraph();
      flushBullets();
      blocks.push({ type: 'heading1', text: trimmed.replace(/^#{1,3}\s+/, '') });
      continue;
    }
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      bullets.push(bullet[1].trim());
      continue;
    }
    flushBullets();
    paragraph.push(trimmed);
  }
  flushParagraph();
  flushBullets();

  const body = blocks.filter((block) => block.type !== 'heading1' || block.text);
  return {
    title,
    blocks: [
      { type: 'title', text: title },
      { type: 'heading2', text: `Generated: ${new Date().toLocaleString()}` },
      { type: 'divider' },
      ...body,
    ],
  };
}

export async function draftPdf(topic: string, state: AppState): Promise<string> {
  const config = state?.settings?.aiConfig || INITIAL_STATE.settings.aiConfig;
  const requested = config.selectedProvider || 'groq';
  const pool = getAvailableProviderPool(requested, { apiKeys: config.apiKeys });
  const route = resolveChatRoute({
    requestedProvider: requested,
    poolProviderId: pool.providerId,
    primaryKey: pool.primaryKey,
    model: config.selectedModels?.ollama,
  });
  const provider = getProvider(route.providerId);
  if (!provider) throw new Error('No model is available to write this document.');

  const models = config.selectedModels as Record<string, string> | undefined;
  const defaultCloudModels: Record<string, string> = {
    groq: 'openai/gpt-oss-120b',
    google: 'gemini-2.5-flash',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-3-5-haiku-20241022',
  };
  let model = route.local
    ? route.model || LOCAL_MODEL_ID
    : (models?.[route.providerId] || defaultCloudModels[route.providerId] || 'gemini-2.5-flash');
  if (!route.local && route.providerId === 'groq' && !GROQ_MODELS.has(model)) {
    model = 'openai/gpt-oss-120b';
  }

  if (route.local) {
    const ready = await inspectLocalModel(model);
    if (!ready.ok) throw new Error(ready.message);
  } else if (!route.apiKey) {
    throw new Error('Add a model key in Settings, then ask for the PDF again.');
  }

  const result = await provider.generate(
    route.apiKey,
    model,
    'You write factual documents in plain English. Reply with text only. No JSON. No code fences.',
    [],
    `Write a factual document about: ${topic}
TITLE: a short title
Then four sections. Each section must look like this:
## heading
Two or three sentences that include specific names, places, dates, and numbers.
- one concrete point
- another concrete point
Do not repeat the user's request. Do not mention that you are a model.`,
    0.3,
    1400,
    false
  );

  const text = typeof result?.message === 'string' ? result.message.trim() : '';
  if (text.length < 80) throw new Error('The model did not return enough material for the PDF.');
  return text;
}
