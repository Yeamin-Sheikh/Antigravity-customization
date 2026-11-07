/**
 * src/payload-main.js
 *
 * Appended to Antigravity's `dist/main.js` inside `app.asar`.
 *
 * Responsibilities:
 * 1. Persists the user's unified toggle state to `%APPDATA%\Antigravity\sidebar-toggle-config.json`
 *    via `agy-sidebar-toggle:get-config` and `agy-sidebar-toggle:save-config`.
 * 2. Handles `agy-sidebar-toggle:open-folder` to open a conversation's local project/workspace
 *    directory in Windows File Explorer (`electron.shell.openPath`).
 * 3. Handles `agy-sidebar-toggle:reload-window` so `Ctrl+R` / `Ctrl+Shift+R` and `View -> Reload`
 *    reliably reload the caller's `webContents` (even when hosted inside a `BaseWindow` + `WebContentsView`).
 */
;(() => {
  'use strict';
  try {
    const { app, ipcMain, shell } = require('electron');
    const fs = require('fs');
    const path = require('path');
    const { fileURLToPath } = require('url');

    const runtimeCfg = (typeof globalThis !== 'undefined' && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || {};
    const CONFIG_FILENAME = runtimeCfg.preferencesFileName || 'sidebar-toggle-config.json';
    const DEFAULT_COLLAPSED = typeof runtimeCfg.collapsedByDefault === 'boolean' ? runtimeCfg.collapsedByDefault : true;
    const GET_CHANNEL = 'agy-sidebar-toggle:get-config';
    const SAVE_CHANNEL = 'agy-sidebar-toggle:save-config';
    const OPEN_FOLDER_CHANNEL = 'agy-sidebar-toggle:open-folder';
    const RELOAD_WINDOW_CHANNEL = 'agy-sidebar-toggle:reload-window';

    function getConfigFilePath() {
      return path.join(app.getPath('userData'), CONFIG_FILENAME);
    }

    function readSavedConfig() {
      try {
        const filePath = getConfigFilePath();
        if (!fs.existsSync(filePath)) {
          return { collapsed: DEFAULT_COLLAPSED };
        }
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        return {
          collapsed: typeof parsed.collapsed === 'boolean' ? parsed.collapsed : DEFAULT_COLLAPSED,
          updatedAt: parsed.updatedAt || null
        };
      } catch {
        return { collapsed: DEFAULT_COLLAPSED };
      }
    }

    function writeSavedConfig(collapsed) {
      try {
        const filePath = getConfigFilePath();
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        const payload = JSON.stringify(
          {
            collapsed: Boolean(collapsed),
            updatedAt: new Date().toISOString()
          },
          null,
          2
        );
        const tmpPath = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmpPath, payload, 'utf8');
        try {
          fs.renameSync(tmpPath, filePath);
        } catch {
          fs.writeFileSync(filePath, payload, 'utf8');
          try {
            fs.unlinkSync(tmpPath);
          } catch {}
        }
        return { ok: true, collapsed: Boolean(collapsed) };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    }

    /**
     * Converts a `file://` URI or local path string into a normalized OS filesystem path.
     */
    function normalizeLocalFolderPath(rawInput) {
      if (!rawInput || typeof rawInput !== 'string') {
        return null;
      }
      let candidate = rawInput.trim();
      if (!candidate) {
        return null;
      }

      if (/^file:\/\//i.test(candidate)) {
        try {
          candidate = fileURLToPath(candidate);
        } catch {
          candidate = decodeURIComponent(candidate.replace(/^file:\/\/\/?/i, ''));
          if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(candidate)) {
            candidate = candidate.slice(1);
          }
        }
      } else {
        try {
          candidate = decodeURIComponent(candidate);
        } catch {}
        if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(candidate)) {
          candidate = candidate.slice(1);
        }
      }

      return path.normalize(candidate);
    }

    // Avoid duplicate handler registration if main.js is ever re-evaluated.
    ipcMain.removeHandler(GET_CHANNEL);
    ipcMain.removeHandler(SAVE_CHANNEL);
    ipcMain.removeHandler(OPEN_FOLDER_CHANNEL);
    ipcMain.removeHandler(RELOAD_WINDOW_CHANNEL);

    ipcMain.handle(GET_CHANNEL, () => {
      return readSavedConfig();
    });

    ipcMain.handle(SAVE_CHANNEL, (_event, payload) => {
      const nextCollapsed = Boolean(payload && payload.collapsed);
      return writeSavedConfig(nextCollapsed);
    });

    ipcMain.handle(OPEN_FOLDER_CHANNEL, async (_event, payload) => {
      try {
        const rawPath = typeof payload === 'string' ? payload : payload && payload.folderPath;
        const resolvedPath = normalizeLocalFolderPath(rawPath);
        if (!resolvedPath) {
          return { ok: false, error: 'No valid local folder path provided' };
        }
        if (!fs.existsSync(resolvedPath)) {
          return { ok: false, error: `Folder does not exist on disk: ${resolvedPath}` };
        }
        const stat = fs.statSync(resolvedPath);
        const dirToOpen = stat.isDirectory() ? resolvedPath : path.dirname(resolvedPath);
        const errMsg = await shell.openPath(dirToOpen);
        if (errMsg) {
          return { ok: false, error: errMsg, path: dirToOpen };
        }
        return { ok: true, path: dirToOpen };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });

    ipcMain.handle(RELOAD_WINDOW_CHANNEL, (event, payload) => {
      try {
        const sender = event && event.sender;
        if (sender && !sender.isDestroyed()) {
          if (payload && payload.ignoreCache) {
            sender.reloadIgnoringCache();
          } else {
            sender.reload();
          }
          return { ok: true };
        }
        return { ok: false, error: 'No active webContents sender' };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });

    // Record `app.asar` size/mtime at process startup. Because Antigravity keeps its main
    // process running in the Windows system tray (`runInBackground = true`) when all windows
    // are closed, modifying `app.asar` while the app is running leaves the tray process with
    // a stale in-memory ASAR header table. If `app.asar` has changed on disk when the user
    // closes all windows to restart the app, force a clean process quit so the next launch
    // reads the updated ASAR header.
    const asarFilePath = path.resolve(__dirname, '..');
    let bootAsarSize = null;
    let bootAsarMtimeMs = null;
    try {
      const st = fs.statSync(asarFilePath);
      bootAsarSize = st.size;
      bootAsarMtimeMs = st.mtimeMs;
    } catch {}

    app.on('window-all-closed', () => {
      try {
        if (bootAsarSize === null) return;
        const cur = fs.statSync(asarFilePath);
        if (cur.size !== bootAsarSize || cur.mtimeMs !== bootAsarMtimeMs) {
          app.quit();
        }
      } catch {}
    });
  } catch (err) {
    console.error('[agy-sidebar-toggle] Main process hook error:', err);
  }
})();
