// Plain-text .txt Node File Format + Zero-Dependency Git Object Engine (SHA-1 + RFC1950 zlib) + Disk & IndexedDB Sync

const ENC = new TextEncoder();

export const MAX_FS_NAME_LEN = 127; // Strictly < 128 chars to prevent OS filesystem path/filename bugs

let _idSeq = 0;
export function generateNodeId(existing = null) {
  for (let attempt = 0; attempt < 64; attempt++) {
    let hex = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(4);
      crypto.getRandomValues(bytes);
      hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    } else {
      const n = ((Math.random() * 0xffffffff) >>> 0) ^ ((Date.now() + (++_idSeq)) >>> 0);
      hex = (n >>> 0).toString(16).padStart(8, '0');
    }
    const candidate = `nd_${hex}`;
    if (!existing || !existing.has(candidate)) return candidate;
  }
  return `nd_${Date.now().toString(16)}${(++_idSeq).toString(16)}`;
}

export function clampFsName(name, fallback = 'node') {
  const trimmed = String(name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_FS_NAME_LEN);
  return trimmed || fallback;
}

export function clampFolderPath(folder) {
  const raw = String(folder ?? '').replace(/\\/g, '/').replace(/[\r\n\t:*?"<>|]+/g, '_').trim().replace(/^\/+|\/+$/g, '');
  if (!raw) return '';
  const parts = raw.split('/').map(p => p.trim().slice(0, MAX_FS_NAME_LEN)).filter(Boolean);
  let joined = parts.join('/');
  if (joined.length > MAX_FS_NAME_LEN) {
    joined = joined.slice(0, MAX_FS_NAME_LEN).replace(/\/+$/g, '');
  }
  return joined;
}

export function sanitizeFileName(name) {
  const clamped = clampFsName(name, 'node');
  return clamped.replace(/[\\/:*?"<>|\t\r\n]+/g, '_').replace(/\s+/g, '_').slice(0, MAX_FS_NAME_LEN) || 'node';
}

// Every node's .txt file includes its unique ID and guarantees filename < 128 characters on disk & in Git.
export function nodeFilePath(node) {
  const folder = clampFolderPath(node.folder || '');
  const suffix = `__${node.id}`;
  const ext = '.txt';
  const maxStem = Math.max(16, MAX_FS_NAME_LEN - suffix.length - ext.length);
  let safeName = sanitizeFileName(node.name || 'node');
  if (safeName.endsWith(suffix)) {
    safeName = safeName.slice(0, -suffix.length);
  }
  safeName = safeName.slice(0, maxStem) || 'node';
  const base = `${safeName}${suffix}${ext}`;
  return folder ? `${folder}/${base}` : base;
}

function escCell(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r?\n/g, '\\n');
}
function unescCell(s) {
  return String(s ?? '').replace(/\\(t|n|\\)/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : '\\'));
}

/**
 * Serializes a single node to its standalone plain-text .txt representation:
 * First few lines: @key\tvalue metadata header (authoritative unique @id) ending with `---`
 * Remaining lines: Strict 2-column TSV `1\t<string>` (ON) or `0\t<string>` (OFF)
 */
const NEEDS_ESC_RE = /[\\\t\n\r]/;
function fastEscCell(str) {
  const s = String(str ?? '');
  return NEEDS_ESC_RE.test(s) ? escCell(s) : s;
}

function readTensorAxisAt(ax, i) {
  if (!ax || i < 0) return '';
  if (typeof ax.get === 'function') return String(ax.get(i) ?? '');
  return String(ax.values?.[i] ?? '');
}

export function serializeNodeTxtHeaderLines(node, { useCompactVirtual = false } = {}) {
  const isSuper = node.mode === 'superposition';
  const rawInputs = Array.isArray(node.inputs) ? [...node.inputs] : [null, null, null];
  while (rawInputs.length < 3) rawInputs.push(null);
  if (isSuper) {
    while (rawInputs.length > 3 && !rawInputs[rawInputs.length - 1]) rawInputs.pop();
  } else if (rawInputs.length > 3) {
    rawInputs.length = 3;
  }
  const inputs = rawInputs.map(v => v || '-').join(',');
  const rot = (node.rot || [-0.62, 0.38, 0]).map(n => Number(n || 0).toFixed(3)).join(',');
  const hasConnectedInputs = rawInputs.some(Boolean);
  const extraCount = hasConnectedInputs ? (node.manualRows?.length || 0) : 0;
  const lines = [
    `# TensorBuilder Node Plain-Text Format v1`,
    `@id\t${node.id}`,
    `@name\t${escCell(node.name)}`,
    `@folder\t${escCell(node.folder || '')}`,
    `@canvas\t${node.onCanvas ? '1' : '0'}`,
    `@pos\t${Math.round(node.x || 0)},${Math.round(node.y || 0)}`,
    `@inputs\t${inputs}`
  ];
  if (isSuper) {
    lines.push(`@mode\tsuperposition`);
  }
  lines.push(
    `@join\t${escCell(node.joinSep ?? '')}`,
    `@rot\t${rot}`,
    `@page\t${node.pageB || 0},${node.pageC || 0}`
  );
  if (node.plainView) {
    lines.push(`@plain\t1`);
  }
  if (useCompactVirtual) {
    lines.push(`@virtual\t1`);
    if (node.defaultCellOn === false) {
      lines.push(`@defon\t0`);
    }
  }
  if (extraCount > 0) {
    lines.push(`@extra\t${extraCount}`);
  }
  lines.push(`---`);
  return lines;
}

export function serializeNodeTxt(node, { materializeFullRows = false } = {}) {
  const hasConnectedInputs = (node.inputs || []).some(Boolean);
  const useCompactVirtual = !materializeFullRows && hasConnectedInputs && (
    Boolean(node.tensor?.virtual) ||
    (!node.tensor && (node.disabledCells?.size || 0) > 0)
  );
  const lines = serializeNodeTxtHeaderLines(node, { useCompactVirtual });

  if (useCompactVirtual) {
    const overrideFlag = node.defaultCellOn === false ? '1' : '0';
    for (const keyOrText of (node.disabledCells || [])) {
      lines.push(`${overrideFlag}\t${fastEscCell(keyOrText)}`);
    }
    for (const row of (node.manualRows || [])) {
      lines.push(`${row.on ? '1' : '0'}\t${fastEscCell(row.text)}`);
    }
    return lines.join('\n') + '\n';
  }

  if (hasConnectedInputs && node.tensor?.virtual) {
    // Materialize full rows on demand if explicitly requested
    const rank = node.tensor.rank || 0;
    const axes = node.tensor.axes || [];
    const [nx = 0, ny = 1, nz = 1] = node.tensor.dims || [];
    const sep = node.joinSep ?? '';
    const disabled = node.disabledCells;
    const hasOverrides = Boolean(disabled && disabled.size > 0);
    const defOn = node.defaultCellOn !== false;
    const ax0 = axes[0], ax1 = axes[1], ax2 = axes[2];
    if (nx > 0) {
      if (rank === 1) {
        for (let x = 0; x < nx; x++) {
          const s = readTensorAxisAt(ax0, x);
          const hasOv = hasOverrides && (disabled.has(`${x}:${s}`) || disabled.has(s));
          const on = defOn ? !hasOv : hasOv;
          lines.push(`${on ? '1' : '0'}\t${fastEscCell(s)}`);
        }
      } else if (rank === 2) {
        for (let y = 0; y < ny; y++) {
          const sY = sep + readTensorAxisAt(ax1, y);
          for (let x = 0; x < nx; x++) {
            const s = readTensorAxisAt(ax0, x) + sY;
            const hasOv = hasOverrides && (disabled.has(`${x},${y}:${s}`) || disabled.has(s));
            const on = defOn ? !hasOv : hasOv;
            lines.push(`${on ? '1' : '0'}\t${fastEscCell(s)}`);
          }
        }
      } else if (rank === 3) {
        for (let z = 0; z < nz; z++) {
          const sZ = sep + readTensorAxisAt(ax2, z);
          for (let y = 0; y < ny; y++) {
            const sYZ = sep + readTensorAxisAt(ax1, y) + sZ;
            for (let x = 0; x < nx; x++) {
              const s = readTensorAxisAt(ax0, x) + sYZ;
              const hasOv = hasOverrides && (disabled.has(`${x},${y},${z}:${s}`) || disabled.has(s));
              const on = defOn ? !hasOv : hasOv;
              lines.push(`${on ? '1' : '0'}\t${fastEscCell(s)}`);
            }
          }
        }
      }
    }
    for (const row of (node.manualRows || [])) {
      lines.push(`${row.on ? '1' : '0'}\t${fastEscCell(row.text)}`);
    }
    return lines.join('\n') + '\n';
  }

  const rows = Array.isArray(node.computedRows) && hasConnectedInputs
    ? node.computedRows
    : (node.manualRows || []);

  for (const row of rows) {
    lines.push(`${row.on ? '1' : '0'}\t${fastEscCell(row.text)}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Unbounded streaming UTF-8 .txt serializer for user exports (Export .txt & Download .txt).
 * ALWAYS outputs every row (`1\t<string>` and `0\t<string>`) in full — ZERO upper bound and NEVER @virtual-only OFF items.
 * Yields `{ bytes: Uint8Array, totalExported: number }`.
 */
export function* serializeNodeTxtUtf8Chunks(node, targetChunkChars = 2 * 1024 * 1024) {
  const hasConnectedInputs = (node.inputs || []).some(Boolean);
  const headerLines = serializeNodeTxtHeaderLines(node, { useCompactVirtual: false });

  let buf = [headerLines.join('\n') + '\n'];
  let bufChars = buf[0].length;
  let totalExported = 0;

  const flushBuf = () => {
    const bytes = ENC.encode(buf.join(''));
    buf = [];
    bufChars = 0;
    return bytes;
  };

  if (!hasConnectedInputs) {
    const manual = node.manualRows || [];
    for (let i = 0; i < manual.length; i++) {
      const row = manual[i];
      const line = `${row.on ? '1\t' : '0\t'}${fastEscCell(row.text)}\n`;
      buf.push(line);
      bufChars += line.length;
      totalExported++;
      if (bufChars >= targetChunkChars) {
        yield { bytes: flushBuf(), totalExported };
      }
    }
  } else if (!node.tensor?.virtual && Array.isArray(node.computedRows) && (node.tensor || node.computedRows.length > 0)) {
    const rows = node.computedRows;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const line = `${row.on ? '1\t' : '0\t'}${fastEscCell(row.text)}\n`;
      buf.push(line);
      bufChars += line.length;
      totalExported++;
      if (bufChars >= targetChunkChars) {
        yield { bytes: flushBuf(), totalExported };
      }
    }
  } else if (node.tensor) {
    const rank = node.tensor.rank || 0;
    const axes = node.tensor.axes || [];
    const [nx = 0, ny = 1, nz = 1] = node.tensor.dims || [];
    const sep = node.joinSep ?? '';
    const disabled = node.disabledCells;
    const hasOverrides = Boolean(disabled && disabled.size > 0);
    const defOn = node.defaultCellOn !== false;
    const ax0 = axes[0], ax1 = axes[1], ax2 = axes[2];

    if (!hasOverrides) {
      const constPrefix = defOn ? '1\t' : '0\t';
      if (nx > 0) {
        if (rank === 1) {
          for (let x = 0; x < nx; x++) {
            const line = `${constPrefix}${fastEscCell(readTensorAxisAt(ax0, x))}\n`;
            buf.push(line);
            bufChars += line.length;
            totalExported++;
            if (bufChars >= targetChunkChars) {
              yield { bytes: flushBuf(), totalExported };
            }
          }
        } else if (rank === 2) {
          for (let y = 0; y < ny; y++) {
            const suffixY = sep + readTensorAxisAt(ax1, y);
            for (let x = 0; x < nx; x++) {
              const line = `${constPrefix}${fastEscCell(readTensorAxisAt(ax0, x) + suffixY)}\n`;
              buf.push(line);
              bufChars += line.length;
              totalExported++;
              if (bufChars >= targetChunkChars) {
                yield { bytes: flushBuf(), totalExported };
              }
            }
          }
        } else if (rank === 3) {
          for (let z = 0; z < nz; z++) {
            const sZ = sep + readTensorAxisAt(ax2, z);
            for (let y = 0; y < ny; y++) {
              const suffixYZ = sep + readTensorAxisAt(ax1, y) + sZ;
              for (let x = 0; x < nx; x++) {
                const line = `${constPrefix}${fastEscCell(readTensorAxisAt(ax0, x) + suffixYZ)}\n`;
                buf.push(line);
                bufChars += line.length;
                totalExported++;
                if (bufChars >= targetChunkChars) {
                  yield { bytes: flushBuf(), totalExported };
                }
              }
            }
          }
        }
      }
    } else if (nx > 0) {
      if (rank === 1) {
        for (let x = 0; x < nx; x++) {
          const s = readTensorAxisAt(ax0, x);
          const hasOv = disabled.has(`${x}:${s}`) || disabled.has(s);
          const on = defOn ? !hasOv : hasOv;
          const line = `${on ? '1\t' : '0\t'}${fastEscCell(s)}\n`;
          buf.push(line);
          bufChars += line.length;
          totalExported++;
          if (bufChars >= targetChunkChars) {
            yield { bytes: flushBuf(), totalExported };
          }
        }
      } else if (rank === 2) {
        for (let y = 0; y < ny; y++) {
          const suffixY = sep + readTensorAxisAt(ax1, y);
          for (let x = 0; x < nx; x++) {
            const s = readTensorAxisAt(ax0, x) + suffixY;
            const hasOv = disabled.has(`${x},${y}:${s}`) || disabled.has(s);
            const on = defOn ? !hasOv : hasOv;
            const line = `${on ? '1\t' : '0\t'}${fastEscCell(s)}\n`;
            buf.push(line);
            bufChars += line.length;
            totalExported++;
            if (bufChars >= targetChunkChars) {
              yield { bytes: flushBuf(), totalExported };
            }
          }
        }
      } else if (rank === 3) {
        for (let z = 0; z < nz; z++) {
          const sZ = sep + readTensorAxisAt(ax2, z);
          for (let y = 0; y < ny; y++) {
            const suffixYZ = sep + readTensorAxisAt(ax1, y) + sZ;
            for (let x = 0; x < nx; x++) {
              const s = readTensorAxisAt(ax0, x) + suffixYZ;
              const hasOv = disabled.has(`${x},${y},${z}:${s}`) || disabled.has(s);
              const on = defOn ? !hasOv : hasOv;
              const line = `${on ? '1\t' : '0\t'}${fastEscCell(s)}\n`;
              buf.push(line);
              bufChars += line.length;
              totalExported++;
              if (bufChars >= targetChunkChars) {
                yield { bytes: flushBuf(), totalExported };
              }
            }
          }
        }
      }
    }

    const manual = node.manualRows || [];
    for (let m = 0; m < manual.length; m++) {
      const row = manual[m];
      const line = `${row.on ? '1\t' : '0\t'}${fastEscCell(row.text)}\n`;
      buf.push(line);
      bufChars += line.length;
      totalExported++;
      if (bufChars >= targetChunkChars) {
        yield { bytes: flushBuf(), totalExported };
      }
    }
  }

  if (buf.length > 0) {
    yield { bytes: flushBuf(), totalExported };
  }
}

/**
 * Parses a node from its plain-text .txt file content. Always tracks identity by unique @id.
 * Scans lines via indexOf('\n') without allocating multi-million-element line/body arrays.
 */
export function parseNodeTxt(txt, fallbackName = 'node') {
  const src = String(txt || '');
  const len = src.length;
  const meta = {};
  let pos = 0;
  let bodyStartOffset = len;

  while (pos < len) {
    let nl = src.indexOf('\n', pos);
    if (nl === -1) nl = len;
    const end = (nl > pos && src.charCodeAt(nl - 1) === 13) ? nl - 1 : nl;
    const line = src.slice(pos, end);
    const nextPos = nl + 1;

    if (line.trim() === '---') {
      bodyStartOffset = nextPos;
      break;
    }
    if (line.startsWith('#') || line.trim() === '') {
      pos = nextPos;
      continue;
    }
    if (line.startsWith('@')) {
      const tabIdx = line.indexOf('\t');
      const colIdx = line.indexOf(':');
      let k = '', v = '';
      if (tabIdx !== -1 && (colIdx === -1 || tabIdx < colIdx)) {
        k = line.slice(1, tabIdx).trim();
        v = line.slice(tabIdx + 1);
      } else if (colIdx !== -1) {
        k = line.slice(1, colIdx).trim();
        v = line.slice(colIdx + 1).trim();
      }
      if (k) meta[k] = v;
      pos = nextPos;
    } else {
      bodyStartOffset = pos;
      break;
    }
  }

  const mode = String(meta.mode || '').trim().toLowerCase() === 'superposition' ? 'superposition' : 'tensor';
  const posParts = (meta.pos || '120,120').split(',').map(Number);
  const inParts = (meta.inputs || '-,-,-').split(',').map(s => {
    const t = s.trim();
    return (!t || t === '-') ? null : t;
  });
  while (inParts.length < 3) inParts.push(null);
  if (mode === 'superposition') {
    while (inParts.length > 3 && !inParts[inParts.length - 1]) inParts.pop();
  }
  const rotParts = (meta.rot || '-0.62,0.38,0').split(',').map(Number);

  const hasInputs = (mode === 'superposition' ? inParts : inParts.slice(0, 3)).some(Boolean);
  const defaultCellOn = meta.defon !== undefined ? meta.defon !== '0' : true;
  const extraCount = Math.max(0, Number(meta.extra) || 0);

  const manualRows = [];
  const disabledCells = new Set();
  const tailQueue = (hasInputs && extraCount > 0) ? [] : null;

  const commitTensorCellRow = (text, on) => {
    if (on !== defaultCellOn) {
      disabledCells.add(text);
    }
  };

  pos = bodyStartOffset;
  while (pos < len) {
    let nl = src.indexOf('\n', pos);
    if (nl === -1) nl = len;
    const end = (nl > pos && src.charCodeAt(nl - 1) === 13) ? nl - 1 : nl;
    if (end > pos) {
      const line = src.slice(pos, end);
      const t1 = line.indexOf('\t');
      let on = true;
      let text = '';
      let legacyManual = false;
      if (t1 !== -1) {
        const flag = line.slice(0, t1);
        if (flag === '1' || flag === '0' || flag === 'ON' || flag === 'OFF') {
          on = flag === '1' || flag === 'ON';
          const t2 = line.indexOf('\t', t1 + 1);
          if (t2 === -1) {
            text = unescCell(line.slice(t1 + 1));
          } else {
            text = unescCell(line.slice(t1 + 1, t2));
            legacyManual = line.slice(t2 + 1).trim() === 'MANUAL';
          }
        } else {
          text = unescCell(line);
        }
      } else {
        text = unescCell(line);
      }

      if (!hasInputs || legacyManual) {
        manualRows.push({ text, on, manual: true });
      } else if (tailQueue) {
        tailQueue.push({ text, on });
        if (tailQueue.length > extraCount) {
          const evicted = tailQueue.shift();
          commitTensorCellRow(evicted.text, evicted.on);
        }
      } else {
        commitTensorCellRow(text, on);
      }
    }
    pos = nl + 1;
  }

  if (tailQueue) {
    for (const item of tailQueue) {
      manualRows.push({ text: item.text, on: item.on, manual: true });
    }
  }

  const cleanFallback = fallbackName.replace(/\.txt$/i, '').replace(/__nd_[0-9a-f]+$/i, '');
  const id = (meta.id && meta.id.trim()) ? meta.id.trim() : generateNodeId();
  const name = clampFsName(meta.name ? unescCell(meta.name) : cleanFallback, 'node');
  const folder = clampFolderPath(meta.folder ? unescCell(meta.folder) : '');

  let pageB = 0;
  let pageC = 0;
  if (meta.page !== undefined) {
    const pp = String(meta.page).split(',').map(Number);
    pageB = Number.isFinite(pp[0]) ? pp[0] : 0;
    pageC = Number.isFinite(pp[1]) ? pp[1] : 0;
  } else if (meta.slice !== undefined) {
    const sp = String(meta.slice).split(',').map(Number);
    if (sp.length >= 2) {
      pageB = Number.isFinite(sp[0]) ? sp[0] : 0;
      pageC = Number.isFinite(sp[1]) ? sp[1] : 0;
    } else {
      pageC = Number.isFinite(sp[0]) ? sp[0] : 0;
    }
  }

  return {
    id,
    name,
    folder,
    mode,
    onCanvas: meta.canvas !== undefined ? meta.canvas === '1' : true,
    x: Number.isFinite(posParts[0]) ? posParts[0] : 120,
    y: Number.isFinite(posParts[1]) ? posParts[1] : 120,
    inputs: mode === 'superposition' ? inParts : inParts.slice(0, 3),
    joinSep: meta.join !== undefined ? unescCell(meta.join) : '',
    rot: [
      Number.isFinite(rotParts[0]) ? rotParts[0] : -0.62,
      Number.isFinite(rotParts[1]) ? rotParts[1] : 0.38,
      Number.isFinite(rotParts[2]) ? rotParts[2] : 0
    ],
    pageB,
    pageC,
    plainView: meta.plain === '1' || meta.plain === 'true',
    defaultCellOn,
    manualRows,
    disabledCells,
    computedRows: [],
    tensor: null
  };
}

// ============================================================================
// Compact Specification-Compliant Git Object Engine (~95 lines, zero libraries)
// ============================================================================

async function zlibCompress(u8) {
  if (typeof CompressionStream === 'undefined') return u8;
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  w.write(u8);
  w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

function hexToBytes(hex) {
  const out = new Uint8Array(20);
  for (let i = 0; i < 20; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function createGitObject(type, bodyBytes) {
  const hdr = ENC.encode(`${type} ${bodyBytes.length}\0`);
  const full = new Uint8Array(hdr.length + bodyBytes.length);
  full.set(hdr, 0);
  full.set(bodyBytes, hdr.length);
  const digest = await crypto.subtle.digest('SHA-1', full);
  const sha = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const zlib = await zlibCompress(full);
  return { sha, type, bodyBytes, zlib };
}

export class GitRepo {
  constructor() {
    this.objects = new Map();
    this.commits = [];
    this.head = null;
    this.dirHandle = null;
    this.knownDiskPaths = new Set();
  }

  async writeTreeRecursive(dirObj, newObjects) {
    const names = Object.keys(dirObj).sort((a, b) => {
      const ak = typeof dirObj[a] === 'string' ? a : a + '/';
      const bk = typeof dirObj[b] === 'string' ? b : b + '/';
      return ak < bk ? -1 : ak > bk ? 1 : 0;
    });
    const chunks = [];
    let total = 0;
    for (const name of names) {
      const val = dirObj[name];
      let mode, entrySha;
      if (typeof val === 'string') {
        mode = '100644';
        const blob = await createGitObject('blob', ENC.encode(val));
        this.objects.set(blob.sha, { sha: blob.sha, type: 'blob', zlib: blob.zlib });
        newObjects.push(blob);
        entrySha = blob.sha;
      } else {
        mode = '40000';
        entrySha = await this.writeTreeRecursive(val, newObjects);
      }
      const prefix = ENC.encode(`${mode} ${name}\0`);
      const shaBin = hexToBytes(entrySha);
      const rec = new Uint8Array(prefix.length + 20);
      rec.set(prefix, 0);
      rec.set(shaBin, prefix.length);
      chunks.push(rec);
      total += rec.length;
    }
    const treeBody = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      treeBody.set(c, off);
      off += c.length;
    }
    const treeObj = await createGitObject('tree', treeBody);
    this.objects.set(treeObj.sha, { sha: treeObj.sha, type: 'tree', zlib: treeObj.zlib });
    newObjects.push(treeObj);
    return treeObj.sha;
  }

  async commit(filesMap, message = 'Update tensor nodes') {
    const rootDir = {};
    const snap = {};
    for (const path of Object.keys(filesMap).sort()) {
      const content = filesMap[path];
      snap[path] = content;
      const parts = path.split('/').filter(Boolean);
      let cur = rootDir;
      for (let i = 0; i < parts.length - 1; i++) {
        cur[parts[i]] = cur[parts[i]] || {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = content;
    }

    if (this.head && this.commits.length > 0) {
      const latest = this.commits.find(c => c.sha === this.head);
      if (latest && areFilesMapsEqual(latest.files, snap)) {
        return { skipped: true, sha: latest.sha };
      }
    }

    const newObjects = [];
    const treeSha = await this.writeTreeRecursive(rootDir, newObjects);
    const ts = Math.floor(Date.now() / 1000);
    const parentLine = this.head ? `parent ${this.head}\n` : '';
    const commitStr =
      `tree ${treeSha}\n` +
      parentLine +
      `author TensorBuilder <local@tensorbuilder> ${ts} +0000\n` +
      `committer TensorBuilder <local@tensorbuilder> ${ts} +0000\n\n` +
      `${message.trim() || 'Snapshot'}\n`;

    const commitObj = await createGitObject('commit', ENC.encode(commitStr));
    this.objects.set(commitObj.sha, { sha: commitObj.sha, type: 'commit', zlib: commitObj.zlib });
    newObjects.push(commitObj);

    const record = {
      sha: commitObj.sha,
      tree: treeSha,
      parent: this.head,
      message: message.trim() || 'Snapshot',
      timestamp: ts * 1000,
      files: snap
    };
    this.commits.unshift(record);
    this.head = commitObj.sha;

    if (this.dirHandle) {
      await this.syncToDisk(snap, newObjects);
    }
    return { skipped: false, sha: commitObj.sha, record };
  }

  async syncWorkingFilesToDisk(filesMap) {
    if (!this.dirHandle) return false;
    try {
      for (const [relPath, content] of Object.entries(filesMap)) {
        await writeDiskFile(this.dirHandle, relPath, ENC.encode(content));
      }
      for (const oldPath of Array.from(this.knownDiskPaths)) {
        if (!Object.hasOwn(filesMap, oldPath)) {
          await removeDiskFile(this.dirHandle, oldPath);
        }
      }
      this.knownDiskPaths = new Set(Object.keys(filesMap));
      return true;
    } catch (err) {
      console.warn('Disk sync error:', err);
      return false;
    }
  }

  async syncToDisk(filesMap, gitObjects = []) {
    if (!this.dirHandle) return;
    await this.syncWorkingFilesToDisk(filesMap);
    try {
      await writeDiskFile(this.dirHandle, '.git/HEAD', ENC.encode('ref: refs/heads/main\n'));
      for (const obj of gitObjects) {
        const p = `.git/objects/${obj.sha.slice(0, 2)}/${obj.sha.slice(2)}`;
        await writeDiskFile(this.dirHandle, p, obj.zlib);
      }
      if (this.head) {
        await writeDiskFile(this.dirHandle, '.git/refs/heads/main', ENC.encode(this.head + '\n'));
      }
    } catch (err) {
      console.warn('Git disk write skipped:', err);
    }
  }
}

async function writeDiskFile(rootHandle, relPath, bytes) {
  const parts = relPath.split('/').filter(Boolean);
  let dir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fh.createWritable();
  await writable.write(bytes);
  await writable.close();
}

async function removeDiskFile(rootHandle, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  if (!parts.length) return;
  try {
    let dir = rootHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: false });
    }
    await dir.removeEntry(parts[parts.length - 1]);
  } catch (_) {}
}

export async function readWorkspaceFromDirectory(dirHandle, prefix = '', outFiles = {}, outFolders = new Set()) {
  for await (const [name, handle] of dirHandle.entries()) {
    if (name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      const cleanFolder = clampFolderPath(rel);
      if (cleanFolder) outFolders.add(cleanFolder);
      await readWorkspaceFromDirectory(handle, rel, outFiles, outFolders);
    } else if (handle.kind === 'file' && name.toLowerCase().endsWith('.txt')) {
      const file = await handle.getFile();
      outFiles[rel] = await file.text();
    }
  }
  return { filesMap: outFiles, folders: Array.from(outFolders) };
}

export async function readTxtFilesFromDirectory(dirHandle, prefix = '', out = {}) {
  const res = await readWorkspaceFromDirectory(dirHandle, prefix, out, new Set());
  return res.filesMap;
}

export function computeUnifiedDiff(oldFiles, newFiles) {
  const allPaths = Array.from(new Set([...Object.keys(oldFiles || {}), ...Object.keys(newFiles || {})])).sort();
  const blocks = [];

  for (const path of allPaths) {
    const aTxt = oldFiles?.[path];
    const bTxt = newFiles?.[path];
    if (aTxt === bTxt) continue;

    const aLines = aTxt !== undefined ? aTxt.replace(/\n$/, '').split('\n') : [];
    const bLines = bTxt !== undefined ? bTxt.replace(/\n$/, '').split('\n') : [];
    let hdrLabel = `=== Modified: ${path} ===`;
    if (aTxt === undefined) hdrLabel = `=== Added: ${path} ===`;
    else if (bTxt === undefined) hdrLabel = `=== Removed: ${path} ===`;
    const out = [hdrLabel];

    const m = aLines.length, n = bLines.length;
    if (m * n > 250000) {
      out.push(`@@ -1,${m} +1,${n} @@`);
      for (const l of aLines) out.push(`-${l}`);
      for (const l of bLines) out.push(`+${l}`);
    } else {
      const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
      for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
          dp[i][j] = aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      out.push(`@@ -1,${m} +1,${n} @@`);
      let i = 0, j = 0;
      while (i < m && j < n) {
        if (aLines[i] === bLines[j]) {
          out.push(` ${aLines[i]}`);
          i++; j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
          out.push(`-${aLines[i++]}`);
        } else {
          out.push(`+${bLines[j++]}`);
        }
      }
      while (i < m) out.push(`-${aLines[i++]}`);
      while (j < n) out.push(`+${bLines[j++]}`);
    }
    blocks.push(out.join('\n'));
  }
  return blocks.length ? blocks.join('\n\n') : 'No differences from saved version.';
}

export function areFilesMapsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i++) {
    const k = aKeys[i];
    if (!Object.hasOwn(b, k) || a[k] !== b[k]) return false;
  }
  return true;
}

const DB_NAME = 'TensorBuilderPlainDB_v2';
export function saveStateIDB(payload) {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(false);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
          const store = tx.objectStore('kv');
          try {
            store.put(payload, 'workspace');
          } catch (_) {
            // Fallback if an environment does not support structured-cloning FileSystemDirectoryHandle
            const safePayload = Array.isArray(payload?.workspaces)
              ? {
                  ...payload,
                  workspaces: payload.workspaces.map(ws => ({ ...ws, dirHandle: null }))
                }
              : payload;
            store.put(safePayload, 'workspace');
          }
        } catch (_) {
          resolve(false);
        }
      };
      req.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

export function loadStateIDB() {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readonly');
        const g = tx.objectStore('kv').get('workspace');
        g.onsuccess = () => resolve(g.result || null);
        g.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}
