/**
 * FloatGPT — Desktop Glance (main process)
 *
 * On-demand context: hide Orb windows, read the restored foreground app,
 * optionally list Explorer/Desktop items, optionally capture pixels.
 * No background screen streaming.
 */

const { BrowserWindow, desktopCapturer, nativeImage, screen } = require('electron');
const { getSharedPrivacy } = require('./screenSharePrivacy.cjs');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SENSITIVE =
  /password|bank login|otp|incognito|inprivate|1password|bitwarden|lastpass|keeper|dashlane|paytm|phonepe|upi pin|credit card/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function runFile(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err) reject(err);
        else resolve(String(stdout || '').trim());
      }
    );
  });
}

function writeTemp(name, body) {
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

function parseJson(raw, fallback) {
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < start) return fallback;
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return fallback;
  }
}

function isFloatProcess(fg) {
  const p = String(fg.process || '').toLowerCase();
  const t = String(fg.title || '').toLowerCase();
  const a = String(fg.app || '').toLowerCase();
  // Cursor/VS Code/Chrome titles often contain the project name "FloatGPT".
  // Those are the screen behind the orb, not the orb.
  if (/\bcursor\b|\bcode\b|chrome|msedge|firefox/.test(p)) return false;
  if (/\b(cursor|visual studio code|google chrome|youtube)\b/.test(t)) return false;
  if (t === 'floatgpt studio' || t === 'floatgpt' || a === 'floatgpt studio' || a === 'floatgpt') return true;
  if ((p === 'electron' || p === 'floatgpt') && /floatgpt studio|^floatgpt$/.test(t)) return true;
  if (/\bfloatgpt studio\b/.test(t) && !/\bcursor\b/.test(t)) return true;
  return false;
}

function inferHost(title) {
  const t = String(title || '');
  const lower = t.toLowerCase();
  const map = [
    [/(\bx\.com\b|\btwitter\b|\b\/ x\b)/, 'x.com'],
    [/\byoutube\b/, 'youtube.com'],
    [/\bgithub\b/, 'github.com'],
    [/\blinkedin\b/, 'linkedin.com'],
    [/\breddit\b/, 'reddit.com'],
    [/\bgmail\b/, 'mail.google.com'],
    [/\bwhatsapp\b/, 'web.whatsapp.com'],
    [/\bstackoverflow\b/, 'stackoverflow.com'],
    [/\bchatgpt\b|\bopenai\b/, 'chatgpt.com'],
  ];
  for (const [re, host] of map) {
    if (re.test(lower)) return host;
  }
  const url = t.match(/https?:\/\/([^/\s]+)/i);
  if (url) return url[1].replace(/^www\./, '');
  return null;
}

function listLocalDir(dir) {
  try {
    if (!dir || !fs.existsSync(dir)) return null;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 48);
    return {
      path: dir,
      items: entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)),
    };
  } catch {
    return null;
  }
}

function resolveEditorProjectFolder(fgTitle) {
  try {
    const parts = String(fgTitle || '').split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    const withoutIde = parts.filter((p) => !/^(visual studio code|cursor)$/i.test(p));
    const projectName = withoutIde.length >= 2 ? withoutIde[withoutIde.length - 1] : withoutIde[0];
    if (!projectName || /[\\/:*?"<>|]/.test(projectName)) return null;

    const home = os.homedir();
    const candidates = [
      process.cwd(),
      path.join(home, 'OneDrive', 'Desktop', 'Projects', projectName),
      path.join(home, 'Desktop', 'Projects', projectName),
      path.join(home, 'Projects', projectName),
      path.join(home, 'OneDrive', 'Desktop', projectName),
      path.join(home, 'Desktop', projectName),
      path.join(home, 'Documents', projectName),
    ];
    const matchDir = candidates.find((dir) => {
      try {
        return dir && path.basename(dir).toLowerCase() === projectName.toLowerCase() && fs.existsSync(dir) && fs.statSync(dir).isDirectory();
      } catch {
        return false;
      }
    });
    if (!matchDir) return null;
    const listed = listLocalDir(matchDir);
    if (!listed) return null;
    const notes = [];
    const pkgPath = path.join(matchDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        notes.push(`package.json: name=${pkg.name || projectName}, version=${pkg.version || 'unknown'}, description=${pkg.description || ''}, scripts=${Object.keys(pkg.scripts || {}).join(', ')}`);
      } catch {}
    }
    const readmePath = path.join(matchDir, 'README.md');
    if (fs.existsSync(readmePath)) {
      try {
        const md = fs.readFileSync(readmePath, 'utf8').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
        if (md) notes.push(`README: ${md}`);
      } catch {}
    }
    return notes.length ? { ...listed, projectBrief: notes.join('\n') } : listed;
  } catch {
    return null;
  }
}

async function getForegroundWindows() {
  const script = writeTemp(
    'floatgpt-fg.ps1',
    `if (-not ('FgWin' -as [type])) {
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class FgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder str, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
}
$hwnd = [FgWin]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 1024
[void][FgWin]::GetWindowText($hwnd, $sb, $sb.Capacity)
$pidOut = [uint32]0
[void][FgWin]::GetWindowThreadProcessId($hwnd, [ref]$pidOut)
$proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
$app = $null
try { $app = $proc.MainModule.FileVersionInfo.FileDescription } catch {}
@{
  hwnd = [int64]$hwnd
  title = $sb.ToString()
  pid = [int64]$pidOut
  process = $proc.ProcessName
  app = $app
} | ConvertTo-Json -Compress
`
  );
  const raw = await runFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    8000
  );
  return parseJson(raw, { title: '', process: '', app: '', hwnd: 0, pid: 0 });
}

