'use strict';

/**
 * src/asar-codec.cjs
 *
 * Low-level binary parser, integrity calculator, and repacker for Electron ASAR archives.
 *
 * Why we use a zero-dependency Buffer implementation instead of the external `@electron/asar` CLI:
 * 1. It runs immediately on any Node 18+ installation without requiring npm install.
 * 2. It operates entirely in memory so we can verify every file's SHA-256 block hash and
 *    syntax-check the patched CommonJS bundles via `vm.Script` before touching disk.
 * 3. It preserves unpacked directory references (`item.unpacked`) without copying native binaries.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const os = require('os');

/**
 * Computes a lowercase hex SHA-256 digest for a Buffer or string.
 */
function sha256(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

/**
 * Resolves the target `app.asar` path on Windows or macOS, allowing an explicit
 * CLI path override or environment variable (`ANTIGRAVITY_ASAR` / `ANTIGRAVITY_APP_PATH`).
 */
function resolveArchivePath(customPath) {
  const override = customPath || process.env.ANTIGRAVITY_ASAR || process.env.ANTIGRAVITY_APP_PATH;
  if (override) {
    const resolved = path.resolve(override);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
    const nestedCandidates = [
      path.join(resolved, 'resources', 'app.asar'),
      path.join(resolved, 'Contents', 'Resources', 'app.asar'),
      path.join(resolved, 'app.asar')
    ];
    return nestedCandidates.find(fs.existsSync) || resolved;
  }

  // Default installation locations for Antigravity Desktop on Windows and macOS.
  const defaultCandidates = process.platform === 'darwin'
    ? [
        '/Applications/Antigravity.app/Contents/Resources/app.asar',
        path.join(os.homedir(), 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'app.asar')
      ]
    : process.platform === 'win32' && process.env.LOCALAPPDATA
      ? [path.join(process.env.LOCALAPPDATA, 'Programs', 'antigravity', 'resources', 'app.asar')]
      : [];

  return defaultCandidates.find(fs.existsSync) || defaultCandidates[0] || '';
}

/**
 * Checks Electron's embedded fuse wire inside `Antigravity.exe` (or macOS framework binary).
 *
 * Why this matters:
 * Electron embeds a sentinel string (`dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX`) followed by fuse bytes.
 * Wire index 4 corresponds to `EnableEmbeddedAsarIntegrityValidation`. If a future build turns
 * that fuse on (`'1'`), modifying `app.asar` would prevent the app from launching, so we check
 * it upfront and refuse to patch if it is enabled.
 */
function checkAsarIntegrityFuse(archivePath) {
  const appDir = path.dirname(path.dirname(archivePath));
  const exePath = process.platform === 'darwin'
    ? path.join(appDir, 'Frameworks', 'Electron Framework.framework', 'Electron Framework')
    : path.join(appDir, 'Antigravity.exe');

  if (!fs.existsSync(exePath)) {
    return 'unknown';
  }

  const bytes = fs.readFileSync(exePath);
  const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
  const index = bytes.indexOf(sentinel);
  if (index < 0) {
    return 'unknown';
  }

  const wireLength = bytes[index + sentinel.length + 1];
  const wire = bytes.subarray(index + sentinel.length + 2, index + sentinel.length + 2 + wireLength).toString('latin1');
  if (wire.length <= 4) {
    return 'unknown';
  }
  return wire[4] === '1' ? 'on' : wire[4] === '0' ? 'off' : 'unknown';
}

/**
 * Parses an ASAR archive buffer into its JSON header object and payload `dataStart` byte offset.
 *
 * Chromium Pickle header layout in ASAR:
 * - Bytes 0..3:   uint32LE = 4 (size of outer pickle payload length field)
 * - Bytes 4..7:   uint32LE = header pickle byte size (`dataStart = 8 + bytes.readUInt32LE(4)`)
 * - Bytes 8..11:  uint32LE = inner string pickle size
 * - Bytes 12..15: uint32LE = exact UTF-8 JSON string byte length
 * - Bytes 16..:   UTF-8 JSON header tree
 */
function parseAsar(archiveBytes) {
  if (archiveBytes.length < 16 || archiveBytes.readUInt32LE(0) !== 4) {
    throw new Error('Unexpected ASAR binary header format');
  }
  const dataStart = 8 + archiveBytes.readUInt32LE(4);
  const jsonLength = archiveBytes.readUInt32LE(12);
  const headerJson = archiveBytes.subarray(16, 16 + jsonLength).toString('utf8');
  return {
    header: JSON.parse(headerJson),
    dataStart
  };
}

/**
 * Flattens the hierarchical `header.files` tree into a `Map<relativePath, entryMetadata>`.
 */
function collectFileEntries(header) {
  const map = new Map();
  (function walk(tree, prefix) {
    for (const [name, item] of Object.entries(tree.files || {})) {
      const relPath = prefix ? `${prefix}/${name}` : name;
      if (item.files) {
        walk(item, relPath);
      } else {
        map.set(relPath, item);
      }
    }
  })(header, '');
  return map;
}

/**
 * Reads a packed UTF-8 text file from an ASAR buffer by its archive-relative path
 * (for example, `'package.json'`, `'dist/preload.js'`, or `'dist/main.js'`).
 */
function readPackedFile(archiveBytes, relativePath) {
  const { header, dataStart } = parseAsar(archiveBytes);
  const item = collectFileEntries(header).get(relativePath);
  if (!item || item.unpacked || item.link) {
    return null;
  }
  const start = dataStart + Number(item.offset);
  return archiveBytes.subarray(start, start + item.size).toString('utf8');
}

/**
 * Verifies that a JavaScript source string compiles cleanly inside Electron's CommonJS wrapper.
 * This catches any syntax errors or top-level `const`/`let` identifier collisions with Antigravity's bundle.
 */
function verifyCommonJsCompiles(sourceCode, filename) {
  try {
    new vm.Script(`(function (exports, require, module, __filename, __dirname) { ${sourceCode}\n})`, {
      filename
    });
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Strips any previously injected mod block starting at `marker` (or legacy markers)
 * so re-installs or updates are idempotent and never duplicate code.
 */
function stripExistingMarkerBlock(sourceText, marker) {
  const markers = [
    marker,
    '/* === AGY_SIDEBAR_NAV_TOGGLE_MOD === */',
    '// BEGIN AGY SIDEBAR TOGGLE MOD'
  ].filter(Boolean);

  let earliestIdx = -1;
  for (const m of markers) {
    const idx = sourceText.indexOf(m);
    if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
      earliestIdx = idx;
    }
  }
  if (earliestIdx === -1) {
    return sourceText;
  }
  return sourceText.slice(0, earliestIdx).trimEnd() + '\n';
}

/**
 * Lexer-aware JavaScript compactor for embedding inside `dist/preload.js` and `dist/main.js`.
 * Strips JS comments and non-significant code indentation ONLY outside string, template, and
 * regular-expression literals (while also stripping CSS comments/whitespace inside `styleEl.textContent`),
 * so string literals and operators are preserved verbatim and code finishes well inside its fixed
 * ASAR byte slot without shifting offsets against a running Electron `asar::Archive` header.
 */
function compactJsForAsar(rawCode) {
  const src = rawCode
    .replace(/(styleEl\.textContent = `)([\s\S]*?)(`;)/, (_m, open, css, close) => {
      const compactCss = css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^[ \t]+/gm, '')
        .replace(/[ \t]+$/gm, '')
        .replace(/\s*([{:;,>])\s*/g, '$1')
        .replace(/\r?\n/g, '');
      return open + compactCss + close;
    });

  const out = [];
  let lastCh = '';
  const push = (str) => {
    if (!str) return;
    out.push(str);
    lastCh = str[str.length - 1];
  };

  let i = 0;
  const n = src.length;
  let mode = 'code';
  const templateBraceDepth = [];
  let lastSigToken = '';

  const REGEX_PRECEDERS = new Set([
    '', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';',
    '+', '-', '*', '%', '<', '>', '^', '~',
    'return', 'typeof', 'instanceof', 'in', 'of', 'void', 'delete', 'throw', 'new', 'case', 'yield', 'await'
  ]);

  while (i < n) {
    const c = src[i];
    const next = src[i + 1];

    if (mode === 'code') {
      if (c === '\r') {
        i++;
        continue;
      }
      if (c === '/' && next === '/') {
        while (i < n && src[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && next === '*') {
        const end = src.indexOf('*/', i + 2);
        if (end === -1) break;
        const comment = src.slice(i, end + 2);
        if (comment.includes('AGY_SIDEBAR_NAV_TOGGLE_MOD')) {
          push(comment);
        }
        i = end + 2;
        continue;
      }
      if (c === "'" || c === '"') {
        const q = c;
        let start = i;
        i++;
        while (i < n) {
          const sc = src[i];
          i++;
          if (sc === '\\' && i < n) {
            i++;
            continue;
          }
          if (sc === q) break;
        }
        push(src.slice(start, i));
        lastSigToken = q;
        continue;
      }
      if (c === '`') {
        push(c);
        i++;
        mode = 'template';
        continue;
      }
      if (c === '/' && next !== '/' && next !== '*' && REGEX_PRECEDERS.has(lastSigToken)) {
        let start = i;
        i++;
        let inClass = false;
        while (i < n) {
          const rc = src[i];
          i++;
          if (rc === '\\' && i < n) {
            i++;
            continue;
          }
          if (rc === '\n') break;
          if (rc === '[') inClass = true;
          else if (rc === ']') inClass = false;
          else if (rc === '/' && !inClass) break;
        }
        while (i < n && /[dgimsuvy]/.test(src[i])) {
          i++;
        }
        push(src.slice(start, i));
        lastSigToken = '/';
        continue;
      }
      if (c === '\n') {
        i++;
        while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r' || src[i] === '\n')) {
          i++;
        }
        const nextCh = src[i] || '';
        const afterBlockKeyword =
          lastCh === '}' &&
          /^(?:function|const|let|var|if|for|while|try|catch|finally|else|return|switch|case)\b/.test(
            src.slice(i, i + 10)
          );
        if (
          out.length > 0 &&
          !afterBlockKeyword &&
          lastCh !== ';' &&
          lastCh !== '{' &&
          lastCh !== ',' &&
          lastCh !== '(' &&
          lastCh !== '[' &&
          lastCh !== ':' &&
          lastCh !== '=' &&
          lastCh !== '&' &&
          lastCh !== '|' &&
          lastCh !== '?' &&
          lastCh !== '.' &&
          !(lastCh === '+' && nextCh !== '+') &&
          nextCh !== '}' &&
          nextCh !== ')' &&
          nextCh !== ']' &&
          nextCh !== '.' &&
          nextCh !== '?' &&
          nextCh !== ':'
        ) {
          push('\n');
        }
        continue;
      }
      if (c === ' ' || c === '\t') {
        while (i < n && (src[i] === ' ' || src[i] === '\t')) i++;
        const nextCh = src[i] || '';
        if (
          (/[A-Za-z0-9_$]/.test(lastCh) && /[A-Za-z0-9_$]/.test(nextCh)) ||
          (lastCh === '+' && nextCh === '+') ||
          (lastCh === '-' && nextCh === '-')
        ) {
          push(' ');
        }
        continue;
      }
      if (/[A-Za-z0-9_$]/.test(c)) {
        let j = i;
        while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
        const word = src.slice(i, j);
        push(word);
        lastSigToken = word;
        i = j;
        continue;
      }
      if (c === '{' && templateBraceDepth.length > 0) {
        templateBraceDepth[templateBraceDepth.length - 1]++;
      } else if (c === '}' && templateBraceDepth.length > 0) {
        templateBraceDepth[templateBraceDepth.length - 1]--;
        if (templateBraceDepth[templateBraceDepth.length - 1] === 0) {
          templateBraceDepth.pop();
          push(c);
          i++;
          mode = 'template';
          continue;
        }
      }
      push(c);
      lastSigToken = c;
      i++;
    } else if (mode === 'template') {
      if (c === '\r' && next === '\n') {
        i++;
        continue;
      }
      if (c === '\\' && i + 1 < n) {
        push(src.slice(i, i + 2));
        i += 2;
        continue;
      }
      if (c === '$' && next === '{') {
        push('${');
        i += 2;
        templateBraceDepth.push(1);
        mode = 'code';
        lastSigToken = '{';
        continue;
      }
      if (c === '`') {
        push(c);
        i++;
        mode = 'code';
        lastSigToken = '`';
        continue;
      }
      // Trim pure HTML template tag-line indentation (`\n        <` -> `<`) safely
      if (c === '\n') {
        let j = i + 1;
        while (j < n && (src[j] === ' ' || src[j] === '\t')) j++;
        if (src[j] === '<' && lastCh === '>') {
          i = j;
          continue;
        }
      }
      push(c);
      i++;
    }
  }
  return out.join('');
}

const DEFAULT_PRELOAD_SLOT_SIZE = 262144;
const DEFAULT_MAIN_SLOT_SIZE = 65536;

/**
 * Rebuilds the ASAR archive buffer with modified `dist/preload.js` and `dist/main.js` contents,
 * recalculating every packed file's offset, byte size, and 4 MB block SHA-256 integrity hashes.
 */
function repackAsar(originalBytes, { preloadAppendix, mainAppendix, marker, targetPreloadSize, targetMainSize }) {
  const { header, dataStart } = parseAsar(originalBytes);
  const chunks = [];
  let runningOffset = 0;

  (function walk(tree, prefix) {
    for (const [name, item] of Object.entries(tree.files || {})) {
      const relPath = prefix ? `${prefix}/${name}` : name;
      if (item.files) {
        walk(item, relPath);
        continue;
      }
      // Unpacked files and symlinks live outside the ASAR data payload and have no byte offset.
      if (item.unpacked || item.link) {
        continue;
      }

      const oldStart = dataStart + Number(item.offset);
      let content = originalBytes.subarray(oldStart, oldStart + item.size);

      if (relPath === 'dist/preload.js') {
        const cleanPreload = stripExistingMarkerBlock(content.toString('utf8'), marker);
        const compactedAppendix = compactJsForAsar(preloadAppendix);
        let fullPreloadStr = `${cleanPreload}\n\n${marker}\n${compactedAppendix}\n`;
        const desiredSize = Math.max(
          DEFAULT_PRELOAD_SLOT_SIZE,
          typeof targetPreloadSize === 'number' && targetPreloadSize > 0 ? targetPreloadSize : 0
        );
        const curByteLen = Buffer.byteLength(fullPreloadStr, 'utf8');
        if (curByteLen < desiredSize) {
          fullPreloadStr += ' '.repeat(desiredSize - curByteLen);
        }
        content = Buffer.from(fullPreloadStr, 'utf8');
      } else if (relPath === 'dist/main.js') {
        const cleanMain = stripExistingMarkerBlock(content.toString('utf8'), marker);
        const compactedMain = compactJsForAsar(mainAppendix);
        let fullMainStr = `${cleanMain}\n\n${marker}\n${compactedMain}\n`;
        const desiredMainSize = Math.max(
          DEFAULT_MAIN_SLOT_SIZE,
          typeof targetMainSize === 'number' && targetMainSize > 0 ? targetMainSize : 0
        );
        const curMainLen = Buffer.byteLength(fullMainStr, 'utf8');
        if (curMainLen < desiredMainSize) {
          fullMainStr += ' '.repeat(desiredMainSize - curMainLen);
        }
        content = Buffer.from(fullMainStr, 'utf8');
      }

      // Recalculate ASAR integrity metadata (4 MB SHA-256 blocks + full file SHA-256)
      // for modified files or any entry missing an integrity descriptor.
      if (relPath === 'dist/preload.js' || relPath === 'dist/main.js' || !item.integrity) {
        const blockSize = item.integrity?.blockSize || 4194304;
        const blocks = [];
        if (content.length === 0) {
          blocks.push(sha256(Buffer.alloc(0)));
        } else {
          for (let i = 0; i < content.length; i += blockSize) {
            blocks.push(sha256(content.subarray(i, i + blockSize)));
          }
        }
        item.integrity = {
          algorithm: 'SHA256',
          hash: sha256(content),
          blockSize,
          blocks
        };
      }

      item.offset = String(runningOffset);
      item.size = content.length;
      chunks.push(content);
      runningOffset += content.length;
    }
  })(header, '');

  // Frame the updated JSON header using 4-byte aligned Chromium Pickle framing:
  // Bytes 0..3:   4 (outer pickle header size)
  // Bytes 4..7:   headerPickle.length (4 + alignedStringSize)
  // Bytes 8..11:  alignedStringSize (inner string pickle payload size)
  // Bytes 12..15: jsonBuffer.length (exact UTF-8 string byte length)
  // Bytes 16..:   jsonBuffer bytes + 0..3 zero-padding bytes
  const jsonBuffer = Buffer.from(JSON.stringify(header), 'utf8');
  const alignedStringSize = Math.ceil((4 + jsonBuffer.length) / 4) * 4;
  const outerSizePrefix = Buffer.alloc(8);
  const headerPickle = Buffer.alloc(4 + alignedStringSize);

  outerSizePrefix.writeUInt32LE(4, 0);
  outerSizePrefix.writeUInt32LE(headerPickle.length, 4);
  headerPickle.writeUInt32LE(alignedStringSize, 0);
  headerPickle.writeUInt32LE(jsonBuffer.length, 4);
  jsonBuffer.copy(headerPickle, 8);

  const repackedBuffer = Buffer.concat([outerSizePrefix, headerPickle, ...chunks]);
  verifyAsarIntegrity(repackedBuffer);
  return repackedBuffer;
}

/**
 * Re-parses a repacked ASAR buffer and verifies that every packed entry's offset,
 * byte length, and SHA-256 hash match the header table.
 */
function verifyAsarIntegrity(archiveBytes) {
  const { header, dataStart } = parseAsar(archiveBytes);
  for (const [relPath, item] of collectFileEntries(header)) {
    if (item.unpacked || item.link) {
      continue;
    }
    const start = dataStart + Number(item.offset);
    const slice = archiveBytes.subarray(start, start + item.size);
    if (slice.length !== item.size) {
      throw new Error(`Truncated ASAR entry after repack: ${relPath}`);
    }
    if (item.integrity?.hash && sha256(slice) !== item.integrity.hash) {
      throw new Error(`Integrity hash mismatch after repack: ${relPath}`);
    }
  }
}

module.exports = {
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
};
