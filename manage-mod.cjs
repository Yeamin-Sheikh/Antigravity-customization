#!/usr/bin/env node
'use strict';

/**
 * manage-mod.cjs
 *
 * CLI installer, verifier, status checker, and restorer for the Antigravity Sidebar Toggle mod.
 *
 * Usage:
 *   node manage-mod.cjs install [custom-app-or-asar-path]
 *   node manage-mod.cjs restore [custom-app-or-asar-path]
 *   node manage-mod.cjs status  [custom-app-or-asar-path]
 *   node manage-mod.cjs verify  [custom-app-or-asar-path]
 */

const fs = require('fs');
const path = require('path');
const {
  sha256,
  resolveArchivePath,
  checkAsarIntegrityFuse,
  parseAsar,
  collectFileEntries,
  readPackedFile,
  verifyCommonJsCompiles,
  stripExistingMarkerBlock,
  compactJsForAsar,
  repackAsar,
  verifyAsarIntegrity
} = require('./src/asar-codec.cjs');

const ROOT_DIR = __dirname;
const CONFIG_PATH = path.join(ROOT_DIR, 'config.json');
const PRELOAD_PAYLOAD_PATH = path.join(ROOT_DIR, 'src', 'payload-preload.js');
const MAIN_PAYLOAD_PATH = path.join(ROOT_DIR, 'src', 'payload-main.js');

function loadModConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function loadPayloadsWithConfig(config) {
  const configBanner = `;globalThis.__AGY_SIDEBAR_MOD_CONFIG__ = ${JSON.stringify({
    collapsedByDefault: config.collapsedByDefault,
    shortcutKey: config.shortcutKey,
    changelogUrl: config.changelogUrl,
    preferencesFileName: config.preferencesFileName,
    storageKey: config.storageKey,
    marker: config.marker,
    features: config.features && typeof config.features === 'object' ? config.features : null,
    modRootDir: ROOT_DIR
  })};\n`;
  const livePreloadSyncLoader = `;(()=>{let ok=false;try{const e=typeof electron_1!=='undefined'?electron_1:require('electron');const r=e&&e.ipcRenderer&&typeof e.ipcRenderer.sendSync==='function'?e.ipcRenderer.sendSync('agy-sidebar-toggle:get-live-preload-sync'):null;if(r&&r.ok&&typeof r.code==='string'&&r.code.length>0){if(r.config)globalThis.__AGY_SIDEBAR_MOD_CONFIG__=r.config;new Function('require','electron_1',r.code)(require,e);ok=true;}}catch(err){console.error('[agy-sidebar-toggle] Live preload sync error:',err);}globalThis.__AGY_PRELOAD_LIVE_LOADED__=ok;})();\n`;
  const rawPreloadBody = fs.readFileSync(PRELOAD_PAYLOAD_PATH, 'utf8');
  return {
    preloadPayload: `${configBanner}${livePreloadSyncLoader}if(!globalThis.__AGY_PRELOAD_LIVE_LOADED__){\n${rawPreloadBody}\n}\n`,
    mainPayload: configBanner + fs.readFileSync(MAIN_PAYLOAD_PATH, 'utf8')
  };
}

function getPaths(customArg) {
  const archive = resolveArchivePath(customArg);
  return {
    archive,
    backup: `${archive}.sidebar-toggle.backup`,
    receipt: `${archive}.sidebar-toggle.json`,
    temp: `${archive}.sidebar-toggle.tmp`
  };
}

/**
 * Runs pre-flight checks against the target `app.asar` buffer and payloads to ensure
 * the archive is a valid Antigravity bundle and that the combined scripts compile cleanly.
 */
