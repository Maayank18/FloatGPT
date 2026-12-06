const TOKEN_KEY = 'floatgpt_account_token';
const USER_KEY = 'floatgpt_account_user';
const ACCOUNT_EVENT = 'floatgpt-account';

export type AccountSessionUser = {
  uid: string;
  email: string | null;
  displayName: string | null;
};

type AccountListener = (user: AccountSessionUser | null) => void;
type BeforeLogoutHook = () => Promise<void>;

const listeners = new Set<AccountListener>();
const beforeLogoutHooks = new Set<BeforeLogoutHook>();
let profileRevision = 0;

// Local extracted document chunks stay on-device; chat transcripts and sessions sync with the account.
const DROPPED_FIELDS = ['knowledge'] as const;
const CLOUD_MAX_BYTES = 1_200_000;

function toSessionUser(user: { id: string; email?: string; name?: string } | null | undefined): AccountSessionUser | null {
  if (!user?.id) return null;
  return {
    uid: user.id,
    email: user.email || null,
    displayName: user.name || null,
  };
}

export function getStoredAccount(): AccountSessionUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return toSessionUser(parsed?.uid ? { id: parsed.uid, email: parsed.email, name: parsed.displayName } : parsed);
  } catch {
    return null;
  }
}

function token(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function remember(nextToken: string, user: AccountSessionUser) {
  localStorage.setItem(TOKEN_KEY, nextToken);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  listeners.forEach((listener) => listener(user));
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}

export function subscribeAccountSession(listener: AccountListener): () => void {
  listeners.add(listener);
  const onStorage = () => listener(getStoredAccount());
  window.addEventListener(ACCOUNT_EVENT, onStorage);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener(ACCOUNT_EVENT, onStorage);
    window.removeEventListener('storage', onStorage);
  };
}

class AccountRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function accountRequest(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  const current = token();
  if (current) headers.set('Authorization', `Bearer ${current}`);
  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 3 : 2;
  let response: Response | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      response = await fetch(path, { ...options, headers });
      if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      break;
    } catch {
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      throw new AccountRequestError('The account service is not reachable.', 0);
    }
  }

  if (!response) {
    throw new AccountRequestError('The account service is not reachable.', 0);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if ((response.status === 502 || response.status === 503 || response.status === 504) && !body?.error) {
      throw new AccountRequestError('Local account server (port 3000) is not running. Start the app with npm run dev.', response.status);
    }
    throw new AccountRequestError(body?.error || 'Sign-in did not finish. Try again.', response.status);
  }
  return body;
}

export async function signUpWithEmail(email: string, password: string, name: string): Promise<AccountSessionUser> {
  const body = await accountRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
  const user = toSessionUser(body.user);
  if (!user || !body.token) throw new Error('Could not create the account. Try again.');
  remember(body.token, user);
  return user;
}

