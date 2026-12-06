/**
 * Deterministic hardware & OS diagnostics — Accio-style.
 * Intent is resolved deterministically with zero tokens.
 * Truth comes strictly from Electron main (Node os / Win32 / WMI / native fs), never LLM hallucinations.
 * Fully operable in 100% offline mode.
 */

export type DiagKind =
  | 'ram'
  | 'cpu'
  | 'battery'
  | 'system'
  | 'desktop_folders'
  | 'desktop_items'
  | 'screen_recordings'
  | 'screenshots'
  | 'folders_and_screenshots'
  | 'top_processes'
  | 'open_taskmgr_and_ram';

export interface RamSnapshot {
  totalGb: number;
  usedGb: number;
  freeGb: number;
  percent: number;
}

export interface ProcessRamItem {
  name: string;
  displayName?: string;
  instances: number;
  bytes: number;
  mb: number;
}

export interface DiagSnapshot {
  ok?: boolean;
  error?: string;
  hostname?: string;
  platform?: string;
  uptimeSec?: number;
  ram?: RamSnapshot;
  cpu?: { percent: number; cores: number; model: string };
  battery?: { percent: number; charging: boolean; status?: number; statusText?: string } | null;
  desktopFolders?: { path: string; count: number; folders: string[] };
  desktopItems?: {
    paths: string[];
    total: number;
    folderCount: number;
    appCount: number;
    fileCount: number;
    folders: string[];
    apps: string[];
    files: string[];
  };
  /** Flat fields returned by the desktop scan before they are nested. */
  path?: string;
  count?: number;
  folders?: string[];
  screenRecordings?: {
    count: number;
    totalBytes: number;
    totalMb: number;
    totalGb: number;
    locations: { dir: string; count: number }[];
    recent: { name: string; folder: string; sizeMb: number; date: string }[];
  };
  screenshots?: {
    count: number;
    totalBytes: number;
    totalMb: number;
    totalGb: number;
    locations: { dir: string; count: number }[];
    recent: { name: string; folder: string; sizeMb: number; date: string }[];
  };
  processes?: ProcessRamItem[];
  taskManagerOpened?: boolean;
  openedAppName?: string;
}

import { normalizeUtterance } from './naturalLanguage';

/**
 * Deterministic detection for OS-level diagnostic and inspection queries.
 * Covers Battery, Desktop Folders, Screen Recordings, RAM Hogs, Task Manager, CPU, and System status.
 */
/** A pasted exam item is a question for the model, not a live reading of this PC. */
function looksLikeStudyQuestion(original: string): boolean {
  if (/\b(mcq|multiple[- ]choice|which of the following)\b/.test(original)) return true;
  const options = original.match(/(?:^|\n|\s)[-*]?\s*[a-d][.)]\s+/gi);
  return (options?.length || 0) >= 3;
}

