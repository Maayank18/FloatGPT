/** True only for the orb window's own top-level page on the app origin. */
function isTrustedIpcSender(event, mainWindow, trustedOrigin) {
  try {
    if (!event || !mainWindow || mainWindow.isDestroyed()) return false;
    if (event.sender !== mainWindow.webContents) return false;
    const frame = event.senderFrame;
    if (frame && frame.parent) return false;
    const url = (frame && frame.url) || event.sender.getURL();
    return new URL(url).origin === trustedOrigin;
  } catch {
    return false;
  }
}

/** True for the Beside call window only. It may use the call bridge, not the rest of the desktop. */
function isBesideDockSender(event, dockWindow, trustedOrigin) {
  try {
    if (!event || !dockWindow || dockWindow.isDestroyed()) return false;
    if (event.sender !== dockWindow.webContents) return false;
    const frame = event.senderFrame;
    if (frame && frame.parent) return false;
    const url = (frame && frame.url) || event.sender.getURL();
    const parsed = new URL(url);
    return parsed.origin === trustedOrigin && parsed.searchParams.get('beside') === 'dock';
  } catch {
    return false;
  }
}

module.exports = { isTrustedIpcSender, isBesideDockSender };
