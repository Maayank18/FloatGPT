/**
 * TypeScript declarations for the Electron IPC bridge.
 * These types match the API exposed in electron/preload.cjs.
 */

interface DisplayInfo {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

export interface ScreenSharePrivacyState {
  excludeFromCapture: boolean;
  manuallyHidden: boolean;
  supported: boolean;
  windowsBuild: number | null;
  status: 'off' | 'enabling' | 'enabled-unverified' | 'unsupported' | 'hidden';
  externalCaptureVerified: false;
  restoreShortcut: string;
  summonShortcut: string;
  detail: string;
}

export interface ElectronAPI {
  // ─── Window Management ─────────────────────────────────────
  getWindowPosition: () => Promise<{ x: number; y: number }>;
  setWindowPosition: (x: number, y: number, size?: { width: number; height: number }) => void;
  snapToBounds: (orbParams?: { orbX: number, orbY: number, orbSize: number }) => Promise<void>;
  getScreenSize: () => Promise<{ width: number; height: number }>;
  resizeWindow: (params: {
    width: number;
    height: number;
    panelOnLeft: boolean;
    panelOnTop: boolean;
    collapsing: boolean;
    fixedOrb?: boolean;
    currentOrbX?: number;
    currentOrbY?: number;
    newOrbX?: number;
    newOrbY?: number;
  }) => Promise<void>;
  setCallBounds?: (bounds: { x: number; y: number; width: number; height: number }) => Promise<void>;
  setIgnoreMouseEvents: (ignore: boolean, options?: { forward?: boolean }) => void;
  openExternal: (url: string) => Promise<boolean>;
  forceShow: () => Promise<void>;

  screenSharePrivacy: {
    getState: () => Promise<ScreenSharePrivacyState>;
    setExcludeFromCapture: (enabled: boolean) => Promise<ScreenSharePrivacyState>;
    hideNow: () => Promise<ScreenSharePrivacyState>;
    restore: () => Promise<ScreenSharePrivacyState>;
    onState: (callback: (state: ScreenSharePrivacyState) => void) => () => void;
  };

  applySettings: (settings: any) => void;

  // ─── Feature 1: Global Hotkey (Summon) ─────────────────────
  /** Subscribe to global hotkey toggle events. Returns an unsubscribe function. */
  onTogglePanel: (callback: () => void) => () => void;

  // ─── Focus + Sync Handlers ─────────────────────────────────
  syncState: (state: any) => void;
  onGuardianViolation: (callback: (data: any) => void) => () => void;

  // ─── Feature 4: Desktop Screenshot Vision ─────────────────
  /** Captures a screenshot. Returns base64 PNG data URL or null. */
  captureScreenshot: () => Promise<string | null>;
  /** Crop the screen behind the orb to a rectangle in window CSS pixels. */
  captureRegion?: (rect: { x: number; y: number; width: number; height: number; ocr?: boolean; enforcePrivacy?: boolean }) => Promise<{
    ok?: boolean;
    error?: string;
    redacted?: boolean;
    image?: string;
    ocrText?: string;
    originX?: number;
    originY?: number;
    cropWidth?: number;
    cropHeight?: number;
  }>;
  /** Read words from an image the pencil already prepared. No screen capture. */
  ocrImage?: (dataUrl: string) => Promise<{ ok?: boolean; ocrText?: string }>;
  /** Captures the screen behind the orb and writes a PDF into Downloads. */
  saveScreenPdf: () => Promise<{ ok?: boolean; file?: string }>;

  desktopContext: {
    glance: (opts?: { includeScreenshot?: boolean; includeFolder?: boolean; forceDesktop?: boolean }) => Promise<{
      ok?: boolean;
      error?: string;
      foreground?: { app?: string; process?: string; title?: string; host?: string | null };
      folder?: { path?: string; items?: string[]; projectBrief?: string } | null;
      screenshot?: string | null;
      ocrText?: string;
      openWindows?: string[];
      redacted?: boolean;
      lookedAtSelf?: boolean;
    }>;
  };

