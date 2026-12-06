import { del } from 'idb-keyval';
import { create } from 'zustand';
import { AppState, INITIAL_STATE } from '../types';
import { RecoveryService } from '../lib/recovery';
import { normalizeAppState } from './schema';
import { auth, signOut } from '../lib/firebase';
import { AccountSessionUser, getStoredAccount, registerBeforeLogout, restoreAccountSession, subscribeAccountSession } from '../lib/accountSession';
import { FirebaseAdapter } from '../persistence/firebaseAdapter';
import { LocalAdapter } from '../persistence/localAdapter';
import { SyncBridge } from '../bridge/syncBridge';
import { SyncMerger } from '../sync/merger';
import { eventJournal } from '../memory/eventJournal';
import '../memory/summarizer'; // Initialize summarizer service
import '../analytics/habitEngine'; // Initialize habit engine

interface AppStore {
  state: AppState;
  isLoaded: boolean;
  user: AccountSessionUser | null;
  setState: (action: AppState | ((prev: AppState) => AppState)) => void;
  syncState: (state: AppState) => void;
  init: () => Promise<void>;
  resetStore: () => void;
  generateId: () => string;
}

function getSessionId(date: Date) {
  return date.toISOString().split('T')[0];
}

// 1. Create a singleton bridge
// We'll initialize it down in the store initialization
let syncBridge: SyncBridge | null = null;

let localSaveTimer: any = null;
let cloudSaveTimer: any = null;
let latestLocalState: AppState | null = null;
let latestLocalUserId: string | null = null;
let persistGeneration = 0;
let hadAuthenticatedUser = false;
let activeUserId: string | null = typeof window !== 'undefined' ? (getStoredAccount()?.uid || null) : null;
let unregisterLogoutFlush: (() => void) | null = null;
let unregisterAccountSub: (() => void) | null = null;
let initPromise: Promise<void> | null = null;

type LiveCache = {
  state: AppState;
  isLoaded: boolean;
  user: AccountSessionUser | null;
  activeUserId: string | null;
};

function getLiveCache(): LiveCache | null {
  try {
    return ((globalThis as any).__floatgptLiveCache as LiveCache | undefined) || null;
  } catch {
    return null;
  }
}

function setLiveCache(patch: Partial<LiveCache>) {
  try {
    const prev = getLiveCache() || {
      state: INITIAL_STATE,
      isLoaded: false,
      user: null,
      activeUserId,
    };
    (globalThis as any).__floatgptLiveCache = { ...prev, ...patch };
  } catch {}
}

const debouncedSaveLocal = (state: AppState, userId: string | null) => {
  const generation = persistGeneration;
  // Always write the newest snapshot. A delayed save must not put an older file list back.
  latestLocalState = state;
  latestLocalUserId = userId;
  if (localSaveTimer) clearTimeout(localSaveTimer);
  LocalAdapter.saveStateLocally(state, userId).then(() => {
    if (generation !== persistGeneration && !userId) void LocalAdapter.clearState();
  });
  localSaveTimer = setTimeout(() => {
    if (generation !== persistGeneration) return;
    if (latestLocalState) {
      LocalAdapter.saveStateLocally(latestLocalState, latestLocalUserId).then(() => {
        if (generation !== persistGeneration && !latestLocalUserId) void LocalAdapter.clearState();
      });
    }
  }, 100);
};

function wipeGuestSession() {
  persistGeneration += 1;
  if (localSaveTimer) clearTimeout(localSaveTimer);
  if (cloudSaveTimer) clearTimeout(cloudSaveTimer);
  localSaveTimer = null;
  cloudSaveTimer = null;
  latestLocalState = null;
  latestLocalUserId = null;
  // Clear only the unscoped guest slot on sign-out; account-scoped chats stay preserved under their uid.
  void LocalAdapter.clearState();
}

const debouncedSaveCloud = (userId: string, state: AppState) => {
  if (cloudSaveTimer) clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    if (syncBridge) syncBridge.markLocalWrite();
    FirebaseAdapter.saveState(userId, state);
  }, 300);
};

