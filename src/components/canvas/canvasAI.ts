import { generateAIResponse } from '../../lib/ai';
import { confidentialityReply, sanitizeConfidentialOutput } from '../../ai/confidentialityGuard';
import { tidyOcr } from '../../orb/magicPencil';
import type { AppState } from '../../types';
import { RectBox } from './canvasInk';
import { isSensitiveWindowInfo, MAX_CANVAS_EXPORT_PX } from './canvasSecurity';
import type { BoardBackdrop, TextElement } from './drawingTypes';

export type CanvasAiIntent = 'explain' | 'diagram' | 'notes';

export interface CanvasCaptureResult {
  ok: boolean;
  imageDataUrl?: string;
  hasScreenUnderneath: boolean;
  ocrText: string;
  foregroundApp?: string;
  foregroundTitle?: string;
  projectBrief?: string;
  redacted?: boolean;
  error?: string;
}

export interface CanvasAiResult {
  ok: boolean;
  intent: CanvasAiIntent;
  title: string;
  summary: string;
  visual?: string;
  code?: string;
  rawMarkdown: string;
  ocrUsed: string;
  foregroundApp?: string;
  redacted?: boolean;
  error?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode captured screen image.'));
    img.src = src;
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(fallbackMessage)), ms);
    }),
  ]);
}

function downscaleForVision(canvas: HTMLCanvasElement, maxEdge = 1280): string {
  const w = canvas.width;
  const h = canvas.height;
  const longest = Math.max(w, h);
  if (longest <= maxEdge) {
    return canvas.toDataURL('image/png');
  }
  const ratio = maxEdge / longest;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(w * ratio));
  out.height = Math.max(1, Math.round(h * ratio));
  const ctx = out.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function backdropFillForExport(backdrop: BoardBackdrop): string | null {
  if (backdrop === 'whiteboard') return '#f8f6f0';
  if (backdrop === 'blackboard') return '#0f1117';
  if (backdrop === 'dim') return 'rgba(0, 0, 0, 0.45)';
  return null;
}

/**
 * Composites FloatGPT's high-DPI ink canvas onto either the live desktop pixels underneath
 * (in Electron when screen-visible) or the chosen board backdrop (Whiteboard/Blackboard/Web).
 */