  os: {
    snapshot: (kind?: 'ram' | 'cpu' | 'battery' | 'system' | 'all' | 'desktop_folders' | 'screen_recordings' | 'top_processes' | 'ram_hogs' | 'open_taskmgr_and_ram') => Promise<{
      ok?: boolean;
      error?: string;
      hostname?: string;
      platform?: string;
      uptimeSec?: number;
      ram?: { totalGb: number; usedGb: number; freeGb: number; percent: number };
      cpu?: { percent: number; cores: number; model: string };
      battery?: { percent: number; charging: boolean; status?: number; statusText?: string } | null;
      desktopFolders?: { path: string; count: number; folders: string[] };
      screenRecordings?: {
        count: number;
        totalBytes: number;
        totalMb: number;
        totalGb: number;
        locations: { dir: string; count: number }[];
        recent: { name: string; folder: string; sizeMb: number; date: string }[];
      };
      processes?: { name: string; displayName?: string; instances: number; bytes: number; mb: number }[];
      taskManagerOpened?: boolean;
      openedAppName?: string;
    }>;
  };

  tts: {
    speak: (text: string, options?: { voice?: string; rate?: string; pitch?: string }) => Promise<{
      ok: boolean;
      audioBase64?: string;
      mimeType?: string;
      voice?: string;
      error?: string;
      fallback?: string;
    }>;
  };

  media: {
    control: (
      action: 'toggle' | 'play' | 'pause' | 'mute' | 'volume_up' | 'volume_down' | 'next' | 'prev' | 'zoom_in' | 'zoom_out' | 'zoom_reset' | 'switch_tab' | 'prev_tab' | 'switch_app' | 'scroll_down' | 'scroll_up' | 'scroll_top' | 'scroll_bottom' | 'open_chat' | 'find_on_page' | 'close_tab',
      opts?: { query?: string; steps?: number }
    ) => Promise<{
      ok: boolean;
      action?: string;
      error?: string;
    }>;
  };

  // ─── Feature 5: Multi-Monitor Snap Physics ────────────────
  /** Returns all connected displays. */
  getAllDisplays: () => Promise<DisplayInfo[]>;
  /** Returns the display nearest to the current window center. */
  getNearestDisplay: () => Promise<{ bounds: DisplayInfo['bounds']; workArea: DisplayInfo['workArea'] }>;