export function detectSystemDiagIntent(raw: string): DiagKind | null {
  const original = String(raw || '').toLowerCase();
  const q = normalizeUtterance(raw) || original;
  if (!q) return null;
  if (/\bramadan\b/.test(original)) return null;
  if (looksLikeStudyQuestion(original)) return null;

  const mentionsDesktop = /\b(desktop|deskop|deskto)\b/.test(q);
  const mentionsFolder = /\b(folder|folders|directory|directories)\b/.test(q);
  const mentionsDesktopAppsOrItems =
    /\b(apps?|applications?|programs?|shortcuts?|icons?|files?|items?|everything)\b/.test(q);
  const mentionsScreenshot = /\b(screenshots?|screen\s*shots?|ss)\b/.test(q);
  const asksCountOrList =
    /\b(how many|count|number of|list|present|kitne|kitna|kitni|show|what|total|all|do i have|on my (pc|laptop|computer|desktop)|in my desktop|in total)\b/.test(q);

  if (mentionsScreenshot && mentionsFolder && asksCountOrList) {
    return 'folders_and_screenshots';
  }

  if (mentionsScreenshot && (asksCountOrList || /^(screenshots?|count screenshots?|total screenshots?|how many screenshots?|how many ss)$/i.test(q))) {
    return 'screenshots';
  }

  if (mentionsDesktop && mentionsDesktopAppsOrItems && (asksCountOrList || /\bdesktop\s*(pe|par|per|in|on)\b/.test(q))) {
    return 'desktop_items';
  }

  if (mentionsDesktop && mentionsFolder) {
    if (
      /\b(how many|count|number of|list|present|kitne|kitna|show|what|total|all)\b/.test(q) ||
      /\b(desktop pe|desktop par|on desktop|on my desktop)\b/.test(q)
    ) {
      return 'desktop_folders';
    }
  }
  if (/^(desktop folders|folders on desktop|folders on my desktop|count folders on desktop)$/i.test(q)) {
    return 'desktop_folders';
  }

  const mentionsScreenRecording = /\b(screen\s*recording|screen\s*recordings|screen\s*record|screen\s*captures?|recordings?)\b/.test(q);
  if (mentionsScreenRecording) {
    if (
      /\b(how many|total|count|find|list|kitni|kitne|number of|do i have|on my (pc|laptop|computer)|in total)\b/.test(q) ||
      /^(how many screen recordings|screen recordings in total|total screen recordings|screen recordings count|find screen recordings|screen recordings)$/i.test(q)
    ) {
      return 'screen_recordings';
    }
  }

  const mentionsTaskManager = /\b(task\s*bar|taskbar|task\s*manager|taskmgr)\b/.test(q);
  const mentionsOpen = /\b(open|launch|start|kholo|kholdo|run)\b/.test(q);
  const mentionsRam = /\b(ram|memory)\b/.test(q);

  if (mentionsTaskManager && (mentionsOpen || mentionsRam)) {
    return 'open_taskmgr_and_ram';
  }

  const mentionsRamHog =
    /\b(which app|what app|which process|what process|konsi app|apps? taking|app taking|process taking|consuming too much|taking too much|taking most|taking highest|uses? most|using most|hogging|memory hog|ram hog|top ram|top memory|heavy ram|high ram)\b/.test(q)
    || (/\b(which|what)\b/.test(q) && /\b(app|application|process)\b/.test(q) && /\b(ram|memory)\b/.test(q));

  if (mentionsRamHog && mentionsRam) {
    return 'top_processes';
  }

  const mentionsBattery = /\b(battery|charge|charging|battery\s*ki)\b/.test(q);
  const batteryAsk =
    /\b(level|status|percent|percentage|how much|what|check|left|remaining|kitni|kitna|bachi|health|find|finding)\b/.test(q)
    || /^(battery|battery status|battery percent|battery percentage|battery level|check battery)$/i.test(q);

  if (mentionsBattery && (batteryAsk || /^(battery|battery level)$/i.test(q))) {
    return 'battery';
  }

  if (
    /^(cpu|cpu usage|processor usage)$/i.test(q) ||
    (/\b(cpu|processor)\b/.test(q) && /\b(usage|percent|used|load|how much|currently|kitna|kitni|use)\b/.test(q))
  ) {
    return 'cpu';
  }

  const ramWord = /\b(ram|memory|physical memory)\b/.test(q);
  const ramAsk =
    /\b(how much|usage|used|using|occupied|available|free|left|check|status|currently|kitni|kitna|kitne|rahi|raha)\b/.test(q)
    || /\b(?:ram|memory)\s+use\b/.test(q)
    || /\b(?:in use|being used)\b/.test(q)
    || /^(ram|memory|ram usage|memory usage|check ram)$/i.test(q);

  if (ramWord && ramAsk && !/\b(usb|sd card|flash drive)\b/.test(q)) {
    return 'ram';
  }

  if (/\b(system (info|specs|status)|laptop specs|device specs|pc specs|computer specs)\b/.test(q)) {
    return 'system';
  }

  return null;
}

/** LLM sometimes dumps a WMI script instead of numbers — treat as RAM intent. */
export function looksLikeMemoryScript(text: string): boolean {
  const t = String(text || '');
  return /\b(Get-CimInstance|Get-WmiObject)\b/i.test(t) && /\b(TotalVisibleMemorySize|FreePhysicalMemory|Win32_OperatingSystem)\b/i.test(t);
}

function n(v: unknown, fallback = 0): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : fallback;
}

/**
 * Senior Dev & Product Manager formatted response generator.
 * Produces crisp, actionable, high-contrast Markdown with exact statistics and 0 hallucination.
 */
