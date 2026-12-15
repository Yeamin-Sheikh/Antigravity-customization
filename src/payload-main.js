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
 * 3. Handles `agy-sidebar-toggle:reload-window` and live hot-reload (`agy-sidebar-toggle:get-live-preload-sync`)
 *    plus main-process ASAR cache invalidation (`process.noAsar` raw disk reader) so edits to
 *    `src/payload-preload.js`, `src/payload-main.js`, `config.json`, or `app.asar` apply immediately
 *    when pressing `Ctrl+R` without needing to quit Antigravity.
 */
;(() => {
  'use strict';
  try {
    const { app, ipcMain, shell } = require('electron');
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const vm = require('vm');
    const { fileURLToPath } = require('url');

    const runtimeCfg = (typeof globalThis !== 'undefined' && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || {};
    const isFeatureEnabled = (name) => {
      const cfg = (typeof globalThis !== 'undefined' && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || runtimeCfg;
      const f = cfg && cfg.features;
      return f && typeof f === 'object' ? Boolean(f[name]) : true;
    };
    // When performanceMode is enabled, force Chromium's native prefers-reduced-motion strictly
    // inside Antigravity Desktop (without changing Windows-wide Animation Effects). This activates
    // Antigravity's built-in reduced-motion rules: pauses the 60 FPS voice-speaking-glow WebGL loop
    // while quiet, removes transition delays, disables shimmer/skeleton/dot/FLIP animations, and
    // switches scrollIntoView to instant scrolling.
    if (
      isFeatureEnabled('performanceMode') &&
      app &&
      app.commandLine &&
      typeof app.commandLine.appendSwitch === 'function' &&
      (!app.isReady || !app.isReady())
    ) {
      app.commandLine.appendSwitch('force-prefers-reduced-motion');
    }
    const CONFIG_FILENAME = runtimeCfg.preferencesFileName || 'sidebar-toggle-config.json';
    const DEFAULT_COLLAPSED = typeof runtimeCfg.collapsedByDefault === 'boolean' ? runtimeCfg.collapsedByDefault : true;
    const GET_CHANNEL = 'agy-sidebar-toggle:get-config';
    const SAVE_CHANNEL = 'agy-sidebar-toggle:save-config';
    const OPEN_FOLDER_CHANNEL = 'agy-sidebar-toggle:open-folder';
    const RESOLVE_THREAD_FOLDER_CHANNEL = 'agy-sidebar-toggle:resolve-thread-folder';
    const CHECK_EXACT_SCHEDULE_CHANNEL = 'agy-sidebar-toggle:check-exact-schedule-sidecar';
    const RUN_EXACT_SCHEDULE_NOW_CHANNEL = 'agy-sidebar-toggle:run-exact-schedule-now';
    const RELOAD_WINDOW_CHANNEL = 'agy-sidebar-toggle:reload-window';
    const LIVE_PRELOAD_SYNC_CHANNEL = 'agy-sidebar-toggle:get-live-preload-sync';

    const asarFilePath = path.resolve(__dirname, '..');
    const hookState =
      globalThis.__AGY_MAIN_HOOK_STATE__ ||
      (globalThis.__AGY_MAIN_HOOK_STATE__ = {
        bootAsarSize: null,
        bootAsarMtimeMs: null,
        liveAsarCacheKey: '',
        liveAsarHeader: null,
        liveAsarDataStart: 0,
        liveAsarEntries: null,
        lastMainDiskMtimeMs: 0,
        fsWrapped: false,
        listenersBound: false,
        repatcherSpawned: false,
        origCheckForUpdates: null,
        origQuitAndInstall: null,
        reloadMainIfChanged: null,
        mendelFlagSyncPatched: false
      });

    /**
     * Runs `fn()` with `process.noAsar = true` so Node's `fs` calls hit the real OS filesystem
     * instead of Electron's process-lifetime `getOrCreateArchive` ASAR cache.
     */
    function withRawDiskFs(fn) {
      const prev = process.noAsar;
      process.noAsar = true;
      try {
        return fn();
      } finally {
        process.noAsar = prev;
      }
    }

    if (hookState.bootAsarSize === null) {
      try {
        const st = withRawDiskFs(() => fs.statSync(asarFilePath));
        hookState.bootAsarSize = st.size;
        hookState.bootAsarMtimeMs = st.mtimeMs;
      } catch {}
    }

    /**
     * Parses and caches the live `app.asar` directory header from disk whenever its `size` or
     * `mtimeMs` changes, invalidating Electron's frozen `getOrCreateArchive` table on `Ctrl+R`.
     */
    function getLiveDiskAsarIndex() {
      return withRawDiskFs(() => {
        const st = fs.statSync(asarFilePath);
        const key = `${st.size}:${st.mtimeMs}`;
        if (hookState.liveAsarCacheKey === key && hookState.liveAsarEntries) {
          return { st, dataStart: hookState.liveAsarDataStart, entries: hookState.liveAsarEntries };
        }
        const fd = fs.openSync(asarFilePath, 'r');
        try {
          const prefix = Buffer.alloc(16);
          fs.readSync(fd, prefix, 0, 16, 0);
          if (prefix.readUInt32LE(0) !== 4) return null;
          const dataStart = 8 + prefix.readUInt32LE(4);
          const jsonLen = prefix.readUInt32LE(12);
          const headerBuf = Buffer.alloc(jsonLen);
          fs.readSync(fd, headerBuf, 0, jsonLen, 16);
          const header = JSON.parse(headerBuf.toString('utf8'));
          const entries = new Map();
          (function walk(tree, relPrefix) {
            for (const [name, item] of Object.entries(tree.files || {})) {
              const rel = relPrefix ? `${relPrefix}/${name}` : name;
              if (item.files) walk(item, rel);
              else entries.set(rel, item);
            }
          })(header, '');
          hookState.liveAsarCacheKey = key;
          hookState.liveAsarHeader = header;
          hookState.liveAsarDataStart = dataStart;
          hookState.liveAsarEntries = entries;
          return { st, dataStart, entries };
        } finally {
          fs.closeSync(fd);
        }
      });
    }

    function readLiveAsarEntryBuffer(relPath) {
      const normalizedRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
      const idx = getLiveDiskAsarIndex();
      if (!idx) return null;
      const item = idx.entries.get(normalizedRel);
      if (!item || item.unpacked || item.link) return null;
      return withRawDiskFs(() => {
        const buf = Buffer.alloc(item.size);
        const fd = fs.openSync(asarFilePath, 'r');
        try {
          fs.readSync(fd, buf, 0, item.size, idx.dataStart + Number(item.offset));
        } finally {
          fs.closeSync(fd);
        }
        return buf;
      });
    }

    function extractTargetInOurAsar(targetPath) {
      if (typeof targetPath !== 'string' || !/\.asar/i.test(targetPath)) return null;
      const norm = path.normalize(targetPath);
      const prefix = asarFilePath + path.sep;
      if (norm.toLowerCase().startsWith(prefix.toLowerCase())) {
        return norm.slice(prefix.length).replace(/\\/g, '/');
      }
      return null;
    }

    function hasLiveAsarChangedSinceBoot() {
      try {
        if (hookState.bootAsarSize === null) return false;
        const st = withRawDiskFs(() => fs.statSync(asarFilePath));
        return st.size !== hookState.bootAsarSize || st.mtimeMs !== hookState.bootAsarMtimeMs;
      } catch {
        return false;
      }
    }

    // Wrap main-process `fs.readFileSync`, `fs.readFile`, and `fs.promises.readFile` once so any
    // main-process JS reads inside `app.asar` after an update bypass Electron's cached `Archive`.
    if (!hookState.fsWrapped) {
      hookState.fsWrapped = true;
      const origReadFileSync = fs.readFileSync;
      const origReadFile = fs.readFile;
      const origPromisesReadFile = fs.promises && fs.promises.readFile;

      const decodeWithOpts = (buf, opts) => {
        const enc = typeof opts === 'string' ? opts : opts && typeof opts === 'object' ? opts.encoding : null;
        return enc ? buf.toString(enc) : buf;
      };

      fs.readFileSync = function (p, opts) {
        const rel = !process.noAsar && extractTargetInOurAsar(p);
        if (rel && hasLiveAsarChangedSinceBoot()) {
          try {
            const buf = readLiveAsarEntryBuffer(rel);
            if (buf) return decodeWithOpts(buf, opts);
          } catch {}
        }
        return origReadFileSync.apply(this, arguments);
      };

      fs.readFile = function (p, opts, cb) {
        const callback = typeof opts === 'function' ? opts : cb;
        const options = typeof opts === 'function' ? null : opts;
        const rel = !process.noAsar && typeof callback === 'function' && extractTargetInOurAsar(p);
        if (rel && hasLiveAsarChangedSinceBoot()) {
          try {
            const buf = readLiveAsarEntryBuffer(rel);
            if (buf) {
              const res = decodeWithOpts(buf, options);
              return process.nextTick(() => callback(null, res));
            }
          } catch {}
        }
        return origReadFile.apply(this, arguments);
      };

      if (origPromisesReadFile) {
        fs.promises.readFile = async function (p, opts) {
          const rel = !process.noAsar && extractTargetInOurAsar(p);
          if (rel && hasLiveAsarChangedSinceBoot()) {
            try {
              const buf = readLiveAsarEntryBuffer(rel);
              if (buf) return decodeWithOpts(buf, opts);
            } catch {}
          }
          return origPromisesReadFile.apply(this, arguments);
        };
      }
    }

    /**
     * Extracts `{ config, code }` from the live `dist/preload.js` entry inside `app.asar` on disk
     * using `process.noAsar = true`, bypassing Electron's cached `Archive` and `startupData.preloadScripts`.
     */
    function extractLivePreloadFromAsar(fallbackCfg) {
      const buf = readLiveAsarEntryBuffer('dist/preload.js');
      if (!buf) return null;
      const fullText = buf.toString('utf8');
      const delim = '\n' + ((fallbackCfg && fallbackCfg.marker) || '/* === AGY_SIDEBAR_NAV_TOGGLE_MOD === */') + '\n';
      const dIdx = fullText.indexOf(delim);
      const modText = dIdx !== -1 ? fullText.slice(dIdx + delim.length) : fullText;
      let parsedCfg = Object.assign({}, fallbackCfg);
      const cfgPrefix = 'globalThis.__AGY_SIDEBAR_MOD_CONFIG__=';
      const loaderPrefix = ';(()=>{let ok=false;';
      const cfgStart = modText.indexOf(cfgPrefix);
      if (cfgStart !== -1) {
        const jsonStart = cfgStart + cfgPrefix.length;
        const jsonEnd = modText.indexOf(loaderPrefix, jsonStart);
        if (jsonEnd !== -1) {
          const rawJson = modText.slice(jsonStart, jsonEnd).trim().replace(/;$/, '');
          try {
            parsedCfg = Object.assign(parsedCfg, JSON.parse(rawJson));
          } catch {}
        }
      }
      const fallbackOpen = 'if(!globalThis.__AGY_PRELOAD_LIVE_LOADED__){';
      const openIdx = modText.indexOf(fallbackOpen);
      if (openIdx === -1) return null;
      const bodyStart = openIdx + fallbackOpen.length;
      const trimmed = modText.slice(bodyStart).trimEnd();
      const code = trimmed.endsWith('}') ? trimmed.slice(0, -1) : trimmed;
      return { ok: true, source: 'disk-asar', config: parsedCfg, code };
    }

    /**
     * Extracts `{ config, code }` directly from `<modRootDir>/src/payload-preload.js` + `config.json`.
     */
    function extractLivePreloadFromModSrc(modRoot, fallbackCfg) {
      if (!modRoot) return null;
      const preloadSrcPath = path.join(modRoot, 'src', 'payload-preload.js');
      if (!withRawDiskFs(() => fs.existsSync(preloadSrcPath))) return null;
      let liveCfg = Object.assign({}, fallbackCfg);
      try {
        const cfgPath = path.join(modRoot, 'config.json');
        if (withRawDiskFs(() => fs.existsSync(cfgPath))) {
          const parsedCfg = JSON.parse(withRawDiskFs(() => fs.readFileSync(cfgPath, 'utf8')));
          liveCfg = {
            collapsedByDefault: parsedCfg.collapsedByDefault,
            shortcutKey: parsedCfg.shortcutKey,
            changelogUrl: parsedCfg.changelogUrl,
            preferencesFileName: parsedCfg.preferencesFileName,
            storageKey: parsedCfg.storageKey,
            marker: parsedCfg.marker,
            features: parsedCfg.features && typeof parsedCfg.features === 'object' ? parsedCfg.features : null,
            modRootDir: modRoot
          };
        }
      } catch {}
      const code = withRawDiskFs(() => fs.readFileSync(preloadSrcPath, 'utf8'));
      return { ok: true, source: 'disk-src', config: liveCfg, code };
    }

    /**
     * Resolves the freshest preload payload + runtime config on every `Ctrl+R`:
     * Compares disk mtimes of `app.asar` and `<modRootDir>/src/payload-preload.js` so BOTH direct
     * `app.asar` repacks AND un-packed `src/payload-preload.js` edits take effect immediately.
     */
    function loadFreshLivePreloadBundle() {
      const baseCfg = Object.assign({}, (globalThis && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || runtimeCfg);
      const modRoot = baseCfg.modRootDir;
      let srcMtime = 0;
      let asarMtime = 0;
      if (modRoot) {
        try {
          const p = path.join(modRoot, 'src', 'payload-preload.js');
          if (withRawDiskFs(() => fs.existsSync(p))) {
            srcMtime = withRawDiskFs(() => fs.statSync(p)).mtimeMs;
          }
          const cfgP = path.join(modRoot, 'config.json');
          if (withRawDiskFs(() => fs.existsSync(cfgP))) {
            srcMtime = Math.max(srcMtime, withRawDiskFs(() => fs.statSync(cfgP)).mtimeMs);
          }
        } catch {}
      }
      try {
        asarMtime = withRawDiskFs(() => fs.statSync(asarFilePath)).mtimeMs;
      } catch {}

      const preferAsar = hasLiveAsarChangedSinceBoot() && asarMtime > srcMtime;
      if (preferAsar) {
        try {
          const fromAsar = extractLivePreloadFromAsar(baseCfg);
          if (fromAsar) return fromAsar;
        } catch {}
      }
      if (srcMtime > 0) {
        try {
          const fromSrc = extractLivePreloadFromModSrc(modRoot, baseCfg);
          if (fromSrc) return fromSrc;
        } catch {}
      }
      try {
        const fromAsar = extractLivePreloadFromAsar(baseCfg);
        if (fromAsar) return fromAsar;
      } catch {}
      return { ok: false };
    }

    /**
     * Re-evaluates the latest main-process mod block (from `app.asar` or `<modRootDir>/src/payload-main.js`,
     * whichever has a newer mtime on disk) on `Ctrl+R` so main-process IPC updates also apply without quitting.
     */
    hookState.reloadMainIfChanged = () => {
      try {
        const activeCfg = (globalThis && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || runtimeCfg;
        const modRoot = activeCfg.modRootDir;
        const mainSrcPath = modRoot ? path.join(modRoot, 'src', 'payload-main.js') : null;
        let srcMtime = 0;
        if (mainSrcPath && withRawDiskFs(() => fs.existsSync(mainSrcPath))) {
          srcMtime = withRawDiskFs(() => fs.statSync(mainSrcPath)).mtimeMs;
          const cfgP = path.join(modRoot, 'config.json');
          if (withRawDiskFs(() => fs.existsSync(cfgP))) {
            srcMtime = Math.max(srcMtime, withRawDiskFs(() => fs.statSync(cfgP)).mtimeMs);
          }
        }
        let asarMtime = 0;
        if (hasLiveAsarChangedSinceBoot()) {
          asarMtime = withRawDiskFs(() => fs.statSync(asarFilePath)).mtimeMs;
        }
        const newestMtime = Math.max(srcMtime, asarMtime);
        if (newestMtime <= hookState.lastMainDiskMtimeMs) return;
        hookState.lastMainDiskMtimeMs = newestMtime;

        let freshMainCode = null;
        let compileLabel = asarFilePath;
        if (asarMtime >= srcMtime && asarMtime > 0) {
          const buf = readLiveAsarEntryBuffer('dist/main.js');
          if (buf) {
            const fullMain = buf.toString('utf8');
            const delim = '\n' + (activeCfg.marker || '/* === AGY_SIDEBAR_NAV_TOGGLE_MOD === */') + '\n';
            const mIdx = fullMain.indexOf(delim);
            if (mIdx !== -1) {
              freshMainCode = fullMain.slice(mIdx + delim.length).trim();
              compileLabel = path.join(asarFilePath, 'dist', 'main.js');
            }
          }
        }
        if (!freshMainCode && srcMtime > 0 && mainSrcPath) {
          try {
            const cfgPath = path.join(modRoot, 'config.json');
            if (withRawDiskFs(() => fs.existsSync(cfgPath))) {
              const parsedCfg = JSON.parse(withRawDiskFs(() => fs.readFileSync(cfgPath, 'utf8')));
              globalThis.__AGY_SIDEBAR_MOD_CONFIG__ = {
                collapsedByDefault: parsedCfg.collapsedByDefault,
                shortcutKey: parsedCfg.shortcutKey,
                changelogUrl: parsedCfg.changelogUrl,
                preferencesFileName: parsedCfg.preferencesFileName,
                storageKey: parsedCfg.storageKey,
                marker: parsedCfg.marker,
                features: parsedCfg.features && typeof parsedCfg.features === 'object' ? parsedCfg.features : null,
                modRootDir: modRoot
              };
            }
          } catch {}
          freshMainCode = withRawDiskFs(() => fs.readFileSync(mainSrcPath, 'utf8'));
          compileLabel = mainSrcPath;
        }
        if (!freshMainCode) return;

        const fn = vm.compileFunction(
          freshMainCode,
          ['exports', 'require', 'module', '__filename', '__dirname'],
          { filename: compileLabel }
        );
        fn(exports, require, module, __filename, __dirname);
      } catch (err) {
        console.error('[agy-sidebar-toggle] Live main reload error:', err);
      }
    };
    if (hookState.lastMainDiskMtimeMs === 0) {
      let initMtime = hookState.bootAsarMtimeMs || 0;
      if (runtimeCfg.modRootDir) {
        try {
          for (const rel of [path.join('src', 'payload-main.js'), 'config.json']) {
            const p = path.join(runtimeCfg.modRootDir, rel);
            if (withRawDiskFs(() => fs.existsSync(p))) {
              initMtime = Math.max(initMtime, withRawDiskFs(() => fs.statSync(p)).mtimeMs);
            }
          }
        } catch {}
      }
      hookState.lastMainDiskMtimeMs = initMtime;
    }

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

    // Avoid duplicate handler registration if main.js is hot-reloaded.
    ipcMain.removeHandler(GET_CHANNEL);
    ipcMain.removeHandler(SAVE_CHANNEL);
    ipcMain.removeHandler(OPEN_FOLDER_CHANNEL);
    ipcMain.removeHandler(CHECK_EXACT_SCHEDULE_CHANNEL);
    ipcMain.removeHandler(RUN_EXACT_SCHEDULE_NOW_CHANNEL);
    ipcMain.removeHandler(RELOAD_WINDOW_CHANNEL);
    ipcMain.removeAllListeners(LIVE_PRELOAD_SYNC_CHANNEL);
    ipcMain.removeAllListeners(RESOLVE_THREAD_FOLDER_CHANNEL);

    const runningExactSchedules =
      hookState.runningExactSchedules instanceof Set
        ? hookState.runningExactSchedules
        : (hookState.runningExactSchedules = new Set());

    /**
     * Formats a Date using the local wall-clock timezone offset (e.g. `2026-11-26T13:52:01+06:00`)
     * to match Antigravity's native `=== sidecar "..." started at ... ===` log timestamps.
     */
    function formatLocalIsoOffset(d) {
      const pad = (n) => String(n).padStart(2, '0');
      const offsetMin = -d.getTimezoneOffset();
      const sign = offsetMin >= 0 ? '+' : '-';
      const absMin = Math.abs(offsetMin);
      return (
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
        `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
        `${sign}${pad(Math.floor(absMin / 60))}:${pad(absMin % 60)}`
      );
    }

    /**
     * Resolves a user sidecar backed by `exact_schedule.py` by inspecting its `sidecar.json`
     * under `~/.gemini/config/sidecars/<sidecarId>` (or `~/.gemini/antigravity/sidecars/<sidecarId>`).
     * Rejects invalid IDs to prevent path traversal.
     */
    function resolveExactScheduleSidecar(rawSidecarId) {
      const sidecarId = typeof rawSidecarId === 'string' ? rawSidecarId.trim() : '';
      if (!sidecarId || !/^[a-zA-Z0-9._-]+$/.test(sidecarId) || sidecarId === '.' || sidecarId === '..') {
        return { supported: false };
      }

      const homeDir = os.homedir();
      const candidateDirs = [
        path.join(homeDir, '.gemini', 'config', 'sidecars', sidecarId),
        path.join(homeDir, '.gemini', 'antigravity', 'sidecars', sidecarId)
      ];

      for (const sidecarDir of candidateDirs) {
        const manifestPath = path.join(sidecarDir, 'sidecar.json');
        if (!withRawDiskFs(() => fs.existsSync(manifestPath))) {
          continue;
        }
        try {
          const manifest = JSON.parse(withRawDiskFs(() => fs.readFileSync(manifestPath, 'utf8')));
          if (!manifest || typeof manifest !== 'object') continue;
          const cmd = typeof manifest.command === 'string' ? manifest.command.trim() : '';
          const args = Array.isArray(manifest.args) ? manifest.args : [];

          let scriptArg = null;
          for (const a of args) {
            if (typeof a === 'string' && /(?:^|[\\/])exact_schedule\.py$/i.test(a.trim())) {
              scriptArg = a.trim();
              break;
            }
          }
          if (!scriptArg && /(?:^|[\\/])exact_schedule\.py$/i.test(cmd)) {
            scriptArg = cmd;
          }
          if (!scriptArg) continue;

          const scriptPath = path.isAbsolute(scriptArg)
            ? path.normalize(scriptArg)
            : path.resolve(sidecarDir, scriptArg);
          if (!withRawDiskFs(() => fs.existsSync(scriptPath))) {
            continue;
          }

          const pythonExe =
            cmd && !/(?:^|[\\/])exact_schedule\.py$/i.test(cmd) && withRawDiskFs(() => fs.existsSync(cmd))
              ? cmd
              : cmd && !/(?:^|[\\/])exact_schedule\.py$/i.test(cmd)
                ? cmd
                : 'python';
          const sidecarDataBase = path.join(homeDir, '.gemini', 'antigravity', 'sidecar_data', sidecarId);
          const logPath = path.join(sidecarDataBase, 'logs', 'sidecar.log');

          // Read optional schedule config (`schedule_hours`, `minute`, `utc_offset_hours`) and
          // latest run timestamp from `exact_schedule_state.json` or `events/*.json` so the
          // Automations list can display exact Next run / Last run columns alongside the header.
          let scheduleConfig = null;
          try {
            const cfgFile = path.join(sidecarDir, 'config.json');
            if (withRawDiskFs(() => fs.existsSync(cfgFile))) {
              const parsedCfg = JSON.parse(withRawDiskFs(() => fs.readFileSync(cfgFile, 'utf8')));
              if (parsedCfg && Array.isArray(parsedCfg.schedule_hours) && parsedCfg.schedule_hours.length > 0) {
                scheduleConfig = {
                  scheduleHours: parsedCfg.schedule_hours
                    .map((h) => Number(h))
                    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23),
                  minute: Number.isInteger(Number(parsedCfg.minute)) ? Number(parsedCfg.minute) : 0,
                  second: Number.isInteger(Number(parsedCfg.second)) ? Number(parsedCfg.second) : 0,
                  utcOffsetHours: Number.isFinite(Number(parsedCfg.utc_offset_hours))
                    ? Number(parsedCfg.utc_offset_hours)
                    : 0,
                  timezoneName: typeof parsedCfg.timezone_name === 'string' ? parsedCfg.timezone_name : ''
                };
              }
            }
          } catch {}

          let lastRunMs = null;
          try {
            const stateFile = path.join(sidecarDataBase, 'data', 'exact_schedule_state.json');
            if (withRawDiskFs(() => fs.existsSync(stateFile))) {
              const stObj = JSON.parse(withRawDiskFs(() => fs.readFileSync(stateFile, 'utf8')));
              if (stObj && typeof stObj.last_fired_at === 'string') {
                const ms = Date.parse(stObj.last_fired_at);
                if (Number.isFinite(ms)) lastRunMs = ms;
              }
            }
          } catch {}
          try {
            const eventsDir = path.join(sidecarDataBase, 'events');
            if (withRawDiskFs(() => fs.existsSync(eventsDir))) {
              const evFiles = withRawDiskFs(() => fs.readdirSync(eventsDir))
                .filter((f) => f.endsWith('.json'))
                .sort();
              if (evFiles.length > 0) {
                const newest = evFiles[evFiles.length - 1];
                const rawEv = JSON.parse(withRawDiskFs(() => fs.readFileSync(path.join(eventsDir, newest), 'utf8')));
                const evMs = Number(rawEv && rawEv.timestampMs);
                if (Number.isFinite(evMs) && (!lastRunMs || evMs > lastRunMs)) {
                  lastRunMs = evMs;
                }
              }
            }
          } catch {}

          return {
            supported: true,
            sidecarId,
            sidecarDir,
            pythonExe,
            scriptPath,
            logPath,
            scheduleConfig,
            lastRunMs,
            displayName: typeof manifest.display_name === 'string' && manifest.display_name.trim()
              ? manifest.display_name.trim()
              : sidecarId
          };
        } catch {}
      }

      return { supported: false };
    }

    /**
     * Appends output lines to the sidecar's live `sidecar.log` so Antigravity's `Task Logs`
     * viewer (`View Logs`) displays every manual Run Now invocation and its stdout/stderr.
     */
    function appendSidecarLog(logPath, lines) {
      if (!logPath || !Array.isArray(lines) || lines.length === 0) return;
      try {
        withRawDiskFs(() => {
          fs.mkdirSync(path.dirname(logPath), { recursive: true });
          const text = lines.join('\n').replace(/\r?\n/g, '\n') + '\n';
          fs.appendFileSync(logPath, text, 'utf8');
        });
      } catch (err) {
        console.error('[agy-sidebar-toggle] Failed to append sidecar log:', err);
      }
    }

    ipcMain.handle(CHECK_EXACT_SCHEDULE_CHANNEL, (_event, payload) => {
      if (!isFeatureEnabled('exactScheduleRunNow')) {
        return { ok: true, supported: false };
      }
      const sidecarId = typeof payload === 'string' ? payload : payload && payload.sidecarId;
      const info = resolveExactScheduleSidecar(sidecarId);
      return {
        ok: true,
        supported: Boolean(info.supported),
        displayName: info.displayName || null,
        scriptPath: info.scriptPath || null,
        scheduleConfig: info.scheduleConfig || null,
        lastRunMs: typeof info.lastRunMs === 'number' ? info.lastRunMs : null
      };
    });

    ipcMain.handle(RUN_EXACT_SCHEDULE_NOW_CHANNEL, async (_event, payload) => {
      if (!isFeatureEnabled('exactScheduleRunNow')) {
        return { ok: false, error: 'exactScheduleRunNow feature is disabled' };
      }
      const sidecarId = typeof payload === 'string' ? payload : payload && payload.sidecarId;
      const info = resolveExactScheduleSidecar(sidecarId);
      if (!info.supported) {
        return { ok: false, error: 'Sidecar is not configured with exact_schedule.py' };
      }
      if (runningExactSchedules.has(info.sidecarId)) {
        return { ok: false, error: 'Run Now is already in progress for this schedule' };
      }

      runningExactSchedules.add(info.sidecarId);
      const startedAt = formatLocalIsoOffset(new Date());
      const spawnArgs = ['-u', info.scriptPath, '--trigger-now'];
      const cmdSummary = `"${info.pythonExe}" -u "${info.scriptPath}" --trigger-now`;

      return new Promise((resolve) => {
        let settled = false;
        let stdoutBuf = '';
        let stderrBuf = '';
        let timeoutHandle = null;

        const finish = (result) => {
          if (settled) return;
          settled = true;
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
            timeoutHandle = null;
          }
          runningExactSchedules.delete(info.sidecarId);

          const logLines = [
            `=== manual Run Now triggered via UI at ${startedAt} ===`,
            `[exact-schedule:run-now] Executing: ${cmdSummary}`
          ];
          const cleanOut = stdoutBuf.trim();
          const cleanErr = stderrBuf.trim();
          if (cleanOut) {
            logLines.push(cleanOut);
          }
          if (cleanErr) {
            for (const line of cleanErr.split(/\r?\n/)) {
              logLines.push(`[exact-schedule:stderr] ${line}`);
            }
          }
          if (!result.ok) {
            logLines.push(
              `[exact-schedule:run-now] Failed (exit=${result.exitCode ?? 'error'}): ${result.error || 'Unknown error'}`
            );
          }
          appendSidecarLog(info.logPath, logLines);
          resolve({
            ...result,
            stdout: cleanOut,
            stderr: cleanErr,
            logPath: info.logPath
          });
        };

        try {
          const { spawn } = require('child_process');
          const child = spawn(info.pythonExe, spawnArgs, {
            cwd: info.sidecarDir,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
          });

          if (child.stdout) {
            child.stdout.on('data', (chunk) => {
              stdoutBuf += chunk.toString('utf8');
            });
          }
          if (child.stderr) {
            child.stderr.on('data', (chunk) => {
              stderrBuf += chunk.toString('utf8');
            });
          }

          timeoutHandle = setTimeout(() => {
            try {
              child.kill();
            } catch {}
            finish({ ok: false, exitCode: -1, error: 'Timed out after 25s waiting for exact_schedule.py --trigger-now' });
          }, 25000);

          child.on('error', (err) => {
            finish({
              ok: false,
              exitCode: -1,
              error: String(err && err.message ? err.message : err)
            });
          });

          child.on('close', (code) => {
            finish({
              ok: code === 0,
              exitCode: typeof code === 'number' ? code : -1,
              error: code === 0 ? null : stderrBuf.trim() || `Exited with code ${code}`
            });
          });
        } catch (err) {
          finish({
            ok: false,
            exitCode: -1,
            error: String(err && err.message ? err.message : err)
          });
        }
      });
    });

    ipcMain.on(LIVE_PRELOAD_SYNC_CHANNEL, (event) => {
      event.returnValue = loadFreshLivePreloadBundle();
    });

    ipcMain.on(RESOLVE_THREAD_FOLDER_CHANNEL, (event, cascadeId) => {
      try {
        const id = typeof cascadeId === 'string' ? cascadeId.trim() : '';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
          event.returnValue = '';
          return;
        }
        const brainDir = path.join(os.homedir(), '.gemini', 'antigravity', 'brain', id);
        if (fs.existsSync(brainDir) && fs.statSync(brainDir).isDirectory()) {
          event.returnValue = brainDir;
          return;
        }
        event.returnValue = '';
      } catch {
        event.returnValue = '';
      }
    });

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

    const performHotReloadOnWebContents = (wc, ignoreCache) => {
      if (!wc || wc.isDestroyed()) return false;
      hookState.liveAsarCacheKey = '';
      if (typeof hookState.reloadMainIfChanged === 'function') {
        hookState.reloadMainIfChanged();
      }
      if (ignoreCache) {
        wc.reloadIgnoringCache();
      } else {
        wc.reload();
      }
      return true;
    };

    ipcMain.handle(RELOAD_WINDOW_CHANNEL, (event, payload) => {
      try {
        const sender = event && event.sender;
        if (performHotReloadOnWebContents(sender, Boolean(payload && payload.ignoreCache))) {
          return { ok: true };
        }
        return { ok: false, error: 'No active webContents sender' };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });

    hookState.performHotReload = performHotReloadOnWebContents;

    if (!hookState.listenersBound) {
      hookState.listenersBound = true;

      const bindMainReloadFallback = (wc) => {
        if (!wc || wc._agyReloadFallbackBound) return;
        wc._agyReloadFallbackBound = true;
        wc.on('before-input-event', (event, input) => {
          try {
            if (!isFeatureEnabled('zoomAndReloadShortcuts')) return;
            if (!input || input.type !== 'keyDown') return;
            const key = String(input.key || '').toLowerCase();
            const isMod = process.platform === 'darwin' ? input.meta : input.control;
            if (key === 'f5' && (input.shift || isMod)) {
              event.preventDefault();
              hookState.performHotReload(wc, true);
            } else if (isMod && input.shift && !input.alt && key === 'r') {
              event.preventDefault();
              hookState.performHotReload(wc, true);
            }
          } catch {}
        });
      };
      app.on('web-contents-created', (_e, wc) => bindMainReloadFallback(wc));

      const COHORT_ONE_UPDATER_ID = '00000000-0000-5000-8000-000000000001';
      if (isFeatureEnabled('dayOneUpdaterCohort')) {
        try {
          const updaterIdFile = path.join(app.getPath('userData'), '.updaterId');
          let currentUpdaterId = '';
          if (fs.existsSync(updaterIdFile)) {
            currentUpdaterId = fs.readFileSync(updaterIdFile, 'utf8');
          }
          if (currentUpdaterId !== COHORT_ONE_UPDATER_ID) {
            fs.writeFileSync(updaterIdFile, COHORT_ONE_UPDATER_ID, 'utf8');
          }
        } catch {}
      }

      const spawnPostUpdateRepatcher = () => {
        if (!isFeatureEnabled('dayOneUpdaterCohort') || hookState.repatcherSpawned) return;
        hookState.repatcherSpawned = true;
        try {
          const latestCfg = (typeof globalThis !== 'undefined' && globalThis.__AGY_SIDEBAR_MOD_CONFIG__) || runtimeCfg;
          const modRoot = latestCfg.modRootDir;
          const manageScript = modRoot ? path.join(modRoot, 'manage-mod.cjs') : null;
          if (!manageScript || !withRawDiskFs(() => fs.existsSync(manageScript))) return;
          const { spawn } = require('child_process');
          const psCmd = `
            $asar = '${asarFilePath.replace(/'/g, "''")}';
            $script = '${manageScript.replace(/'/g, "''")}';
            $deadline = (Get-Date).AddSeconds(120);
            Start-Sleep -Seconds 3;
            while ((Get-Date) -lt $deadline) {
              if (Test-Path $asar) {
                try {
                  $statusOut = (& node $script status 2>$null) -join "\\n";
                  if ($statusOut -match "Mod installed\\s*:\\s*NO") {
                    Start-Sleep -Milliseconds 1200;
                    & node $script install | Out-Null;
                    break;
                  }
                } catch {}
              }
              Start-Sleep -Milliseconds 1500;
            }
          `;
          const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psCmd], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true
          });
          child.unref();
        } catch {}
      };

      if (isFeatureEnabled('dayOneUpdaterCohort')) {
        try {
          const { autoUpdater } = require('electron-updater');
          if (autoUpdater) {
            autoUpdater.isUserWithinRollout = () => true;
            autoUpdater.requestHeaders = Object.assign({}, autoUpdater.requestHeaders || {}, {
              'x-user-staging-id': COHORT_ONE_UPDATER_ID
            });
            if (autoUpdater.stagingUserIdPromise && typeof autoUpdater.stagingUserIdPromise === 'object') {
              autoUpdater.stagingUserIdPromise._value = COHORT_ONE_UPDATER_ID;
            }
            if (!hookState.origCheckForUpdates) {
              hookState.origCheckForUpdates = autoUpdater.checkForUpdates.bind(autoUpdater);
              autoUpdater.checkForUpdates = function (...args) {
                try {
                  this.requestHeaders = Object.assign({}, this.requestHeaders || {}, {
                    'x-user-staging-id': COHORT_ONE_UPDATER_ID
                  });
                } catch {}
                return hookState.origCheckForUpdates(...args);
              };
            }
            autoUpdater.on('before-quit-for-update', spawnPostUpdateRepatcher);
            if (!hookState.origQuitAndInstall) {
              hookState.origQuitAndInstall = autoUpdater.quitAndInstall.bind(autoUpdater);
              autoUpdater.quitAndInstall = function (...args) {
                spawnPostUpdateRepatcher();
                return hookState.origQuitAndInstall(...args);
              };
            }
          }
        } catch {}

        app.on('will-quit', () => {
          try {
            const pendingInfo = path.join(
              process.env.LOCALAPPDATA || '',
              'antigravity-updater',
              'pending',
              'update-info.json'
            );
            if (fs.existsSync(pendingInfo)) {
              spawnPostUpdateRepatcher();
            }
          } catch {}
        });
      }

      if (!hookState.mendelFlagSyncPatched && isFeatureEnabled('browserChromeCookieImport')) {
        hookState.mendelFlagSyncPatched = true;
        try {
          // Wrap startMendelFlagSync before app.whenReady() resolves so main-process Chrome
          // cookie import IPC handlers see the opt-in feature active without Mendel rollouts.
          const mendelFlagSyncMod = require('./mendelFlagSync');
          if (mendelFlagSyncMod && typeof mendelFlagSyncMod.startMendelFlagSync === 'function') {
            const origStartMendelFlagSync = mendelFlagSyncMod.startMendelFlagSync;
            mendelFlagSyncMod.startMendelFlagSync = function patchedStartMendelFlagSync(...args) {
              const controller = origStartMendelFlagSync.apply(this, args);
              if (!controller || typeof controller !== 'object') {
                return controller;
              }
              const origIsChromeCookieImportEnabled =
                typeof controller.isChromeCookieImportEnabled === 'function'
                  ? controller.isChromeCookieImportEnabled.bind(controller)
                  : () => false;
              return Object.assign({}, controller, {
                isChromeCookieImportEnabled: () =>
                  isFeatureEnabled('browserChromeCookieImport') || Boolean(origIsChromeCookieImportEnabled())
              });
            };
          }
        } catch {}
      }

      app.on('window-all-closed', () => {
        try {
          if (hasLiveAsarChangedSinceBoot()) {
            app.quit();
          }
        } catch {}
      });
    }
  } catch (err) {
    console.error('[agy-sidebar-toggle] Main process hook error:', err);
  }
})();
