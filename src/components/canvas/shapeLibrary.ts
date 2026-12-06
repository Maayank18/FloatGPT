import type { AppState } from '../../types';
import { sanitizeSvgPath } from './canvasSecurity';
import type { ShapeType } from './drawingTypes';

export interface ShapePreset {
  type: ShapeType;
  label: string;
  keywords: string[];
  category: 'Basic' | 'Diagram' | 'UI & Icons';
  /** Normalized SVG path inside 0 0 100 100 coordinate box. */
  svgPath?: string;
}

export const SHAPE_CATALOG: ShapePreset[] = [
  // Basic
  { type: 'rectangle', label: 'Rectangle', keywords: ['box', 'rect', 'square', 'frame'], category: 'Basic' },
  { type: 'rounded_rect', label: 'Card / Rounded', keywords: ['pill', 'card', 'rounded', 'node', 'badge'], category: 'Basic', svgPath: 'M 14 4 H 86 A 10 10 0 0 1 96 14 V 86 A 10 10 0 0 1 86 96 H 14 A 10 10 0 0 1 4 86 V 14 A 10 10 0 0 1 14 4 Z' },
  { type: 'circle', label: 'Circle / Oval', keywords: ['ellipse', 'ring', 'dot', 'round'], category: 'Basic' },
  { type: 'triangle', label: 'Triangle', keywords: ['pyramid', 'delta', 'warning'], category: 'Basic' },
  { type: 'right_triangle', label: 'Right Triangle', keywords: ['slope', 'corner', 'wedge'], category: 'Basic', svgPath: 'M 8 8 V 92 H 92 Z' },
  { type: 'diamond', label: 'Diamond', keywords: ['rhombus', 'decision', 'if'], category: 'Basic' },
  { type: 'pentagon', label: 'Pentagon', keywords: ['5', 'polygon', 'house'], category: 'Basic', svgPath: 'M 50 5 L 95 38 L 78 93 L 22 93 L 5 38 Z' },
  { type: 'hexagon', label: 'Hexagon', keywords: ['hex', 'api', 'service', '6', 'polygon'], category: 'Basic', svgPath: 'M 50 4 L 93 27 L 93 73 L 50 96 L 7 73 L 7 27 Z' },
  { type: 'octagon', label: 'Octagon', keywords: ['stop', '8', 'sign'], category: 'Basic', svgPath: 'M 30 5 H 70 L 95 30 V 70 L 70 95 H 30 L 5 70 V 30 Z' },
  { type: 'star', label: 'Star', keywords: ['favorite', 'rating', 'spark'], category: 'Basic' },
  { type: 'line', label: 'Line', keywords: ['straight', 'rule', 'divider'], category: 'Basic' },
  { type: 'dashed_line', label: 'Dashed Line', keywords: ['dotted', 'separator'], category: 'Basic' },
  { type: 'arrow', label: 'Arrow', keywords: ['pointer', 'flow', 'next'], category: 'Basic' },
  { type: 'double_arrow', label: '2-Way Arrow', keywords: ['bidirectional', 'sync', 'swap'], category: 'Basic' },
  { type: 'curved_arrow', label: 'Curved Arrow', keywords: ['arc', 'loop', 'turn'], category: 'Basic' },

  // Diagram / Architecture
  { type: 'database', label: 'Database', keywords: ['cylinder', 'db', 'sql', 'storage', 'mongo', 'postgres'], category: 'Diagram', svgPath: 'M 14 20 A 36 12 0 1 1 86 20 A 36 12 0 1 1 14 20 M 14 20 V 80 A 36 12 0 0 0 86 80 V 20 M 14 50 A 36 12 0 0 0 86 50' },
  { type: 'cube', label: '3D Cube', keywords: ['3d', 'container', 'docker', 'module', 'block'], category: 'Diagram', svgPath: 'M 50 6 L 90 28 V 72 L 50 94 L 10 72 V 28 Z M 10 28 L 50 50 L 90 28 M 50 50 V 94' },
  { type: 'server', label: 'Server Stack', keywords: ['rack', 'backend', 'cluster', 'machine'], category: 'Diagram', svgPath: 'M 10 10 H 90 V 34 H 10 Z M 10 40 H 90 V 64 H 10 Z M 10 70 H 90 V 94 H 10 Z M 22 22 H 30 M 22 52 H 30 M 22 82 H 30' },
  { type: 'browser', label: 'App Window', keywords: ['web', 'ui', 'screen', 'mockup', 'page'], category: 'Diagram', svgPath: 'M 6 12 H 94 V 88 H 6 Z M 6 30 H 94 M 18 21 H 22 M 28 21 H 32 M 38 21 H 42' },
  { type: 'phone', label: 'Mobile Phone', keywords: ['iphone', 'android', 'device', 'mobile'], category: 'Diagram', svgPath: 'M 26 6 H 74 A 6 6 0 0 1 80 12 V 88 A 6 6 0 0 1 74 94 H 26 A 6 6 0 0 1 20 88 V 12 A 6 6 0 0 1 26 6 Z M 42 84 H 58 M 20 20 H 80 M 20 76 H 80' },
  { type: 'document', label: 'Document', keywords: ['file', 'note', 'pdf', 'spec'], category: 'Diagram', svgPath: 'M 18 6 H 66 L 84 24 V 94 H 18 Z M 66 6 V 24 H 84 M 30 44 H 72 M 30 60 H 72 M 30 76 H 58' },
  { type: 'folder', label: 'Folder', keywords: ['directory', 'dir', 'repo'], category: 'Diagram', svgPath: 'M 8 20 H 38 L 48 32 H 92 V 86 H 8 Z' },
  { type: 'cloud', label: 'Cloud', keywords: ['aws', 'gcp', 'azure', 'internet'], category: 'Diagram' },
  { type: 'speech_bubble', label: 'Callout', keywords: ['comment', 'chat', 'bubble', 'caption'], category: 'Diagram' },
  { type: 'bracket', label: 'Brace / Bracket', keywords: ['group', 'curly', 'note'], category: 'Diagram', svgPath: 'M 68 8 C 46 8 46 22 46 38 C 46 46 36 50 26 50 C 36 50 46 54 46 62 C 46 78 46 92 68 92' },

  // UI & Expression
  { type: 'shield', label: 'Shield', keywords: ['security', 'auth', 'guard', 'firewall'], category: 'UI & Icons', svgPath: 'M 50 6 L 88 20 V 50 C 88 73 71 88 50 95 C 29 88 12 73 12 50 V 20 Z' },
  { type: 'lock', label: 'Lock', keywords: ['private', 'key', 'secret', 'secure'], category: 'UI & Icons', svgPath: 'M 20 44 H 80 V 92 H 20 Z M 32 44 V 28 A 18 18 0 0 1 68 28 V 44 M 50 64 V 74' },
  { type: 'user', label: 'User / Person', keywords: ['avatar', 'profile', 'actor', 'customer'], category: 'UI & Icons', svgPath: 'M 50 12 A 16 16 0 1 1 49.9 12 Z M 18 90 C 18 68 32 58 50 58 C 68 58 82 68 82 90' },
  { type: 'heart', label: 'Heart', keywords: ['love', 'like', 'health'], category: 'UI & Icons', svgPath: 'M 50 88 C 20 68 8 48 8 30 C 8 16 19 8 31 8 C 40 8 47 13 50 21 C 53 13 60 8 69 8 C 81 8 92 16 92 30 C 92 48 80 68 50 88 Z' },
  { type: 'bolt', label: 'Lightning Bolt', keywords: ['zap', 'fast', 'power', 'trigger', 'event'], category: 'UI & Icons', svgPath: 'M 56 6 L 18 54 H 48 L 42 94 L 82 44 H 52 Z' },
  { type: 'check', label: 'Checkmark', keywords: ['tick', 'done', 'pass', 'approve', 'ok'], category: 'UI & Icons', svgPath: 'M 14 54 L 38 78 L 86 22' },
  { type: 'cross', label: 'Cross / X', keywords: ['wrong', 'close', 'reject', 'cancel'], category: 'UI & Icons', svgPath: 'M 18 18 L 82 82 M 82 18 L 18 82' },
];