export function formatDiagMessage(kind: DiagKind, snap: DiagSnapshot): string {
  if (!snap?.ok || snap.error) {
    return `I could not read this PC’s hardware just now.`;
  }

  // ─── A. Desktop Folders Audit ─────────────────────────────────
  const desktop = snap.desktopFolders || (
    kind === 'desktop_folders' && snap.path && Array.isArray(snap.folders)
      ? { path: snap.path, count: snap.count, folders: snap.folders }
      : null
  );
  if (kind === 'desktop_folders' && desktop) {
    const folders = desktop.folders || [];
    const count = Number.isFinite(Number(desktop.count)) ? Number(desktop.count) : folders.length;
    const path = desktop.path;
    if (count === 0) {
      return [
        `📁 **Desktop Folders Audit (Live Local OS)**`,
        '',
        `Your Desktop (\`${path}\`) currently has **0 subfolders** (clean desktop).`,
        '',
        `*(Scanned instantly from your native filesystem — 0 tokens used, 100% offline)*`
      ].join('\n');
    }

    const folderLines = folders.map((f) => `- 📁 **${f}**`).join('\n');
    return [
      `📁 **Desktop Folders Audit (Live Local OS)**`,
      '',
      `Found **${count} folder${count === 1 ? '' : 's'}** present on your Desktop:`,
      `📍 Path: \`${path}\``,
      '',
      folderLines,
      '',
      `*(Queried instantly from your local filesystem — 0 tokens used, 100% offline)*`
    ].join('\n');
  }

  // ─── A2. Full Desktop Audit (Folders + Applications + Files) ─
  if (kind === 'desktop_items' && snap.desktopItems) {
    const { paths, total, folderCount, appCount, fileCount, folders, apps, files } = snap.desktopItems;
    const summaryTable = [
      `| Category | Count |`,
      `| :--- | :---: |`,
      `| 📁 Folders | **${folderCount}** |`,
      `| 🚀 Applications & Shortcuts | **${appCount}** |`,
      ...(fileCount > 0 ? [`| 📄 Files | **${fileCount}** |`] : []),
      `| **Total Items** | **${total}** |`
    ];
    const lines = [
      `🖥️ **Desktop Inventory Audit (Live Local OS)**`,
      '',
      `Total on Desktop: **${total} item${total === 1 ? '' : 's'}** — **${folderCount} folder${folderCount === 1 ? '' : 's'}**, **${appCount} application${appCount === 1 ? '' : 's'}**${fileCount > 0 ? `, **${fileCount} file${fileCount === 1 ? '' : 's'}**` : ''}`,
      ...(paths?.length ? [`📍 Scanned: ${paths.map((p) => `\`${p}\``).join(' + ')}`] : []),
      '',
      ...summaryTable,
      ''
    ];
    if (folders?.length) {
      lines.push(`### 📁 Folders (${folders.length})`);
      lines.push('');
      lines.push(...folders.map((f) => `- **${f}**`));
      lines.push('');
    }
    if (apps?.length) {
      lines.push(`### 🚀 Applications & Shortcuts (${apps.length})`);
      lines.push('');
      lines.push(...apps.map((a) => `- **${a}**`));
      lines.push('');
    }
    if (files?.length) {
      lines.push(`### 📄 Files (${files.length})`);
      lines.push('');
      lines.push(...files.map((f) => `- \`${f}\``));
      lines.push('');
    }
    lines.push(`*(Scanned directly across User & Public Desktops — 0 tokens used, 100% offline)*`);
    return lines.join('\n');
  }

  // ─── B. Screen Recordings Audit ───────────────────────────────
  if (kind === 'screen_recordings' && snap.screenRecordings) {
    const { count, totalGb, totalMb, locations, recent } = snap.screenRecordings;
    if (count === 0) {
      return [
        `🎥 **Screen Recordings Summary (Live Local OS)**`,
        '',
        `Found **0 screen recordings** in your standard Captures & Videos folders.`,
        '',
        `*(Scanned native Windows/Mac capture directories — 0 tokens used, 100% offline)*`
      ].join('\n');
    }

    const sizeDisplay = totalGb >= 1 ? `${totalGb} GB` : `${totalMb} MB`;
    const lines = [
      `🎥 **Screen Recordings Summary (Live Local OS)**`,
      '',
      `Found **${count} screen recording${count === 1 ? '' : 's'}** in total, occupying **${sizeDisplay}**:`,
      ''
    ];

    if (recent && recent.length > 0) {
      lines.push(`### 📹 Recent Recordings`);
      lines.push('');
      for (const r of recent.slice(0, 8)) {
        lines.push(`- \`${r.name}\` (${r.sizeMb} MB) · *${r.folder}*${r.date ? ` (${r.date})` : ''}`);
      }
      lines.push('');
    }

    if (locations && locations.length > 0) {
      lines.push(`### 📂 Folder Distribution`);
      lines.push('');
      for (const loc of locations) {
        lines.push(`- \`${loc.dir}\`: **${loc.count}** recording${loc.count === 1 ? '' : 's'}`);
      }
      lines.push('');
    }

    lines.push(`*(Scanned directly from your local storage — 0 tokens used, 100% offline)*`);
    return lines.join('\n');
  }

  // ─── B2. Screenshots Audit ───────────────────────────────────
  if (kind === 'screenshots' && snap.screenshots) {
    const { count, totalGb, totalMb, locations, recent } = snap.screenshots;
    if (count === 0) {
      return [
        `🖼️ **Screenshots Summary (Live Local OS)**`,
        '',
        `Found **0 screenshots** in your Pictures\\Screenshots and Desktop capture folders.`,
        '',
        `*(Scanned local filesystem — 0 tokens used, 100% offline)*`
      ].join('\n');
    }

    const sizeDisplay = totalGb >= 1 ? `${totalGb} GB` : `${totalMb} MB`;
    const lines = [
      `🖼️ **Screenshots Summary (Live Local OS)**`,
      '',
      `Found **${count} screenshot${count === 1 ? '' : 's'}** in total (**${sizeDisplay}**):`,
      ''
    ];
    if (recent && recent.length > 0) {
      lines.push(`### 🖼️ Recent Screenshots`);
      lines.push('');
      for (const r of recent.slice(0, 8)) {
        lines.push(`- \`${r.name}\` (${r.sizeMb} MB) · *${r.folder}*${r.date ? ` (${r.date})` : ''}`);
      }
      lines.push('');
    }
    if (locations && locations.length > 0) {
      lines.push(`### 📂 Folder Distribution`);
      lines.push('');
      for (const loc of locations) {
        lines.push(`- \`${loc.dir}\`: **${loc.count}** screenshot${loc.count === 1 ? '' : 's'}`);
      }
      lines.push('');
    }
    lines.push(`*(Scanned directly from your local storage — 0 tokens used, 100% offline)*`);
    return lines.join('\n');
  }

  // ─── B3. Combined Desktop Folders + Screenshots Audit ─────────
  if (kind === 'folders_and_screenshots' && (snap.desktopFolders || snap.screenshots)) {
    const dMsg = snap.desktopFolders
      ? formatDiagMessage('desktop_folders', { ok: true, desktopFolders: snap.desktopFolders })
      : '';
    const sMsg = snap.screenshots
      ? formatDiagMessage('screenshots', { ok: true, screenshots: snap.screenshots })
      : '';
    return [dMsg, sMsg].filter(Boolean).join('\n\n---\n\n');
  }

  // ─── C. Top RAM Consuming Processes & Open Task Manager ────────
  if ((kind === 'top_processes' || kind === 'open_taskmgr_and_ram') && (snap.processes || snap.ram)) {
    const ram = snap.ram;
    const lines = [];

    if (snap.taskManagerOpened) {
      lines.push(`🚀 **Opened ${snap.openedAppName || 'Task Manager'} on your screen.**`);
      lines.push('');
    }

    lines.push(`📊 **RAM Usage & Process Inspection (Live OS Process Table)**`);
    lines.push('');

    if (ram) {
      lines.push(
        `System RAM: **${n(ram.usedGb).toFixed(1)} GB** / **${n(ram.totalGb).toFixed(1)} GB** used (**${n(ram.percent).toFixed(1)}%**) · Free: **${n(ram.freeGb).toFixed(1)} GB**`
      );
      lines.push('');
    }

    const processes = snap.processes || [];
    if (processes.length > 0) {
      lines.push(`🏆 **Top Apps Consuming Memory:**`);
      processes.slice(0, 8).forEach((p, idx) => {
        const memStr = p.mb >= 1024 ? `${(p.mb / 1024).toFixed(2)} GB` : `${p.mb.toFixed(1)} MB`;
        const instStr = p.instances > 1 ? ` (${p.instances} processes)` : '';
        lines.push(`${idx + 1}. **${p.displayName || p.name}**: **${memStr}**${instStr}`);
      });
      lines.push('');

      const topApp = processes[0];
      if (topApp) {
        const topMemStr = topApp.mb >= 1024 ? `${(topApp.mb / 1024).toFixed(2)} GB` : `${topApp.mb.toFixed(1)} MB`;
        lines.push(`💡 **Observation:** **${topApp.displayName || topApp.name}** is currently your highest memory consumer at **${topMemStr}**.`);
        lines.push('');
      }
    }

    lines.push(`*(Aggregated live from OS memory manager — 0 tokens used, 100% offline)*`);
    return lines.join('\n');
  }

  // ─── D. Battery Level & Status ────────────────────────────────
  if (kind === 'battery') {
    if (!snap.battery) {
      return [
        `🔋 **Battery Status (Hardware Kernel Reading)**`,
        '',
        `No battery detected (desktop workstation connected directly to AC power, or battery driver inactive).`,
        '',
        `*(Queried live from OS power management — 0 tokens used, 100% offline)*`
      ].join('\n');
    }

    const { percent, charging, statusText } = snap.battery;
    return [
      `🔋 **Battery Status (Hardware Kernel Reading)**`,
      '',
      `• Current Charge: **${n(percent)}%**`,
      `• Power State: **${statusText || (charging ? 'Charging' : 'On Battery')}**`,
      `• AC Adapter: **${charging ? '⚡ Connected (Charging)' : '🔋 Disconnected (Running on Battery)'}**`,
      '',
      `*(Queried directly via ACPI/WMI power subsystem — 0 tokens used, 100% offline)*`
    ].join('\n');
  }

  // ─── E. General RAM Status ────────────────────────────────────
  const ram = snap.ram;
  if (kind === 'ram' && ram) {
    return [
      `📊 **RAM (This PC — Kernel Reading)**`,
      '',
      `Abhi **${n(ram.usedGb).toFixed(1)} GB** RAM use ho rahi hai.`,
      `Total: **${n(ram.totalGb).toFixed(1)} GB** · Free: **${n(ram.freeGb).toFixed(1)} GB** · Load: **${n(ram.percent).toFixed(1)}%**.`,
      '',
      `*(Source: Windows Memory Manager via Node \`os.totalmem()\` / \`os.freemem()\`. 0 tokens used, 100% offline)*`
    ].join('\n');
  }

  // ─── F. CPU Usage ─────────────────────────────────────────────
  const cpu = snap.cpu;
  if (kind === 'cpu' && cpu) {
    return [
      `⚡ **CPU (This PC — Live Hardware Sample)**`,
      '',
      `Load: **${n(cpu.percent).toFixed(1)}%** · Cores: **${n(cpu.cores)}**`,
      cpu.model ? `Model: \`${cpu.model}\`` : '',
      '',
      `*(Sampled from OS idle/busy counters over 150ms. 0 tokens used, 100% offline)*`
    ].filter(Boolean).join('\n');
  }

  if (kind !== 'system') {
    return '⚠️ That OS view could not be read from the current Electron session. Restart FloatGPT once and try again.';
  }

  // ─── G. Full System Overview ──────────────────────────────────
  const lines = [`💻 **${snap.hostname || 'This PC'}** · ${snap.platform || ''}`, ''];
  if (ram) {
    lines.push(`• RAM: **${n(ram.usedGb).toFixed(1)} / ${n(ram.totalGb).toFixed(1)} GB** (${n(ram.percent).toFixed(1)}%)`);
  }
  if (cpu) {
    lines.push(`• CPU: **${n(cpu.percent).toFixed(1)}%** · ${n(cpu.cores)} cores`);
  }
  if (snap.battery) {
    lines.push(`• Battery: **${n(snap.battery.percent)}%** (${snap.battery.statusText || (snap.battery.charging ? 'Charging' : 'On Battery')})`);
  }
  if (snap.desktopFolders) {
    lines.push(`• Desktop Folders: **${snap.desktopFolders.count}**`);
  }
  if (snap.uptimeSec) {
    const h = Math.floor(snap.uptimeSec / 3600);
    const m = Math.floor((snap.uptimeSec % 3600) / 60);
    lines.push(`• Uptime: ${h}h ${m}m`);
  }
  lines.push('', `*(Live OS snapshot. 0 tokens used, 100% offline)*`);
  return lines.join('\n');
}

