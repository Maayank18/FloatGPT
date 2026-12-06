import { get, set, del } from 'idb-keyval';
import { AppState } from '../types';

const STORE_KEY = 'floatgpt_local_state';
const BACKUP_KEY = 'floatgpt_state_backup';

function storeKey(userId?: string | null): string {
  const uid = String(userId || '').trim();
  return uid ? `${STORE_KEY}_${uid}` : STORE_KEY;
}

function backupKey(userId?: string | null): string {
  const uid = String(userId || '').trim();
  return uid ? `${BACKUP_KEY}_${uid}` : BACKUP_KEY;
}

type StateBackup = { savedAt: number; state: AppState };

export const LocalAdapter = {
  /**
   * Saves the entire AppState to IndexedDB, isolated per signed-in userId when available.
   * This provides lightning-fast local persistence before syncing to cloud storage.
   */
  async saveStateLocally(state: AppState, userId?: string | null): Promise<void> {
    try {
      await set(storeKey(userId), state);
      void this.maybeBackup(state, userId);
    } catch (e) {
      console.error('[LocalSync] Failed to save state to IndexedDB:', e);
    }
  },

  /**
   * Writes a second copy when Auto Backup Frequency is set and the last copy is older than that many days.
   * A backup failure must not block the live save.
   */
  async maybeBackup(state: AppState, userId?: string | null): Promise<void> {
    try {
      const days = Number(state.settings?.privacy?.autoBackupDays || 0);
      if (!Number.isFinite(days) || days <= 0) return;
      const key = backupKey(userId);
      const existing = await get<StateBackup>(key);
      const savedAt = existing?.savedAt || 0;
      if (savedAt && Date.now() - savedAt < days * 24 * 60 * 60 * 1000) return;
      await set(key, { savedAt: Date.now(), state });
    } catch (e) {
      console.warn('[LocalSync] Backup skipped:', e);
    }
  },

  async getBackupSavedAt(userId?: string | null): Promise<number | null> {
    try {
      const existing = await get<StateBackup>(backupKey(userId));
      return existing?.savedAt || null;
    } catch {
      return null;
    }
  },

  async restoreBackup(userId?: string | null): Promise<AppState | null> {
    try {
      const existing = await get<StateBackup>(backupKey(userId));
      return existing?.state || null;
    } catch {
      return null;
    }
  },

  /**
   * Retrieves the AppState from IndexedDB for the active account (or guest slot).
   * Useful for immediate zero-latency startup while waiting for cloud sync.
   */
  async getStateLocally(userId?: string | null): Promise<AppState | null> {
    try {
      const scoped = await get<AppState>(storeKey(userId));
      if (scoped) return scoped;
      // One-time seamless migration for already signed-in users whose state predates per-account scoping.
      if (userId) {
        const legacy = await get<AppState>(STORE_KEY);
        if (legacy) {
          await set(storeKey(userId), legacy);
          await del(STORE_KEY);
          return legacy;
        }
      }
      return null;
    } catch (e) {
      console.error('[LocalSync] Failed to fetch state from IndexedDB:', e);
      return null;
    }
  },
  
  /**
   * Clears only the specified slot (by default the active guest slot, leaving per-account caches intact).
   */
  async clearState(userId?: string | null): Promise<void> {
    try {
      await del(storeKey(userId));
    } catch (e) {
      console.error('[LocalSync] Failed to clear local state:', e);
    }
  }
};