export async function captureCompositeCanvas(params: {
  staticCanvas: HTMLCanvasElement;
  rect: RectBox;
  dpr: number;
  backdrop: BoardBackdrop;
  includeDesktopScreen?: boolean;
  enforcePrivacy?: boolean;
}): Promise<CanvasCaptureResult> {
  const { staticCanvas, rect, dpr, backdrop, includeDesktopScreen = true, enforcePrivacy = true } = params;

  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const cssX = Math.max(0, Math.min(vw - 1, Math.round(rect.x)));
  const cssY = Math.max(0, Math.min(vh - 1, Math.round(rect.y)));
  const cssW = Math.max(1, Math.min(vw - cssX, Math.round(rect.width)));
  const cssH = Math.max(1, Math.min(vh - cssY, Math.round(rect.height)));

  const screenVisible = backdrop === 'transparent' || backdrop === 'dim';
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

  let foregroundApp = '';
  let foregroundTitle = '';
  let projectBrief = '';

  if (screenVisible && includeDesktopScreen && api?.desktopContext?.glance) {
    try {
      const glance = await withTimeout(
        api.desktopContext.glance({ includeScreenshot: false, includeFolder: true }),
        5000,
        'Desktop check timed out.',
      );
      if (glance?.foreground) {
        foregroundApp = String(glance.foreground.app || '').trim();
        foregroundTitle = String(glance.foreground.title || '').trim();
      }
      if (glance?.folder?.projectBrief) {
        projectBrief = String(glance.folder.projectBrief).slice(0, 1200);
      }
      if (enforcePrivacy && (glance?.redacted || isSensitiveWindowInfo(foregroundTitle, foregroundApp))) {
        return {
          ok: false,
          hasScreenUnderneath: false,
          ocrText: '',
          foregroundApp,
          foregroundTitle,
          redacted: true,
          error: 'Sensitive window detected (password, bank, OTP, or private browser). Switch to Whiteboard mode or close the sensitive tab first.',
        };
      }
    } catch {
      // Non-fatal: captureRegion also checks enforcePrivacy directly in main process.
    }
  }

  let bgImage: HTMLImageElement | null = null;
  let cropX = cssX;
  let cropY = cssY;
  let cropW = cssW;
  let cropH = cssH;

  if (screenVisible && includeDesktopScreen && api?.captureRegion) {
    try {
      const region = await withTimeout(
        api.captureRegion({
          x: cssX,
          y: cssY,
          width: cssW,
          height: cssH,
          ocr: false,
          enforcePrivacy,
        }),
        10000,
        'Screen capture timed out.',
      );
      if (region?.redacted) {
        return {
          ok: false,
          hasScreenUnderneath: false,
          ocrText: '',
          foregroundApp,
          foregroundTitle,
          redacted: true,
          error: region.error || 'Screen capture blocked on sensitive window for privacy.',
        };
      }
      if (region?.ok && region.image) {
        bgImage = await loadImage(region.image);
        cropX = Math.max(0, region.originX ?? cssX);
        cropY = Math.max(0, region.originY ?? cssY);
        cropW = Math.max(1, region.cropWidth ?? cssW);
        cropH = Math.max(1, region.cropHeight ?? cssH);
      }
    } catch {
      // Fall back cleanly to ink-only composite if OS capture fails.
    }
  }

  const outScale = Math.min(dpr, MAX_CANVAS_EXPORT_PX / Math.max(cropW, cropH));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.max(1, Math.round(cropW * outScale));
  outCanvas.height = Math.max(1, Math.round(cropH * outScale));
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return {
      ok: false,
      hasScreenUnderneath: false,
      ocrText: '',
      error: 'Unable to initialize export canvas context.',
    };
  }

  if (bgImage) {
    ctx.drawImage(bgImage, 0, 0, outCanvas.width, outCanvas.height);
    if (backdrop === 'dim') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    }
  } else {
    const fill = backdropFillForExport(backdrop);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    }
  }

  const srcX = Math.max(0, Math.round(cropX * dpr));
  const srcY = Math.max(0, Math.round(cropY * dpr));
  const srcW = Math.max(1, Math.min(staticCanvas.width - srcX, Math.round(cropW * dpr)));
  const srcH = Math.max(1, Math.min(staticCanvas.height - srcY, Math.round(cropH * dpr)));
  if (srcW > 0 && srcH > 0) {
    ctx.drawImage(staticCanvas, srcX, srcY, srcW, srcH, 0, 0, outCanvas.width, outCanvas.height);
  }

  let ocrText = '';
  if (api?.ocrImage) {
    try {
      const read = await withTimeout(api.ocrImage(outCanvas.toDataURL('image/png')), 8000, 'OCR timed out.');
      ocrText = tidyOcr(read?.ocrText || '');
    } catch {
      ocrText = '';
    }
  }

  return {
    ok: true,
    imageDataUrl: downscaleForVision(outCanvas, 1280),
    hasScreenUnderneath: Boolean(bgImage),
    ocrText,
    foregroundApp,
    foregroundTitle,
    projectBrief,
  };
}

function collectNotesInRect(texts: TextElement[], rect: RectBox): string[] {
  return texts
    .filter(
      (t) =>
        t.x >= rect.x - 40 &&
        t.x <= rect.x + rect.width + 40 &&
        t.y >= rect.y - 40 &&
        t.y <= rect.y + rect.height + 40,
    )
    .map((t) => t.text.trim())
    .filter(Boolean);
}

function extractTagBlock(text: string, tags: string[]): { block: string; rest: string } {
  for (const tag of tags) {
    const fenced = new RegExp(`\`\`\`${tag}\\s*([\\s\\S]*?)\`\`\``, 'i');
    const fencedMatch = text.match(fenced);
    if (fencedMatch) {
      return {
        block: fencedMatch[1].trim(),
        rest: text.replace(fencedMatch[0], '').trim(),
      };
    }
    const inline = new RegExp(`\\[${tag}\\]([\\s\\S]*?)(?=\\n\\n|$)`, 'i');
    const inlineMatch = text.match(inline);
    if (inlineMatch) {
      const fullTag = `[${tag.toUpperCase()}] ${inlineMatch[1].trim()}`;
      return {
        block: fullTag,
        rest: text.replace(inlineMatch[0], '').trim(),
      };
    }
  }
  return { block: '', rest: text };
}

function extractCodeFence(text: string): { code: string; rest: string } {
  const match = text.match(/```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)```/);
  if (!match) return { code: '', rest: text };
  return {
    code: match[1].trim(),
    rest: text.replace(match[0], '').trim(),
  };
}