  // ─── Flow Agent ───────────────────────────────────────────
  flow: {
    /** Open an application by name */
    openApp: (name: string) => Promise<boolean>;
    /** Open a URL in the default browser */
    openUrl: (url: string, opts?: { reuseOnly?: boolean }) => Promise<boolean>;
    /** Search the web using the default browser */
    searchWeb: (query: string) => Promise<boolean>;
    /** Focus a window by title */
    focusWindow: (title: string) => Promise<boolean>;
    /** Check if Python 3 is available */
    checkPython: () => Promise<boolean>;
    /** Get Flow agent status */
    getStatus: () => Promise<{ trayMode: boolean; platform: string }>;
    /** Apply desktop agent settings */
    applyAgentSettings: (settings: any) => void;
    /** Execute arbitrary OS Script safely through the security guard */
    executeScript: (script: string, options?: { confirmed?: boolean }) => Promise<{ success: boolean; output: string }>;
    typeText: (text: string, target?: 'screen' | 'chat') => Promise<{ ok: boolean; error?: string }>;
    editorTerminal: () => Promise<{ ok: boolean; error?: string }>;
    writeUserFile: (opts: {
      folder?: 'desktop' | 'documents';
      name: string;
      content?: string;
      openAfter?: boolean;
    }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  };

  hands: {
    run: (job: {
      kind: 'email' | 'form' | 'editor' | 'confirm';
      toName?: string;
      toEmail?: string;
      subject?: string;
      body?: string;
      label?: string;
      value?: string;
      fields?: { label: string; value: string }[];
      prompt?: string;
      sendNow?: boolean;
      target?: 'email' | 'form' | 'editor';
    }) => Promise<{ ok?: boolean; reason?: string; sent?: boolean; error?: string; filled?: string[]; missed?: string[] }>;
  };

  whatsapp: {
    send: (payload: { phone: string; text: string }) => Promise<{ success: boolean; error?: string; qr?: boolean }>;
    status: () => Promise<{ ready?: boolean; loggedIn?: boolean; qr?: boolean; open?: boolean }>;
    openSession: () => Promise<any>;
    closeSession: () => Promise<{ closed?: boolean }>;
    link?: () => Promise<WhatsAppLinkStatus>;
    unlink?: () => Promise<WhatsAppLinkStatus>;
    linkedStatus?: () => Promise<WhatsAppLinkStatus>;
    sendLinked?: (payload: { phone: string; text: string }) => Promise<{ success: boolean; linked?: boolean; error?: string }>;
    onLinked?: (callback: (status: WhatsAppLinkStatus) => void) => () => void;
  };

  beside: {
    start: (name: string) => Promise<{ ok: boolean; discovery?: boolean; name?: string; code?: string; error?: string }>;
    stop: () => Promise<{ ok: boolean }>;
    setName: (name: string) => Promise<{ ok: boolean; name?: string }>;
    call: (target: { address: string; name?: string }) => Promise<{ ok: boolean; error?: string }>;
    join: (code: string) => Promise<{ ok: boolean; error?: string }>;
    newCode: () => Promise<{ ok: boolean; code?: string; error?: string }>;
    send: (message: BesideSignal) => Promise<{ ok: boolean; error?: string }>;
    hangup: () => Promise<{ ok: boolean }>;
    openDock?: (payload: { action: 'host' | 'guest'; code?: string; name?: string }) => Promise<{ ok: boolean; already?: boolean; code?: string; error?: string }>;
    lobby?: (open: boolean) => Promise<{ ok: boolean; dock?: { open: boolean; size?: 'mini' | 'rest' | 'large' } }>;
    claim?: () => Promise<{ ok: boolean; action?: 'host' | 'guest'; code?: string; name?: string; ownCode?: string }>;
    endDock?: () => Promise<{ ok: boolean }>;
    dockStatus?: () => Promise<{ open: boolean; size?: 'mini' | 'rest' | 'large' }>;
    showDock?: () => Promise<{ ok: boolean; size?: 'mini' | 'rest' | 'large' }>;
    setDockSize?: (size: 'mini' | 'rest' | 'large') => Promise<{ ok: boolean; size?: 'mini' | 'rest' | 'large' }>;
    moveDock?: (x: number, y: number) => void;
    onEvent: (callback: (event: BesideEvent) => void) => () => void;
    onDock?: (callback: (status: { open: boolean; size?: 'mini' | 'rest' | 'large' }) => void) => () => void;
    onLocalEnd?: (callback: () => void) => () => void;
  };

  mcp?: {
    getWorkspaceStatus: () => Promise<{ enabled: boolean; connected: boolean; email?: string; error?: string; readOnly?: boolean }>;
    toggleWorkspace: (enabled: boolean) => Promise<{ enabled: boolean; connected: boolean; email?: string; error?: string }>;
    connectWorkspace: (credentials: { clientId: string; clientSecret: string }) => Promise<{ ok: boolean; email?: string; error?: string }>;
    disconnectWorkspace: () => Promise<{ ok: boolean }>;
    executeWorkspaceTool: (toolName: string, args: Record<string, unknown>, approved?: boolean) => Promise<{
      ok?: boolean;
      needsApproval?: boolean;
      tool?: string;
      args?: Record<string, unknown>;
      summary?: string;
      text?: string;
      error?: string;
    }>;
  };

  clipboard?: {
    writeText: (text: string) => Promise<{ ok: boolean; error?: string }>;
    readText: () => Promise<string>;
  };
}

export interface BesideSignal {
  t: string;
  sdp?: string;
  name?: string;
  id?: string;
  c?: RTCIceCandidateInit;
}

export interface BesideEvent {
  kind: 'peers' | 'phase' | 'signal' | 'closed' | 'code';
  peers?: { id: string; name: string; ip: string }[];
  code?: string;
  phase?: 'idle' | 'ringing' | 'incoming';
  peerName?: string;
  peerId?: string;
  error?: string;
  message?: BesideSignal;
}

export interface WhatsAppLinkNotice {
  id: string;
  from: string;
  jid: string;
  text: string;
  at: number;
  important: boolean;
}

export interface WhatsAppLinkStatus {
  ok?: boolean;
  linked?: boolean;
  saved?: boolean;
  connecting?: boolean;
  qrDataUrl?: string;
  error?: string;
  recent?: WhatsAppLinkNotice[];
  latest?: WhatsAppLinkNotice | null;
  contacts?: { name: string; phone: string }[];
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
