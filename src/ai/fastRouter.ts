/**
 * Fast Intent Router — Zero-Token Deterministic Fast Path
 * 
 * Intercepts requests that can be computed or executed locally:
 * 1. Application & Website launching (OS / Browser APIs)
 * 2. System Queries (Current Time, Date, Timezone)
 * 3. State Queries (List tasks, pending work, active goals, focus state)
 * 4. State Actions (Clear chat, Toggle focus mode)
 * 5. High-confidence regex intent classification (eliminating router LLM calls)
 */

import { AppState, Task, Goal, Project } from '../types';
import { resolveAlias } from '../agent/aliasResolver';
import { detectPlatform } from '../platform';
import { detectSystemDiagIntent, runSystemDiagnostics } from '../platform/osDiagnostics';
import { detectLocalOsIntent, executeLocalOsIntent } from '../platform/osLaunch';
import { detectMediaIntent, executeMediaIntent } from '../platform/osMedia';
import { MessengerAgent } from '../agents/messenger/core/MessengerAgent';
import { answerLiveFact } from '../tools/liveFacts';
import { saveCurrentScreenPdf, wantsScreenPdf } from '../platform/screenPdf';
import { imageReply, imageSubject } from '../chat/imagePrompt';
import { creatorAnswer } from './creatorAnswer';
import { confidentialityReply } from './confidentialityGuard';
import { renderDrawnImage } from '../chat/imagePainter';
import { formatWorkspaceReply, workspaceHelp, workspaceRequest } from '../workspace/route';

export interface FastRouteResult {
  handled: boolean;
  message?: string;
  actionExecuted?: string;
  data?: any;
  inferredIntent?: 'general_chat' | 'plan_create' | 'plan_update' | 'plan_query' | 'os_agent' | 'focus_mode';
}

const KNOWN_WEBSITES: Record<string, string> = {
  'linkedin': 'https://linkedin.com',
  'youtube': 'https://youtube.com',
  'github': 'https://github.com',
  'google': 'https://google.com',
  'google meet': 'https://meet.google.com',
  'google calendar': 'https://calendar.google.com',
  'google maps': 'https://maps.google.com',
  'google drive': 'https://drive.google.com',
  'google docs': 'https://docs.google.com',
  'google sheets': 'https://docs.google.com/spreadsheets',
  'google slides': 'https://docs.google.com/presentation',
  'google photos': 'https://photos.google.com',
  'google classroom': 'https://classroom.google.com',
  'google translate': 'https://translate.google.com',
  'twitter': 'https://twitter.com',
  'x': 'https://x.com',
  'facebook': 'https://facebook.com',
  'chatgpt': 'https://chatgpt.com',
  'leetcode': 'https://leetcode.com',
  'reddit': 'https://reddit.com',
  'stackoverflow': 'https://stackoverflow.com',
  'stack overflow': 'https://stackoverflow.com',
  'gmail': 'https://mail.google.com',
  'instagram': 'https://instagram.com',
  'whatsapp': 'https://web.whatsapp.com',
  'whatsapp web': 'https://web.whatsapp.com',
  'web whatsapp': 'https://web.whatsapp.com',
  'watsapp': 'https://web.whatsapp.com',
  'watsapp web': 'https://web.whatsapp.com',
  'netflix': 'https://netflix.com',
  'amazon': 'https://amazon.com',
  'gemini': 'https://gemini.google.com',
  'google ai studio': 'https://aistudio.google.com',
  'groq': 'https://console.groq.com',
  'openai': 'https://platform.openai.com',
  'claude': 'https://claude.ai',
};

const APP_LAUNCH_MAP_WINDOWS: Record<string, string> = {
  'chrome': 'chrome',
  'google chrome': 'chrome',
  'edge': 'msedge',
  'microsoft edge': 'msedge',
  'code': 'code',
  'vscode': 'code',
  'vs code': 'code',
  'visual studio code': 'code',
  'notepad': 'notepad',
  'calculator': 'calc',
  'calc': 'calc',
  'terminal': 'wt',
  'windows terminal': 'wt',
  'cmd': 'cmd',
  'powershell': 'powershell',
  'explorer': 'explorer',
  'file explorer': 'explorer',
  'task manager': 'taskmgr',
  'control panel': 'control',
  'settings': 'ms-settings:',
  'system settings': 'ms-settings:',
  'spotify': 'spotify',
  'slack': 'slack',
  'discord': 'discord',
};