function inspectTargetArchive(archiveBytes, archivePath, preloadPayload, mainPayload, marker) {
  const errors = [];
  const warnings = [];

  let pkg = {};
  try {
    pkg = JSON.parse(readPackedFile(archiveBytes, 'package.json') || '{}');
  } catch {
    errors.push('Could not parse package.json inside app.asar');
  }

  if (pkg.productName !== 'Antigravity') {
    errors.push(`package.json productName is "${pkg.productName || 'unknown'}" (expected "Antigravity")`);
  }
  if (pkg.main !== 'dist/main.js') {
    errors.push(`package.json main entry is "${pkg.main || 'unknown'}" (expected "dist/main.js")`);
  }

  const rawPreload = readPackedFile(archiveBytes, 'dist/preload.js');
  const rawMain = readPackedFile(archiveBytes, 'dist/main.js');

  if (rawPreload === null) {
    errors.push('dist/preload.js is missing or not packed inside app.asar');
  }
  if (rawMain === null) {
    errors.push('dist/main.js is missing or not packed inside app.asar');
  }

  const fuseState = checkAsarIntegrityFuse(archivePath);
  if (fuseState === 'on') {
    errors.push('Electron EnableEmbeddedAsarIntegrityValidation fuse is ON; modifying app.asar would block startup');
  } else if (fuseState === 'unknown') {
    warnings.push('Could not read Electron fuse sentinel from executable; proceeding with standard ASAR integrity blocks');
  }

  const knownMarkers = [
    marker,
    '/* === AGY_SIDEBAR_NAV_TOGGLE_MOD === */',
    '// BEGIN AGY SIDEBAR TOGGLE MOD'
  ].filter(Boolean);
  const alreadyInstalled = knownMarkers.some((m) => Boolean(rawPreload?.includes(m) || rawMain?.includes(m)));

  if (rawPreload !== null && rawMain !== null) {
    const cleanPreload = stripExistingMarkerBlock(rawPreload, marker);
    const cleanMain = stripExistingMarkerBlock(rawMain, marker);

    const compactedPreload = typeof compactJsForAsar === 'function' ? compactJsForAsar(preloadPayload) : preloadPayload;
    const compactedMain = typeof compactJsForAsar === 'function' ? compactJsForAsar(mainPayload) : mainPayload;

    const preloadCheck = verifyCommonJsCompiles(`${cleanPreload}\n\n${marker}\n${compactedPreload}`, 'dist/preload.js');
    if (!preloadCheck.ok) {
      errors.push(`Patched dist/preload.js failed syntax check: ${preloadCheck.error}`);
    }

    const mainCheck = verifyCommonJsCompiles(`${cleanMain}\n\n${marker}\n${compactedMain}`, 'dist/main.js');
    if (!mainCheck.ok) {
      errors.push(`Patched dist/main.js failed syntax check: ${mainCheck.error}`);
    }
  }

  return {
    version: pkg.version || 'unknown',
    fuseState,
    alreadyInstalled,
    errors,
    warnings
  };
}

/**
 * Prints the current installation status of the mod.
 */
function runStatus(paths, config) {
  if (!paths.archive || !fs.existsSync(paths.archive)) {
    console.error(`Could not find Antigravity app.asar at: ${paths.archive || '(none)'}`);
    process.exit(1);
  }

  const { preloadPayload, mainPayload } = loadPayloadsWithConfig(config);
  const currentBytes = fs.readFileSync(paths.archive);
  const info = inspectTargetArchive(currentBytes, paths.archive, preloadPayload, mainPayload, config.marker);

  console.log(`Target archive : ${paths.archive}`);
  console.log(`Bundle version : ${info.version}`);
  console.log(`Integrity fuse : ${info.fuseState}`);
  console.log(`Mod installed  : ${info.alreadyInstalled ? 'YES' : 'NO'}`);
  console.log(`Backup exists  : ${fs.existsSync(paths.backup) ? 'YES (' + paths.backup + ')' : 'NO'}`);
  console.log(`Patchable      : ${info.errors.length === 0 ? 'YES' : 'NO (' + info.errors.join('; ') + ')'}`);
}

/**
 * Dry-run verification: builds the patched ASAR archive in memory and validates every
 * file's SHA-256 integrity hash without modifying disk.
 */