async function fallbackDesktopItemsViaScript(win: any): Promise<DiagSnapshot | null> {
  const exec = win?.electronAPI?.flow?.executeScript;
  if (!exec) return null;
  const script = `
$dirs = @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:USERPROFILE 'Desktop'), (Join-Path $env:PUBLIC 'Desktop')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
$folders = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$apps = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$files = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
foreach ($d in $dirs) {
  Get-ChildItem -LiteralPath $d -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name.StartsWith('.') -or $_.Name.StartsWith('$') -or $_.Name -ieq 'desktop.ini') { return }
    if ($_.PSIsContainer) { [void]$folders.Add($_.Name) }
    elseif ($_.Extension -in '.lnk','.url','.appref-ms','.exe','.app') { [void]$apps.Add([System.IO.Path]::GetFileNameWithoutExtension($_.Name)) }
    else { [void]$files.Add($_.Name) }
  }
}
@{ paths = @($dirs); folders = @($folders | Sort-Object); apps = @($apps | Sort-Object); files = @($files | Sort-Object) } | ConvertTo-Json -Compress
`;
  try {
    const res = await exec(script);
    if (!res?.success || !res?.output) return null;
    const parsed = JSON.parse(String(res.output).trim());
    const folders = Array.isArray(parsed.folders) ? parsed.folders : (parsed.folders ? [parsed.folders] : []);
    const apps = Array.isArray(parsed.apps) ? parsed.apps : (parsed.apps ? [parsed.apps] : []);
    const files = Array.isArray(parsed.files) ? parsed.files : (parsed.files ? [parsed.files] : []);
    const paths = Array.isArray(parsed.paths) ? parsed.paths : (parsed.paths ? [parsed.paths] : []);
    return {
      ok: true,
      desktopItems: {
        paths,
        total: folders.length + apps.length + files.length,
        folderCount: folders.length,
        appCount: apps.length,
        fileCount: files.length,
        folders,
        apps,
        files,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Universal diagnostics runner with Electron IPC and browser fallbacks.
 */
export async function runSystemDiagnostics(kind: DiagKind): Promise<string> {
  const win = typeof window !== 'undefined' ? window : (globalThis as any).window;
  const api = win?.electronAPI?.os?.snapshot || (globalThis as any).electronAPI?.os?.snapshot;

  if (api) {
    try {
      const snap = await api(kind) as DiagSnapshot;
      if (kind === 'desktop_items' && !snap?.desktopItems) {
        const scriptSnap = await fallbackDesktopItemsViaScript(win);
        if (scriptSnap?.desktopItems) return formatDiagMessage('desktop_items', scriptSnap);
      }
      return formatDiagMessage(kind, snap || { ok: false, error: 'empty snapshot' });
    } catch (err: any) {
      return `⚠️ Hardware read failed: ${err?.message || 'unknown error'}`;
    }
  }

  // Browser Fallback (e.g. Playground Studio on Web)
  if (kind === 'battery' && typeof navigator !== 'undefined' && (navigator as any).getBattery) {
    try {
      const b = await (navigator as any).getBattery();
      return formatDiagMessage('battery', {
        ok: true,
        battery: {
          percent: Math.round(b.level * 100),
          charging: !!b.charging,
          statusText: b.charging ? 'Charging' : 'Discharging (On Battery)'
        }
      });
    } catch {}
  }

  if (kind === 'ram' && typeof navigator !== 'undefined' && (navigator as any).deviceMemory) {
    const totalGb = (navigator as any).deviceMemory;
    return `📊 **Device Memory:** ~**${totalGb} GB** physical RAM reported by browser.\n\n*(Full process breakdown requires the FloatGPT Desktop Orb)*`;
  }

  return '⚠️ This OS-level query requires the **FloatGPT Desktop App (Electron)** to access the local kernel and filesystem. In the web playground, system access is sandboxed.';
}
