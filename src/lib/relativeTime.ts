const UNIT_MS: Record<string, number> = {
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 7 * 86_400_000,
  wk: 7 * 86_400_000,
  wks: 7 * 86_400_000,
  week: 7 * 86_400_000,
  weeks: 7 * 86_400_000,
};

const FROM_NOW_RE =
  /\b(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w)\s+from\s+now\b/i;

const IN_AFTER_RE =
  /\b(?:in|after)\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?)\b|\b(?:in|after)\s+(\d+(?:\.\d+)?)(s|m|h|d|w)\b/i;

const HALF_OR_ONE_RE =
  /\b(?:(?:in|after)\s+(?:(half\s+an?\s+hour)|(an?\s+(?:hour|minute|day|week)))|(?:(half\s+an?\s+hour)|(an?\s+(?:hour|minute|day|week)))\s+from\s+now)\b/i;

/** Formats a timestamp as a concise day + local clock label. */
export function formatDeadlineClockLabel(at: number, now = new Date()): string {
  const target = new Date(at);
  const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startTarget - startNow) / 86_400_000);
  const dayLabel =
    diffDays === 0
      ? 'today'
      : diffDays === 1
      ? 'tomorrow'
      : target.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const clock = target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${dayLabel} at ${clock}`;
}

/**
 * Parses relative deadlines such as "12 minutes from now", "in 15 mins",
 * "in 2h", or "after 1 hour" into a concrete future timestamp.
 */
export function parseRelativeDeadline(text: string, now = new Date()): { at: number; label: string } | null {
  let deltaMs = 0;

  const fromNow = text.match(FROM_NOW_RE);
  if (fromNow) {
    const amount = Number(fromNow[1]);
    const unitMs = UNIT_MS[fromNow[2].toLowerCase()];
    if (Number.isFinite(amount) && amount > 0 && unitMs) {
      deltaMs = Math.round(amount * unitMs);
    }
  }

  if (!deltaMs) {
    const inAfter = text.match(IN_AFTER_RE);
    if (inAfter) {
      const amount = Number(inAfter[1] ?? inAfter[3]);
      const unitKey = (inAfter[2] ?? inAfter[4] ?? '').toLowerCase();
      const unitMs = UNIT_MS[unitKey];
      if (Number.isFinite(amount) && amount > 0 && unitMs) {
        deltaMs = Math.round(amount * unitMs);
      }
    }
  }

  if (!deltaMs) {
    const wordy = text.match(HALF_OR_ONE_RE);
    if (wordy) {
      if (wordy[1] || wordy[3]) {
        deltaMs = 30 * 60_000;
      } else {
        const unit = (wordy[2] || wordy[4] || '').replace(/^an?\s+/i, '').toLowerCase();
        deltaMs = UNIT_MS[unit] || 0;
      }
    }
  }

  if (!deltaMs || deltaMs <= 0) return null;
  const at = now.getTime() + Math.max(1_000, deltaMs);
  return { at, label: formatDeadlineClockLabel(at, now) };
}

/** Removes relative deadline phrases so task and goal titles stay crisp. */
export function stripRelativeTimePhrases(text: string): string {
  return text
    .replace(/\b(?:by|for|at|around|before)?\s*,?\s*\d+(?:\.\d+)?\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w)\s+from\s+now\b/gi, '')
    .replace(/\b(?:in|after)\s+\d+(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?)\b/gi, '')
    .replace(/\b(?:in|after)\s+\d+(?:\.\d+)?(?:s|m|h|d|w)\b/gi, '')
    .replace(HALF_OR_ONE_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Safely coerces an AI-provided timestamp or ISO string into epoch ms, or undefined if invalid. */
export function parseDeadlineTimestamp(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  return undefined;
}

/**
 * Normalizes AI-returned newTasks timestamps and attaches a locally parsed relative
 * deadline onto the final task when the model omitted all deadlines.
 */
export function normalizeAddedTasks<T extends { id?: string; createdAt?: unknown; deadlineAt?: unknown }>(
  rawTasks: T[] | undefined,
  existingTaskIds: Set<string>,
  fallbackPrompt: string,
  now = new Date(),
): Array<Omit<T, 'createdAt' | 'deadlineAt'> & { createdAt: number; deadlineAt?: number }> {
  const mapped = (rawTasks || [])
    .filter((nt) => !nt.id || !existingTaskIds.has(nt.id))
    .map((nt) => ({
      ...nt,
      createdAt: parseDeadlineTimestamp(nt.createdAt) ?? now.getTime(),
      deadlineAt: parseDeadlineTimestamp(nt.deadlineAt),
    }));
  const relDeadlineAt = parseRelativeDeadline(fallbackPrompt, now)?.at;
  const hasAnyDeadline = mapped.some((task) => typeof task.deadlineAt === 'number' && Number.isFinite(task.deadlineAt));
  if (!hasAnyDeadline && relDeadlineAt && mapped.length > 0) {
    return mapped.map((task, idx) => (idx === mapped.length - 1 ? { ...task, deadlineAt: relDeadlineAt } : task));
  }
  return mapped;
}