const APP_LAUNCH_MAP_MAC: Record<string, string> = {
  'safari': 'Safari',
  'chrome': 'Google Chrome',
  'google chrome': 'Google Chrome',
  'code': 'Visual Studio Code',
  'vscode': 'Visual Studio Code',
  'vs code': 'Visual Studio Code',
  'visual studio code': 'Visual Studio Code',
  'terminal': 'Terminal',
  'calculator': 'Calculator',
  'calc': 'Calculator',
  'finder': 'Finder',
  'notes': 'Notes',
  'apple notes': 'Notes',
  'settings': 'System Settings',
  'system settings': 'System Settings',
  'spotify': 'Spotify',
  'slack': 'Slack',
  'discord': 'Discord',
};

/**
 * Checks if the prompt can be satisfied instantly without calling any LLM.
 */
/** Gmail, Drive, and Docs run only while the Settings switch is on. */
export async function tryWorkspaceRoute(rawPrompt: string): Promise<FastRouteResult | null> {
  const cleanedPrompt = rawPrompt.replace(/^(end|\[end\])\s*[:-]?\s*/gi, '').trim();
  const workspace = workspaceRequest(cleanedPrompt);
  if (!workspace) return null;
  const bridge = typeof window !== 'undefined' ? window.electronAPI?.mcp : undefined;
  let enabled = false;
  try {
    enabled = (await bridge?.getWorkspaceStatus())?.enabled === true;
  } catch {
    enabled = false;
  }
  if (!enabled || !bridge?.executeWorkspaceTool) {
    if (/^\/(gmail|drive|docs|workspace)\b/i.test(cleanedPrompt)) {
      return {
        handled: true,
        message: 'Google Workspace is turned off. Enable it in Settings → MCP to use `/gmail`, `/drive`, `/docs`, and `/workspace`.',
        actionExecuted: 'workspace:disabled',
      };
    }
    return { handled: false };
  }
  if ('help' in workspace) {
    return { handled: true, message: workspaceHelp(), actionExecuted: 'workspace:help' };
  }
  const result = await bridge.executeWorkspaceTool(workspace.tool, workspace.args);
  return {
    handled: true,
    message: formatWorkspaceReply(result),
    actionExecuted: `workspace:${workspace.tool}`,
  };
}

