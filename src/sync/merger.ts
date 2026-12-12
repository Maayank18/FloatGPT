import { AppState } from '../types';
import { normalizeAppState } from '../state/schema';

export const SyncMerger = {
  /**
   * Merges an incoming Firestore snapshot with the local state.
   * 
   * RULES:
   * 1. Transcripts (messages, playgroundMessages) are NEVER overwritten by remote.
   * 2. Shared workspace data (goals, tasks, projects, settings) is accepted from remote.
   * 3. Analytics/habit data is preserved from local if remote is empty/stale.
   * 4. History and pastSessions use the longer array (whichever has more data).
   */
  merge(localState: AppState, remotePayload: any): AppState {
    if (!remotePayload) return localState;
    
    // Always normalize the incoming payload to ensure no schemas are broken
    const normalizedRemote = normalizeAppState(remotePayload);

    // Partial remote snapshots (e.g. { messages }) must never reset local settings to defaults.
    if (!remotePayload.settings && localState.settings) {
      normalizedRemote.settings = normalizeAppState({ settings: localState.settings }).settings;
    }

    // Preserve local API keys (cloud profile intentionally strips apiKeys: {})
    // and keep the user's active Plan/Chat mode toggle instead of letting a stale snapshot revert it.
    const localKeys = localState.settings?.aiConfig?.apiKeys || {};
    const remoteKeys = normalizedRemote.settings?.aiConfig?.apiKeys || {};
    const mergedKeys: Record<string, string> = { ...(localKeys as Record<string, string>) };
    for (const [k, v] of Object.entries(remoteKeys as Record<string, string>)) {
      if (v) mergedKeys[k] = v;
    }
    if (normalizedRemote.settings?.aiConfig) {
      normalizedRemote.settings.aiConfig.apiKeys = mergedKeys;
      if (localState.settings?.aiConfig?.planModeDefaultMigrated === true) {
        normalizedRemote.settings.aiConfig.isPlanMode = localState.settings.aiConfig.isPlanMode === true;
        normalizedRemote.settings.aiConfig.planModeDefaultMigrated = true;
      }
    }

    // RULE 1: Never overwrite active local transcripts with remote data.
    // An Orb conversation must never overwrite Playground conversation state and vice versa.
    // When local transcripts are empty (e.g., fresh sign-in after sign-out), restore the account's saved chats.
    const localOrb = Array.isArray(localState.messages) ? localState.messages : [];
    const remoteOrb = Array.isArray(normalizedRemote.messages) ? normalizedRemote.messages : [];
    normalizedRemote.messages = localOrb.length > 0 ? localOrb : remoteOrb;

    const localPlay = Array.isArray(localState.playgroundMessages) ? localState.playgroundMessages : [];
    const remotePlay = Array.isArray(normalizedRemote.playgroundMessages) ? normalizedRemote.playgroundMessages : [];
    normalizedRemote.playgroundMessages = localPlay.length > 0 ? localPlay : remotePlay;

    // Documents live on this device. A cloud snapshot must not restore a file the user removed.
    normalizedRemote.knowledge = localState.knowledge || [];
    normalizedRemote.dismissedKnowledgeIds = localState.dismissedKnowledgeIds || [];

    // RULE 3: Preserve local analytics if remote is empty/default
    if (localState.habitProfile?.focusWindow !== 'Unknown' && normalizedRemote.habitProfile?.focusWindow === 'Unknown') {
      normalizedRemote.habitProfile = localState.habitProfile;
    }
    if (localState.executionProfile?._completedTasksCount > 0 && normalizedRemote.executionProfile?._completedTasksCount === 0) {
      normalizedRemote.executionProfile = localState.executionProfile;
    }

    // RULE 4: Preserve history & merge unique past sessions by id across local + remote
    if ((localState.history?.length || 0) > (normalizedRemote.history?.length || 0)) {
      normalizedRemote.history = localState.history;
    }
    const mergedSessionsMap = new Map<string, any>();
    for (const s of [...(normalizedRemote.pastSessions || []), ...(localState.pastSessions || [])]) {
      if (!s || typeof s !== 'object' || !s.id) continue;
      const existing = mergedSessionsMap.get(s.id);
      if (!existing) {
        mergedSessionsMap.set(s.id, s);
        continue;
      }
      const existingCount = (existing.messages?.length || 0) + (existing.playgroundMessages?.length || 0) + (existing.tasks?.length || 0);
      const nextCount = (s.messages?.length || 0) + (s.playgroundMessages?.length || 0) + (s.tasks?.length || 0);
      if (nextCount >= existingCount) mergedSessionsMap.set(s.id, s);
    }
    normalizedRemote.pastSessions = [...mergedSessionsMap.values()]
      .sort((a, b) => (Number(b.date) || 0) - (Number(a.date) || 0))
      .slice(0, 50);

    // Preserve metrics if local has a more recent calculation
    if ((localState.metrics?.lastCalculatedAt || 0) > (normalizedRemote.metrics?.lastCalculatedAt || 0)) {
      normalizedRemote.metrics = localState.metrics;
    }

    // RULE 5: Completed plans and tasks are strictly irreversible across local & remote
    if (localState.tasks || normalizedRemote.tasks) {
      const localTasks = localState.tasks || [];
      const remoteTasks = normalizedRemote.tasks || [];
      
      const mergedTasksMap = new Map<string, any>();
      for (const rt of remoteTasks) {
        mergedTasksMap.set(rt.id, { ...rt });
      }
      for (const lt of localTasks) {
        if (!mergedTasksMap.has(lt.id)) {
          mergedTasksMap.set(lt.id, { ...lt });
        } else {
          const existing = mergedTasksMap.get(lt.id)!;
          const isCompleted = lt.status === 'Completed' || lt.status === 'Archived' || existing.status === 'Completed' || existing.status === 'Archived';
          const status = (lt.status === 'Archived' || existing.status === 'Archived') ? 'Archived' : (isCompleted ? 'Completed' : (existing.status || lt.status));
          mergedTasksMap.set(lt.id, {
            ...existing,
            ...lt,
            status,
            completedAt: lt.completedAt || existing.completedAt || (isCompleted ? Date.now() : undefined),
            deadlineAt: lt.deadlineAt || existing.deadlineAt,
            priority: lt.priority || existing.priority,
          });
        }
      }
      normalizedRemote.tasks = Array.from(mergedTasksMap.values());
    }

    if (localState.projects || normalizedRemote.projects) {
      const localProjects = localState.projects || [];
      const remoteProjects = normalizedRemote.projects || [];
      const mergedProjectsMap = new Map<string, any>();
      for (const rp of remoteProjects) mergedProjectsMap.set(rp.id, { ...rp });
      for (const lp of localProjects) {
        if (!mergedProjectsMap.has(lp.id)) {
          mergedProjectsMap.set(lp.id, { ...lp });
        } else {
          const existing = mergedProjectsMap.get(lp.id)!;
          const isCompleted = lp.status === 'Completed' || lp.status === 'Archived' || existing.status === 'Completed' || existing.status === 'Archived';
          const status = (lp.status === 'Archived' || existing.status === 'Archived') ? 'Archived' : (isCompleted ? 'Completed' : (existing.status || lp.status));
          mergedProjectsMap.set(lp.id, {
            ...existing,
            ...lp,
            status,
            progress: Math.max(lp.progress || 0, existing.progress || 0)
          });
        }
      }

      const allTasks = normalizedRemote.tasks || [];
      normalizedRemote.projects = Array.from(mergedProjectsMap.values()).map(p => {
        const pTasks = allTasks.filter(t => t.projectId === p.id);
        if (pTasks.length > 0) {
          const completed = pTasks.filter(t => t.status === 'Completed' || t.status === 'Archived').length;
          const progress = Math.round((completed / pTasks.length) * 100);
          return {
            ...p,
            progress,
            status: progress === 100 ? 'Completed' : (p.status === 'Archived' ? 'Archived' : (progress > 0 ? 'Active' : p.status))
          };
        }
        return p;
      });
    }

    if (localState.goals || normalizedRemote.goals) {
      const localGoals = localState.goals || [];
      const remoteGoals = normalizedRemote.goals || [];
      const mergedGoalsMap = new Map<string, any>();
      for (const rg of remoteGoals) mergedGoalsMap.set(rg.id, { ...rg });
      for (const lg of localGoals) {
        if (!mergedGoalsMap.has(lg.id)) {
          mergedGoalsMap.set(lg.id, { ...lg });
        } else {
          const existing = mergedGoalsMap.get(lg.id)!;
          const isCompleted = lg.status === 'Completed' || lg.status === 'Archived' || existing.status === 'Completed' || existing.status === 'Archived';
          const status = (lg.status === 'Archived' || existing.status === 'Archived') ? 'Archived' : (isCompleted ? 'Completed' : (existing.status || lg.status));
          mergedGoalsMap.set(lg.id, {
            ...existing,
            ...lg,
            status,
            progress: Math.max(lg.progress || 0, existing.progress || 0)
          });
        }
      }

      const allProjects = normalizedRemote.projects || [];
      normalizedRemote.goals = Array.from(mergedGoalsMap.values()).map(g => {
        const gProjects = allProjects.filter(p => p.goalId === g.id);
        if (gProjects.length > 0) {
          const totalP = gProjects.reduce((acc, p) => acc + (p.progress || 0), 0);
          const progress = Math.round(totalP / gProjects.length);
          return {
            ...g,
            progress,
            status: progress === 100 ? 'Completed' : (g.status === 'Archived' ? 'Archived' : (progress > 0 ? 'Active' : g.status))
          };
        }
        return g;
      });
    }

    return normalizedRemote;
  }
};