/** Extra instant offline icon paths triggered when typed into the shape prompt. */
const QUICK_TYPED_VECTOR_MAP: Record<string, string> = {
  house: 'M 10 48 L 50 10 L 90 48 M 22 40 V 88 H 78 V 40 M 42 88 V 62 H 58 V 88',
  home: 'M 10 48 L 50 10 L 90 48 M 22 40 V 88 H 78 V 40 M 42 88 V 62 H 58 V 88',
  clock: 'M 50 8 A 42 42 0 1 1 49.9 8 Z M 50 26 V 52 L 68 62',
  time: 'M 50 8 A 42 42 0 1 1 49.9 8 Z M 50 26 V 52 L 68 62',
  search: 'M 42 12 A 30 30 0 1 1 41.9 12 Z M 64 64 L 88 88',
  magnifier: 'M 42 12 A 30 30 0 1 1 41.9 12 Z M 64 64 L 88 88',
  mail: 'M 10 22 H 90 V 78 H 10 Z M 10 24 L 50 56 L 90 24',
  email: 'M 10 22 H 90 V 78 H 10 Z M 10 24 L 50 56 L 90 24',
  envelope: 'M 10 22 H 90 V 78 H 10 Z M 10 24 L 50 56 L 90 24',
  bell: 'M 24 68 H 76 L 70 54 V 38 A 20 20 0 0 0 30 38 V 54 Z M 42 74 A 8 8 0 0 0 58 74 M 50 10 V 18',
  calendar: 'M 12 22 H 88 V 88 H 12 Z M 12 40 H 88 M 32 10 V 28 M 68 10 V 28',
  flag: 'M 20 12 V 90 M 20 14 H 82 L 70 32 L 82 50 H 20',
  bookmark: 'M 24 10 H 76 V 90 L 50 70 L 24 90 Z',
  code: 'M 34 26 L 10 50 L 34 74 M 66 26 L 90 50 L 66 74 M 56 20 L 44 80',
  terminal: 'M 10 16 H 90 V 84 H 10 Z M 24 38 L 40 50 L 24 62 M 48 64 H 70',
  bulb: 'M 50 10 A 26 26 0 0 0 34 56 V 70 H 66 V 56 A 26 26 0 0 0 50 10 Z M 38 78 H 62 M 42 86 H 58',
  lightbulb: 'M 50 10 A 26 26 0 0 0 34 56 V 70 H 66 V 56 A 26 26 0 0 0 50 10 Z M 38 78 H 62 M 42 86 H 58',
  crown: 'M 12 76 L 18 30 L 38 52 L 50 22 L 62 52 L 82 30 L 88 76 Z',
  rocket: 'M 50 8 C 68 24 72 48 62 72 H 38 C 28 48 32 24 50 8 Z M 38 58 L 20 74 H 36 M 62 58 L 80 74 H 64 M 44 82 L 50 94 L 56 82',
  sun: 'M 50 30 A 20 20 0 1 1 49.9 30 Z M 50 8 V 20 M 50 80 V 92 M 8 50 H 20 M 80 50 H 92 M 20 20 L 29 29 M 71 71 L 80 80 M 80 20 L 71 29 M 29 71 L 20 80',
  moon: 'M 64 14 A 34 34 0 1 0 86 68 A 26 26 0 1 1 64 14 Z',
  pin: 'M 50 10 A 24 24 0 0 1 74 34 C 74 54 50 90 50 90 C 50 90 26 54 26 34 A 24 24 0 0 1 50 10 Z M 50 28 A 7 7 0 1 1 49.9 28 Z',
  gear: 'M 50 32 A 18 18 0 1 1 49.9 32 Z M 50 8 V 18 M 50 82 V 92 M 8 50 H 18 M 82 50 H 92 M 20 20 L 28 28 M 72 72 L 80 80 M 80 20 L 72 28 M 28 72 L 20 80',
  plus: 'M 50 14 V 86 M 14 50 H 86',
  laptop: 'M 18 20 H 82 V 66 H 18 Z M 8 66 H 92 L 86 80 H 14 Z',
  camera: 'M 12 30 H 32 L 40 18 H 60 L 68 30 H 88 V 82 H 12 Z M 50 42 A 14 14 0 1 1 49.9 42 Z',
};

