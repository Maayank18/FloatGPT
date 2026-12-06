import { detectLocalOsIntent } from '../platform/osLaunch';
import { detectSystemDiagIntent } from '../platform/osDiagnostics';
import { detectMediaIntent } from '../platform/osMedia';
import { normalizeUtterance } from '../platform/naturalLanguage';
import { CONFIDENTIALITY_RULE } from '../ai/confidentialityGuard';

export type GlanceIntent = {
  wantsGlance: boolean;
  wantsVisual: boolean;
  wantsFolder: boolean;
};

/**
 * True when the user is asking about the live desktop / front window / screen,
 * not launching apps or sending messages.
 */
export function detectGlanceIntent(raw: string): GlanceIntent {
  const text = normalizeUtterance(raw);
  const lower = text;

  if (/\b(send|schedule)\b/i.test(lower) && /\bto\s+/i.test(lower)) {
    return { wantsGlance: false, wantsVisual: false, wantsFolder: false };
  }

  if (detectLocalOsIntent(text) || detectSystemDiagIntent(text) || detectMediaIntent(raw)) {
    return { wantsGlance: false, wantsVisual: false, wantsFolder: false };
  }

  const screenQuestion =
    /\b(screen|display|monitor)\b/.test(lower) &&
    /\b(what|which|where|current|currently|on|see|seeing|looking|show|tell|happening|behind|am)\b/.test(lower);
  const visual =
    screenQuestion ||
    /\b(what (do|can) you see|what'?s on (my |the )?(screen|display)|on (my |the )?screen|on what screen|what screen|which screen|this (post|tweet|page|tab|article|video)|explain (this|that)|meaning of (this|that)|what is this|glance|what am i (on|looking at|doing)|happening (in the |on the )?(background|screen))\b/i.test(
      lower
    ) || /\bexplain\b.+\b(one line|in (a )?line)\b/i.test(lower);

  const projectBrief =
    /\b(project|repo|repository|codebase|workspace)\b/.test(lower) &&
    /\b(brief|summary|summarize|understand|explain|overview|describe|about|what is)\b/.test(lower);

  const folder =
    projectBrief ||
    /\b(folder|folders|files|desktop|explorer|finder|what'?s (in|on) (this|the|my) (folder|directory|desktop)|things present|what is present|what'?s here|what'?s behind)\b/i.test(
      lower
    );

  const background =
    /\b(background|behind me|in front|what'?s open|which (app|window|tab)|active window)\b/i.test(lower);

  const wantsGlance = visual || folder || background;
  return {
    wantsGlance,
    wantsVisual: visual || (background && !folder),
    wantsFolder: folder || /\bdesktop\b/i.test(lower) || /\bbackground\b/i.test(lower),
  };
}

export function buildGlancePromptBlock(packet: {
  foreground?: { app?: string; process?: string; title?: string; host?: string | null };
  openWindows?: string[];
  folder?: { path?: string; items?: string[]; projectBrief?: string } | null;
  redacted?: boolean;
  lookedAtSelf?: boolean;
  hasScreenshot?: boolean;
  ocrText?: string;
  ask?: string;
}): string {
  const fg = packet.foreground || {};
  const windows = (packet.openWindows || []).filter(Boolean).slice(0, 8);
  const lines = [
    '[FLOATGPT_DESKTOP_GLANCE]',
    'This is a live reading of the user\'s screen behind the FloatGPT orb. You DO have this display. Never say you lack visibility or cannot see their screen.',
    `Front window: ${fg.app || fg.process || 'unknown'} — ${fg.title || '(none)'}`,
  ];
  if (windows.length) lines.push(`Other open windows: ${windows.join(' | ')}`);
  if (fg.host) lines.push(`Likely site: ${fg.host}`);
  const aboutProblem = /\b(problem|question|leetcode|asking|mean|explain|why|solve)\b/i.test(packet.ask || '');
  if (packet.hasScreenshot) {
    lines.push('A screenshot of the real screen is attached. FloatGPT was excluded from the capture.');
    if (!aboutProblem) lines.push('Say what the main window is, in a few sentences. Do not transcribe the page.');
  } else if (packet.lookedAtSelf) {
    lines.push('The foreground window was still FloatGPT and no screenshot was captured. Say you could not see the screen behind the orb.');
  } else if (fg.title || fg.app) {
    lines.push('Answer from these window titles. Do not say you cannot see the screen.');
  }
  if (packet.ocrText && packet.ocrText.trim()) {
    lines.push('\n[Visible Screen Content / Code / Question extracted via local OCR]:');
    lines.push('"""');
    lines.push(packet.ocrText.trim().slice(0, 3500));
    lines.push('"""');
  }
  if (packet.folder?.path) {
    const items = (packet.folder.items || []).slice(0, 40).join(', ');
    lines.push(`Open folder: ${packet.folder.path}`);
    lines.push(`Items: ${items || '(empty)'}`);
    if (packet.folder.projectBrief) {
      lines.push(`\n[Open Project Metadata & README excerpt]:\n${packet.folder.projectBrief}`);
    }
  }
  if (packet.redacted) {
    lines.push('Screenshot skipped: window title looked sensitive (password/bank/incognito).');
  }
  lines.push(aboutProblem
    ? 'Explain the problem shown on the screen. Two or three plain sentences. Name the result the person must return. Do not copy the statement, the examples, the constraints, or the variable names. Do not name the other apps.'
    : 'If an editor and a browser are both visible and the user asked what is open, name both. Otherwise answer in a few sentences and do not transcribe the page.');
  lines.push(CONFIDENTIALITY_RULE);
  return lines.join('\n');
}

export function formatLocalFolderReply(packet: {
  foreground?: { app?: string; title?: string; host?: string | null };
  folder?: { path?: string; items?: string[] } | null;
}): string | null {
  if (!packet.folder?.path) return null;
  const items = packet.folder.items || [];
  const fg = packet.foreground?.title || packet.foreground?.app || 'File Explorer';
  const list = items.length
    ? items.map((n) => `- ${n}`).join('\n')
    : '_Empty folder_';
  return `*Looked at: ${fg}*\n\n**${packet.folder.path}**\n\n${list}`;
}
