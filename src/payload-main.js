/**
 * src/payload-main.js
 *
 * Appended to Antigravity's `dist/main.js` inside `app.asar`.
 *
 * Why we add a main-process IPC handler in addition to `localStorage`:
 * Persisting the user's unified toggle state to `%APPDATA%\Antigravity\sidebar-toggle-config.json`
 * guarantees that even if browser cache or localStorage is cleared, or if a new window/partition
 * is opened, the user's collapsed/expanded preference survives across sessions.
 */
;(() => {
  'use strict';
  try {
    const { app, ipcMain } = require('electron');
    const fs = require('fs');
    const path = require('path');

    const runtimeCfg = (typeof globalThis !== 'undefined' && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || {};
    const CONFIG_FILENAME = runtimeCfg.preferencesFileName || 'sidebar-toggle-config.json';
    const DEFAULT_COLLAPSED = typeof runtimeCfg.collapsedByDefault === 'boolean' ? runtimeCfg.collapsedByDefault : true;
    const GET_CHANNEL = 'agy-sidebar-toggle:get-config';
    const SAVE_CHANNEL = 'agy-sidebar-toggle:save-config';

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

    // Avoid duplicate handler registration if main.js is ever re-evaluated.
    ipcMain.removeHandler(GET_CHANNEL);
    ipcMain.removeHandler(SAVE_CHANNEL);

    ipcMain.handle(GET_CHANNEL, () => {
      return readSavedConfig();
    });

    ipcMain.handle(SAVE_CHANNEL, (_event, payload) => {
      const nextCollapsed = Boolean(payload && payload.collapsed);
      return writeSavedConfig(nextCollapsed);
    });
  } catch (err) {
    console.error('[agy-sidebar-toggle] Main process hook error:', err);
  }
})();
