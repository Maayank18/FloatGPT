export interface WorkspaceCall {
  tool: string;
  args: Record<string, string>;
}

export interface WorkspaceResult {
  ok?: boolean;
  needsApproval?: boolean;
  tool?: string;
  args?: Record<string, unknown>;
  summary?: string;
  text?: string;
  error?: string;
}

/** Slash commands and plain questions that should hit Gmail, Drive, or Docs. */
export function workspaceRequest(prompt: string): WorkspaceCall | { help: true } | null {
  const text = String(prompt || '').trim();
  if (!text) return null;

  const slash = text.match(/^\/(gmail|drive|docs|workspace)\b\s*([\s\S]*)$/i);
  if (slash) {
    const command = slash[1].toLowerCase();
    const query = slash[2].trim();
    if (command === 'workspace') return { help: true };
    if (command === 'gmail') return { tool: 'gmail_search_messages', args: { query: query || 'in:inbox' } };
    if (command === 'drive') return { tool: 'gdrive_search_files', args: { query } };
    return { tool: 'gdocs_read_document', args: { query } };
  }

  if (/^(?:please\s+)?(?:open|launch|start|visit|go to|close)\b/i.test(text)) return null;

  if (/\b(gmail|google mail)\b/i.test(text) || /\b(search|find|summarize|unread)\b[\s\S]{0,48}\bemails?\b/i.test(text)) {
    return { tool: 'gmail_search_messages', args: { query: text } };
  }
  if (/\bgoogle drive\b|\bin my drive\b/i.test(text)) {
    return { tool: 'gdrive_search_files', args: { query: text } };
  }
  if (/\bgoogle docs?\b/i.test(text)) {
    return { tool: 'gdocs_read_document', args: { query: text } };
  }
  return null;
}

export function workspaceHelp(): string {
  return [
    'Google Workspace',
    '',
    '`/gmail unread from marketing` searches mail.',
    '`/drive Q3 revenue` searches Drive.',
    '`/docs meeting notes` reads a Doc.',
    '',
    'Sending, deleting, and sharing wait for a confirmation. Connect Google in Settings, under MCP.',
  ].join('\n');
}

export function formatWorkspaceReply(result: WorkspaceResult | null | undefined): string {
  if (!result) return 'Google Workspace did not answer.';
  if (result.needsApproval && result.tool) {
    const payload = encodeURIComponent(JSON.stringify({
      tool: result.tool,
      args: result.args || {},
      summary: result.summary || 'This change stays held until you confirm.',
    }));
    return `${result.summary || 'This change stays held until you confirm.'}\n\n<!--WORKSPACE_APPROVAL:${payload}-->`;
  }
  if (result.text) return result.text;
  if (result.error) return result.error;
  return 'Google Workspace did not answer.';
}