async function getExplorerFolder(hwnd) {
  const script = writeTemp(
    'floatgpt-explorer.ps1',
    `param([int64]$TargetHwnd)
$shell = New-Object -ComObject Shell.Application
foreach ($w in @($shell.Windows())) {
  try {
    if ([int64]$w.HWND -eq $TargetHwnd) {
      $names = New-Object System.Collections.Generic.List[string]
      foreach ($i in @($w.Document.Folder.Items())) {
        $names.Add($i.Name) | Out-Null
        if ($names.Count -ge 48) { break }
      }
      @{ path = [string]$w.Document.Folder.Self.Path; items = $names } | ConvertTo-Json -Compress
      exit 0
    }
  } catch {}
}
'{}'
`
  );
  const raw = await runFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-TargetHwnd', String(hwnd || 0)],
    8000
  );
  const parsed = parseJson(raw, null);
  if (parsed && parsed.path) return parsed;
  return null;
}

async function getForegroundMac() {
  const raw = await runFile(
    'osascript',
    [
      '-e',
      'tell application "System Events" to tell (first application process whose frontmost is true)\nset n to name\nset t to ""\ntry\nset t to name of front window\nend try\nreturn n & "|||" & t\nend tell',
    ],
    5000
  );
  const [app, title] = String(raw).split('|||');
  return {
    hwnd: 0,
    pid: 0,
    process: (app || '').trim(),
    app: (app || '').trim(),
    title: (title || '').trim(),
  };
}

async function getFinderFolder() {
  try {
    const raw = await runFile(
      'osascript',
      [
        '-e',
        'tell application "Finder"\nif (count of Finder windows) > 0 then\nreturn POSIX path of (target of front Finder window as alias)\nelse\nreturn POSIX path of (path to desktop folder)\nend if\nend tell',
      ],
      5000
    );
    return listLocalDir(raw.replace(/\r?\n/g, '').trim());
  } catch {
    return listLocalDir(path.join(os.homedir(), 'Desktop'));
  }
}

function ownWindowIds() {
  const hwnds = new Set();
  const pids = new Set([process.pid]);
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      const buf = win.getNativeWindowHandle();
      if (buf && buf.length >= 8) hwnds.add(Number(buf.readBigUInt64LE(0)));
      else if (buf && buf.length >= 4) hwnds.add(buf.readUInt32LE(0));
    } catch {}
    try {
      pids.add(win.webContents.getOSProcessId());
    } catch {}
  }
  return { hwnds, pids };
}

const SKIP_CLASS = /^(progman|workerw|shell_traywnd|shell_secondarytraywnd)$/i;
const SKIP_TITLE = /^(program manager|windows input experience|microsoft text input application|floatgpt|floatgpt studio)$/i;
const SKIP_PROCESS = /^(searchhost|textinputhost|startmenuexperiencehost|lockapp|shellexperiencehost|applicationframehost)$/i;

function windowArea(w) {
  return Math.max(0, Number(w.width) || 0) * Math.max(0, Number(w.height) || 0);
}