export function findInstantTypedVector(query: string): { label: string; path: string } | null {
  const norm = query.trim().toLowerCase();
  if (!norm) return null;
  if (QUICK_TYPED_VECTOR_MAP[norm]) {
    return { label: norm[0].toUpperCase() + norm.slice(1), path: QUICK_TYPED_VECTOR_MAP[norm] };
  }
  const key = Object.keys(QUICK_TYPED_VECTOR_MAP).find((k) => norm.includes(k) || k.includes(norm));
  if (key) {
    return { label: key[0].toUpperCase() + key.slice(1), path: QUICK_TYPED_VECTOR_MAP[key] };
  }
  return null;
}

export function searchShapePresets(query: string): ShapePreset[] {
  const q = query.trim().toLowerCase();
  if (!q) return SHAPE_CATALOG;
  return SHAPE_CATALOG.filter((item) => {
    if (item.label.toLowerCase().includes(q)) return true;
    if (item.type.toLowerCase().includes(q)) return true;
    return item.keywords.some((kw) => kw.includes(q));
  });
}

export async function generateCustomShapePath(
  prompt: string,
  appState: AppState,
): Promise<{ ok: boolean; label: string; path?: string; error?: string }> {
  const clean = prompt.trim().slice(0, 60);
  if (!clean) return { ok: false, label: '', error: 'Type a shape name first.' };

  const instant = findInstantTypedVector(clean);
  if (instant) {
    return { ok: true, label: instant.label, path: instant.path };
  }

  try {
    const { generateAIResponse } = await import('../../lib/ai');
    const sysPrompt =
      `Generate a clean minimalist vector icon SVG path string in a 0 0 100 100 viewBox representing: "${clean}". ` +
      'Rules: Reply ONLY with the raw SVG path `d` value starting with M (e.g. M 20 20 L 80 50 Z). Use padding 8..92. No markdown, no explanations, no XML tags.';
    const res = await generateAIResponse(appState, sysPrompt, undefined, false, { skipHistory: true });
    let raw = String(res?.message || '').trim();
    const dAttr = raw.match(/\bd\s*=\s*["']([^"']+)["']/i);
    if (dAttr) raw = dAttr[1];
    raw = raw.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
    const mMatch = raw.match(/[Mm][0-9.,\s+\-MmLlHhVvCcSsQqTtAaZz]+/);
    const candidate = sanitizeSvgPath(mMatch ? mMatch[0] : raw);
    if (!candidate) {
      return {
        ok: false,
        label: clean,
        error: `Could not synthesize "${clean}". Try another keyword or configure an AI model.`,
      };
    }
    return {
      ok: true,
      label: clean[0].toUpperCase() + clean.slice(1),
      path: candidate,
    };
  } catch (err) {
    return {
      ok: false,
      label: clean,
      error: err instanceof Error ? err.message : 'Shape generation failed.',
    };
  }
}