export const useAppStore = create<AppStore>((setStore, getStore) => ({
  state: getLiveCache()?.state || INITIAL_STATE,
  isLoaded: getLiveCache()?.isLoaded || false,
  user: getLiveCache()?.user ?? null,

  setState: (action) => {
    setStore((currentStore) => {
      const nextState = typeof action === 'function' ? action(currentStore.state) : action;
      const recoveredState = RecoveryService.analyzeAndRecover(nextState);
      
      // Journaling: detect newly completed tasks
      const prevTasks = currentStore.state.tasks || [];
      const nextTasks = recoveredState.tasks || [];
      for (const nextTask of nextTasks) {
        if (nextTask.status === 'Completed') {
          const prevTask = prevTasks.find(t => t.id === nextTask.id);
          if (!prevTask || prevTask.status !== 'Completed') {
            eventJournal.recordEvent('task_completed', 'orb', nextTask);
          }
        }
      }

      const user = currentStore.user;
      const uid = user?.uid || activeUserId || null;
      setLiveCache({ state: recoveredState, user, activeUserId: uid });

      // Persist to local IndexedDB scoped per account with high-efficiency debouncing (Priority 1)
      debouncedSaveLocal(recoveredState, uid);

      // Persist to MongoDB account store with batched debouncing (Priority 2)
      if (uid) {
        debouncedSaveCloud(uid, recoveredState);
      }

      return { state: recoveredState };
    });
  },

  syncState: (newState) => {
    const normalized = normalizeAppState(newState);
    setLiveCache({ state: normalized });
    setStore({ state: normalized });
  },

  init: async () => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
    if (!syncBridge) {
      syncBridge = new SyncBridge(
        () => getStore().state,
        (mergedState: AppState) => {
          setLiveCache({ state: mergedState });
          setStore({ state: mergedState });
        }
      );
    }

    // Retired form identity vault. Drop the saved profile so it does not stay on disk.
    void del('floatgpt_identity_vault').catch(() => {});

    const bootUser = getStoredAccount();
    const bootUid = bootUser?.uid || null;
    if (bootUid && !activeUserId) {
      activeUserId = bootUid;
    }

    // 1. Instant zero-latency local startup (Priority 1: Account-scoped IndexedDB at t=0ms)
    try {
      const localStored = await LocalAdapter.getStateLocally(bootUid);
      if (localStored) {
        const diskState = normalizeAppState(localStored);
        const liveNow = getStore().state;
        const chosen = (liveNow.messages?.length || 0) > (diskState.messages?.length || 0)
          ? { ...diskState, messages: liveNow.messages, playgroundMessages: (liveNow.playgroundMessages?.length || 0) > (diskState.playgroundMessages?.length || 0) ? liveNow.playgroundMessages : diskState.playgroundMessages }
          : diskState;
        setLiveCache({ state: chosen, isLoaded: true, activeUserId: bootUid });
        setStore({ state: chosen, isLoaded: true });
      } else {
        setLiveCache({ isLoaded: true, activeUserId: bootUid });
        setStore({ isLoaded: true });
      }
    } catch (e) {
      setLiveCache({ isLoaded: true });
      setStore({ isLoaded: true });
    }

    // Flush any pending unsaved chats/sessions to IndexedDB and MongoDB before logoutAccount clears auth tokens.
    unregisterLogoutFlush?.();
    unregisterLogoutFlush = registerBeforeLogout(async () => {
      const uid = getStore().user?.uid || activeUserId;
      if (!uid) return;
      if (localSaveTimer) {
        clearTimeout(localSaveTimer);
        localSaveTimer = null;
      }
      if (cloudSaveTimer) {
        clearTimeout(cloudSaveTimer);
        cloudSaveTimer = null;
      }
      const snapshot = getStore().state;
      await Promise.allSettled([
        LocalAdapter.saveStateLocally(snapshot, uid),
        FirebaseAdapter.saveState(uid, snapshot),
      ]);
    });

    // 2. Account session. Account-scoped chats and profile persist across logout/login.
    // Run restoreAccountSession() first so any pending Google OAuth redirect can finish
    // before clearing stray Firebase auth state.
    const applyAccount = async (user: AccountSessionUser | null) => {
      setLiveCache({ user });
      setStore({ user });

      if (user) {
        const prevUid = activeUserId;
        hadAuthenticatedUser = true;
        activeUserId = user.uid;
        try {
          const accountLocal = await LocalAdapter.getStateLocally(user.uid);
          // Fetch from MongoDB account store in background to ensure cloud sync
          const stored = await FirebaseAdapter.getState(user.uid);

          // Re-read live memory AFTER awaits so any messages sent while auth/profile loaded are never overwritten.
          const liveMemory = getStore().state;
          const sameUserOrGuest = !prevUid || prevUid === user.uid;
          let localBase: AppState;
          if (accountLocal) {
            const diskNormalized = normalizeAppState(accountLocal);
            localBase = sameUserOrGuest && (liveMemory.messages?.length || 0) > (diskNormalized.messages?.length || 0)
              ? normalizeAppState({ ...diskNormalized, messages: liveMemory.messages, playgroundMessages: (liveMemory.playgroundMessages?.length || 0) > (diskNormalized.playgroundMessages?.length || 0) ? liveMemory.playgroundMessages : diskNormalized.playgroundMessages })
              : diskNormalized;
          } else if (sameUserOrGuest) {
            localBase = normalizeAppState(liveMemory);
          } else {
            localBase = INITIAL_STATE;
          }

          if (stored) {
            const nowMs = Date.now();
            const sanitizeTime = (t: any) => {
              if (!t) return undefined;
              if (typeof t === 'string') {
                const parsed = Date.parse(t);
                if (!isNaN(parsed)) t = parsed;
                else return undefined;
              }
              if (typeof t === 'number') {
                if (t < 2000000000 && t > 1000000000) t = t * 1000;
                if (t > nowMs + 1000 * 60 * 60 * 24 * 365 * 10) return undefined;
                if (t < nowMs - 1000 * 60 * 60 * 24 * 30) return undefined;
                return t;
              }
              return undefined;
            };

            const sanitizeTask = (t: any) => {
              let effort = t.estimatedEffort;
              if (typeof effort === 'string' && (effort.toLowerCase().includes('overdue') || effort.toLowerCase().includes('remaining'))) {
                effort = undefined;
              }
              return {
                ...t,
                createdAt: sanitizeTime(t.createdAt),
                updatedAt: sanitizeTime(t.updatedAt),
                deadlineAt: sanitizeTime(t.deadlineAt),
                completedAt: sanitizeTime(t.completedAt),
                estimatedEffort: effort,
              };
            };

            const sessionBoundaryMs = nowMs - 1000 * 60 * 60 * 24;

            let loadedState: AppState = normalizeAppState({
              ...stored,
              goals: (Array.isArray(stored.goals) ? stored.goals : INITIAL_STATE.goals).map(sanitizeTask),
              projects: (Array.isArray(stored.projects) ? stored.projects : INITIAL_STATE.projects).map(sanitizeTask),
              tasks: (Array.isArray(stored.tasks) ? stored.tasks : INITIAL_STATE.tasks).map(sanitizeTask).filter((t: any) => {
                 if (!t.deadlineAt && t.createdAt < sessionBoundaryMs && t.status !== 'Active' && t.status !== 'In Progress') {
                   return false;
                 }
                 return true;
              }),
            });

            const mergedState = SyncMerger.merge(localBase, loadedState);

            setLiveCache({ state: mergedState, isLoaded: true, activeUserId: user.uid });
            setStore({ state: mergedState, isLoaded: true });

            // Re-save the merged/latest state back to account-scoped IndexedDB and MongoDB
            await LocalAdapter.saveStateLocally(mergedState, user.uid);
            void FirebaseAdapter.saveState(user.uid, mergedState);
          } else {
            // Cloud profile empty or temporarily offline: restore from account-scoped IndexedDB cleanly.
            setLiveCache({ state: localBase, isLoaded: true, activeUserId: user.uid });
            setStore({ state: localBase, isLoaded: true });
            await LocalAdapter.saveStateLocally(localBase, user.uid);
            void FirebaseAdapter.saveState(user.uid, localBase);
          }

          if (syncBridge) syncBridge.disconnect();

        } catch (err) {
          console.error('Failed to load account profile:', err);
        } finally {
          setLiveCache({ isLoaded: true });
          setStore({ isLoaded: true });
        }
      } else if (hadAuthenticatedUser) {
        hadAuthenticatedUser = false;
        activeUserId = null;
        wipeGuestSession();
        setLiveCache({ state: INITIAL_STATE, isLoaded: true, user: null, activeUserId: null });
        setStore({ state: INITIAL_STATE, isLoaded: true, user: null });
        if (syncBridge) {
          syncBridge.disconnect();
        }
      } else {
        activeUserId = null;
        setLiveCache({ isLoaded: true, user: null, activeUserId: null });
        setStore({ isLoaded: true, user: null });
        if (syncBridge) {
          syncBridge.disconnect();
        }
      }
    };
    const current = await restoreAccountSession();
    if (!current) signOut(auth).catch(() => {});
    if (current) {
      hadAuthenticatedUser = true;
      activeUserId = current.uid;
    }
    await applyAccount(current);
    unregisterAccountSub?.();
    unregisterAccountSub = subscribeAccountSession((user) => {
      void applyAccount(user);
    });
    })();
    return initPromise;
  },

  resetStore: () => {
    const store = getStore();
    if (store.user) {
      FirebaseAdapter.saveState(store.user.uid, INITIAL_STATE)
        .then(() => window.location.reload());
    } else {
      setStore({ state: INITIAL_STATE });
      window.location.reload();
    }
  },

  generateId: () => Math.random().toString(36).substring(2, 9),
}));