function isSmallOverlay(w) {
  const title = String(w.title || '');
  const blob = `${title} ${w.app || ''} ${w.process || ''}`;
  if (/wispr/i.test(blob)) return true;
  if (/picture[\s-]*in[\s-]*picture|mini\s*player|\bwidget\b/i.test(title)) return true;
  const area = windowArea(w);
  return area > 0 && area < 320 * 220;
}

function isUsableWindow(w, own) {
  const title = String(w.title || '').trim();
  const hwnd = Number(w.hwnd || 0);
  const pid = Number(w.pid || 0);
  if (!title) return false;
  if (own.hwnds.has(hwnd) || own.pids.has(pid)) return false;
  if (isFloatProcess(w)) return false;
  if (SKIP_CLASS.test(String(w.className || ''))) return false;
  if (SKIP_TITLE.test(title)) return false;
  if (SKIP_PROCESS.test(String(w.process || ''))) return false;
  return true;
}

function isEditorWindow(w) {
  const processName = String(w.process || '').toLowerCase();
  const appName = String(w.app || '').toLowerCase();
  const title = String(w.title || '').toLowerCase();
  if (processName === 'cursor' || processName === 'code') return true;
  if (appName.includes('cursor') || appName.includes('visual studio code')) return true;
  if (/\s[-–—]\s cursor\b/.test(title) || title.endsWith('cursor')) return true;
  return false;
}

/** Windows at the top of the Z-order (topmost on screen) are the real foreground windows. */
function pickMainWindow(windows, own) {
  const usable = (windows || []).filter((w) => isUsableWindow(w, own));
  const mains = usable.filter((w) => !isSmallOverlay(w));
  const overlays = usable.filter(isSmallOverlay);
  
  // Z-order preserves what is in front right now.
  const primary = mains[0] || usable[0] || null;
  const rest = mains.slice(1);
  const orderedTitles = [
    ...[primary, ...rest].filter(Boolean).map((w) => String(w.title || '').trim()),
    ...overlays.map((w) => `${String(w.title || '').trim()} (small overlay, not the main app)`),
  ].filter(Boolean).slice(0, 8);
  return { primary, overlays, orderedTitles };
}

/** Top-to-bottom visible windows, so we can see what sits under the always-on-top orb. */
async function listZOrderWindows() {
  const script = writeTemp(
    'floatgpt-zorder.ps1',
    `if (-not ('ZOrderWin' -as [type])) {
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public struct ZRect { public int Left; public int Top; public int Right; public int Bottom; }
public class ZOrderWin {
  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder str, int nMaxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder str, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out ZRect rect);
}
"@
}
$hwnd = [ZOrderWin]::GetTopWindow([IntPtr]::Zero)
$list = New-Object System.Collections.Generic.List[object]
while ($hwnd -ne [IntPtr]::Zero -and $list.Count -lt 48) {
  if ([ZOrderWin]::IsWindowVisible($hwnd) -and -not [ZOrderWin]::IsIconic($hwnd)) {
    $rect = New-Object ZRect
    [void][ZOrderWin]::GetWindowRect($hwnd, [ref]$rect)
    $w = [Math]::Max(0, $rect.Right - $rect.Left)
    $h = [Math]::Max(0, $rect.Bottom - $rect.Top)
    if ($w -ge 120 -and $h -ge 120 -and $rect.Left -gt -10000 -and $rect.Top -gt -10000) {
      $title = New-Object System.Text.StringBuilder 512
      $cls = New-Object System.Text.StringBuilder 256
      [void][ZOrderWin]::GetWindowText($hwnd, $title, $title.Capacity)
      [void][ZOrderWin]::GetClassName($hwnd, $cls, $cls.Capacity)
      $tStr = $title.ToString().Trim()
      if ($tStr.Length -gt 0 -and $tStr -notmatch "^(Program Manager|Settings)$") {
        $pidOut = [uint32]0
        [void][ZOrderWin]::GetWindowThreadProcessId($hwnd, [ref]$pidOut)
        $proc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
        $app = $null
        try { $app = $proc.MainModule.FileVersionInfo.FileDescription } catch {}
        $list.Add([pscustomobject]@{
          hwnd = [int64]$hwnd
          title = $tStr
          className = $cls.ToString()
          pid = [int64]$pidOut
          process = $proc.ProcessName
          app = $app
          width = $w
          height = $h
        }) | Out-Null
      }
    }
  }
  $hwnd = [ZOrderWin]::GetWindow($hwnd, 2)
}
@{ windows = $list } | ConvertTo-Json -Compress -Depth 4
`
  );
  const raw = await runFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    8000
  );
  const parsed = parseJson(raw, { windows: [] });
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed.windows)) return parsed.windows;
  if (parsed.windows && typeof parsed.windows === 'object') return [parsed.windows];
  return [];
}

