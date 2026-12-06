import { AppState, CompletionHistory, Goal, Project } from '../types';
import { ReflectionService } from './reflection';

/** Recomputes project and goal progress percentages and statuses from current tasks. */
export function recalculatePlanProgress(
  prev: AppState,
  projectsInput: Project[],
  tasksInput: AppState['tasks'],
  historyInput?: CompletionHistory[],
  now = Date.now()
): { projects: Project[]; goals: Goal[]; history: CompletionHistory[] } {
  const history = [...(historyInput ?? prev.history ?? [])];

  const projects = projectsInput.map((p) => {
    if (p.status === 'Archived') return p;
    const pTasks = tasksInput.filter((t) => t.projectId === p.id && t.status !== 'Archived');
    const pTotal = pTasks.length;
    const pCompleted = pTasks.filter((t) => t.status === 'Completed').length;
    const progress = pTotal === 0 ? 0 : Math.round((pCompleted / pTotal) * 100);
    if (progress === 100 && p.progress !== 100) {
      const parent = prev.goals.find((g) => g.id === p.goalId);
      const sameName = parent && parent.title.trim().toLowerCase() === p.title.trim().toLowerCase();
      if (!sameName) {
        history.push({
          id: `hist_p_${p.id}_${now}`,
          entityId: p.id,
          entityType: 'Project',
          title: p.title,
          completedAt: now,
        });
      }
    }
    return {
      ...p,
      progress,
      status: progress === 100 ? ('Completed' as const) : (p.status === 'Completed' ? ('Active' as const) : p.status),
      completedAt: progress === 100 ? (p.completedAt || now) : undefined,
    };
  });

  const goals = prev.goals.map((g) => {
    if (g.status === 'Archived') return g;
    const gProjects = projects.filter((p) => p.goalId === g.id && p.status !== 'Archived');
    if (gProjects.length === 0) return g;
    const totalP = gProjects.reduce((acc, p) => acc + (p.progress || 0), 0);
    const progress = Math.round(totalP / gProjects.length);
    if (progress === 100 && g.progress !== 100) {
      history.push({
        id: `hist_g_${g.id}_${now}`,
        entityId: g.id,
        entityType: 'Goal',
        title: g.title,
        completedAt: now,
      });
    }
    return {
      ...g,
      progress,
      status: progress === 100 ? ('Completed' as const) : (g.status === 'Completed' ? ('Active' as const) : g.status),
      completedAt: progress === 100 ? (g.completedAt || now) : undefined,
    };
  });

  return { projects, goals, history };
}

export function completeTaskInState(
  prev: AppState,
  taskId: string,
  generateId: () => string,
  now = Date.now()
): AppState {
  const target = prev.tasks.find((t) => t.id === taskId);
  if (!target || target.status === 'Completed' || target.status === 'Archived') return prev;

  const tasks = prev.tasks.map((t) =>
    t.id === taskId ? { ...t, status: 'Completed' as const, completedAt: now } : t
  );
  const nextState = ReflectionService.onTaskCompleted({ ...prev, tasks }, target);
  const { projects, goals, history } = recalculatePlanProgress(
    nextState,
    nextState.projects,
    tasks,
    nextState.history,
    now
  );

  history.push({
    id: generateId(),
    entityId: target.id,
    entityType: 'Task',
    title: target.title,
    completedAt: now,
  });

  return { ...nextState, tasks, projects, goals, history };
}

export function addStepToGoalInState(
  prev: AppState,
  goalId: string,
  rawTitle: string,
  generateId: () => string,
  now = Date.now()
): AppState {
  const title = rawTitle.trim();
  if (!title) return prev;

  const existing = prev.projects.find((p) => p.goalId === goalId && p.status !== 'Archived');
  const projectId = existing?.id || generateId();
  const projectsInput = existing
    ? prev.projects
    : [
        ...prev.projects,
        {
          id: projectId,
          goalId,
          title: prev.goals.find((g) => g.id === goalId)?.title || 'Steps',
          description: '',
          progress: 0,
          createdAt: now,
          status: 'Active' as const,
        },
      ];
  const tasks = [
    ...prev.tasks,
    {
      id: generateId(),
      projectId,
      title,
      status: 'Planned' as const,
      createdAt: now,
      priority: 'Normal' as const,
    },
  ];
  const { projects, goals } = recalculatePlanProgress(prev, projectsInput, tasks, undefined, now);
  return { ...prev, projects, tasks, goals };
}

export function archiveGoalInState(prev: AppState, goalId: string): AppState {
  const projectIds = new Set(prev.projects.filter((p) => p.goalId === goalId).map((p) => p.id));
  return {
    ...prev,
    goals: prev.goals.map((g) => (g.id === goalId ? { ...g, status: 'Archived' as const } : g)),
    projects: prev.projects.map((p) => (projectIds.has(p.id) ? { ...p, status: 'Archived' as const } : p)),
    tasks: prev.tasks.map((t) => (projectIds.has(t.projectId) ? { ...t, status: 'Archived' as const } : t)),
  };
}

export function deleteGoalFromState(prev: AppState, goalId: string): AppState {
  const projectIds = new Set(prev.projects.filter((p) => p.goalId === goalId).map((p) => p.id));
  return {
    ...prev,
    goals: prev.goals.filter((g) => g.id !== goalId),
    projects: prev.projects.filter((p) => p.goalId !== goalId),
    tasks: prev.tasks.filter((t) => !projectIds.has(t.projectId)),
    risks: (prev.risks || []).filter((r) => !r.relatedId || (r.relatedId !== goalId && !projectIds.has(r.relatedId))),
  };
}

export function archiveProjectInState(prev: AppState, projectId: string, now = Date.now()): AppState {
  const projectsInput = prev.projects.map((p) =>
    p.id === projectId ? { ...p, status: 'Archived' as const } : p
  );
  const tasks = prev.tasks.map((t) =>
    t.projectId === projectId ? { ...t, status: 'Archived' as const } : t
  );
  const { projects, goals } = recalculatePlanProgress(prev, projectsInput, tasks, undefined, now);
  return { ...prev, projects, tasks, goals };
}

export function deleteProjectFromState(prev: AppState, projectId: string, now = Date.now()): AppState {
  const projectsInput = prev.projects.filter((p) => p.id !== projectId);
  const tasks = prev.tasks.filter((t) => t.projectId !== projectId);
  const { projects, goals } = recalculatePlanProgress(prev, projectsInput, tasks, undefined, now);
  return {
    ...prev,
    projects,
    tasks,
    goals,
    risks: (prev.risks || []).filter((r) => r.relatedId !== projectId),
  };
}