export function performRollover(state: AppState, newSessionId: string): AppState {
  const now = Date.now();
  
  // Extract a meaningful title from the first user question or task
  const firstUserMsg = (state.messages || []).find(m => m.role === 'user')
    || (state.playgroundMessages || []).find(m => m.role === 'user');
  let sessionTitle = '';
  if (firstUserMsg && firstUserMsg.content) {
    const clean = firstUserMsg.content.trim().replace(/^[\r\n\s]+/, '');
    sessionTitle = clean.length > 40 ? clean.slice(0, 40) + '...' : clean;
  } else if (state.goals && state.goals.length > 0 && state.goals[0].title) {
    sessionTitle = state.goals[0].title;
  } else if (state.tasks && state.tasks.length > 0 && state.tasks[0].title) {
    sessionTitle = state.tasks[0].title;
  }

  const hasContent = (state.messages && state.messages.length > 0)
    || (state.playgroundMessages && state.playgroundMessages.length > 0)
    || (state.tasks && state.tasks.length > 0)
    || (state.goals && state.goals.length > 0);

  const archivedSession = hasContent ? {
    id: state.sessionId,
    title: sessionTitle || 'Saved Session',
    date: state.sessionDate || now,
    goals: [...state.goals],
    projects: [...state.projects],
    tasks: [...state.tasks],
    risks: [...state.risks],
    messages: [...state.messages],
    playgroundMessages: [...(state.playgroundMessages || [])],
    recommendations: [...state.recommendations],
    history: [...state.history],
  } : null;

  const updatedPast = archivedSession 
    ? [archivedSession, ...(state.pastSessions || []).filter(s => s.id !== archivedSession.id)].slice(0, 50)
    : (state.pastSessions || []);

  const carriedForwardTasks = state.tasks
    .filter(t => t.status !== 'Completed' && t.status !== 'Archived')
    .map(t => ({ ...t, carriedOver: true }));

  const nextState: AppState = {
    ...state,
    sessionId: newSessionId,
    sessionDate: now,
    pastSessions: updatedPast,
    messages: [], 
    tasks: carriedForwardTasks, 
    recommendations: [],
    viewingSessionId: null,
    recoveryState: {
      status: 'Healthy',
      estimatedRecoveryHours: 0,
      tasksDeferredCount: 0,
      missionConfidencePercent: 100,
      isRecovering: false,
    }
  };
  
  return RecoveryService.analyzeAndRecover(nextState);
}

if (typeof import.meta !== 'undefined' && (import.meta as any).hot) {
  (import.meta as any).hot.accept();
  if (getLiveCache()) {
    void useAppStore.getState().init();
  }
}