function sourceIsSelf(source) {
  const name = String(source?.name || '').trim();
  if (!name) return false;
  if (/\b(cursor|visual studio code|google chrome|youtube|mozilla firefox)\b/i.test(name)) return false;
  return /floatgpt studio/i.test(name) || /^floatgpt$/i.test(name);
}

async function capturePixels() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const w = Math.min(1280, Math.round(display.size.width * (display.scaleFactor || 1)));
  const h = Math.min(720, Math.round(display.size.height * (display.scaleFactor || 1)));
  const sources = await desktopCapturer.getSources({
    types: ['window', 'screen'],
    thumbnailSize: { width: w, height: h },
  });
  const openWindows = [];
  const seen = new Set();
  for (const source of sources) {
    if (!source.id.startsWith('window:') || sourceIsSelf(source)) continue;
    const name = String(source.name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    if (SKIP_TITLE.test(name)) continue;
    seen.add(name.toLowerCase());
    openWindows.push(name);
    if (openWindows.length >= 8) break;
  }
  const screenMatch =
    sources.find((s) => s.id.startsWith('screen:') && s.display_id && String(s.display_id) === String(display.id)) ||
    sources.find((s) => s.id.startsWith('screen:'));
  const screenshot = screenMatch && !screenMatch.thumbnail.isEmpty() ? screenMatch.thumbnail.toDataURL() : null;
  return { screenshot, openWindows };
}

async function ocrImage(dataUrl, timeoutMs = 8000) {
  if (!dataUrl || process.platform !== 'win32') return { ok: true, ocrText: '' };
  try {
    const comma = String(dataUrl).indexOf(',');
    const base64 = comma >= 0 ? String(dataUrl).slice(comma + 1) : String(dataUrl);
    const buf = Buffer.from(base64, 'base64');
    if (!buf.length || buf.length > 7_000_000) return { ok: true, ocrText: '' };
    const image = nativeImage.createFromBuffer(buf);
    if (image.isEmpty()) return { ok: true, ocrText: '' };
    const text = await runOcrOnBase64(ocrCopy(image).toDataURL(), timeoutMs);
    return { ok: true, ocrText: text };
  } catch (err) {
    console.warn('[Pencil] OCR failed:', err.message);
    return { ok: true, ocrText: '' };
  }
}

async function runOcrOnBase64(base64DataUrl, timeoutMs = 6000) {
  if (!base64DataUrl || process.platform !== 'win32') return '';
  try {
    const comma = base64DataUrl.indexOf(',');
    const base64 = comma >= 0 ? base64DataUrl.slice(comma + 1) : base64DataUrl;
    const buf = Buffer.from(base64, 'base64');
    const tempFile = path.join(os.tmpdir(), `float-ocr-${Date.now()}.png`);
    fs.writeFileSync(tempFile, buf);

    const scriptPath = path.join(__dirname, 'screenOcr.ps1');
    const text = await runFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, tempFile],
      timeoutMs
    );
    try { fs.unlinkSync(tempFile); } catch {}
    return String(text || '').trim();
  } catch (err) {
    console.warn('[Glance] Local OCR failed:', err.message);
    return '';
  }
}

function hideAppWindows() {
  global.__floatGlance = true;
  return getSharedPrivacy().beginCaptureHide();
}

function restoreAppWindows(hidden) {
  try {
    getSharedPrivacy().endCaptureHide(hidden);
  } finally {
    global.__floatGlance = false;
  }
}

