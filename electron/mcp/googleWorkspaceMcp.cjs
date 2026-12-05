const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { approvalSummary, classifyWorkspaceTool } = require('./workspacePolicy.cjs');

const REDIRECT_PORT = 47821;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const IDLE_MS = 5 * 60 * 1000;
const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents.readonly',
].join(' ');

function createWorkspace({ app, shell, safeStorage }) {
  let creds = null;
  let enabled = false;
  let loaded = false;
  let child = null;
  let rpc = null;
  let idleTimer = null;
  let authServer = null;
  let lastError = '';

  function files() {
    const root = app.getPath('userData');
    return {
      secretPath: path.join(root, 'google-workspace.bin'),
      enabledPath: path.join(root, 'google-workspace-enabled.json'),
    };
  }

  function loadEnabled() {
    try {
      enabled = JSON.parse(fs.readFileSync(files().enabledPath, 'utf8')).enabled === true;
    } catch {
      enabled = false;
    }
  }

  function saveEnabled() {
    fs.writeFileSync(files().enabledPath, JSON.stringify({ enabled }));
  }

  function loadCreds() {
    const secretPath = files().secretPath;
    if (!fs.existsSync(secretPath) || !safeStorage?.isEncryptionAvailable?.()) return;
    try {
      creds = JSON.parse(safeStorage.decryptString(fs.readFileSync(secretPath)));
    } catch {
      creds = null;
      lastError = 'The saved Google sign-in could not be read.';
    }
  }

  function saveCreds() {
    if (!safeStorage?.isEncryptionAvailable?.()) {
      lastError = 'This PC cannot encrypt the Google sign-in.';
      return false;
    }
    fs.writeFileSync(files().secretPath, safeStorage.encryptString(JSON.stringify(creds)));
    return true;
  }

  function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    loadEnabled();
    loadCreds();
  }

  function status() {
    ensureLoaded();
    return {
      enabled,
      connected: Boolean(enabled && (creds?.refreshToken || creds?.accessToken)),
      email: creds?.email || '',
      error: lastError,
      readOnly: true,
    };
  }

  function stopChild() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (child) {
      try { child.kill(); } catch { /* already gone */ }
    }
    child = null;
    rpc = null;
  }

  function touchIdle() {
    if (!child) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(stopChild, IDLE_MS);
  }

  function attachRpc(proc) {
    let buffer = '';
    const pending = new Map();
    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id != null && pending.has(message.id)) {
          const waiter = pending.get(message.id);
          pending.delete(message.id);
          if (message.error) waiter.reject(new Error(message.error.message || 'Workspace connection failed.'));
          else waiter.resolve(message.result);
        }
      }
    });
    proc.stderr.on('data', (chunk) => {
      const line = chunk.toString('utf8').slice(0, 180);
      if (/ya29|refresh|secret|token|authorization/i.test(line)) return;
      const trimmed = line.trim();
      if (trimmed) lastError = trimmed;
    });
    let seq = 0;
    return {
      call(method, params) {
        const id = ++seq;
        return new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
          setTimeout(() => {
            if (!pending.has(id)) return;
            pending.delete(id);
            reject(new Error('The Workspace connection timed out.'));
          }, 20000);
        });
      },
    };
  }

  async function ensureChild() {
    const command = process.env.FLOATGPT_GOOGLE_MCP_COMMAND;
    if (!command) return false;
    if (child && rpc && !child.killed) {
      touchIdle();
      return true;
    }
    child = spawn(command, { shell: true, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    rpc = attachRpc(child);
    child.on('exit', () => {
      child = null;
      rpc = null;
    });
    await rpc.call('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'FloatGPT', version: '2.3.3' },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    touchIdle();
    return true;
  }

  async function accessToken() {
    if (!creds?.refreshToken && !creds?.accessToken) {
      throw new Error('Connect Google in Settings, under MCP.');
    }
    if (creds.accessToken && Number(creds.expiry) > Date.now() + 30000) return creds.accessToken;
    if (!creds.refreshToken || !creds.clientId || !creds.clientSecret) return creds.accessToken;
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new Error('The Google sign-in expired. Connect again in Settings.');
    }
    creds.accessToken = data.access_token;
    creds.expiry = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    saveCreds();
    return creds.accessToken;
  }

  async function googleJson(url, token, options) {
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options?.headers || {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) throw new Error('The Google sign-in expired. Connect again in Settings.');
    if (!response.ok) throw new Error(data.error?.message || 'Google could not complete that read.');
    return data;
  }

  function header(headers, name) {
    return (headers || []).find((item) => String(item.name || '').toLowerCase() === name)?.value || '';
  }

  function plainText(payload) {
    if (!payload) return '';
    if (payload.mimeType === 'text/plain' && payload.body?.data) {
      return Buffer.from(payload.body.data, 'base64url').toString('utf8');
    }
    for (const part of payload.parts || []) {
      const text = plainText(part);
      if (text) return text;
    }
    return '';
  }

  async function gmailSearch(query) {
    const token = await accessToken();
    const q = String(query || 'in:inbox').slice(0, 300);
    const list = await googleJson(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&q=${encodeURIComponent(q)}`,
      token
    );
    const ids = list.messages || [];
    if (!ids.length) return 'No matching mail.';
    const rows = [];
    for (const item of ids.slice(0, 5)) {
      const message = await googleJson(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${item.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        token
      );
      const headers = message.payload?.headers;
      rows.push(`- ${header(headers, 'subject') || '(no subject)'} — ${header(headers, 'from')} — ${header(headers, 'date')}`);
    }
    return `Mail\n${rows.join('\n')}`;
  }

  async function gmailRead(threadId) {
    const token = await accessToken();
    const id = String(threadId || '').trim();
    if (!id) return 'Add the thread id after the search.';
    const thread = await googleJson(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(id)}?format=full`,
      token
    );
    const chunks = (thread.messages || []).slice(-3).map((message) => plainText(message.payload).slice(0, 2000));
    return chunks.filter(Boolean).join('\n\n').slice(0, 6000) || 'The thread had no text.';
  }

  async function gmailDraft(args) {
    const token = await accessToken();
    const to = String(args?.to || '').trim();
    const subject = String(args?.subject || 'Draft').slice(0, 200);
    const body = String(args?.body || '').slice(0, 8000);
    if (!to) return 'A draft needs a recipient.';
    const raw = Buffer.from(
      `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`
    ).toString('base64url');
    await googleJson('https://gmail.googleapis.com/gmail/v1/users/me/drafts', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { raw } }),
    });
    return `Draft saved for ${to}. Nothing was sent.`;
  }

  async function driveSearch(query) {
    const token = await accessToken();
    const q = String(query || '').replace(/'/g, '').slice(0, 120);
    const filter = q ? `name contains '${q}' and trashed = false` : 'trashed = false';
    const data = await googleJson(
      `https://www.googleapis.com/drive/v3/files?pageSize=8&fields=files(id,name,mimeType,webViewLink)&q=${encodeURIComponent(filter)}`,
      token
    );
    const files = data.files || [];
    if (!files.length) return 'No matching files.';
    return files.map((file) => `- ${file.name}\n  ${file.webViewLink || file.id}`).join('\n');
  }

  async function driveRead(fileId) {
    const token = await accessToken();
    const id = String(fileId || '').trim();
    if (!id) return 'Add the file id.';
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok) throw new Error('Could not read that file.');
    return (await response.text()).slice(0, 6000) || 'The file was empty.';
  }

  async function docsRead(query) {
    const token = await accessToken();
    let id = String(query || '').trim();
    if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) {
      const q = id.replace(/'/g, '').slice(0, 120);
      if (!q) return 'Add the document name.';
      const filter = `name contains '${q}' and mimeType = 'application/vnd.google-apps.document' and trashed = false`;
      const found = await googleJson(
        `https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id,name)&q=${encodeURIComponent(filter)}`,
        token
      );
      id = found.files?.[0]?.id || '';
      if (!id) return 'No matching document.';
    }
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=text/plain`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok) throw new Error('Could not read that document.');
    return (await response.text()).slice(0, 6000) || 'The document was empty.';
  }

  async function callBuiltIn(tool, args) {
    if (tool === 'gmail_search_messages') return gmailSearch(args?.query);
    if (tool === 'gmail_read_thread') return gmailRead(args?.threadId || args?.id || args?.query);
    if (tool === 'gmail_create_draft') return gmailDraft(args);
    if (tool === 'gdrive_search_files') return driveSearch(args?.query);
    if (tool === 'gdrive_read_file') return driveRead(args?.fileId || args?.id);
    if (tool === 'gdocs_read_document') return docsRead(args?.query || args?.documentId);
    throw new Error('That Workspace action is not available.');
  }

  function textFromMcp(result) {
    const blocks = result?.content;
    if (Array.isArray(blocks)) {
      const text = blocks.map((block) => block?.text || '').filter(Boolean).join('\n').trim();
      if (text) return text.slice(0, 6000);
    }
    if (typeof result === 'string') return result.slice(0, 6000);
    return 'The Workspace connection returned no text.';
  }

  async function execute(toolName, args, approved) {
    ensureLoaded();
    const tool = String(toolName || '').trim();
    const kind = classifyWorkspaceTool(tool);
    if (!enabled) return { ok: false, error: 'Turn on Google Workspace in Settings, under MCP.' };
    if (kind === 'deny') return { ok: false, error: 'That Workspace action is not available.' };
    const safeArgs = args && typeof args === 'object' ? args : {};
    if (kind === 'approve' && approved !== true) {
      return { ok: false, needsApproval: true, tool, args: safeArgs, summary: approvalSummary(tool, safeArgs) };
    }
    try {
      if (kind === 'approve') {
        if (!process.env.FLOATGPT_GOOGLE_MCP_COMMAND) {
          return { ok: false, error: 'This connection is read-only. Sending, deleting, and sharing stay off.' };
        }
        await ensureChild();
        const result = await rpc.call('tools/call', { name: tool, arguments: safeArgs });
        touchIdle();
        return { ok: true, text: textFromMcp(result) };
      }
      if (await ensureChild()) {
        const result = await rpc.call('tools/call', { name: tool, arguments: safeArgs });
        touchIdle();
        return { ok: true, text: textFromMcp(result) };
      }
      return { ok: true, text: await callBuiltIn(tool, safeArgs) };
    } catch (error) {
      lastError = error?.message || 'Workspace request failed.';
      return { ok: false, error: lastError };
    }
  }

  function connect({ clientId, clientSecret }) {
    ensureLoaded();
    return new Promise((resolve) => {
      const id = String(clientId || '').trim();
      const secret = String(clientSecret || '').trim();
      if (!id || !secret) {
        lastError = 'Add the Google client id and secret.';
        resolve({ ok: false, error: lastError });
        return;
      }
      if (authServer) {
        try { authServer.close(); } catch { /* already closed */ }
        authServer = null;
      }
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => {
        try { authServer?.close(); } catch { /* already closed */ }
        authServer = null;
        lastError = 'The Google sign-in window timed out.';
        finish({ ok: false, error: lastError });
      }, 180000);
      authServer = http.createServer(async (req, res) => {
        let url;
        try { url = new URL(req.url, REDIRECT_URI); } catch { res.statusCode = 400; res.end('Bad request'); return; }
        if (url.pathname !== '/callback') {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const code = url.searchParams.get('code');
        const oauthError = url.searchParams.get('error');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<p>You can close this window and return to FloatGPT.</p>');
        try { authServer.close(); } catch { /* already closed */ }
        authServer = null;
        if (!code) {
          lastError = oauthError || 'Google did not return a code.';
          finish({ ok: false, error: lastError });
          return;
        }
        try {
          const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              code,
              client_id: id,
              client_secret: secret,
              redirect_uri: REDIRECT_URI,
              grant_type: 'authorization_code',
            }),
          });
          const data = await tokenRes.json().catch(() => ({}));
          if (!tokenRes.ok || !data.access_token) {
            throw new Error(data.error_description || 'Google declined the sign-in.');
          }
          creds = {
            clientId: id,
            clientSecret: secret,
            refreshToken: data.refresh_token || creds?.refreshToken || '',
            accessToken: data.access_token,
            expiry: Date.now() + (Number(data.expires_in) || 3600) * 1000,
            email: '',
          };
          const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${data.access_token}` },
          });
          if (profileRes.ok) {
            const profile = await profileRes.json().catch(() => ({}));
            creds.email = profile.email || '';
          }
          if (!saveCreds()) {
            creds = null;
            finish({ ok: false, error: lastError });
            return;
          }
          enabled = true;
          saveEnabled();
          lastError = '';
          finish({ ok: true, email: creds.email });
        } catch (error) {
          lastError = error?.message || 'Sign-in failed.';
          finish({ ok: false, error: lastError });
        }
      });
      authServer.on('error', (error) => {
        lastError = error?.code === 'EADDRINUSE'
          ? 'The sign-in port is already in use. Close the other window and try again.'
          : 'Could not open the sign-in window.';
        finish({ ok: false, error: lastError });
      });
      authServer.listen(REDIRECT_PORT, '127.0.0.1', () => {
        const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        auth.searchParams.set('client_id', id);
        auth.searchParams.set('redirect_uri', REDIRECT_URI);
        auth.searchParams.set('response_type', 'code');
        auth.searchParams.set('scope', SCOPES);
        auth.searchParams.set('access_type', 'offline');
        auth.searchParams.set('prompt', 'consent');
        shell.openExternal(auth.toString());
      });
    });
  }

  function disconnect() {
    ensureLoaded();
    stopChild();
    creds = null;
    enabled = false;
    lastError = '';
    saveEnabled();
    try {
      const secretPath = files().secretPath;
      if (fs.existsSync(secretPath)) fs.unlinkSync(secretPath);
    } catch { /* leave the file */ }
    return { ok: true };
  }

  function toggle(next) {
    ensureLoaded();
    enabled = next === true;
    if (!enabled) stopChild();
    saveEnabled();
    return status();
  }

  function stop() {
    stopChild();
    if (authServer) {
      try { authServer.close(); } catch { /* already closed */ }
      authServer = null;
    }
  }

  return { status, toggle, connect, disconnect, execute, stop };
}

module.exports = { createWorkspace, REDIRECT_URI };