function runVerify(paths, config) {
  if (!paths.archive || !fs.existsSync(paths.archive)) {
    console.error(`Could not find Antigravity app.asar at: ${paths.archive || '(none)'}`);
    process.exit(1);
  }

  const { preloadPayload, mainPayload } = loadPayloadsWithConfig(config);
  const liveBytes = fs.readFileSync(paths.archive);
  try {
    verifyAsarIntegrity(liveBytes);
  } catch (err) {
    console.error(`Live app.asar failed binary integrity check: ${err.message}`);
    process.exit(1);
  }

  const liveInfo = inspectTargetArchive(liveBytes, paths.archive, preloadPayload, mainPayload, config.marker);
  if (liveInfo.alreadyInstalled && fs.existsSync(paths.receipt)) {
    try {
      const receipt = JSON.parse(fs.readFileSync(paths.receipt, 'utf8'));
      const liveSha = sha256(liveBytes);
      if (receipt.patchedSha256 && receipt.patchedSha256 !== liveSha) {
        console.warn(
          `Warning: Live app.asar SHA-256 (${liveSha.slice(0, 12)}...) differs from receipt (${receipt.patchedSha256.slice(0, 12)}...); run install to sync.`
        );
      }
    } catch {}
  }

  const sourceBytes = fs.existsSync(paths.backup)
    ? fs.readFileSync(paths.backup)
    : liveBytes;

  const info = inspectTargetArchive(sourceBytes, paths.archive, preloadPayload, mainPayload, config.marker);
  if (info.errors.length > 0) {
    console.error('Verification failed:\n- ' + info.errors.join('\n- '));
    process.exit(1);
  }

  let targetPreloadSize = 0;
  let targetMainSize = 0;
  if (liveInfo.alreadyInstalled) {
    try {
      const liveEntries = Object.fromEntries(collectFileEntries(parseAsar(liveBytes).header));
      targetMainSize = liveEntries['dist/main.js']?.size || 0;
      targetPreloadSize = liveEntries['dist/preload.js']?.size || 0;
    } catch {}
  }

  const repacked = repackAsar(sourceBytes, {
    preloadAppendix: preloadPayload,
    mainAppendix: mainPayload,
    marker: config.marker,
    targetPreloadSize,
    targetMainSize
  });

  console.log(
    `Verified OK: Antigravity bundle ${info.version} (live ${liveBytes.length} bytes, repack ${sourceBytes.length} -> ${repacked.length} bytes, SHA-256 ${sha256(liveBytes).slice(0, 12)}...)`
  );
}

/**
 * Installs (or updates) the mod inside `app.asar`, creating a verified backup first.
 */
function runInstall(paths, config) {
  if (!paths.archive || !fs.existsSync(paths.archive)) {
    console.error(`Could not find Antigravity app.asar at: ${paths.archive || '(none)'}`);
    process.exit(1);
  }

  const { preloadPayload, mainPayload } = loadPayloadsWithConfig(config);
  const currentBytes = fs.readFileSync(paths.archive);
  const currentInfo = inspectTargetArchive(currentBytes, paths.archive, preloadPayload, mainPayload, config.marker);

  if (currentInfo.errors.length > 0) {
    console.error('Cannot patch this Antigravity build:\n- ' + currentInfo.errors.join('\n- '));
    process.exit(1);
  }

  for (const warning of currentInfo.warnings) {
    console.warn(`Warning: ${warning}`);
  }

  // Determine the clean unpatched baseline buffer and ensure a verified backup is saved on disk.
  let baselineBytes = currentBytes;
  let targetPreloadSize = 0;
  let targetMainSize = 0;
  if (!currentInfo.alreadyInstalled) {
    if (fs.existsSync(paths.backup)) {
      // If Antigravity updated since the last backup, rotate the old backup so we never lose the new stock archive.
      let oldReceipt = null;
      try {
        oldReceipt = JSON.parse(fs.readFileSync(paths.receipt, 'utf8'));
      } catch {}
      const backupBytes = fs.readFileSync(paths.backup);
      if (sha256(backupBytes) !== sha256(currentBytes)) {
        const rotatedBackup = `${paths.backup}.${oldReceipt?.version || 'old'}-${Date.now()}`;
        fs.renameSync(paths.backup, rotatedBackup);
        console.log(`Rotated previous version backup to: ${path.basename(rotatedBackup)}`);
      }
    }
    if (!fs.existsSync(paths.backup)) {
      fs.writeFileSync(paths.backup, currentBytes, { flag: 'wx' });
      console.log(`Created clean backup: ${paths.backup}`);
    }
  } else {
    try {
      const currentEntries = Object.fromEntries(collectFileEntries(parseAsar(currentBytes).header));
      targetMainSize = currentEntries['dist/main.js']?.size || 0;
      targetPreloadSize = currentEntries['dist/preload.js']?.size || 0;
    } catch {}
    if (fs.existsSync(paths.backup)) {
      baselineBytes = fs.readFileSync(paths.backup);
    }
  }

  const patchedBytes = repackAsar(baselineBytes, {
    preloadAppendix: preloadPayload,
    mainAppendix: mainPayload,
    marker: config.marker,
    targetPreloadSize,
    targetMainSize
  });

  // Write via temporary file and atomic rename (with direct write fallback if Windows holds a rename handle).
  fs.writeFileSync(paths.temp, patchedBytes);
  try {
    fs.renameSync(paths.temp, paths.archive);
  } catch {
    fs.writeFileSync(paths.archive, patchedBytes);
    try {
      fs.unlinkSync(paths.temp);
    } catch {}
  }

  const receiptData = {
    modName: config.modName,
    modVersion: config.version,
    bundleVersion: currentInfo.version,
    originalSha256: sha256(baselineBytes),
    patchedSha256: sha256(patchedBytes),
    installedAt: new Date().toISOString(),
    backupPath: paths.backup
  };
  fs.writeFileSync(paths.receipt, JSON.stringify(receiptData, null, 2), 'utf8');

  console.log(`Installed ${config.modName} v${config.version} into Antigravity bundle ${currentInfo.version}.`);
  console.log(`Backup saved at: ${paths.backup}`);
  console.log('Reload or restart Antigravity to activate the sidebar toggle button.');
}

