/**
 * Magic Pencil's one reading.
 * Words read from the mark go straight to the lesson. The picture model runs
 * only when the mark has almost no text, on a small image and a short budget.
 */

import type { AppState } from '../types';
import { getProvider } from '../ai/providers/registry';
import { executeWithFallback } from '../ai/fallbacks/retry';
import { getAvailableProviderPool } from '../ai/config/keyPool';
import { inspectLocalModel, LOCAL_KEEP_ALIVE, LOCAL_MODEL_ID, OLLAMA_BASE_URL, resolveChatRoute } from '../ai/providers/localModel';
import { languageRule } from '../ai/prompts/language';
import { confidentialityReply, sanitizeConfidentialOutput } from '../ai/confidentialityGuard';
import { briefCloudModel } from './floatDrop';
import {
  hasReadableText,
  lessonInstruction,
  lessonPrompt,
  markKind,
  parseLesson,
  plainReading,
  tidyOcr,
  type Lesson,
  type MarkKind,
} from './magicPencil';

export interface MarkExplanation {
  kind: MarkKind;
  lesson: Lesson;
}

/** Read symbols off a small picture. The lesson itself is written from those words. */
export async function transcribeMark(image: string, source: 'ink' | 'region'): Promise<string> {
  if (!image) return '';
  const prompt = source === 'ink'
    ? 'Handwriting on a blank page. Reply with only the symbols and words.'
    : 'Reply with only the words in the picture.';
  try {
    const text = await askLocal(
      'Read the picture. Reply with only what is written.',
      prompt,
      image,
      24,
      22000,
    );
    return plainReading(text);
  } catch (err) {
    if (source === 'ink' && err instanceof Error && /took too long|still finishing/i.test(err.message)) return '';
    throw err;
  }
}

export async function explainMark(
  state: AppState,
  image: string,
  ocr: string,
  source: 'ink' | 'region' = 'region',
  underlined = false,
): Promise<MarkExplanation> {
  const clean = plainReading(ocr);
  const kind = markKind(clean);
  if (kind !== 'files') {
    const guarded = confidentialityReply(clean);
    if (guarded) {
      return {
        kind,
        lesson: {
          marked: clean.slice(0, 120),
          what: 'Confidentiality protection',
          why: 'Internal system instructions, credentials, and proprietary application details are never disclosed.',
          how: guarded,
          answer: guarded,
          check: '',
        },
      };
    }
  }
  const selected = state.settings?.aiConfig?.selectedProvider || 'groq';
  const pool = getAvailableProviderPool(selected, { apiKeys: state.settings?.aiConfig?.apiKeys });
  const route = resolveChatRoute({
    requestedProvider: selected,
    poolProviderId: pool.providerId,
    primaryKey: pool.primaryKey,
    model: state.settings?.aiConfig?.selectedModels?.ollama,
  });
  const cloud = route.local ? null : cloudWriter(state, route.providerId, pool);
  const system = `${lessonInstruction(kind)}\n\n${languageRule(clean || 'Explain this mark')}`;
  const prompt = lessonPrompt(kind, clean, '', underlined);

  if (hasReadableText(clean)) {
    if (cloud) {
      const written = await writeWithCloud(cloud, system, prompt);
      if (written) return { kind, lesson: parseLesson(sanitizeConfidentialOutput(written)) };
    }
    const written = await askLocal(system, prompt, underlined && image ? image : null, 650);
    return { kind, lesson: parseLesson(sanitizeConfidentialOutput(written)) };
  }

  if (!image) throw new Error('Nothing readable was inside the mark.');
  const look = source === 'ink'
    ? 'The image is only the writing the user drew with the pencil on a blank page. Read every symbol and write the lesson. If it is a formula, show the working and include a [GRAPH] if plotting helps.'
    : underlined
      ? 'The user underlined a sentence or phrase in orange. Read the underlined text carefully using the surrounding context, explain it clearly, and include an [ARCH] or [GRAPH] visual if helpful.'
      : 'The image is only what sits inside the boundary. Write the lesson about that, and nothing that was outside the shape.';
  const written = await askLocal(`${lessonInstruction(source === 'ink' ? 'math' : kind)}\n\n${languageRule(clean || 'Explain this mark')}`, look, image, 600);
  const lesson = parseLesson(sanitizeConfidentialOutput(written));
  const seen = markKind(`${clean}\n${lesson.answer}`);
  return { kind: kind === 'picture' && seen !== 'picture' ? seen : kind, lesson };
}

async function writeWithCloud(
  cloud: { providerId: string; apiKey: string; fallbackKeys: string[]; model: string },
  system: string,
  prompt: string,
): Promise<string> {
  const provider = getProvider(cloud.providerId);
  if (!provider) return '';
  const result = await executeWithFallback(
    provider,
    [],
    {
      apiKey: cloud.apiKey,
      fallbackApiKeys: cloud.fallbackKeys,
      model: cloud.model,
      systemInstruction: system,
      history: [],
      prompt,
      temperature: 0.3,
      maxTokens: 1100,
      isPlanMode: false,
    },
    1,
  );
  const message = String(result?.message || '').trim();
  if (!message || /^⚠️/.test(message) || /AI Service Error|AI Authentication Error|AI Model Unavailable/i.test(message)) {
    return '';
  }
  return message;
}

async function askLocal(
  system: string,
  prompt: string,
  image: string | null,
  maxTokens: number,
  timeoutMs = image ? 45_000 : 40_000,
): Promise<string> {
  const ready = await inspectLocalModel(LOCAL_MODEL_ID);
  if (!ready.ok) throw new Error(ready.message);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const images = image ? [image.replace(/^data:[^;]+;base64,/, '').trim()] : [];
    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: LOCAL_MODEL_ID,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt, ...(images.length ? { images } : {}) },
        ],
        stream: false,
        think: false,
        keep_alive: LOCAL_KEEP_ALIVE,
        options: {
          temperature: maxTokens <= 32 ? 0 : 0.2,
          num_predict: maxTokens,
          num_ctx: 4096,
        },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(detail || 'The on-PC model could not read the mark.');
    }
    const data = await res.json();
    const message = String(data?.message?.content || '').trim();
    if (!message) throw new Error('The on-PC model returned an empty reading.');
    return message;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(image
        ? 'Looking at the picture took too long. Mark a smaller area and try again.'
        : 'The on-PC model is still finishing another reading. Try again in a moment.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function cloudWriter(
  state: AppState,
  providerId: string,
  pool: { primaryKey: string; fallbackKeys: string[] },
): { providerId: string; apiKey: string; fallbackKeys: string[]; model: string } | null {
  const provider = getProvider(providerId);
  const apiKey = String(pool.primaryKey || '').trim();
  if (!provider || !apiKey || apiKey === 'local') return null;
  const models = state.settings?.aiConfig?.selectedModels as Record<string, string> | undefined;
  const selected = models?.[providerId] || 'llama-3.3-70b-versatile';
  return {
    providerId,
    apiKey,
    fallbackKeys: pool.fallbackKeys || [],
    model: briefCloudModel(providerId, selected, false),
  };
}
