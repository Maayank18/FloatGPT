import assert from 'assert';
import { formatWorkspaceReply, workspaceRequest } from './route';

const gmail = workspaceRequest('/gmail unread from marketing');
assert.equal(gmail && 'tool' in gmail && gmail.tool, 'gmail_search_messages');
assert.equal(gmail && 'args' in gmail && gmail.args.query, 'unread from marketing');

const drive = workspaceRequest('/drive Q3 revenue spreadsheet');
assert.equal(drive && 'tool' in drive && drive.tool, 'gdrive_search_files');

const docs = workspaceRequest('/docs meeting notes');
assert.equal(docs && 'tool' in docs && docs.tool, 'gdocs_read_document');

assert.equal(workspaceRequest('/workspace') && 'help' in (workspaceRequest('/workspace') || {}), true);
assert.equal(workspaceRequest('/pdf weekly update'), null);
assert.equal(workspaceRequest('draft an email to Priya'), null);
assert.equal(workspaceRequest('open google meet'), null);
assert.equal(workspaceRequest('open gmail'), null);

const mail = workspaceRequest('Summarize the last 3 emails from the marketing team');
assert.equal(mail && 'tool' in mail && mail.tool, 'gmail_search_messages');

const file = workspaceRequest('Find the PDF invoice in my Google Drive');
assert.equal(file && 'tool' in file && file.tool, 'gdrive_search_files');

const held = formatWorkspaceReply({
  needsApproval: true,
  tool: 'gmail_send_message',
  args: { to: 'ada@example.com' },
  summary: 'This would send an email to ada@example.com. It stays held until you confirm.',
});
assert.match(held, /WORKSPACE_APPROVAL/);
assert.doesNotMatch(held, /ya29/);

console.log('workspace route checks passed');
