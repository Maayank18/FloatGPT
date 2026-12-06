/**
 * Google Gemini Provider Adapter
 * Handles the Gemini-specific API format, including web search tools.
 */

import { parseStructuredResponse } from '../validation/response';
import { readHttpError } from '../config/rateLimit';
import { observeHttpResponse } from '../config/keyHealth';

export async function fetchGoogleGemini(
  apiKey: string, model: string, systemInstruction: string, 
  history: any[], prompt: string, temperature: number, 
  maxTokens: number, isPlanMode: boolean, 
  attachments?: any[], useWebSearch?: boolean, tools?: any[]
) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  
  const mapAttachments = (atts: any[]) => atts.map((att: any) => ({
    inlineData: {
      mimeType: att.mimeType,
      data: att.data.includes('base64,') ? att.data.split('base64,')[1] : att.data
    }
  }));

  const contents = history.map(h => ({
    role: h.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: h.content }, ...(h.attachments ? mapAttachments(h.attachments) : [])]
  }));
  contents.push({ role: 'user', parts: [{ text: prompt }, ...(attachments ? mapAttachments(attachments) : [])] });

  const payload: any = {
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(isPlanMode ? { responseMimeType: "application/json" } : {})
    }
  };

  if (useWebSearch) {
    if (model.includes('2.5') || model.includes('3.0') || model.includes('3.5')) {
      payload.tools = [{ google_search: {} }];
    } else {
      payload.tools = [{ googleSearchRetrieval: { dynamicRetrievalConfig: { mode: "MODE_DYNAMIC", dynamicThreshold: 0.3 } } }];
    }
  } else if (tools && tools.length > 0) {
    const toGeminiSchemaTypes = (schema: any): any => {
      if (!schema || typeof schema !== 'object') return schema;
      if (Array.isArray(schema)) return schema.map(toGeminiSchemaTypes);
      const normalized: any = {};
      for (const [key, value] of Object.entries(schema)) {
        if (key === 'type' && typeof value === 'string') {
          normalized[key] = value.toUpperCase();
        } else if (typeof value === 'object' && value !== null) {
          normalized[key] = toGeminiSchemaTypes(value);
        } else {
          normalized[key] = value;
        }
      }
      return normalized;
    };

    payload.tools = [{
      functionDeclarations: tools.map(t => ({
        name: t.name,
        description: t.description,
        parameters: toGeminiSchemaTypes(t.parameters)
      }))
    }];
  }

  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(20000)
    : undefined;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal
  });

  if (!response.ok) {
    observeHttpResponse('google', apiKey, model, response);
    throw new Error(await readHttpError(response, 'Google Gemini'));
  }

  const data = await response.json();
  const um = data.usageMetadata || {};
  observeHttpResponse('google', apiKey, model, response, {
    prompt: um.promptTokenCount,
    completion: um.candidatesTokenCount,
    total: um.totalTokenCount
  });
  const parts = data.candidates?.[0]?.content?.parts;
  const fnPart = Array.isArray(parts) ? parts.find((p: any) => p?.functionCall) : undefined;
  const textPart = Array.isArray(parts) ? parts.find((p: any) => typeof p?.text === 'string' && !p?.thought) || parts[0] : undefined;
  
  if (!fnPart && !textPart) throw new Error("No content returned from Gemini API");
  
  // Handle Function Call return
  if (fnPart?.functionCall) {
    return { 
      isToolCall: true,
      toolName: fnPart.functionCall.name,
      toolArgs: fnPart.functionCall.args 
    };
  }

  const text = textPart?.text;
  if (!text) throw new Error("No text returned from Gemini API");
  
  if (isPlanMode || (text.trim().startsWith('{') && (text.includes('"newGoals"') || text.includes('"newTasks"') || text.includes('"newProjects"') || text.includes('"message"')))) {
    return parseStructuredResponse(text, 'gemini');
  }

  return { message: text };
}
