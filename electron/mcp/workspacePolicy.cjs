/** Read tools run immediately. Send, delete, and share stay held for a confirmation. */

const READ_TOOLS = new Set([
  'gmail_search_messages',
  'gmail_read_thread',
  'gdrive_search_files',
  'gdrive_read_file',
  'gdocs_read_document',
]);

const DRAFT_TOOLS = new Set([
  'gmail_create_draft',
]);

const APPROVAL_TOOLS = new Set([
  'gmail_send_message',
  'gdrive_delete_file',
  'gdrive_share_file',
  'gdocs_create_document',
]);

function classifyWorkspaceTool(name) {
  const tool = String(name || '').trim();
  if (READ_TOOLS.has(tool)) return 'read';
  if (DRAFT_TOOLS.has(tool)) return 'draft';
  if (APPROVAL_TOOLS.has(tool)) return 'approve';
  return 'deny';
}

function approvalSummary(name, args) {
  const tool = String(name || '');
  const to = String(args?.to || args?.email || '').trim();
  if (tool === 'gmail_send_message') {
    return to
      ? `This would send an email to ${to}. It stays held until you confirm.`
      : 'This would send an email. It stays held until you confirm.';
  }
  if (tool === 'gdrive_delete_file') return 'This would delete a Drive file. It stays held until you confirm.';
  if (tool === 'gdrive_share_file') return 'This would share a Drive file. It stays held until you confirm.';
  if (tool === 'gdocs_create_document') return 'This would create a Google Doc. It stays held until you confirm.';
  return 'This change stays held until you confirm.';
}

module.exports = {
  READ_TOOLS,
  DRAFT_TOOLS,
  APPROVAL_TOOLS,
  classifyWorkspaceTool,
  approvalSummary,
};