export async function analyzeCanvasRegion(params: {
  appState: AppState;
  staticCanvas: HTMLCanvasElement;
  dpr: number;
  rect: RectBox;
  backdrop: BoardBackdrop;
  texts: TextElement[];
  intent: CanvasAiIntent;
  customQuestion?: string;
}): Promise<CanvasAiResult> {
  const { appState, staticCanvas, dpr, rect, backdrop, texts, intent, customQuestion } = params;

  const noteLines = collectNotesInRect(texts, rect);
  const capture = await captureCompositeCanvas({
    staticCanvas,
    rect,
    dpr,
    backdrop,
    includeDesktopScreen: true,
    enforcePrivacy: true,
  });

  if (!capture.ok || !capture.imageDataUrl) {
    return {
      ok: false,
      intent,
      title: intent === 'diagram' ? 'Sketch to Blueprint' : intent === 'notes' ? 'Clean Notes' : 'Canvas AI Insight',
      summary: '',
      rawMarkdown: '',
      ocrUsed: '',
      redacted: capture.redacted,
      error: capture.error || 'Nothing could be captured.',
    };
  }

  const combinedTextHints = [noteLines.join('\n'), capture.ocrText].filter(Boolean).join('\n').trim();
  if (combinedTextHints) {
    const blocked = confidentialityReply(combinedTextHints);
    if (blocked) {
      return {
        ok: true,
        intent,
        title: 'Protected Topic',
        summary: blocked,
        rawMarkdown: blocked,
        ocrUsed: '',
      };
    }
  }

  const contextLines: string[] = [];
  if (capture.foregroundApp || capture.foregroundTitle) {
    contextLines.push(`Active App: ${capture.foregroundApp || 'Screen'} — ${capture.foregroundTitle || ''}`.trim());
  }
  if (capture.projectBrief) {
    contextLines.push(`Workspace Context:\n${capture.projectBrief}`);
  }
  if (noteLines.length > 0) {
    contextLines.push(`On-Screen Typed Canvas Notes:\n${noteLines.join('\n')}`);
  }
  if (capture.ocrText) {
    contextLines.push(`Visible OCR Text:\n${capture.ocrText.slice(0, 2200)}`);
  }

  let directive = '';
  if (intent === 'diagram') {
    directive =
      'Convert the user sketch/annotations in this image into a clean structured architecture/workflow diagram and actionable implementation blueprint. ' +
      'Include one `[ARCH] A -> B -> C` flow line if components or steps exist, plus a concise ``` code block if this is over a code editor.';
  } else if (intent === 'notes') {
    directive =
      'Organize ONLY the marked, handwritten, or highlighted content inside this crop into clean study/action notes with short bullets and next steps.';
  } else {
    directive =
      customQuestion?.trim() ||
      'Focus specifically on what is circled, underlined, sketched, or framed inside this crop. Explain its exact meaning, fix any code/math bug directly, and skip unrelated ambient UI around the border. Include an `[ARCH]`/`[GRAPH]` line or ``` code block if helpful.';
  }

  const prompt = [
    '[FLOATGPT_DESKTOP_GLANCE]',
    `Canvas Ghost Studio Task (${intent.toUpperCase()}):`,
    directive,
    contextLines.length ? `\nContext:\n${contextLines.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateAIResponse(
    appState,
    prompt,
    [{ name: 'canvas-snip.png', mimeType: 'image/png', data: capture.imageDataUrl }],
    false,
    { skipHistory: true },
  );

  const safeText = sanitizeConfidentialOutput(String(response?.message || '').trim());
  if (!safeText) {
    return {
      ok: false,
      intent,
      title: 'Canvas AI Insight',
      summary: '',
      rawMarkdown: '',
      ocrUsed: combinedTextHints,
      error: 'AI returned an empty response. Try framing a clearer region.',
    };
  }

  const { block: archOrGraph, rest: withoutDiag } = extractTagBlock(safeText, ['ARCH', 'SKETCH', 'GRAPH']);
  const { code, rest: cleanedSummary } = extractCodeFence(withoutDiag);

  return {
    ok: true,
    intent,
    title:
      intent === 'diagram'
        ? 'Sketch -> Architecture / Code'
        : intent === 'notes'
          ? 'Structured Screen Notes'
          : 'Canvas AI Insight',
    summary: cleanedSummary || safeText,
    visual: archOrGraph || undefined,
    code: code || undefined,
    rawMarkdown: safeText,
    ocrUsed: combinedTextHints,
    foregroundApp: capture.foregroundApp,
  };
}