/**
 * Restores the unpatched `app.asar` from `app.asar.sidebar-toggle.backup`.
 */
function runRestore(paths, config) {
  if (!fs.existsSync(paths.backup)) {
    console.error(`No backup found at: ${paths.backup}`);
    process.exit(1);
  }

  const backupBytes = fs.readFileSync(paths.backup);
  const currentBytes = fs.existsSync(paths.archive) ? fs.readFileSync(paths.archive) : null;

  let receipt = null;
  try {
    receipt = JSON.parse(fs.readFileSync(paths.receipt, 'utf8'));
  } catch {}

  if (receipt?.originalSha256 && sha256(backupBytes) !== receipt.originalSha256) {
    console.error('Backup SHA-256 does not match the recorded receipt hash; aborting restore for safety.');
    process.exit(1);
  }

  // Check if Antigravity auto-updated since the mod was installed.
  if (currentBytes && receipt?.patchedSha256 && sha256(currentBytes) !== receipt.patchedSha256) {
    const rawPreload = readPackedFile(currentBytes, 'dist/preload.js') || '';
    if (!rawPreload.includes(config.marker)) {
      console.log('Current app.asar is already an unpatched build (likely updated by Antigravity).');
      return;
    }
  }

  fs.writeFileSync(paths.temp, backupBytes);
  try {
    fs.renameSync(paths.temp, paths.archive);
  } catch {
    fs.writeFileSync(paths.archive, backupBytes);
    try {
      fs.unlinkSync(paths.temp);
    } catch {}
  }

  try {
    fs.unlinkSync(paths.backup);
  } catch {}
  try {
    fs.unlinkSync(paths.receipt);
  } catch {}

  console.log(`Restored original Antigravity app.asar from backup.`);
}

function main() {
  const command = (process.argv[2] || 'status').toLowerCase();
  const customPath = process.argv[3];
  const config = loadModConfig();
  const paths = getPaths(customPath);

  switch (command) {
    case 'install':
      runInstall(paths, config);
      break;
    case 'restore':
    case 'uninstall':
      runRestore(paths, config);
      break;
    case 'verify':
      runVerify(paths, config);
      break;
    case 'status':
      runStatus(paths, config);
      break;
    default:
      console.error(`Unknown command "${command}". Use: install | restore | status | verify`);
      process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  loadModConfig,
  getPaths,
  inspectTargetArchive
};