export async function tryFastRoute(rawPrompt: string, state: AppState): Promise<FastRouteResult> {
  // 0. Strip Whisper / speech artifacts like "END", "[END]", "End:" at beginning of prompt
  const cleanedPrompt = rawPrompt
    .replace(/^(end|\[end\])\s*[:-]?\s*/gi, '')
    .trim();

  const protectedReply = confidentialityReply(cleanedPrompt);
  if (protectedReply) {
    return { handled: true, message: protectedReply, actionExecuted: 'confidentiality:guard' };
  }

  const normalized = resolveAlias(cleanedPrompt);
  let lower = normalized.toLowerCase();

  // Strip common conversational filler prefixes and polite phrases
  lower = lower.replace(/^(can you|could you|would you|please|just|kindly|tell me|hey|hi|hello)\s+/gi, '');
  lower = lower.replace(/^(can you|could you|would you|please|just|kindly)\s+/gi, '');
  lower = lower.replace(/\s+(please|thanks|thank you)\b/gi, '').trim();
  lower = lower.replace(/[?!.]+$/, '').trim();

  const isMac = detectPlatform() === 'darwin';

  const founder = creatorAnswer(cleanedPrompt);
  if (founder) {
    return { handled: true, message: founder, actionExecuted: 'creator' };
  }

  const workspaceFast = await tryWorkspaceRoute(cleanedPrompt);
  if (workspaceFast?.handled) return workspaceFast;

  const picture = imageReply(cleanedPrompt);
  if (picture) {
    const subject = imageSubject(cleanedPrompt);
    const message = subject
      ? await renderDrawnImage(subject)
      : picture;
    return { handled: true, message, actionExecuted: 'create_image' };
  }

  // ─── 0. Exit, Stop & Dismiss Fast-Path ──────────────────────────────────────
  if (/^(stop|exit|done|finish|cancel|dismiss|nevermind|never mind|close|band karo|chup)$/i.test(lower)) {
    return {
      handled: true,
      message: '⏹️ Stopped and returned to idle.',
      actionExecuted: 'exit_and_stop'
    };
  }

  // ─── 0b. Explicit /note & /pdf (/doc) Local Slash Commands (before OS/Fact/Media routing) ────
  if (/^(?:\/notes?\b|take a note:|save note:)/i.test(lower)) {
    const rawBody = rawPrompt.replace(/^(?:\/notes?\b|take a note:|save note:)\s*/i, '').trim();
    const typeMatch = rawBody.match(/^(study|meeting|quick|research)\b\s*([\s\S]*)$/i);
    const noteType = typeMatch ? (typeMatch[1].toLowerCase() === 'study' ? 'study' : typeMatch[1].toLowerCase() === 'meeting' ? 'meeting' : 'quick') : 'quick';
    const noteText = (typeMatch ? typeMatch[2] : rawBody).trim();
    if (!noteText) {
      return {
        handled: true,
        message: 'Add the text you want to save after `/note`.\n\nExample: `/note review API contract tomorrow`',
        actionExecuted: 'create_note_help'
      };
    }

    const { NoteService } = await import('../services/notes/noteService');
    const { ArtifactManager } = await import('../services/artifacts/artifactManager');

    const note = NoteService.createNoteFromText('FloatGPT Note', noteText, noteType);
    const md = NoteService.formatToMarkdown(note);
    const artifact = ArtifactManager.registerArtifact(
      `Note_${new Date().toISOString().slice(0, 10)}.md`,
      'note',
      md,
      { source: 'fast_router', generator: 'note_service', deterministic: true }
    );

    return {
      handled: true,
      message: `📝 **Smart Note Created (${note.noteType.toUpperCase()})**\n\n${md}\n\n*Artifact saved locally as \`${artifact.name}\` (ID: \`${artifact.artifactId}\`)*`,
      actionExecuted: `create_note:${artifact.artifactId}`
    };
  }

  if (/^(?:\/(?:pdf|doc)\b|make a pdf:|create pdf:)/i.test(lower)) {
    const { PdfEngine } = await import('../services/document/pdfEngine');
    const { ArtifactManager } = await import('../services/artifacts/artifactManager');
    const { blocksFromDraft, draftPdf, isPdfTopic, pdfBody, pdfTopic, titleFromTopic } = await import('../services/document/pdfBrief');

    const body = pdfBody(rawPrompt);
    if (!body) {
      return {
        handled: true,
        message: 'Add content or a topic after `/pdf`.\n\nExample: `/pdf create a brief on Cloud Computing`',
        actionExecuted: 'create_pdf_help'
      };
    }
    let draft = body;
    let title = 'FloatGPT Document';
    if (isPdfTopic(body)) {
      const topic = pdfTopic(body);
      title = titleFromTopic(topic);
      try {
        draft = await draftPdf(topic, state);
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'The document could not be written.';
        return {
          handled: true,
          message: `The PDF was not created. ${reason}`,
          actionExecuted: 'create_pdf_failed'
        };
      }
    }

    const shaped = blocksFromDraft(draft, title);
    const pdfBlob = PdfEngine.createPdf({ title: shaped.title }, shaped.blocks);
    const safeName = shaped.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'FloatGPT_Document';
    const artifact = ArtifactManager.registerArtifact(
      `${safeName}_${Date.now()}.pdf`,
      'pdf',
      pdfBlob,
      { source: 'fast_router', generator: 'pdf_engine', deterministic: !isPdfTopic(body) }
    );

    ArtifactManager.triggerDownload(artifact);

    return {
      handled: true,
      message: `📄 **PDF Created & Downloaded Successfully**\n\n- **Title:** ${shaped.title}\n- **File:** \`${artifact.name}\`\n- **Size:** ${(artifact.size / 1024).toFixed(1)} KB\n\n*The file is downloading.*`,
      actionExecuted: `create_pdf:${artifact.artifactId}`
    };
  }

  if (wantsScreenPdf(lower) || wantsScreenPdf(cleanedPrompt)) {
    const saved = await saveCurrentScreenPdf();
    return { handled: true, message: saved.message, actionExecuted: saved.actionExecuted };
  }

  // ─── 1. System Time & Date Fast-Path (100% Offline / Local OS Execution) ────
  const isTimeQuery = /\b(what('s| is) (the )?(current )?time|what time (is it|do you have|is it right now|now)|tell me (the )?(current )?time|current time|the time right now|what is the time|time please)\b/i.test(lower) || /^(the )?time$/i.test(lower) || /\b(current time|what time is it)\b/i.test(cleanedPrompt.toLowerCase());
  const isDateQuery = /\b(what('s| is) (the )?(current )?date|today'?s date|date today|what day is (it|today)|what('s| is) today|current date|what is the date|date please)\b/i.test(lower) || /^(the )?date$/i.test(lower) || /\b(today'?s date|current date)\b/i.test(cleanedPrompt.toLowerCase());

  if (isTimeQuery || isDateQuery) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const hasGreeting = /\b(hello|hi|hey|how are you|good (morning|afternoon|evening))\b/i.test(cleanedPrompt);
    const greetingText = hasGreeting ? "Hello! I am doing great.\n\n" : "";

    return {
      handled: true,
      message: `${greetingText}🕒 **Current Local Time:** ${timeStr}\n📅 **Date:** ${dateStr}`,
      actionExecuted: 'system_clock'
    };
  }

  {
    const local = detectLocalOsIntent(rawPrompt);
    if (local) {
      if (local.kind === 'open_url' || local.kind === 'open_app') MessengerAgent.clearPendingSession();
      const res = await executeLocalOsIntent(local);
      const actionExecuted = local.kind === 'open_url'
        ? `open_url:${local.url}`
        : local.kind === 'open_app'
          ? `launch_app:${local.appName}`
          : local.kind === 'type_text'
            ? 'type_text'
            : local.kind === 'editor_terminal'
              ? 'editor_terminal'
              : local.kind === 'close_tab'
                ? 'close_tab'
                : local.kind === 'close_then_open'
                  ? `close_then_open:${local.url}`
                  : local.kind === 'close_window'
                    ? 'close_window'
                    : 'create_file';
      return {
        handled: true,
        message: res.message,
        actionExecuted,
        data: res.data
      };
    }
  }

  const liveFact = await answerLiveFact(cleanedPrompt);
  if (liveFact) {
    return {
      handled: true,
      message: liveFact.message,
      actionExecuted: liveFact.actionExecuted,
    };
  }

  // ─── 1b. OS Storage & Disk Space Query Fast-Path ──────────────
  if (/\b(disk space|storage left|free space|hard drive space|drive space|disk usage|storage space|how much (disk|storage|space))\b/i.test(lower)) {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.flow?.executeScript) {
      const script = isMac
        ? `df -h / | awk 'NR==2 {print "Drive /: " $4 " free of " $2 " total (" $5 " used)"}'`
        : `Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -eq 3 } | ForEach-Object { "$($_.DeviceID) $([math]::Round($_.FreeSpace/1GB, 2)) GB free of $([math]::Round($_.Size/1GB, 2)) GB total" }`;

      try {
        const res = await (window as any).electronAPI.flow.executeScript(script);
        if (res?.success && res.output) {
          return {
            handled: true,
            message: `💾 **Device Storage Status:**\n\n\`\`\`text\n${res.output.trim()}\n\`\`\`\n\n*(Queried directly via local OS execution — 0 tokens used)*`,
            actionExecuted: 'query_disk_space',
            data: { output: res.output.trim() }
          };
        }
      } catch (err) {
        console.warn('[FastRouter] OS storage query failed, falling back to LLM:', err);
      }
    }
  }

  // ─── 1c. Hardware diagnostics (RAM / CPU / battery) — kernel, not LLM
  {
    const kind = detectSystemDiagIntent(rawPrompt);
    if (kind) {
      const message = await runSystemDiagnostics(kind);
      return {
        handled: true,
        message,
        actionExecuted: `diag_${kind}`
      };
    }
  }

  // ─── 1e. Media, Navigation & Viewport Controls (Play / Pause / Volume / Zoom / Tabs / Scroll / Find) ───
  {
    const media = detectMediaIntent(rawPrompt);
    if (media) {
      let looked = '';
      if (/^scroll_/.test(media.action) && /\b(background|what pages|which pages|pages are|currently open)\b/i.test(rawPrompt)) {
        const win = typeof window !== 'undefined' ? window : (globalThis as any).window;
        const glance = win?.electronAPI?.desktopContext?.glance;
        if (glance) {
          try {
            const packet = await glance({ includeScreenshot: false, includeFolder: false });
            const names = (packet?.openWindows || []).filter(Boolean).slice(0, 5);
            if (names.length) looked = `Open: ${names.join(' · ')}\n\n`;
          } catch {}
        }
      }
      const ran = await executeMediaIntent(media.action, { query: media.query, steps: media.steps });
      return {
        handled: true,
        message: ran.ok
          ? `${looked}${media.response}`
          : media.action === 'open_chat'
            ? (String(ran.message).includes('whatsapp-closed')
              ? 'WhatsApp is not open. I left that alone.'
              : 'I could not open that chat. I left it alone.')
            : /^scroll_/.test(media.action)
              ? 'I could not scroll the page in front. I left it alone.'
              : 'I could not reach the player, so nothing changed.',
        actionExecuted: `media_${media.action}`,
        data: media.query ? { query: media.query } : undefined
      };
    }
  }

  // ─── 1f. Instant Desktop Screenshot Fast-Path ─────────────────────
  if (/^(take (a )?screenshot|capture (the )?screen|screenshot|screen grab|desktop screenshot)$/i.test(lower)) {
    const win = typeof window !== 'undefined' ? window : (globalThis as any).window;
    const captureFn = win?.electronAPI?.captureScreenshot;
    if (captureFn) {
      try {
        const screenshotDataUrl = await captureFn();
        if (screenshotDataUrl) {
          return {
            handled: true,
            message: `📸 **Screenshot Captured Successfully**\n\n*(Full display captured via Electron desktop graphics subsystem — 0 tokens used)*\n\n![Screenshot](${screenshotDataUrl})`,
            actionExecuted: 'capture_screenshot',
            data: { screenshot: screenshotDataUrl }
          };
        }
      } catch (err: any) {
        console.warn('[FastRouter] Screenshot capture failed:', err);
      }
    }
  }

  // ─── 1g. Screen Context & Background Intelligence Fast-Path ───────
  const isScreenVision = /\b(what('s| is) (on (the |my |this )?(screen|desktop|display)|in (the |my )?background|happening (on (the |my |this )?(screen|desktop)|in (the |my )?background)|running in (the |my )?background|going on (on (the |my |this )?(screen|desktop)|in (the |my )?background))|tell (me )?(what is|what's) (on (the |my |this )?(screen|desktop)|in (the |my )?background|happening in (the |my )?background)|(understand|explain|describe|read|look at|analyze|check|see|summarize) (the |my |this |what's on |what is on |what's in |what is in )?(screen|background|desktop|display)|what do you see( on (the |my |this )?(screen|desktop)| in (the |my )?background)?)\b/i.test(lower);

  if (isScreenVision) {
    const win = typeof window !== 'undefined' ? window : (globalThis as any).window;
    const glanceFn = win?.electronAPI?.desktopContext?.glance;
    if (glanceFn) {
      try {
        const glance = await glanceFn({ includeScreenshot: true });
        if (glance?.ok && glance.screenshot) {
          const fg = glance.foreground || {};
          const fgContext = `Active Window: "${fg.title || 'Unknown'}" (${fg.app || 'Unknown'}${fg.host ? ` - ${fg.host}` : ''})`;
          
          let visionPrompt = `${fgContext}\n\nUser request: "${rawPrompt}".`;
          if (glance.ocrText && glance.ocrText.trim()) {
            visionPrompt += `\n\n[Visible Screen Content / Problem statement extracted via local OCR]:\n"""\n${glance.ocrText.trim()}\n"""\n`;
          }
          const aboutProblem = /\b(problem|question|leetcode|asking|mean|explain|why|solve)\b/i.test(rawPrompt);
          visionPrompt += aboutProblem
            ? '\nExplain only what the problem on the screen is asking the person to do. Two or three plain sentences. Say the result they must return. Do not copy the statement, the examples, the constraints, or the variable names. Do not list the other apps.'
            : '\nSay what is on the screen in a few sentences. Do not transcribe the page.';

          const { generateAIResponse } = await import('./orchestrator');

          // Select vision-capable provider / model while respecting user-chosen Ollama or cloud API keys
          const overrideCfg: any = { skipHistory: true };
          const selectedProv = state?.settings?.aiConfig?.selectedProvider;
          const userKeys = state?.settings?.aiConfig?.apiKeys;
          const selectedModels = state?.settings?.aiConfig?.selectedModels as Record<string, string> | undefined;
          if (selectedProv === 'ollama') {
            overrideCfg.providerId = 'ollama';
            overrideCfg.model = selectedModels?.ollama || 'qwen3.5:4b';
          } else if (selectedProv === 'google' && userKeys?.google?.trim()) {
            overrideCfg.providerId = 'google';
            overrideCfg.model = selectedModels?.google || 'gemini-2.5-flash';
          } else if (selectedProv === 'openai' && userKeys?.openai?.trim()) {
            overrideCfg.providerId = 'openai';
            overrideCfg.model = selectedModels?.openai || 'gpt-4o-mini';
          } else if (selectedProv === 'anthropic' && userKeys?.anthropic?.trim()) {
            overrideCfg.providerId = 'anthropic';
            overrideCfg.model = selectedModels?.anthropic || 'claude-3-7-sonnet-20250219';
          } else if (userKeys?.google?.trim()) {
            overrideCfg.providerId = 'google';
            overrideCfg.model = selectedModels?.google || 'gemini-2.5-flash';
          } else if (userKeys?.openai?.trim()) {
            overrideCfg.providerId = 'openai';
            overrideCfg.model = selectedModels?.openai || 'gpt-4o-mini';
          } else if (userKeys?.anthropic?.trim()) {
            overrideCfg.providerId = 'anthropic';
            overrideCfg.model = selectedModels?.anthropic || 'claude-3-7-sonnet-20250219';
          } else {
            // Leave provider unset so orchestrator picks active key pool or Ollama cleanly
          }

          try {
            const aiRes = await generateAIResponse(
              state,
              visionPrompt,
              [{ name: `screen-${Date.now()}.png`, mimeType: 'image/png', data: glance.screenshot }],
              false,
              overrideCfg
            );

            if (aiRes?.message) {
              return {
                handled: true,
                message: `🖥️ **Screen Context** (${fg.app || 'Desktop'}):\n\n${aiRes.message}`,
                actionExecuted: 'analyze_screen',
                data: { foreground: fg, screenshot: glance.screenshot }
              };
            }
          } catch (aiErr: any) {
            console.warn('[FastRouter] AI vision model unavailable, falling back to OS metadata:', aiErr?.message);
            return {
              handled: true,
              message: `🖥️ **Active Background Screen:**\n- **Application:** ${fg.app || 'Unknown'}\n- **Window Title:** ${fg.title || 'Untitled'}${fg.host ? `\n- **Domain:** ${fg.host}` : ''}`,
              actionExecuted: 'analyze_screen_meta',
              data: { foreground: fg, screenshot: glance.screenshot }
            };
          }
        } else if (glance?.foreground) {
          const fg = glance.foreground;
          return {
            handled: true,
            message: `🖥️ **Active Background Screen:**\n- **Application:** ${fg.app || 'Unknown'}\n- **Window Title:** ${fg.title || 'Untitled'}${fg.host ? `\n- **Domain:** ${fg.host}` : ''}`,
            actionExecuted: 'analyze_screen_meta',
            data: { foreground: fg }
          };
        }
      } catch (err: any) {
        console.warn('[FastRouter] Screen vision analysis failed:', err);
      }
    }
  }

  // ─── 1h. FloatGPT Panel / Orb Control Fast-Path ───────────────────
  if (/^(open panel|show panel|toggle panel|open floatgpt|show floatgpt|toggle orb|open orb|bring up panel)$/i.test(lower)) {
    const win = typeof window !== 'undefined' ? window : (globalThis as any).window;
    if (win?.electronAPI?.forceShow) {
      win.electronAPI.forceShow();
    }
    return {
      handled: true,
      message: '✨ FloatGPT interface is active.',
      actionExecuted: 'toggle_panel'
    };
  }

  // ─── 2. Website & Native App Fast Navigation ──────────────────────────────
  let target = '';
  const openUrlMatch = lower.match(/^(open|launch|visit|go to|navigate to|run|start)\s+(.+)$/i);
  if (openUrlMatch) {
    target = openUrlMatch[2].trim().toLowerCase();
  } else {
    // Direct bare invocation without verbs (e.g. "whatsapp web", "youtube", "calculator", "settings")
    const bareCandidate = lower.replace(/[.,!]+$/, '').trim();
    const appMap = isMac ? APP_LAUNCH_MAP_MAC : APP_LAUNCH_MAP_WINDOWS;
    if (KNOWN_WEBSITES[bareCandidate] || KNOWN_WEBSITES[bareCandidate.replace(/\s+/g, '')] || appMap[bareCandidate]) {
      target = bareCandidate;
    }
  }

  if (target) {
    // Check known website
    const webUrl = KNOWN_WEBSITES[target] || KNOWN_WEBSITES[target.replace(/\s+/g, '')];
    if (webUrl) {
      if (typeof window !== 'undefined' && (window as any).electronAPI?.flow) {
        await (window as any).electronAPI.flow.openUrl(webUrl);
      } else if (typeof window !== 'undefined') {
        window.open(webUrl, '_blank');
      }
      return {
        handled: true,
        message: `🌐 Opening **${target.charAt(0).toUpperCase() + target.slice(1)}** in your browser...`,
        actionExecuted: `open_url:${webUrl}`,
        data: { url: webUrl }
      };
    }

    // Direct URL check
    if (/^https?:\/\/[^\s]+$/i.test(target) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|ai|edu|gov|co|app|xyz)(\/[^\s]*)?$/i.test(target)) {
      const fullUrl = target.startsWith('http') ? target : `https://${target}`;
      if (typeof window !== 'undefined' && (window as any).electronAPI?.flow) {
        await (window as any).electronAPI.flow.openUrl(fullUrl);
      } else if (typeof window !== 'undefined') {
        window.open(fullUrl, '_blank');
      }
      return {
        handled: true,
        message: `🌐 Navigating to [${target}](${fullUrl})...`,
        actionExecuted: `open_url:${fullUrl}`,
        data: { url: fullUrl }
      };
    }

    // Native App Launching via Registered Aliases
    const appMap = isMac ? APP_LAUNCH_MAP_MAC : APP_LAUNCH_MAP_WINDOWS;
    const mappedApp = appMap[target];
    if (mappedApp) {
      if (typeof window !== 'undefined' && (window as any).electronAPI?.flow) {
        const script = isMac ? `open -a "${mappedApp}"` : `Start-Process "${mappedApp}"`;
        await (window as any).electronAPI.flow.executeScript(script);
      }
      return {
        handled: true,
        message: `⚡ Launching **${mappedApp}**...`,
        actionExecuted: `launch_app:${mappedApp}`,
        data: { appName: mappedApp }
      };
    }
  }

  // ─── 3. State Query Fast-Path (Tasks, Goals, Focus) ───────────
  if (/^(show|list|what are|display|view|get)\s+(my\s+)?(active\s+|pending\s+|today's\s+)?(tasks|todos|work|goals|projects)$/i.test(lower) ||
      /^(what (is|are) my tasks|what do i have to do|my tasks)$/i.test(lower)) {
    const tasks = (state.tasks || []).filter((t: Task) => t.status !== 'Completed' && t.status !== 'Archived');
    if (tasks.length === 0) {
      return {
        handled: true,
        message: `🎉 **All caught up!** You have zero active tasks remaining in your plan.`,
        actionExecuted: 'query_tasks'
      };
    }

    const taskLines = tasks.slice(0, 8).map((t, idx) => {
      const priorityEmoji = t.priority === 'Critical' ? '🔴' : t.priority === 'High' ? '🟠' : t.priority === 'Medium' ? '🟡' : '🟢';
      const deadlineStr = t.deadlineAt ? ` *(Due: ${new Date(t.deadlineAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})*` : '';
      return `${idx + 1}. ${priorityEmoji} **${t.title}**${deadlineStr}`;
    }).join('\n');

    const extraCount = tasks.length > 8 ? `\n\n*...and ${tasks.length - 8} more tasks.*` : '';
    return {
      handled: true,
      message: `📋 **Active Tasks (${tasks.length} remaining):**\n\n${taskLines}${extraCount}`,
      actionExecuted: 'query_tasks'
    };
  }

  // ─── 3.5 Instant Zero-Token Conversational Greetings & Offline Chitchat ─
  const trimmedLower = lower.trim().replace(/[?!.,]+$/, '');

  if (/^(hi|hello|hey|howdy|greetings|good (morning|afternoon|evening))\b/i.test(trimmedLower)) {
    MessengerAgent.clearPendingSession();
    return {
      handled: true,
      message: `👋 **Hello!** FloatGPT is online and ready.\n\nYou can ask me to run local diagnostics (battery level, RAM usage, desktop folders, screen recordings), control media, launch apps, or manage your daily schedule. How can I help you right now?`,
      actionExecuted: 'greeting'
    };
  }

  if (/^(how are you|how are you doing|how r u|how's it going|how is it going)\b/i.test(trimmedLower)) {
    MessengerAgent.clearPendingSession();
    return {
      handled: true,
      message: `⚡ **I'm running smoothly!** All local OS monitors, media controls, and execution services are fully operational.\n\nReady to orchestrate your workflow or execute native tasks. What would you like to work on?`,
      actionExecuted: 'chitchat'
    };
  }

  if (/^(who are you|what are you|what can you do|what do you do|help|help me)$/i.test(trimmedLower)) {
    MessengerAgent.clearPendingSession();
    return {
      handled: true,
      message: `🤖 **I am FloatGPT**, created by Mayank Garg.\n\nHere is what I can do locally & in real-time:\n• **OS Diagnostics**: Instant battery level, RAM usage, desktop files, screen recordings\n• **OS Media**: Play, pause, adjust volume, skip tracks hands-free\n• **Instant Launch**: Open any desktop app, settings, or website\n• **Smart Productivity**: Plan daily tasks, manage habits, create quick notes\n• **Connected Messaging**: Automated WhatsApp messaging\n\n*Right-click and hold the Orb to speak, or type your request below!*`,
      actionExecuted: 'capabilities'
    };
  }

  if (/^(thanks|thank you|great thanks|thx|awesome thank you)\b/i.test(trimmedLower)) {
    return {
      handled: true,
      message: `✨ You're very welcome! Let me know whenever you need anything executed.`,
      actionExecuted: 'polite_acknowledgment'
    };
  }

  if (/^(cancel|stop|never\s*mind|dismiss|exit)\b/i.test(trimmedLower)) {
    if (MessengerAgent.hasPendingSession()) {
      return MessengerAgent.cancelPendingSend();
    }
    return {
      handled: true,
      message: `👌 Cancelled. Standing by for your next instruction.`,
      actionExecuted: 'cancel'
    };
  }

  // ─── 4. Messenger Agents Family Fast-Path ───────────────────
  let isMessengerActive = MessengerAgent.hasPendingSession();

  const isCasualOrEscape = /^(hi|hello|hey|how are you|who are you|what can you do|why|what|how)\b/i.test(trimmedLower);

  if (isCasualOrEscape && isMessengerActive) {
    MessengerAgent.clearPendingSession();
    isMessengerActive = false;
  }

  if (
    isMessengerActive ||
    /\b(whatsapp|linkedin|telegram|discord|slack)\b/i.test(lower) ||
    (/\b(send|schedule|message|text|dm|msg)\b/i.test(lower) && /\b(saying|say|that|to\s+[a-z]|scheduled messages|scheduled)\b/i.test(lower)) ||
    /\b(send|text)\s+.+\s+to\s+[a-z]/i.test(lower) ||
    /\b(scheduled\s+messages|cancel\s+(the\s+)?scheduled)\b/i.test(lower)
  ) {
    const messengerResult = await MessengerAgent.handleUserInstruction(rawPrompt);
    if (messengerResult.handled) {
      return {
        handled: true,
        message: messengerResult.message,
        actionExecuted: messengerResult.actionExecuted,
        data: messengerResult.data
      };
    }
  }

  // ─── 5. FloatGPT Orb & Panel Control ─────────────────────────
  if (/^(hide orb|dismiss orb|close orb|hide assistant|minimize orb)$/i.test(lower)) {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.window?.hide) {
      (window as any).electronAPI.window.hide();
    }
    return {
      handled: true,
      message: `👋 Hiding FloatGPT Orb. Press \`Ctrl + Shift + Space\` anytime to summon me back!`,
      actionExecuted: 'hide_orb'
    };
  }

  // Not handled by fast path -> Requires LLM reasoning
  return { handled: false };
}
