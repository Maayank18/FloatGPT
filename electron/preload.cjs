const { contextBridge, ipcRenderer } = require('electron');

/**
 * Exposes a minimal, secure API to the renderer process.
 * The React app accesses this via `window.electronAPI`.
 */
contextBridge.exposeInMainWorld('electronAPI', {
  // ─── Window Management ───────────────────────────────────────
  /** Get the current window position on screen */
  getWindowPosition: () => ipcRenderer.invoke('electron:get-window-position'),

  /** Set the current window position on screen */
  setWindowPosition: (x, y, size) => ipcRenderer.send('electron:set-window-position', {
    x,
    y,
    width: size?.width,
    height: size?.height,
  }),

  /** Snaps the window securely inside the bounds of the nearest monitor */
  snapToBounds: (orbParams) => ipcRenderer.invoke('electron:snap-to-bounds', orbParams),

  /** Get the primary display work area dimensions */
  getScreenSize: () => ipcRenderer.invoke('electron:get-screen-size'),

  /**
   * Resize and reposition the window.
   * @param {object} params - { width, height, panelOnLeft, panelOnTop, collapsing }
   */
  resizeWindow: (params) => ipcRenderer.invoke('electron:resize-window', params),
  setCallBounds: (bounds) => ipcRenderer.invoke('electron:set-call-bounds', bounds),

  /**
   * Set window to ignore mouse events (make it click-through).
   */
  setIgnoreMouseEvents: (ignore, options) => ipcRenderer.send('set-ignore-mouse-events', ignore, options),

  /** Open a URL in the user's default browser */
  openExternal: (url) => ipcRenderer.invoke('electron:open-external', url),

  /** Forcefully unhide the window if it was hidden via hotkey */
  forceShow: () => ipcRenderer.invoke('electron:force-show'),

  screenSharePrivacy: {
    getState: () => ipcRenderer.invoke('privacy:get-state'),
    setExcludeFromCapture: (enabled) => ipcRenderer.invoke('privacy:set-exclude', enabled),
    hideNow: () => ipcRenderer.invoke('privacy:hide-now'),
    restore: () => ipcRenderer.invoke('privacy:restore'),
    onState: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('privacy:state', handler);
      return () => ipcRenderer.removeListener('privacy:state', handler);
    },
  },



  // ─── Settings ─────────────────────────────────────────────────
  /**
   * Apply OS-level settings (startup, always-on-top, hotkeys)
   */
  applySettings: (settings) => ipcRenderer.send('apply-settings', settings),

  // ─── Feature 1: Global Hotkey (Summon) ───────────────────────
  /**
   * Subscribe to the global hotkey toggle event from the main process.
   * The callback fires when the user presses Ctrl+Shift+Space from any app.
   * Returns an unsubscribe function for cleanup.
   */
  onTogglePanel: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('electron:toggle-panel', handler);
    // Return cleanup function
    return () => ipcRenderer.removeListener('electron:toggle-panel', handler);
  },

  // ─── Feature 4: Desktop Screenshot Vision ───────────────────
  /**
   * Captures a screenshot of the current desktop.
   * Returns a base64-encoded PNG data URL, or null on failure.
   */
  captureScreenshot: () => ipcRenderer.invoke('electron:capture-screenshot'),
  captureRegion: (rect) => ipcRenderer.invoke('electron:capture-region', rect),
  ocrImage: (dataUrl) => ipcRenderer.invoke('electron:ocr-image', dataUrl),
  saveScreenPdf: () => ipcRenderer.invoke('electron:save-screen-pdf'),

  desktopContext: {
    glance: (opts) => ipcRenderer.invoke('desktop:glance', opts),
  },

  os: {
    snapshot: (kind, options) => ipcRenderer.invoke('os:snapshot', kind || 'system', options),
  },

  git: {
    status: (dir) => ipcRenderer.invoke('git:status', dir),
    diff: (dir, ref) => ipcRenderer.invoke('git:diff', dir, ref),
    log: (dir, count) => ipcRenderer.invoke('git:log', dir, count),
  },

  tts: {
    speak: (text, options) => ipcRenderer.invoke('tts:speak', text, options),
  },

  media: {
    control: (action, opts) => ipcRenderer.invoke('media:control', action, opts),
  },

  // ─── Feature 5: Multi-Monitor Snap Physics ──────────────────
  /**
   * Returns an array of all connected display objects.
   * Each object contains { id, bounds, workArea, scaleFactor }.
   */
  getAllDisplays: () => ipcRenderer.invoke('electron:get-all-displays'),

  /**
   * Returns the display nearest to the current window center.
   * Contains { bounds, workArea }.
   */
  getNearestDisplay: () => ipcRenderer.invoke('electron:get-nearest-display'),

  // ─── Flow Agent ─────────────────────────────────────────────
  flow: {
    /** Open an application by name */
    openApp: (name) => ipcRenderer.invoke('flow:open-app', name),
    /** Open a URL in the default browser */
    openUrl: (url, opts) => ipcRenderer.invoke('flow:open-url', url, opts),
    /** Search the web using the default browser */
    searchWeb: (query) => ipcRenderer.invoke('flow:search-web', query),
    /** Focus a window by title */
    focusWindow: (title) => ipcRenderer.invoke('flow:focus-window', title),
    /** Check if Python 3 is available */
    checkPython: () => ipcRenderer.invoke('flow:check-python'),
    /** Get Flow agent status */
    getStatus: () => ipcRenderer.invoke('flow:get-status'),
    /** Apply desktop agent settings */
    applyAgentSettings: (settings) => ipcRenderer.send('apply-desktop-agent-settings', settings),
    /** Execute arbitrary OS Script (DANGEROUS) */
    executeScript: (script, options) => ipcRenderer.invoke('flow:execute-script', script, options),
    typeText: (text, target) => ipcRenderer.invoke('flow:type-text', text, target),
    editorTerminal: () => ipcRenderer.invoke('flow:editor-terminal'),
    writeUserFile: (opts) => ipcRenderer.invoke('flow:write-user-file', opts || {}),
  },

  hands: {
    run: (job) => ipcRenderer.invoke('hands:run', job),
  },

  whatsapp: {
    send: (payload) => ipcRenderer.invoke('whatsapp:send', payload),
    status: () => ipcRenderer.invoke('whatsapp:status'),
    openSession: () => ipcRenderer.invoke('whatsapp:open-session'),
    closeSession: () => ipcRenderer.invoke('whatsapp:close-session'),
    link: () => ipcRenderer.invoke('whatsapp:link'),
    unlink: () => ipcRenderer.invoke('whatsapp:unlink'),
    linkedStatus: () => ipcRenderer.invoke('whatsapp:linked-status'),
    sendLinked: (payload) => ipcRenderer.invoke('whatsapp:send-linked', payload),
    onLinked: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('whatsapp:linked', handler);
      return () => ipcRenderer.removeListener('whatsapp:linked', handler);
    },
  },

  beside: {
    start: (name) => ipcRenderer.invoke('beside:start', name),
    stop: () => ipcRenderer.invoke('beside:stop'),
    setName: (name) => ipcRenderer.invoke('beside:set-name', name),
    call: (target) => ipcRenderer.invoke('beside:call', target),
    join: (code) => ipcRenderer.invoke('beside:join', code),
    newCode: () => ipcRenderer.invoke('beside:new-code'),
    send: (message) => ipcRenderer.invoke('beside:send', message),
    hangup: () => ipcRenderer.invoke('beside:hangup'),
    openDock: (payload) => ipcRenderer.invoke('beside:open-dock', payload),
    lobby: (open) => ipcRenderer.invoke('beside:lobby', !!open),
    claim: () => ipcRenderer.invoke('beside:claim'),
    endDock: () => ipcRenderer.invoke('beside:dock-end'),
    dockStatus: () => ipcRenderer.invoke('beside:dock-status'),
    showDock: () => ipcRenderer.invoke('beside:dock-show'),
    setDockSize: (size) => ipcRenderer.invoke('beside:dock-size', size),
    moveDock: (x, y) => ipcRenderer.send('beside:dock-move', x, y),
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('beside:event', handler);
      return () => ipcRenderer.removeListener('beside:event', handler);
    },
    onDock: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('beside:dock', handler);
      return () => ipcRenderer.removeListener('beside:dock', handler);
    },
    onLocalEnd: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('beside:local-end', handler);
      return () => ipcRenderer.removeListener('beside:local-end', handler);
    },
  },

  clipboard: {
    writeText: (text) => ipcRenderer.invoke('electron:clipboard-write', text),
    readText: () => ipcRenderer.invoke('electron:clipboard-read'),
  },

  dialog: {
    openDirectory: () => ipcRenderer.invoke('dialog:open-directory'),
  },

  git: {
    status: (targetDir) => ipcRenderer.invoke('git:status', targetDir),
    diff: (targetDir, ref) => ipcRenderer.invoke('git:diff', targetDir, ref),
    log: (targetDir, count) => ipcRenderer.invoke('git:log', targetDir, count),
    remote: (targetDir) => ipcRenderer.invoke('git:remote', targetDir),
  },

  os: {
    snapshot: (kind, options) => ipcRenderer.invoke('os:snapshot', kind, options),
  },

  // ─── Digital Guardian ──────────────────────────────────────────
  /** Sync minimal productivity state to the main process (for Focus Mode) */
  syncState: (state) => {
    const sanitized = {
      settings: {
        productivity: {
          focusMode: state?.settings?.productivity?.focusMode,
          focusBlocklist: state?.settings?.productivity?.focusBlocklist
        }
      }
    };
    ipcRenderer.send('electron:sync-state', sanitized);
  },

  /** Listen for Focus Mode violations from the OS Scanner */
  onGuardianViolation: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('guardian-violation', handler);
    return () => ipcRenderer.removeListener('guardian-violation', handler);
  },

  mcp: {
    getWorkspaceStatus: () => ipcRenderer.invoke('mcp:workspace-status'),
    toggleWorkspace: (enabled) => ipcRenderer.invoke('mcp:workspace-toggle', enabled === true),
    connectWorkspace: (credentials) => ipcRenderer.invoke('mcp:workspace-connect', {
      clientId: credentials?.clientId,
      clientSecret: credentials?.clientSecret,
    }),
    disconnectWorkspace: () => ipcRenderer.invoke('mcp:workspace-disconnect'),
    executeWorkspaceTool: (toolName, args, approved) => ipcRenderer.invoke('mcp:workspace-execute', {
      tool: toolName,
      args: args && typeof args === 'object' ? args : {},
      approved: approved === true,
    }),
  },
});