async function gatherGlance(opts = {}) {
  const includeScreenshot = !!opts.includeScreenshot;
  const includeFolder = opts.includeFolder !== false;
  let ranked = { primary: null, orderedTitles: [] };
  if (process.platform === 'win32') {
    try {
      ranked = pickMainWindow(await listZOrderWindows(), ownWindowIds());
    } catch (err) {
      console.warn('[Glance] Could not read the window behind the orb:', err.message);
    }
  }
  const hidden = hideAppWindows();
  try {
    await sleep(320);
    let fg =
      process.platform === 'darwin' ? await getForegroundMac() : await getForegroundWindows();
    if (ranked.primary) fg = ranked.primary;
    else if (!fg || isFloatProcess(fg)) {
      fg = fg || { title: '', process: '', app: '' };
    }

    let folder = null;
    if (includeFolder && !isFloatProcess(fg)) {
      const proc = String(fg.process || '').toLowerCase();
      const title = String(fg.title || '').toLowerCase();
      if (process.platform === 'win32') {
        if (proc === 'explorer') {
          folder = await getExplorerFolder(fg.hwnd);
          if (!folder) folder = listLocalDir(path.join(os.homedir(), 'Desktop'));
        } else if (isEditorWindow(fg) || /\bvisual studio code\b|\bcursor\b/.test(title)) {
          folder = resolveEditorProjectFolder(fg.title);
        }
      } else if (process.platform === 'darwin') {
        if (proc === 'finder' || title.includes('desktop')) {
          folder = await getFinderFolder();
        } else if (isEditorWindow(fg) || /\bvisual studio code\b|\bcursor\b/.test(title)) {
          folder = resolveEditorProjectFolder(fg.title);
        }
      }
    }
    if (includeFolder && opts.forceDesktop && !folder) {
      folder = listLocalDir(path.join(os.homedir(), 'Desktop'));
    }

    const sensitive = SENSITIVE.test(String(fg.title || '')) || SENSITIVE.test(String(fg.app || ''));
    let screenshot = null;
    let ocrText = '';
    let openWindows = [];
    let shotNames = [];
    if (includeScreenshot && !sensitive) {
      const shot = await capturePixels();
      screenshot = shot.screenshot;
      shotNames = shot.openWindows || [];
      openWindows = shotNames.slice();

      if (screenshot && process.platform === 'win32') {
        try {
          ocrText = await runOcrOnBase64(screenshot);
        } catch (ocrErr) {
          console.warn('[Glance] Local OCR extraction failed:', ocrErr.message);
        }
      }
    }
    if (ranked.orderedTitles && ranked.orderedTitles.length) {
      openWindows = ranked.orderedTitles.slice();
    } else if (!openWindows.length && fg && !isFloatProcess(fg) && fg.title) {
      openWindows = [fg.title];
    }
    const seen = new Set(openWindows.map((name) => String(name).toLowerCase()));
    for (const name of shotNames) {
      if (!seen.has(String(name).toLowerCase())) {
        openWindows.push(name);
        seen.add(String(name).toLowerCase());
      }
    }
    // Accurately determine the application display name from process and title
    if (fg && (fg.title || fg.process)) {
      const lower = `${fg.app || ''} ${fg.process || ''} ${fg.title || ''}`.toLowerCase();
      if (lower.includes('visual studio code') || lower.includes('code.exe') || /\bcode\b/.test(fg.process || '')) {
        fg.app = 'Visual Studio Code';
      } else if (lower.includes('copilot')) {
        fg.app = 'Microsoft Copilot';
      } else if (lower.includes('msedge') || lower.includes('edge')) {
        fg.app = lower.includes('copilot') ? 'Microsoft Copilot' : 'Microsoft Edge';
      } else if (lower.includes('chrome')) {
        fg.app = 'Google Chrome';
      } else if (lower.includes('cursor')) {
        fg.app = 'Cursor';
      }
    }

    return {
      ok: true,
      foreground: {
        app: fg.app || fg.process || 'Unknown',
        process: fg.process || '',
        title: fg.title || '',
        host: inferHost(fg.title),
      },
      openWindows,
      folder,
      screenshot,
      ocrText,
      redacted: includeScreenshot && sensitive,
      lookedAtSelf: isFloatProcess(fg) && openWindows.length === 0,
    };
  } catch (err) {
    return { ok: false, error: err.message || 'Glance failed' };
  } finally {
    restoreAppWindows(hidden);
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Small UI text, such as a file name, is too fine for Windows OCR until it is enlarged. */
function ocrCopy(image) {
  const size = image.getSize();
  const long = Math.max(size.width, size.height);
  if (long >= 900 || long < 8) return image;
  const ratio = Math.min(3, 900 / long);
  return image.resize({
    width: Math.max(1, Math.round(size.width * ratio)),
    height: Math.max(1, Math.round(size.height * ratio)),
    quality: 'best',
  });
}

/**
 * Hide the orb, capture the display under it, and return only the marked
 * rectangle plus the words Windows can read inside that crop.
 * rect is CSS pixels inside the FloatGPT window.
 */
async function captureRegion(win, rect) {
  if (!win || win.isDestroyed()) return { ok: false, error: 'The window is not available.' };
  const x = Number(rect?.x);
  const y = Number(rect?.y);
  const width = Number(rect?.width);
  const height = Number(rect?.height);
  if (![x, y, width, height].every((n) => Number.isFinite(n)) || width < 8 || height < 8) {
    return { ok: false, error: 'Draw a mark first.' };
  }
  const content = win.getContentBounds();
  const display = screen.getDisplayMatching(content);
  const privacy = getSharedPrivacy();
  const hidden = privacy.beginCaptureHide();
  try {
    await sleep(140);
    if (rect?.enforcePrivacy) {
      try {
        const fg = process.platform === 'darwin' ? await getForegroundMac() : await getForegroundWindows();
        if (fg && !isFloatProcess(fg) && (SENSITIVE.test(String(fg.title || '')) || SENSITIVE.test(String(fg.app || '')))) {
          return {
            ok: false,
            redacted: true,
            error: 'Sensitive window detected (password, bank, OTP, or private browser). Screen capture blocked for privacy.',
          };
        }
      } catch {
        // Proceed only if foreground inspection itself failed cleanly; renderer still redacts known hints.
      }
    }
    const scale = display.scaleFactor || 1;
    let capW = Math.max(1, Math.round(display.size.width * scale));
    let capH = Math.max(1, Math.round(display.size.height * scale));
    const edge = Math.max(capW, capH);
    if (edge > 1920) {
      const ratio = 1920 / edge;
      capW = Math.max(1, Math.round(capW * ratio));
      capH = Math.max(1, Math.round(capH * ratio));
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: capW, height: capH },
    });
    const match = sources.find((source) => source.display_id && String(source.display_id) === String(display.id)) || sources[0];
    if (!match || match.thumbnail.isEmpty()) return { ok: false, error: 'The screen could not be read.' };
    const image = match.thumbnail;
    const size = image.getSize();
    const sx = size.width / Math.max(1, display.size.width);
    const sy = size.height / Math.max(1, display.size.height);
    const pad = 14;
    const dipX = clamp(content.x + x - pad, display.bounds.x, display.bounds.x + display.size.width - 1);
    const dipY = clamp(content.y + y - pad, display.bounds.y, display.bounds.y + display.size.height - 1);
    const dipR = clamp(content.x + x + width + pad, dipX + 1, display.bounds.x + display.size.width);
    const dipB = clamp(content.y + y + height + pad, dipY + 1, display.bounds.y + display.size.height);
    let cropX = Math.round((dipX - display.bounds.x) * sx);
    let cropY = Math.round((dipY - display.bounds.y) * sy);
    let cropW = Math.round((dipR - dipX) * sx);
    let cropH = Math.round((dipB - dipY) * sy);
    cropX = clamp(cropX, 0, size.width - 1);
    cropY = clamp(cropY, 0, size.height - 1);
    cropW = clamp(cropW, 1, size.width - cropX);
    cropH = clamp(cropH, 1, size.height - cropY);
    let cropped = image.crop({ x: cropX, y: cropY, width: cropW, height: cropH });
    const croppedSize = cropped.getSize();
    const long = Math.max(croppedSize.width, croppedSize.height);
    if (long > 1280) {
      const ratio = 1280 / long;
      cropped = cropped.resize({
        width: Math.max(1, Math.round(croppedSize.width * ratio)),
        height: Math.max(1, Math.round(croppedSize.height * ratio)),
        quality: 'good',
      });
    }
    const imageUrl = cropped.toDataURL();
    let ocrText = '';
    if (rect?.ocr !== false && process.platform === 'win32') {
      try { ocrText = await runOcrOnBase64(ocrCopy(cropped).toDataURL(), 12000); } catch {}
    }
    return {
      ok: true,
      image: imageUrl,
      ocrText,
      originX: Math.round(dipX - content.x),
      originY: Math.round(dipY - content.y),
      cropWidth: Math.max(1, Math.round((dipR - dipX))),
      cropHeight: Math.max(1, Math.round((dipB - dipY))),
    };
  } catch (err) {
    return { ok: false, error: err.message || 'The mark could not be read.' };
  } finally {
    privacy.endCaptureHide(hidden);
  }
}

module.exports = { gatherGlance, inferHost, captureRegion, ocrImage };
