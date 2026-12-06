/**
 * Anthropic Claude Provider Adapter
 * Handles the Anthropic-specific API format (system as top-level, content arrays).
 */

import { parseStructuredResponse } from '../validation/response';

export async function fetchAnthropic(
  apiKey: string, model: string, systemInstruction: string,
  history: any[], prompt: string, temperature: number,
  maxTokens: number, isPlanMode: boolean,
  attachments?: any[],
  _useWebSearch?: boolean,
  tools?: any[]
) {
  const mapAttachments = (atts: any[]) => atts.map((att: any) => {
    const isBase64 = att.data.includes('base64,');
    const mediaType = att.mimeType || 'image/jpeg';
    const data = isBase64 ? att.data.split('base64,')[1] : att.data;
    
    return {
      type: 'image',
      source: {
        type: 'base64',
        media_type: mediaType,
        data: data
      }
    };
  });

  const messages = [
    ...history.map(h => {
      let content: any = [];
      if (h.content) content.push({ type: 'text', text: h.content });
      if (h.attachments && h.attachments.length > 0) {
        content = [...content, ...mapAttachments(h.attachments)];
      }
      return { role: h.role === 'assistant' ? 'assistant' : 'user', content };
    }),
    { 
      role: 'user', 
      content: attachments && attachments.length > 0 
        ? [{ type: 'text', text: prompt }, ...mapAttachments(attachments)] 
        : prompt 
    }
  ];

  // Anthropic API doesn't support JSON response format natively in the same way,
  // we instruct it strictly in the system prompt.
  const payload: any = {
    model,
    max_tokens: maxTokens,
    temperature,
    system: systemInstruction,
    messages
  };

  if (tools && tools.length > 0) {
    payload.tools = tools.map((t: any) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters
    }));
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerously-allow-browser': 'true'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error?.message || `Anthropic API Error: ${response.statusText}`);
  }

  const data = await response.json();
  const blocks = Array.isArray(data.content) ? data.content : [];
  const toolBlock = blocks.find((b: any) => b?.type === 'tool_use');
  if (toolBlock) {
    return {
      isToolCall: true,
      toolName: toolBlock.name,
      toolArgs: toolBlock.input || {}
    };
  }
  const textBlock = blocks.find((b: any) => b?.type === 'text');
  let text = textBlock?.text;
  if (!text) throw new Error("No text returned from Anthropic API");

  if (isPlanMode || (text.trim().startsWith('{') && (text.includes('"newGoals"') || text.includes('"newTasks"') || text.includes('"newProjects"') || text.includes('"message"')))) {
    return parseStructuredResponse(text, 'anthropic');
  }

  return { message: text };
}