export async function signInWithGoogleAccount(): Promise<AccountSessionUser> {
  const { signInWithGoogle } = await import('./googleSignIn');
  const { auth, signOut } = await import('./firebase');
  const stayed = await signInWithGoogle();
  if (!stayed) throw new Error('Finish sign-in in the Google window.');
  const current = auth.currentUser;
  if (!current) throw new Error('Google sign-in did not finish. Try again.');
  const idToken = await current.getIdToken();
  try {
    const body = await accountRequest('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
    const user = toSessionUser(body.user);
    if (!user || !body.token) throw new Error('Could not sign in with Google. Try again.');
    remember(body.token, user);
    return user;
  } finally {
    await signOut(auth).catch(() => {});
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AccountSessionUser> {
  const body = await accountRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const user = toSessionUser(body.user);
  if (!user || !body.token) throw new Error('Could not sign in. Try again.');
  remember(body.token, user);
  return user;
}

export async function completeGoogleRedirect(): Promise<AccountSessionUser | null> {
  try {
    const { auth, getRedirectResult, signOut } = await import('./firebase');
    const result = await getRedirectResult(auth);
    const current = result?.user || auth.currentUser;
    if (!current) return null;
    const idToken = await current.getIdToken();
    try {
      const body = await accountRequest('/api/auth/firebase', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      const user = toSessionUser(body.user);
      if (!user || !body.token) return null;
      remember(body.token, user);
      return user;
    } finally {
      await signOut(auth).catch(() => {});
    }
  } catch {
    return null;
  }
}

export async function restoreAccountSession(): Promise<AccountSessionUser | null> {
  const redirected = await completeGoogleRedirect();
  if (redirected) return redirected;
  const cached = getStoredAccount();
  if (!token()) return null;
  try {
    const body = await accountRequest('/api/auth/me');
    const user = toSessionUser(body.user);
    if (!user) {
      await logoutAccount();
      return null;
    }
    if (typeof body.token === 'string' && body.token) localStorage.setItem(TOKEN_KEY, body.token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    return user;
  } catch (err) {
    const status = err instanceof AccountRequestError ? err.status : 0;
    // A closed laptop or a server that is still starting is not a logout.
    // Only a rejected token ends the session.
    if (status === 401 || status === 403) {
      await logoutAccount();
      return null;
    }
    return cached;
  }
}

export async function logoutAccount(): Promise<void> {
  // Flush pending local and cloud saves before clearing auth tokens.
  if (token() && beforeLogoutHooks.size > 0) {
    try {
      await Promise.race([
        Promise.allSettled([...beforeLogoutHooks].map((hook) => hook())),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    } catch {
      // Never block sign-out if a flush hook fails.
    }
  }
  profileRevision = 0;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('floatgpt_auth_dismissed');
  listeners.forEach((listener) => listener(null));
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
  try {
    const { auth, signOut } = await import('./firebase');
    await signOut(auth);
  } catch {
    // Firebase may already be signed out. The device session is still cleared.
  }
}

export function registerBeforeLogout(hook: BeforeLogoutHook): () => void {
  beforeLogoutHooks.add(hook);
  return () => {
    beforeLogoutHooks.delete(hook);
  };
}

function compactMessageList(list: unknown, maxItems: number): unknown[] {
  if (!Array.isArray(list)) return [];
  return list.slice(-maxItems).map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const msg = { ...(entry as Record<string, unknown>) };
    if (Array.isArray(msg.attachments)) {
      msg.attachments = msg.attachments.map((att: unknown) => {
        if (!att || typeof att !== 'object') return att;
        const row = { ...(att as Record<string, unknown>) };
        delete row.data;
        if (typeof row.url === 'string' && row.url.startsWith('data:')) delete row.url;
        if (typeof row.content === 'string' && row.content.length > 4000) {
          row.content = row.content.slice(0, 4000);
        }
        return row;
      });
    }
    return msg;
  });
}

export function stripAccountProfile<T extends Record<string, unknown>>(state: T): T {
  const copy = JSON.parse(JSON.stringify(state)) as T;
  const record = copy as Record<string, unknown>;
  for (const field of DROPPED_FIELDS) delete record[field];
  if (Array.isArray(record.messages)) {
    record.messages = compactMessageList(record.messages, 150);
  }
  if (Array.isArray(record.playgroundMessages)) {
    record.playgroundMessages = compactMessageList(record.playgroundMessages, 150);
  }
  if (Array.isArray(record.history)) {
    record.history = record.history.slice(-100);
  }
  if (Array.isArray(record.pastSessions)) {
    record.pastSessions = record.pastSessions.slice(0, 50).map((session) => {
      if (!session || typeof session !== 'object') return session;
      const row = { ...(session as Record<string, unknown>) };
      if (Array.isArray(row.messages)) row.messages = compactMessageList(row.messages, 80);
      if (Array.isArray(row.playgroundMessages)) row.playgroundMessages = compactMessageList(row.playgroundMessages, 80);
      if (Array.isArray(row.history)) row.history = row.history.slice(-40);
      return row;
    });
  }
  const settings = (copy as { settings?: { aiConfig?: { apiKeys?: unknown } } }).settings;
  if (settings?.aiConfig) settings.aiConfig.apiKeys = {};

  // Ensure cloud payload stays comfortably under MongoDB's 1.5 MB guard.
  while (JSON.stringify(record).length > CLOUD_MAX_BYTES) {
    if (Array.isArray(record.pastSessions) && record.pastSessions.length > 1) {
      record.pastSessions = record.pastSessions.slice(0, Math.max(1, Math.floor(record.pastSessions.length / 2)));
    } else if (Array.isArray(record.history) && record.history.length > 10) {
      record.history = record.history.slice(-10);
    } else if (Array.isArray(record.messages) && record.messages.length > 20) {
      record.messages = record.messages.slice(-Math.floor(record.messages.length / 2));
    } else if (Array.isArray(record.playgroundMessages) && record.playgroundMessages.length > 20) {
      record.playgroundMessages = record.playgroundMessages.slice(-Math.floor(record.playgroundMessages.length / 2));
    } else {
      break;
    }
  }
  return copy;
}

export async function loadAccountProfile(): Promise<{ profile: Record<string, unknown> | null; workspace: Record<string, unknown> | null }> {
  const body = await accountRequest('/api/account/profile');
  profileRevision = Number(body.revision) || 0;
  return {
    profile: body.profile || null,
    workspace: body.workspace || null,
  };
}

export async function saveAccountProfile(profile: Record<string, unknown>, workspace?: Record<string, unknown> | null): Promise<void> {
  const body = await accountRequest('/api/account/profile', {
    method: 'PUT',
    body: JSON.stringify({
      profile: stripAccountProfile(profile),
      workspace: workspace || undefined,
      revision: profileRevision,
    }),
  });
  if (typeof body.revision === 'number') profileRevision = body.revision;
}
