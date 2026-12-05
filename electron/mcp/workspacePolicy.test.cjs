const assert = require('assert');
const { classifyWorkspaceTool, approvalSummary } = require('./workspacePolicy.cjs');

assert.equal(classifyWorkspaceTool('gmail_search_messages'), 'read');
assert.equal(classifyWorkspaceTool('gmail_read_thread'), 'read');
assert.equal(classifyWorkspaceTool('gdrive_search_files'), 'read');
assert.equal(classifyWorkspaceTool('gdrive_read_file'), 'read');
assert.equal(classifyWorkspaceTool('gdocs_read_document'), 'read');
assert.equal(classifyWorkspaceTool('gmail_create_draft'), 'draft');
assert.equal(classifyWorkspaceTool('gmail_send_message'), 'approve');
assert.equal(classifyWorkspaceTool('gdrive_delete_file'), 'approve');
assert.equal(classifyWorkspaceTool('gdrive_share_file'), 'approve');
assert.equal(classifyWorkspaceTool('gdocs_create_document'), 'approve');
assert.equal(classifyWorkspaceTool('remove_item'), 'deny');
assert.match(approvalSummary('gmail_send_message', { to: 'ada@example.com' }), /ada@example.com/);
assert.match(approvalSummary('gdrive_delete_file', {}), /delete/i);

console.log('workspace policy checks passed');
