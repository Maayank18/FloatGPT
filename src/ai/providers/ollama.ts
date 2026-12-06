/**
 * Ollama AI Provider
 *
 * Adapter for the local Ollama inference engine.
 * Implements the same AIProvider interface as cloud providers,
 * so it can be used as a drop-in replacement in the orchestrator.
 *
 * No API key required — Ollama runs locally on the user's machine.
 */

import type { ConversationTurn, Attachment } from './types';
import { LOCAL_KEEP_ALIVE, LOCAL_MODEL_ID, LOCAL_NUM_CTX, OLLAMA_BASE_URL } from './localModel';
import { parseStructuredResponse } from '../validation/response';

/**
 * Generate a response using a local Ollama model.
 * Follows the same signature as other provider adapters.
 */
export async function fetchOllama(
  _apiKey: string, // Ignored — Ollama doesn't need a key
  model: string,
  systemInstruction: string,
  history: ConversationTurn[],
  prompt: string,
  temperature: number,
  maxTokens: number,
  isPlanMode: boolean,
  attachments?: Attachment[],
  _useWebSearch?: boolean,
  tools?: any[]
): Promise<any> {
  const messages: Array<{ role: string; content: string; images?: string[] }> = [];

  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }

  for (const turn of history) {
    messages.push({ role: turn.role, content: turn.content });
  }

  const isVisionModel = /vision|llava|moondream|\bvl\b|minicpm|bakllava|qwen3|gemma3/i.test(model);
  const images = isVisionModel
    ? (attachments || [])
        .filter((file) => file?.data && String(file.mimeType || '').startsWith('image/'))
        .map((file) => String(file.data).replace(/^data:[^;]+;base64,/, '').trim())
        .filter((data) => /^[A-Za-z0-9+/=]+$/.test(data))
        .slice(0, 2)
    : [];

  messages.push({
    role: 'user',
    content: prompt,
    ...(images.length ? { images } : {})
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180_000);

  const runChat = async (withTools: boolean) => {
    const reqMessages = [...messages];
    if (!withTools && tools && tools.length > 0) {
      const toolHint = `If the user needs a local OS/file action, reply with ONLY valid JSON: {"execute_os_command":{"script":"<command>"}}`;
      if (reqMessages[0]?.role === 'system') {
        reqMessages[0] = { ...reqMessages[0], content: `${reqMessages[0].content}\n\n${toolHint}` };
      } else {
        reqMessages.unshift({ role: 'system', content: toolHint });
      }
    }
    const bodyPayload: any = {
      model: model || LOCAL_MODEL_ID,
      messages: reqMessages,
      stream: false,
      think: false,
      keep_alive: LOCAL_KEEP_ALIVE,
      ...(isPlanMode ? { format: 'json' } : {}),
      options: {
        temperature,
        num_predict: maxTokens,
        num_ctx: LOCAL_NUM_CTX,
      },
    };
    if (withTools && tools && tools.length > 0) {
      bodyPayload.tools = tools.map((t: any) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }
      }));
    }
    return fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });
  };

  try {
    let res = await runChat(Boolean(tools && tools.length > 0));
    if (!res.ok && tools && tools.length > 0 && res.status === 400) {
      const firstErr = await res.text().catch(() => '');
      if (/tool/i.test(firstErr)) {
        res = await runChat(false);
      } else {
        clearTimeout(timeout);
        throw new Error(`Ollama returned ${res.status}: ${firstErr || 'Unknown error'}`);
      }
    }

    clearTimeout(timeout);

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'Unknown error');
      throw new Error(`Ollama returned ${res.status}: ${errorText}`);
    }

    const data = await res.json();
    const tc = data.message?.tool_calls?.[0];
    if (tc?.function?.name) {
      let args = tc.function.arguments || {};
      if (typeof args === 'string') {
        try { args = JSON.parse(args); } catch { args = { script: args }; }
      }
      return {
        isToolCall: true,
        toolName: tc.function.name,
        toolArgs: args,
      };
    }

    // Return in the exact same structured contract as cloud providers
    const text = data.message?.content?.trim() || '';
    if (!text) throw new Error('The local model returned an empty reply.');

    if (
      isPlanMode ||
      (text.startsWith('{') &&
        (text.includes('"newGoals"') || text.includes('"newTasks"') || text.includes('"newProjects"') || text.includes('"message"')))
    ) {
      return parseStructuredResponse(text, 'ollama');
    }

    return {
      message: text,
    };
  } catch (err: any) {
    clearTimeout(timeout);
    if (err.name === 'AbortError') {
      throw new Error('The local model took too long to answer. Run npm run dev again in a moment.');
    }
    throw err;
  }
}
