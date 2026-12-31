// Tensor DAG Engine (1D Vector, 2D Matrix, 3D Paged Matrix — Max 3 Input Nodes) + Unique ID Tracking + Duplication + Undo/Redo
import { serializeNodeTxt, parseNodeTxt, nodeFilePath, generateNodeId, clampFsName, clampFolderPath } from './git-fs.js';

export const EAGER_MATERIALIZE_LIMIT = 65536;
export const MAX_NODE_PAGE_ROWS = 10;
export const MIN_NODE_CHARS = 15;
export const NAME_BANNER_H = 15;
export const ARROW_GAP_DP = 4;
export const ARROW_DEPTH_DP = 4;

/**
 * Detects Chinese ('zh') vs Japanese ('ja') browser or OS environment
 * and selects 'Noto CJK HK' (Chinese) or 'Noto CJK JP' (Japanese) font stacks.
 */
export function detectCjkEnvironment(overrideLangs = null, overrideTz = null) {
  const candidates = [];
  if (Array.isArray(overrideLangs)) {
    candidates.push(...overrideLangs);
  } else if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages) && navigator.languages.length) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) candidates.push(navigator.language);
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    if (resolved?.locale) candidates.push(resolved.locale);
  } catch (_) {}

  for (const raw of candidates) {
    const tag = String(raw || '').trim().toLowerCase();
    if (!tag) continue;
    if (
      tag === 'zh' || tag.startsWith('zh-') || tag.startsWith('zh_') ||
      tag === 'yue' || tag.startsWith('yue-') ||
      tag.endsWith('-hk') || tag.endsWith('-tw') || tag.endsWith('-mo') || tag.endsWith('-cn')
    ) {
      return 'zh';
    }
    if (tag === 'ja' || tag.startsWith('ja-') || tag.startsWith('ja_') || tag.endsWith('-jp')) {
      return 'ja';
    }
  }

  try {
    const tz = String(overrideTz ?? Intl.DateTimeFormat().resolvedOptions()?.timeZone ?? '').trim();
    if (/^Asia\/(Hong_Kong|Macau|Taipei|Shanghai|Chongqing|Harbin|Urumqi)$/i.test(tz)) {
      return 'zh';
    }
    if (/^(Asia\/(Tokyo|Osaka|Fukuoka|Okinawa|Hokkaido|Sapporo|Kyoto|Nagoya|Naha)|Japan)$/i.test(tz)) {
      return 'ja';
    }
  } catch (_) {}

  return null;
}

export function resolveLocaleFontStacks(env = detectCjkEnvironment()) {
  if (env === 'zh') {
    return {
      env: 'zh',
      lang: 'zh-HK',
      cjkLabel: 'Noto CJK HK',
      sans: `Inter, "Noto CJK HK", "Noto Sans CJK HK", "Noto Sans HK", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
      mono: `"JetBrains Mono", "Noto CJK HK", "Noto Sans Mono CJK HK", "Noto Sans CJK HK", "Noto Sans HK", "SF Mono", "Cascadia Code", ui-monospace, monospace`
    };
  }
  if (env === 'ja') {
    return {
      env: 'ja',
      lang: 'ja',
      cjkLabel: 'Noto CJK JP',
      sans: `Inter, "Noto CJK JP", "Noto Sans CJK JP", "Noto Sans JP", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
      mono: `"JetBrains Mono", "Noto CJK JP", "Noto Sans Mono CJK JP", "Noto Sans CJK JP", "Noto Sans JP", "SF Mono", "Cascadia Code", ui-monospace, monospace`
    };
  }
  return {
    env: null,
    lang: 'en',
    cjkLabel: '',
    sans: `Inter, "Segoe UI Variable", system-ui, -apple-system, BlinkMacSystemFont, "Noto CJK JP", "Noto Sans CJK JP", "Noto CJK HK", "Noto Sans CJK HK", sans-serif`,
    mono: `"JetBrains Mono", "SF Mono", "Cascadia Code", ui-monospace, "Noto CJK JP", "Noto Sans Mono CJK JP", "Noto CJK HK", "Noto Sans Mono CJK HK", monospace`
  };
}

export const LOCALE_FONTS = resolveLocaleFontStacks();
if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.style.setProperty('--font-sans', LOCALE_FONTS.sans);
  document.documentElement.style.setProperty('--font-mono', LOCALE_FONTS.mono);
  if (LOCALE_FONTS.env) {
    document.documentElement.lang = LOCALE_FONTS.lang;
    document.documentElement.dataset.cjkFont = LOCALE_FONTS.cjkLabel;
  }
}

export const NODE_FONT_MONO = `500 13.5px ${LOCALE_FONTS.mono}`;
export const NODE_TITLE_FONT = `600 13.5px ${LOCALE_FONTS.sans}`;

let _measureCtx = null;
const _monoWidthCache = new Map();
export function measureMonoWidth(str) {
  const s = String(str ?? '');
  const cached = _monoWidthCache.get(s);
  if (cached !== undefined) return cached;
  let w;
  if (!_measureCtx && typeof document !== 'undefined') {
    const cvs = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(16, 16)
      : document.createElement('canvas');
    _measureCtx = cvs.getContext('2d');
  }
  if (_measureCtx) {
    _measureCtx.font = NODE_FONT_MONO;
    w = _measureCtx.measureText(s).width;
  } else {
    let cols = 0;
    for (const ch of s) {
      cols += ch.codePointAt(0) > 0x2E7F ? 2 : 1;
    }
    w = cols * 7.3;
  }
  if (_monoWidthCache.size > 4096) _monoWidthCache.clear();
  _monoWidthCache.set(s, w);
  return w;
}

export function getNodeTotalRows(node) {
  if (!node) return 0;
  const rank = node.tensor?.rank || 0;
  if (rank === 0) return node.manualRows?.length || 0;
  return (node.tensor?.totalLogical || 0) + (node.manualRows?.length || 0);
}

export function isNodeCellOn(node, coordKey, text) {
  const disabled = node.disabledCells;
  const hasOverride = disabled && disabled.size > 0
    ? ((coordKey && disabled.has(coordKey)) || disabled.has(text))
    : false;
  return node.defaultCellOn !== false ? !hasOverride : hasOverride;
}

export function getAxisValue(axis, idx) {
  if (!axis || idx < 0) return '';
  if (typeof axis.get === 'function') return String(axis.get(idx) ?? '');
  return String(axis.values?.[idx] ?? '');
}

export function createEagerOutputAxis(values) {
  const arr = Array.isArray(values) ? values : [];
  return {
    length: arr.length,
    values: arr,
    get: (i) => String(arr[i] ?? '')
  };
}

export function createVirtualValuesProxy(length, getter) {
  return new Proxy({ length }, {
    get(target, prop) {
      if (prop === 'length') return length;
      if (typeof prop === 'string') {
        const idx = Number(prop);
        if (Number.isInteger(idx) && idx >= 0 && idx < length) {
          return getter(idx);
        }
      }
      return target[prop];
    }
  });
}

export function getNodeTensorTextByLinearIndex(node, idx) {
  const rank = node?.tensor?.rank || 0;
  const axes = node?.tensor?.axes || [];
  const sep = node?.joinSep ?? '';
  if (rank === 1) {
    return getAxisValue(axes[0], idx);
  }
  if (rank === 2) {
    const nx = node.tensor.dims[0] || 1;
    const y = Math.floor(idx / nx);
    const x = idx - y * nx;
    return `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}`;
  }
  if (rank === 3) {
    const [nx = 1, ny = 1] = node.tensor.dims;
    const xy = nx * ny;
    const z = Math.floor(idx / xy);
    const rem = idx - z * xy;
    const y = Math.floor(rem / nx);
    const x = rem - y * nx;
    return `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}${sep}${getAxisValue(axes[2], z)}`;
  }
  return '';
}

export function getNodeTensorCell(node, x, y = 0, z = 0) {
  const rank = node?.tensor?.rank || 0;
  const axes = node?.tensor?.axes || [];
  const sep = node?.joinSep ?? '';
  if (rank === 1) {
    const text = getAxisValue(axes[0], x);
    const key = `${x}:${text}`;
    return { text, on: isNodeCellOn(node, key, text), manual: false, coord: [x], key };
  }
  if (rank === 2) {
    const text = `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}`;
    const key = `${x},${y}:${text}`;
    return { text, on: isNodeCellOn(node, key, text), manual: false, coord: [x, y], key };
  }
  if (rank === 3) {
    const text = `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}${sep}${getAxisValue(axes[2], z)}`;
    const key = `${x},${y},${z}:${text}`;
    return { text, on: isNodeCellOn(node, key, text), manual: false, coord: [x, y, z], key };
  }
  return null;
}

export function getNodeRowAt(node, idx) {
  if (!node || idx < 0) return null;
  const rank = node.tensor?.rank || 0;
  if (rank === 0) {
    if (node.computedRows && idx < node.computedRows.length) return node.computedRows[idx];
    const r = node.manualRows?.[idx];
    return r ? { text: r.text, on: Boolean(r.on), manual: true, coord: [idx], manualIndex: idx } : null;
  }
  const totalLogical = node.tensor?.totalLogical || 0;
  if (idx >= totalLogical) {
    const mIdx = idx - totalLogical;
    const r = node.manualRows?.[mIdx];
    return r ? { text: r.text, on: Boolean(r.on), manual: true, coord: null, manualIndex: mIdx } : null;
  }
  if (!node.tensor.virtual && node.tensor.cells && idx < node.tensor.cells.length) {
    return node.tensor.cells[idx];
  }
  if (rank === 1) {
    return getNodeTensorCell(node, idx);
  }
  if (rank === 2) {
    const nx = node.tensor.dims[0] || 1;
    const y = Math.floor(idx / nx);
    const x = idx - y * nx;
    return getNodeTensorCell(node, x, y);
  }
  if (rank === 3) {
    const [nx = 1, ny = 1] = node.tensor.dims;
    const xy = nx * ny;
    const z = Math.floor(idx / xy);
    const rem = idx - z * xy;
    const y = Math.floor(rem / nx);
    const x = rem - y * nx;
    return getNodeTensorCell(node, x, y, z);
  }
  return null;
}

function countSliceOverridesInRange(overrideIndices, sliceStart, sliceEnd) {
  if (!Array.isArray(overrideIndices) || overrideIndices.length === 0) return 0;
  let lo = 0, hi = overrideIndices.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) * 0.5);
    if (overrideIndices[mid] < sliceStart) lo = mid + 1;
    else hi = mid;
  }
  const startIdx = lo;
  hi = overrideIndices.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) * 0.5);
    if (overrideIndices[mid] < sliceEnd) lo = mid + 1;
    else hi = mid;
  }
  return lo - startIdx;
}

function collectSlicePreview(node, nx, bIdx, cIdx, includeManual) {
  const rank = node?.tensor?.rank || 0;
  const displayedLines = [];
  let activeCount = 0;
  const noOverrides = !node.disabledCells || node.disabledCells.size === 0;

  if (nx > 0) {
    if (noOverrides) {
      if (node.defaultCellOn !== false) {
        activeCount += nx;
        const take = Math.min(nx, MAX_NODE_PAGE_ROWS);
        for (let x = 0; x < take; x++) {
          const cell = rank === 3 ? getNodeTensorCell(node, x, bIdx, cIdx) : getNodeTensorCell(node, x, bIdx);
          if (cell) displayedLines.push(cell.text);
        }
      }
    } else if (node.tensor?.virtual && Array.isArray(node.virtualOverrideIndices) && !node.hasPlainVirtualOverrides) {
      const ny = node.tensor?.dims?.[1] || 1;
      const sliceStart = rank === 3 ? (cIdx * ny + bIdx) * nx : bIdx * nx;
      const sliceEnd = sliceStart + nx;
      const kSlice = countSliceOverridesInRange(node.virtualOverrideIndices, sliceStart, sliceEnd);
      if (node.defaultCellOn !== false) {
        activeCount += Math.max(0, nx - kSlice);
        for (let x = 0; x < nx && displayedLines.length < MAX_NODE_PAGE_ROWS; x++) {
          const cell = rank === 3 ? getNodeTensorCell(node, x, bIdx, cIdx) : getNodeTensorCell(node, x, bIdx);
          if (cell?.on) displayedLines.push(cell.text);
        }
      } else {
        activeCount += kSlice;
        let lo = 0, hi = node.virtualOverrideIndices.length;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) * 0.5);
          if (node.virtualOverrideIndices[mid] < sliceStart) lo = mid + 1;
          else hi = mid;
        }
        for (let p = lo; p < node.virtualOverrideIndices.length && displayedLines.length < MAX_NODE_PAGE_ROWS; p++) {
          const lin = node.virtualOverrideIndices[p];
          if (lin >= sliceEnd) break;
          displayedLines.push(getNodeTensorTextByLinearIndex(node, lin));
        }
      }
    } else {
      for (let x = 0; x < nx; x++) {
        const cell = rank === 3 ? getNodeTensorCell(node, x, bIdx, cIdx) : getNodeTensorCell(node, x, bIdx);
        if (cell?.on) {
          if (displayedLines.length < MAX_NODE_PAGE_ROWS) displayedLines.push(cell.text);
          activeCount++;
        }
      }
    }
  }

  if (includeManual) {
    for (const r of (node.manualRows || [])) {
      if (r.on) {
        if (displayedLines.length < MAX_NODE_PAGE_ROWS) displayedLines.push(r.text);
        activeCount++;
      }
    }
  }

  return { activeCount, activeEntries: { length: activeCount }, displayedLines };
}

/**
 * Returns the active A-dimension entries for the node's current (pageB, pageC) page and up to 10 displayed lines.
 * - 1D (rank 0/1): all active entries
 * - 2D (rank 2, A × B): active A entries for horizontal pageB
 * - 3D (rank 3, A × B × C): active A entries for (horizontal pageB, vertical pageC)
 */
export function getNodeDisplayedEntries(node) {
  const rank = node.tensor?.rank || 0;
  if (rank === 2) {
    const [nx = 0, nyRaw = 0] = node.tensor?.dims || [];
    const nb = Math.max(1, nyRaw);
    const bIdx = ((node.pageB || 0) % nb + nb) % nb;
    return collectSlicePreview(node, nyRaw > 0 ? nx : 0, bIdx, 0, true);
  }
  if (rank === 3) {
    const [nx = 0, nyRaw = 0, nzRaw = 0] = node.tensor?.dims || [];
    const nb = Math.max(1, nyRaw);
    const nc = Math.max(1, nzRaw);
    const bIdx = ((node.pageB || 0) % nb + nb) % nb;
    const cIdx = ((node.pageC || 0) % nc + nc) % nc;
    return collectSlicePreview(node, (nyRaw > 0 && nzRaw > 0) ? nx : 0, bIdx, cIdx, true);
  }

  const displayedLines = [];
  let activeCount = 0;
  if (rank === 1 && node.tensor) {
    const nx = node.tensor.dims?.[0] || 0;
    const noOverrides = !node.disabledCells || node.disabledCells.size === 0;
    if (noOverrides) {
      if (node.defaultCellOn !== false) {
        activeCount += nx;
        const take = Math.min(nx, MAX_NODE_PAGE_ROWS);
        for (let x = 0; x < take; x++) {
          const cell = getNodeTensorCell(node, x);
          if (cell) displayedLines.push(cell.text);
        }
      }
    } else if (node.tensor?.virtual && Array.isArray(node.virtualOverrideIndices) && !node.hasPlainVirtualOverrides) {
      const k = node.virtualOverrideIndices.length;
      if (node.defaultCellOn !== false) {
        activeCount += Math.max(0, nx - k);
        for (let x = 0; x < nx && displayedLines.length < MAX_NODE_PAGE_ROWS; x++) {
          const cell = getNodeTensorCell(node, x);
          if (cell?.on) displayedLines.push(cell.text);
        }
      } else {
        activeCount += k;
        for (let p = 0; p < k && displayedLines.length < MAX_NODE_PAGE_ROWS; p++) {
          displayedLines.push(getNodeTensorTextByLinearIndex(node, node.virtualOverrideIndices[p]));
        }
      }
    } else {
      for (let x = 0; x < nx; x++) {
        const cell = getNodeTensorCell(node, x);
        if (cell?.on) {
          if (displayedLines.length < MAX_NODE_PAGE_ROWS) displayedLines.push(cell.text);
          activeCount++;
        }
      }
    }
    for (const r of (node.manualRows || [])) {
      if (r.on) {
        if (displayedLines.length < MAX_NODE_PAGE_ROWS) displayedLines.push(r.text);
        activeCount++;
      }
    }
  } else {
    for (const r of (node.manualRows || [])) {
      if (r.on) {
        if (displayedLines.length < MAX_NODE_PAGE_ROWS) displayedLines.push(r.text);
        activeCount++;
      }
    }
  }
  return { activeCount, activeEntries: { length: activeCount }, displayedLines };
}

/**
 * Returns the (1..3)×1 (for 2D) or (1..3)×(1..3) (for 3D) tile grid for Plain View mode,
 * displaying the tensor for the first 1–3 enabled B and C items without page switchers
 * (minimum = 1, maximum = 3 so no space is wasted).
 */
export function getNodePlainViewGrid(node) {
  const rank = node?.tensor?.rank || 0;
  if (rank < 2 || !node?.plainView) return null;

  const [nx = 0, nyRaw = 0, nzRaw = 1] = node.tensor.dims || [];
  const cols = Math.max(1, Math.min(3, nyRaw));
  const rows = rank === 3 ? Math.max(1, Math.min(3, nzRaw)) : 1;
  const tiles = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const validSlice = rank === 2 ? (c < nyRaw && nx > 0) : (c < nyRaw && r < nzRaw && nx > 0);
      const preview = collectSlicePreview(node, validSlice ? nx : 0, c, r, r === 0 && c === 0);
      tiles.push({
        col: c,
        row: r,
        activeCount: preview.activeCount,
        activeEntries: preview.activeEntries,
        displayedLines: preview.displayedLines
      });
    }
  }
  return { cols, rows, tiles };
}

let _collisionOffsets = null;
function getCollisionOffsets() {
  if (_collisionOffsets) return _collisionOffsets;
  const list = [];
  const stepX = 36, stepY = 30;
  for (let iy = -30; iy <= 30; iy++) {
    for (let ix = -32; ix <= 32; ix++) {
      if (ix === 0 && iy === 0) continue;
      const dx = ix * stepX;
      const dy = iy * stepY;
      // Euclidean distance with slight preference for right / down-right placement
      const score = Math.hypot(dx, dy) - (dx >= 0 ? 1.5 : 0) - (dy >= 0 ? 1.0 : 0);
      list.push({ dx, dy, score });
    }
  }
  list.sort((a, b) => a.score - b.score);
  _collisionOffsets = list;
  return list;
}

export class TensorGraph {
  constructor() {
    this.nodes = new Map();       // unique node.id -> node in back-to-front layer order
    this.folders = new Set();
    this.selectedIds = new Set();
    this.inspectedId = null;
    this.clipboard = [];
    this.undoStack = [];
    this.redoStack = [];
    this.dirtyNodeTextures = new Set();
  }

  markTextureDirty(id) {
    if (id) this.dirtyNodeTextures.add(id);
    else for (const k of this.nodes.keys()) this.dirtyNodeTextures.add(k);
  }

  /**
   * Promotes the given node ID(s) to the topmost rendering & hit-testing layer.
   */
  bringToFront(ids) {
    const list = Array.isArray(ids) || ids instanceof Set ? Array.from(ids) : [ids];
    let moved = false;
    for (const id of list) {
      const node = this.nodes.get(id);
      if (node) {
        this.nodes.delete(id);
        this.nodes.set(id, node);
        moved = true;
      }
    }
    return moved;
  }

  /**
   * Node Collision Avoidance Engine: shifts a newly spawned / placed node or group of nodes
   * to the nearest non-overlapping position on the canvas so new nodes never spawn on top of others.
   */
  placeGroupWithoutCollision(groupNodes) {
    const group = (groupNodes || []).filter(n => n && n.onCanvas);
    if (!group.length) return;
    const excludeIds = new Set(group.map(n => n.id));
    const obstacles = Array.from(this.nodes.values()).filter(n => n.onCanvas && !excludeIds.has(n.id));
    if (!obstacles.length) return;

    const gapX = 26;
    const gapY = 22;
    const collidesAt = (dx, dy) => {
      for (const g of group) {
        const gx0 = g.x + dx - gapX * 0.5;
        const gx1 = g.x + dx + (g.w || 140) + gapX * 0.5;
        const gy0 = g.y + dy - NAME_BANNER_H - gapY * 0.5;
        const gy1 = g.y + dy + (g.h || 50) + gapY * 0.5;
        for (const ob of obstacles) {
          const ox0 = ob.x - gapX * 0.5;
          const ox1 = ob.x + (ob.w || 140) + gapX * 0.5;
          const oy0 = ob.y - NAME_BANNER_H - gapY * 0.5;
          const oy1 = ob.y + (ob.h || 50) + gapY * 0.5;
          if (gx0 < ox1 && gx1 > ox0 && gy0 < oy1 && gy1 > oy0) return true;
        }
      }
      return false;
    };

    if (!collidesAt(0, 0)) return;

    for (const cand of getCollisionOffsets()) {
      if (!collidesAt(cand.dx, cand.dy)) {
        for (const g of group) {
          g.x = Math.round(g.x + cand.dx);
          g.y = Math.round(g.y + cand.dy);
        }
        return;
      }
    }

    const maxRight = Math.max(...obstacles.map(o => o.x + (o.w || 140)));
    const minGroupX = Math.min(...group.map(g => g.x));
    const shiftX = (maxRight + gapX) - minGroupX;
    for (const g of group) {
      g.x = Math.round(g.x + shiftX);
    }
  }

  placeWithoutCollision(node, targetX = node?.x, targetY = node?.y) {
    if (!node) return;
    if (Number.isFinite(targetX)) node.x = Math.round(targetX);
    if (Number.isFinite(targetY)) node.y = Math.round(targetY);
    this.placeGroupWithoutCollision([node]);
  }

  /**
   * Live Drag Collision Avoidance Engine:
   * Projects desired drag offset `(rawDx, rawDy)` against Minkowski forbidden boxes of all
   * stationary on-canvas nodes so dragged node(s) slide smoothly along obstacle boundaries
   * and NEVER overlap another node.
   */
  resolveDragOffset(movingIds, originsMap, rawDx, rawDy) {
    const desiredDx = Math.round(rawDx);
    const desiredDy = Math.round(rawDy);
    const movingSet = movingIds instanceof Set ? movingIds : new Set(movingIds);
    const moving = [];
    for (const id of movingSet) {
      const n = this.nodes.get(id);
      const orig = originsMap.get(id);
      if (n && n.onCanvas && orig) moving.push({ node: n, orig });
    }
    if (!moving.length) return { dx: desiredDx, dy: desiredDy };

    const obstacles = [];
    for (const n of this.nodes.values()) {
      if (n.onCanvas && !movingSet.has(n.id)) obstacles.push(n);
    }
    if (!obstacles.length) return { dx: desiredDx, dy: desiredDy };

    const gap = 14;
    const boxes = [];
    for (const m of moving) {
      const mw = m.node.w || 140;
      const mh = m.node.h || 50;
      for (const ob of obstacles) {
        const ow = ob.w || 140;
        const oh = ob.h || 50;
        boxes.push({
          L: Math.round(ob.x - (m.orig.x + mw) - gap),
          R: Math.round((ob.x + ow) - m.orig.x + gap),
          T: Math.round((ob.y - NAME_BANNER_H) - (m.orig.y + mh) - gap),
          B: Math.round((ob.y + oh) - (m.orig.y - NAME_BANNER_H) + gap)
        });
      }
    }

    const isFree = (dx, dy) => {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (dx > b.L && dx < b.R && dy > b.T && dy < b.B) return false;
      }
      return true;
    };

    if (isFree(desiredDx, desiredDy)) {
      return { dx: desiredDx, dy: desiredDy };
    }

    const candXs = [desiredDx];
    const candYs = [desiredDy];
    const nearBoxes = boxes
      .map(b => {
        const cx = Math.max(b.L, Math.min(b.R, desiredDx));
        const cy = Math.max(b.T, Math.min(b.B, desiredDy));
        return { b, d2: (cx - desiredDx) ** 2 + (cy - desiredDy) ** 2 };
      })
      .sort((a, b) => a.d2 - b.d2)
      .slice(0, 16);

    for (const { b } of nearBoxes) {
      candXs.push(b.L, b.R);
      candYs.push(b.T, b.B);
    }

    let bestDx = null;
    let bestDy = null;
    let bestDist2 = Infinity;

    for (let xi = 0; xi < candXs.length; xi++) {
      const x = candXs[xi];
      const dx2 = (x - desiredDx) ** 2;
      if (dx2 >= bestDist2) continue;
      for (let yi = 0; yi < candYs.length; yi++) {
        const y = candYs[yi];
        const d2 = dx2 + (y - desiredDy) ** 2;
        if (d2 >= bestDist2) continue;
        if (isFree(x, y)) {
          bestDist2 = d2;
          bestDx = x;
          bestDy = y;
        }
      }
    }

    if (bestDx !== null) {
      return { dx: bestDx, dy: bestDy };
    }

    for (const cand of getCollisionOffsets()) {
      const x = desiredDx + cand.dx;
      const y = desiredDy + cand.dy;
      if (isFree(x, y)) return { dx: x, dy: y };
    }
    return { dx: 0, dy: 0 };
  }

  /**
   * Iterative Minimum Translation Vector (MTV) Separation Engine:
   * Pushes overlapping neighbor nodes apart whenever a node expands (Plain View, new rows, long text)
   * or a workspace with overlapping nodes is loaded, keeping `pinnedIds` anchored.
   */
  resolveCanvasCollisions(pinnedIds = this.selectedIds) {
    const pinned = new Set(Array.isArray(pinnedIds) || pinnedIds instanceof Set ? Array.from(pinnedIds) : (pinnedIds ? [pinnedIds] : []));
    const list = Array.from(this.nodes.values()).filter(n => n.onCanvas);
    if (list.length < 2) return false;

    const gap = 14;
    let anyMoved = false;

    for (let iter = 0; iter < 24; iter++) {
      let movedInPass = false;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const aw = a.w || 140, ah = a.h || 50;
          const bw = b.w || 140, bh = b.h || 50;

          const overlapLeft = (a.x + aw + gap) - b.x;
          const overlapRight = (b.x + bw + gap) - a.x;
          if (overlapLeft <= 0 || overlapRight <= 0) continue;

          const aTop = a.y - NAME_BANNER_H, aBot = a.y + ah;
          const bTop = b.y - NAME_BANNER_H, bBot = b.y + bh;
          const overlapDown = (aBot + gap) - bTop;
          const overlapUp = (bBot + gap) - aTop;
          if (overlapDown <= 0 || overlapUp <= 0) continue;

          const pushX = overlapLeft <= overlapRight ? overlapLeft : -overlapRight;
          const pushY = overlapDown <= overlapUp ? overlapDown : -overlapUp;
          const sepX = Math.abs(pushX) <= Math.abs(pushY) ? pushX : 0;
          const sepY = sepX === 0 ? pushY : 0;

          const aPinned = pinned.has(a.id);
          const bPinned = pinned.has(b.id);
          if (aPinned && !bPinned) {
            b.x = Math.round(b.x + sepX);
            b.y = Math.round(b.y + sepY);
          } else if (bPinned && !aPinned) {
            a.x = Math.round(a.x - sepX);
            a.y = Math.round(a.y - sepY);
          } else {
            const hx = Math.trunc(sepX / 2);
            const hy = Math.trunc(sepY / 2);
            a.x = Math.round(a.x - hx);
            a.y = Math.round(a.y - hy);
            b.x = Math.round(b.x + (sepX - hx));
            b.y = Math.round(b.y + (sepY - hy));
          }
          movedInPass = true;
          anyMoved = true;
        }
      }
      if (!movedInPass) break;
    }
    return anyMoved;
  }

  captureSnapshot() {
    const files = {};
    for (const n of this.nodes.values()) {
      files[n.id] = serializeNodeTxt(n);
    }
    return JSON.stringify({
      files,
      folders: Array.from(this.folders),
      selected: Array.from(this.selectedIds),
      inspectedId: this.inspectedId
    });
  }

  pushUndo() {
    const snap = this.captureSnapshot();
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === snap) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  restoreSnapshot(snapStr) {
    const data = JSON.parse(snapStr);
    this.nodes.clear();
    for (const txt of Object.values(data.files)) {
      const node = parseNodeTxt(txt);
      this.nodes.set(node.id, node);
    }
    this.folders = new Set(data.folders || []);
    this.selectedIds = new Set((data.selected || []).filter(id => this.nodes.has(id)));
    this.inspectedId = this.nodes.has(data.inspectedId) ? data.inspectedId : null;
    this.evaluateAll();
    this.markTextureDirty();
  }

  undo() {
    if (!this.undoStack.length) return false;
    const current = this.captureSnapshot();
    const prev = this.undoStack.pop();
    this.redoStack.push(current);
    this.restoreSnapshot(prev);
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    const current = this.captureSnapshot();
    const next = this.redoStack.pop();
    this.undoStack.push(current);
    this.restoreSnapshot(next);
    return true;
  }

  toFilesMap() {
    const out = {};
    for (const node of this.nodes.values()) {
      out[nodeFilePath(node)] = serializeNodeTxt(node);
    }
    return out;
  }

  mintNodeId(reserved = null) {
    let candidate = '';
    do {
      candidate = generateNodeId(this.nodes);
    } while (this.nodes.has(candidate) || (reserved && reserved.has(candidate)));
    if (reserved) reserved.add(candidate);
    return candidate;
  }

  cloneNodeRecord(src, newId) {
    return {
      id: newId,
      name: src.name,
      folder: src.folder || '',
      mode: src.mode === 'superposition' ? 'superposition' : 'tensor',
      onCanvas: true,
      x: src.x || 120,
      y: src.y || 120,
      w: src.w || 152,
      h: src.h || 132,
      inputs: [...(src.inputs || [null, null, null])],
      joinSep: src.joinSep ?? '',
      rot: [...(src.rot || [-0.60, 0.36, 0])],
      pageB: src.pageB || 0,
      pageC: src.pageC || 0,
      plainView: Boolean(src.plainView),
      defaultCellOn: src.defaultCellOn !== false,
      manualRows: (src.manualRows || []).map(r => ({ text: r.text, on: Boolean(r.on), manual: true })),
      disabledCells: new Set(src.disabledCells || []),
      computedRows: [],
      tensor: null
    };
  }

  loadFromFilesMap(filesMap) {
    this.nodes.clear();
    this.folders.clear();
    for (const [relPath, txt] of Object.entries(filesMap)) {
      const parts = relPath.split('/').filter(Boolean);
      const fname = parts.pop() || 'node.txt';
      const folderFromPath = parts.join('/');
      const node = parseNodeTxt(txt, fname);
      // Guarantee unique ID even if user hand-copied a .txt file without changing @id
      if (!node.id || this.nodes.has(node.id)) {
        node.id = this.mintNodeId();
      }
      if (!node.folder && folderFromPath) node.folder = folderFromPath;
      if (node.folder) this.addFolderHierarchy(node.folder);
      this.nodes.set(node.id, node);
    }
    this.selectedIds.clear();
    this.inspectedId = null;
    this.evaluateAll();
    this.markTextureDirty();
  }

  addFolderHierarchy(folderPath) {
    const clean = clampFolderPath(folderPath);
    if (!clean) return;
    const parts = clean.split('/');
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      this.folders.add(acc);
    }
  }

  renameFolder(oldPath, newPath) {
    const cleanOld = clampFolderPath(oldPath);
    const cleanNew = clampFolderPath(newPath);
    if (!cleanOld || cleanOld === cleanNew) return false;
    this.pushUndo();
    const nextFolders = new Set();
    for (const f of this.folders) {
      if (f === cleanOld) {
        if (cleanNew) nextFolders.add(cleanNew);
      } else if (f.startsWith(cleanOld + '/')) {
        const sub = f.slice(cleanOld.length + 1);
        nextFolders.add(clampFolderPath(cleanNew ? `${cleanNew}/${sub}` : sub));
      } else {
        nextFolders.add(f);
      }
    }
    this.folders = nextFolders;
    if (cleanNew) this.addFolderHierarchy(cleanNew);
    for (const node of this.nodes.values()) {
      if (node.folder === cleanOld) {
        node.folder = cleanNew;
      } else if (node.folder && node.folder.startsWith(cleanOld + '/')) {
        const sub = node.folder.slice(cleanOld.length + 1);
        node.folder = clampFolderPath(cleanNew ? `${cleanNew}/${sub}` : sub);
      }
    }
    return true;
  }

  wouldCreateCycle(sourceId, targetId) {
    if (sourceId === targetId) return true;
    const visited = new Set();
    const stack = [sourceId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === targetId) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const node = this.nodes.get(cur);
      if (!node) continue;
      for (const inp of node.inputs) {
        if (inp && this.nodes.has(inp)) stack.push(inp);
      }
    }
    return false;
  }

  connectPort(sourceId, targetId, slotIndex) {
    if (!this.nodes.has(sourceId) || !this.nodes.has(targetId)) return { ok: false, reason: 'Node ID not found.' };
    const target = this.nodes.get(targetId);
    const isSuper = target.mode === 'superposition';
    if (slotIndex < 0 || (!isSuper && slotIndex > 2)) {
      return { ok: false, reason: 'Maximum 3 input ports in Tensor mode (switch node to Superposition mode to join 4+ nodes).' };
    }
    if (target.inputs.includes(sourceId) && target.inputs[slotIndex] !== sourceId) {
      return { ok: false, reason: 'Node is already connected to this target.' };
    }
    if (this.wouldCreateCycle(sourceId, targetId)) {
      return { ok: false, reason: 'Cycle blocked: tensor graph must remain acyclic.' };
    }
    this.pushUndo();
    while (target.inputs.length <= Math.max(2, slotIndex)) target.inputs.push(null);
    target.inputs[slotIndex] = sourceId;
    this.evaluateAll();
    return { ok: true, slotIndex };
  }

  disconnectPort(targetId, slotIndex) {
    const target = this.nodes.get(targetId);
    if (!target || slotIndex < 0 || slotIndex >= target.inputs.length || !target.inputs[slotIndex]) return false;
    this.pushUndo();
    if (target.mode === 'superposition' && slotIndex >= 3) {
      target.inputs.splice(slotIndex, 1);
    } else {
      target.inputs[slotIndex] = null;
    }
    while (target.inputs.length > 3 && !target.inputs[target.inputs.length - 1]) {
      target.inputs.pop();
    }
    this.evaluateAll();
    return true;
  }

  swapInputSlots(targetId, fromSlot, toSlot) {
    const target = this.nodes.get(targetId);
    if (!target || fromSlot === toSlot || fromSlot < 0 || toSlot < 0) return false;
    const isSuper = target.mode === 'superposition';
    if (!isSuper && (fromSlot > 2 || toSlot > 2)) return false;
    while (target.inputs.length <= Math.max(2, fromSlot, toSlot)) target.inputs.push(null);
    if (target.inputs[fromSlot] === target.inputs[toSlot]) return false;
    this.pushUndo();
    const tmp = target.inputs[fromSlot];
    target.inputs[fromSlot] = target.inputs[toSlot];
    target.inputs[toSlot] = tmp;
    if (isSuper) {
      while (target.inputs.length > 3 && !target.inputs[target.inputs.length - 1]) {
        target.inputs.pop();
      }
    }
    this.evaluateAll();
    return true;
  }

  /**
   * Read-only preview of what setNodeMode() would change, so the UI can warn before a destructive switch.
   * A node is "at risk" when it already has connected inputs or feeds other nodes.
   */
  previewNodeModeChange(nodeIds, targetMode = 'toggle') {
    const ids = typeof nodeIds === 'string' ? [nodeIds] : Array.from(nodeIds || []);
    const targets = ids.map(id => this.nodes.get(id)).filter(Boolean);
    const modeOf = n => (n.mode === 'superposition' ? 'superposition' : 'tensor');
    const resolvedMode = targetMode === 'toggle'
      ? (targets.length && targets.every(n => n.mode === 'superposition') ? 'tensor' : 'superposition')
      : (targetMode === 'superposition' ? 'superposition' : 'tensor');
    const affected = [];
    const downstreamSet = new Set();
    for (const n of targets) {
      if (modeOf(n) === resolvedMode) continue;
      const connectedInputs = (n.inputs || []).filter(Boolean).length;
      let downstream = 0;
      for (const other of this.nodes.values()) {
        if (other.id !== n.id && (other.inputs || []).includes(n.id)) {
          downstream++;
          downstreamSet.add(other.id);
        }
      }
      const overrides = n.disabledCells?.size || 0;
      const resetStates = n.defaultCellOn === false
        ? Math.max(0, getNodeTotalRows(n) - overrides)
        : overrides;
      affected.push({
        id: n.id,
        name: n.name || n.id,
        connectedInputs,
        downstream,
        defaultAllOff: n.defaultCellOn === false,
        resetStates,
        droppedInputs: resolvedMode === 'tensor' ? Math.max(0, connectedInputs - 3) : 0,
        plainViewOff: resolvedMode === 'superposition' && Boolean(n.plainView)
      });
    }
    const atRisk = affected.filter(a => a.connectedInputs > 0 || a.downstream > 0);
    return {
      mode: resolvedMode,
      changed: affected.length > 0,
      affected,
      atRisk,
      uniqueDownstream: downstreamSet.size
    };
  }

  setNodeMode(nodeIds, targetMode = 'toggle') {
    const ids = typeof nodeIds === 'string' ? [nodeIds] : Array.from(nodeIds || []);
    const targets = ids.map(id => this.nodes.get(id)).filter(Boolean);
    if (!targets.length) return { changed: false, mode: 'tensor', trimmedInputs: 0 };

    const modeOf = n => (n.mode === 'superposition' ? 'superposition' : 'tensor');
    const resolvedMode = targetMode === 'toggle'
      ? (targets.every(n => n.mode === 'superposition') ? 'tensor' : 'superposition')
      : (targetMode === 'superposition' ? 'superposition' : 'tensor');

    if (targets.every(n => modeOf(n) === resolvedMode)) {
      return { changed: false, mode: resolvedMode, trimmedInputs: 0 };
    }

    this.pushUndo();
    let trimmedInputs = 0;
    for (const n of targets) {
      if (modeOf(n) === resolvedMode) continue;
      n.mode = resolvedMode;
      n.disabledCells.clear();
      n.defaultCellOn = true;
      if (resolvedMode === 'superposition') {
        n.plainView = false;
        while (n.inputs.length < 3) n.inputs.push(null);
      } else {
        const connected = (n.inputs || []).filter(Boolean);
        if (connected.length > 3) {
          trimmedInputs += connected.length - 3;
          n.inputs = [connected[0], connected[1], connected[2]];
        } else {
          const base = (n.inputs || []).slice(0, 3);
          const extraConnected = (n.inputs || []).slice(3).filter(Boolean);
          for (const ext of extraConnected) {
            const emptyIdx = base.findIndex(v => !v);
            if (emptyIdx !== -1) base[emptyIdx] = ext;
          }
          while (base.length < 3) base.push(null);
          n.inputs = base;
        }
      }
    }
    this.evaluateAll();
    return { changed: true, mode: resolvedMode, trimmedInputs };
  }

  evaluateAll() {
    for (const node of this.nodes.values()) {
      if (!Array.isArray(node.inputs)) node.inputs = [null, null, null];
      while (node.inputs.length < 3) node.inputs.push(null);
      for (let i = 0; i < node.inputs.length; i++) {
        const ref = node.inputs[i];
        if (ref && (!this.nodes.has(ref) || !this.nodes.get(ref).onCanvas)) {
          node.inputs[i] = null;
        }
      }
      if (node.mode === 'superposition') {
        while (node.inputs.length > 3 && !node.inputs[node.inputs.length - 1]) {
          node.inputs.pop();
        }
      } else if (node.inputs.length > 3) {
        node.inputs.length = 3;
      }
    }

    const visited = new Set();
    const order = [];
    const visit = (id, visiting = new Set()) => {
      if (visited.has(id) || visiting.has(id)) return;
      visiting.add(id);
      const node = this.nodes.get(id);
      if (!node) return;
      for (const inp of node.inputs) {
        if (inp && this.nodes.has(inp)) visit(inp, visiting);
      }
      visiting.delete(id);
      visited.add(id);
      order.push(node);
    };

    for (const id of this.nodes.keys()) visit(id);

    for (const node of order) {
      this.evaluateNode(node);
      this.dirtyNodeTextures.add(node.id);
    }
    this.resolveCanvasCollisions(this.selectedIds.size ? this.selectedIds : (this.inspectedId ? [this.inspectedId] : []));
  }

  hasDownstreamConsumer(nodeId) {
    for (const other of this.nodes.values()) {
      if (other.id !== nodeId && other.inputs && other.inputs.includes(nodeId)) {
        return true;
      }
    }
    return false;
  }

  resolveVirtualOverrides(node, axes, dims, sep, totalLogical) {
    if (!node.disabledCells || node.disabledCells.size === 0 || totalLogical <= 0) {
      return { validCount: 0, overrideIndices: [], hasPlainOverrides: false };
    }
    const rank = axes.length;
    const idxSet = new Set();
    let plainValid = 0;
    for (const entry of node.disabledCells) {
      const colonIdx = entry.indexOf(':');
      if (colonIdx > 0) {
        const prefix = entry.slice(0, colonIdx);
        if (/^\d+(,\d+){0,2}$/.test(prefix)) {
          const parts = prefix.split(',').map(Number);
          if (parts.length === rank) {
            const expectedText = entry.slice(colonIdx + 1);
            if (rank === 1) {
              const x = parts[0];
              if (x >= 0 && x < dims[0] && getAxisValue(axes[0], x) === expectedText) {
                idxSet.add(x);
              }
            } else if (rank === 2) {
              const [x, y] = parts;
              if (
                x >= 0 && x < dims[0] && y >= 0 && y < dims[1] &&
                `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}` === expectedText
              ) {
                idxSet.add(y * dims[0] + x);
              }
            } else if (rank === 3) {
              const [x, y, z] = parts;
              if (
                x >= 0 && x < dims[0] && y >= 0 && y < dims[1] && z >= 0 && z < dims[2] &&
                `${getAxisValue(axes[0], x)}${sep}${getAxisValue(axes[1], y)}${sep}${getAxisValue(axes[2], z)}` === expectedText
              ) {
                idxSet.add((z * dims[1] + y) * dims[0] + x);
              }
            }
            continue;
          }
        }
      }
      plainValid++;
    }
    const overrideIndices = Array.from(idxSet).sort((a, b) => a - b);
    return {
      validCount: Math.min(totalLogical, overrideIndices.length + plainValid),
      overrideIndices,
      hasPlainOverrides: plainValid > 0
    };
  }

  evaluateNode(node) {
    if (!node.mode) node.mode = 'tensor';
    if (node.defaultCellOn === undefined) node.defaultCellOn = true;
    node.virtualOverrideIndices = [];
    node.hasPlainVirtualOverrides = false;

    const isSuper = node.mode === 'superposition';
    const maxSlots = isSuper ? node.inputs.length : Math.min(3, node.inputs.length);
    const activeSlots = [];
    for (let s = 0; s < maxSlots; s++) {
      const inpId = node.inputs[s];
      if (inpId && this.nodes.has(inpId)) {
        activeSlots.push({ slot: s, node: this.nodes.get(inpId) });
      }
    }

    const sep = node.joinSep ?? '';

    if (activeSlots.length === 0) {
      node.computedRows = node.manualRows.map((r, idx) => ({
        text: r.text,
        on: Boolean(r.on),
        manual: true,
        coord: [idx],
        manualIndex: idx
      }));
      const activeOutputs = node.computedRows.filter(r => r.on).map(r => r.text);
      node.tensor = {
        rank: 0,
        superposition: isSuper,
        sourceAxes: [],
        sourceDims: [],
        dims: [node.computedRows.length],
        axes: [],
        cells: node.computedRows,
        virtual: false,
        truncated: false,
        totalLogical: node.computedRows.length,
        activeCount: activeOutputs.length
      };
      node.activeOutputs = activeOutputs;
      node.outputAxis = createEagerOutputAxis(activeOutputs);
      this.computeNodeBounds(node);
      return;
    }

    const sourceAxes = activeSlots.map(a => {
      const outAx = a.node.outputAxis || createEagerOutputAxis(a.node.activeOutputs || []);
      return {
        slot: a.slot,
        nodeId: a.node.id,
        name: a.node.name,
        length: outAx.length,
        values: outAx.values,
        get: outAx.get
      };
    });
    const sourceDims = sourceAxes.map(ax => ax.length);

    let rank;
    let axes;
    let dims;
    let totalLogical;

    if (isSuper) {
      // Superposition mode: direct sum (join 2 or more nodes sequentially into a 1D list WITHOUT Cartesian product)
      const cum = [0];
      for (let k = 0; k < sourceAxes.length; k++) {
        cum.push(cum[k] + sourceAxes[k].length);
      }
      totalLogical = cum[sourceAxes.length];
      const getSuperValue = (idx) => {
        if (idx < 0 || idx >= totalLogical) return '';
        let lo = 0;
        let hi = sourceAxes.length - 1;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) * 0.5);
          if (cum[mid] <= idx) lo = mid;
          else hi = mid - 1;
        }
        return getAxisValue(sourceAxes[lo], idx - cum[lo]);
      };

      let superValues;
      let superGetter;
      if (totalLogical <= EAGER_MATERIALIZE_LIMIT) {
        superValues = [];
        for (let k = 0; k < sourceAxes.length; k++) {
          const ax = sourceAxes[k];
          for (let j = 0; j < ax.length; j++) {
            superValues.push(getAxisValue(ax, j));
          }
        }
        superGetter = (i) => String(superValues[i] ?? '');
      } else {
        superValues = createVirtualValuesProxy(totalLogical, getSuperValue);
        superGetter = getSuperValue;
      }

      rank = 1;
      dims = [totalLogical];
      axes = [{
        slot: 0,
        nodeId: node.id,
        name: 'Superposition',
        length: totalLogical,
        values: superValues,
        get: superGetter
      }];
    } else {
      rank = sourceAxes.length;
      axes = sourceAxes;
      dims = sourceDims;
      totalLogical = dims.reduce((acc, d) => acc * d, 1);
    }

    const manualAppended = (node.manualRows || []).map((r, idx) => ({
      text: r.text,
      on: Boolean(r.on),
      manual: true,
      coord: null,
      manualIndex: idx
    }));

    // Virtual / procedural evaluation above EAGER_MATERIALIZE_LIMIT (unbounded — supports 16M, 1B+ rows & chained virtual axes!)
    if (totalLogical > EAGER_MATERIALIZE_LIMIT) {
      const { validCount, overrideIndices, hasPlainOverrides } = this.resolveVirtualOverrides(node, axes, dims, sep, totalLogical);
      node.virtualOverrideIndices = overrideIndices;
      node.hasPlainVirtualOverrides = hasPlainOverrides;

      const activeTensorCount = node.defaultCellOn !== false
        ? Math.max(0, totalLogical - validCount)
        : Math.min(totalLogical, validCount);
      const activeManualStrings = [];
      for (let m = 0; m < manualAppended.length; m++) {
        if (manualAppended[m].on) activeManualStrings.push(manualAppended[m].text);
      }
      const activeCount = activeTensorCount + activeManualStrings.length;

      node.computedRows = [];
      node.tensor = {
        rank,
        superposition: isSuper,
        sourceAxes,
        sourceDims,
        dims,
        axes,
        cells: [],
        virtual: true,
        truncated: false,
        totalLogical,
        activeCount
      };

      // Build unbounded O(1) / O(log K) procedural downstream axis — ZERO MAX_DOWNSTREAM_AXIS_ITEMS cap!
      const defOn = node.defaultCellOn !== false;
      const getVirtualActiveAt = (i) => {
        if (i < 0 || i >= activeCount) return '';
        if (i >= activeTensorCount) {
          return String(activeManualStrings[i - activeTensorCount] ?? '');
        }
        if (!defOn) {
          const linearIdx = overrideIndices[i];
          return linearIdx !== undefined ? getNodeTensorTextByLinearIndex(node, linearIdx) : '';
        }
        if (overrideIndices.length === 0) {
          return getNodeTensorTextByLinearIndex(node, i);
        }
        let lo = 0;
        let hi = overrideIndices.length;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) * 0.5);
          if (overrideIndices[mid] - mid <= i) lo = mid + 1;
          else hi = mid;
        }
        return getNodeTensorTextByLinearIndex(node, i + lo);
      };

      const virtualValuesProxy = createVirtualValuesProxy(activeCount, getVirtualActiveAt);
      node.activeOutputs = virtualValuesProxy;
      node.outputAxis = {
        length: activeCount,
        values: virtualValuesProxy,
        get: getVirtualActiveAt
      };

      this.computeNodeBounds(node);
      return;
    }

    const cells = [];
    if (rank === 1) {
      const ax0 = axes[0];
      for (let x = 0; x < ax0.length; x++) {
        const text = getAxisValue(ax0, x);
        const key = `${x}:${text}`;
        cells.push({ text, on: isNodeCellOn(node, key, text), manual: false, coord: [x], key });
      }
    } else if (rank === 2) {
      const ax0 = axes[0];
      const ax1 = axes[1];
      for (let y = 0; y < ax1.length; y++) {
        const s1 = getAxisValue(ax1, y);
        for (let x = 0; x < ax0.length; x++) {
          const text = `${getAxisValue(ax0, x)}${sep}${s1}`;
          const key = `${x},${y}:${text}`;
          cells.push({ text, on: isNodeCellOn(node, key, text), manual: false, coord: [x, y], key });
        }
      }
    } else if (rank === 3) {
      const ax0 = axes[0];
      const ax1 = axes[1];
      const ax2 = axes[2];
      for (let z = 0; z < ax2.length; z++) {
        const s2 = getAxisValue(ax2, z);
        for (let y = 0; y < ax1.length; y++) {
          const s1 = getAxisValue(ax1, y);
          for (let x = 0; x < ax0.length; x++) {
            const text = `${getAxisValue(ax0, x)}${sep}${s1}${sep}${s2}`;
            const key = `${x},${y},${z}:${text}`;
            cells.push({ text, on: isNodeCellOn(node, key, text), manual: false, coord: [x, y, z], key });
          }
        }
      }
    }

    node.computedRows = [...cells, ...manualAppended];
    const activeOutputs = node.computedRows.filter(r => r.on).map(r => r.text);
    node.tensor = {
      rank,
      superposition: isSuper,
      sourceAxes,
      sourceDims,
      dims,
      axes,
      cells,
      virtual: false,
      truncated: false,
      totalLogical,
      activeCount: activeOutputs.length
    };
    node.activeOutputs = activeOutputs;
    node.outputAxis = createEagerOutputAxis(activeOutputs);
    this.computeNodeBounds(node);
  }

  computeNodeBounds(node) {
    const rank = node.tensor?.rank || 0;
    if (rank >= 2) {
      const nb = Math.max(1, node.tensor?.dims?.[1] || 1);
      node.pageB = ((node.pageB || 0) % nb + nb) % nb;
    }
    if (rank === 3) {
      const nc = Math.max(1, node.tensor?.dims?.[2] || 1);
      node.pageC = ((node.pageC || 0) % nc + nc) % nc;
    }

    const min15CharW = measureMonoWidth('0'.repeat(MIN_NODE_CHARS));
    const rowH = 20;

    // Plain View mode: (1..3)×1 horizontal grid for 2D nodes, (1..3)×(1..3) grid for 3D nodes (min=1, max=3)
    if (rank >= 2 && node.plainView) {
      const grid = getNodePlainViewGrid(node);
      let maxLineW = min15CharW;
      let maxVisRows = 1;
      let anyOverflow = false;
      for (const tile of grid.tiles) {
        if (tile.displayedLines.length > maxVisRows) maxVisRows = tile.displayedLines.length;
        if (tile.activeCount > MAX_NODE_PAGE_ROWS) anyOverflow = true;
        for (const line of tile.displayedLines) {
          const w = measureMonoWidth(line);
          if (w > maxLineW) maxLineW = w;
        }
      }
      const padX = 8;
      const padY = 5;
      const tileW = Math.min(720, Math.ceil(maxLineW + padX * 2));
      const tileH = padY * 2 + maxVisRows * rowH + (anyOverflow ? 14 : 0);
      node.plainCols = grid.cols;
      node.plainRows = grid.rows;
      node.plainTileW = tileW;
      node.plainTileH = tileH;
      node.w = tileW * grid.cols;
      node.h = tileH * grid.rows;
      return;
    }

    node.plainCols = 0;
    node.plainRows = 0;
    node.plainTileW = 0;
    node.plainTileH = 0;

    // For paged 2D & 3D nodes, use the maximum displayed width & row count across ALL pages
    // so node size stays 100% consistent when switching pages!
    if (rank === 2 || rank === 3) {
      const [nx = 0, nyRaw = 0, nzRaw = 1] = node.tensor?.dims || [];
      const nb = Math.max(1, nyRaw);
      const nc = rank === 3 ? Math.max(1, nzRaw) : 1;
      const manualActive = (node.manualRows || []).filter(r => r.on).map(r => r.text);

      let maxLineW = min15CharW;
      let maxVisRows = 1;
      let anyOverflow = false;

      // Fast O(nx + ny + nz) axis-max bound computation for huge tensors (e.g. 4096 × 4096 = 16.7M cells)
      if (nb * nc > 256 || (node.tensor?.totalLogical || 0) > 16384) {
        const curPreview = getNodeDisplayedEntries(node);
        for (const line of curPreview.displayedLines) {
          const w = measureMonoWidth(line);
          if (w > maxLineW) maxLineW = w;
        }
        maxVisRows = Math.max(1, curPreview.displayedLines.length);
        if (curPreview.activeCount > MAX_NODE_PAGE_ROWS) anyOverflow = true;

        if (node.defaultCellOn !== false && nx > 0 && nyRaw > 0 && (rank === 2 || nzRaw > 0)) {
          const axes = node.tensor.axes || [];
          const sep = node.joinSep ?? '';
          const v0 = axes[0]?.values || [];
          const v1 = axes[1]?.values || [];
          const v2 = rank === 3 ? (axes[2]?.values || []) : null;

          let widest0 = '', maxW0 = -1;
          const scan0 = Math.min(v0.length, Math.max(MAX_NODE_PAGE_ROWS, 64));
          for (let i = 0; i < scan0; i++) {
            const s0 = getAxisValue(axes[0], i);
            const w = measureMonoWidth(s0);
            if (w > maxW0) { maxW0 = w; widest0 = s0; }
          }
          let widest1 = '', maxW1 = -1;
          const scan1 = Math.min(v1.length, 64);
          for (let i = 0; i < scan1; i++) {
            const s1 = getAxisValue(axes[1], i);
            const w = measureMonoWidth(s1);
            if (w > maxW1) { maxW1 = w; widest1 = s1; }
          }
          if (node.pageB >= scan1 && node.pageB < v1.length) {
            const curB = getAxisValue(axes[1], node.pageB);
            const w = measureMonoWidth(curB);
            if (w > maxW1) { maxW1 = w; widest1 = curB; }
          }
          let sampleMax = `${widest0}${sep}${widest1}`;
          if (rank === 3 && v2) {
            let widest2 = '', maxW2 = -1;
            const scan2 = Math.min(v2.length, 64);
            for (let i = 0; i < scan2; i++) {
              const s2 = getAxisValue(axes[2], i);
              const w = measureMonoWidth(s2);
              if (w > maxW2) { maxW2 = w; widest2 = s2; }
            }
            if (node.pageC >= scan2 && node.pageC < v2.length) {
              const curC = getAxisValue(axes[2], node.pageC);
              const w = measureMonoWidth(curC);
              if (w > maxW2) { maxW2 = w; widest2 = curC; }
            }
            sampleMax = `${sampleMax}${sep}${widest2}`;
          }
          const combinedW = measureMonoWidth(sampleMax);
          if (combinedW > maxLineW) maxLineW = combinedW;
          const estPageCount = nx + manualActive.length;
          const vis = Math.min(MAX_NODE_PAGE_ROWS, estPageCount);
          if (vis > maxVisRows) maxVisRows = vis;
          if (estPageCount > MAX_NODE_PAGE_ROWS) anyOverflow = true;
        }
        for (const mLine of manualActive.slice(0, MAX_NODE_PAGE_ROWS)) {
          const w = measureMonoWidth(mLine);
          if (w > maxLineW) maxLineW = w;
        }
      } else {
        for (let cIdx = 0; cIdx < nc; cIdx++) {
          for (let bIdx = 0; bIdx < nb; bIdx++) {
            let pageCount = 0;
            if (nx > 0 && nyRaw > 0 && (rank === 2 || nzRaw > 0)) {
              for (let x = 0; x < nx; x++) {
                const cell = rank === 3
                  ? getNodeTensorCell(node, x, bIdx, cIdx)
                  : getNodeTensorCell(node, x, bIdx);
                if (cell?.on) {
                  if (pageCount < MAX_NODE_PAGE_ROWS) {
                    const w = measureMonoWidth(cell.text);
                    if (w > maxLineW) maxLineW = w;
                  }
                  pageCount++;
                  if (pageCount > MAX_NODE_PAGE_ROWS) break;
                }
              }
            }
            for (let m = 0; m < manualActive.length; m++) {
              if (pageCount < MAX_NODE_PAGE_ROWS) {
                const w = measureMonoWidth(manualActive[m]);
                if (w > maxLineW) maxLineW = w;
              }
              pageCount++;
              if (pageCount > MAX_NODE_PAGE_ROWS) break;
            }
            const vis = Math.min(MAX_NODE_PAGE_ROWS, pageCount);
            if (vis > maxVisRows) maxVisRows = vis;
            if (pageCount > MAX_NODE_PAGE_ROWS) anyOverflow = true;
          }
        }
      }

      const padX = 12;
      const padY = rank === 3 ? 10 : 5;
      const extraFooter = anyOverflow ? 14 : 0;
      node.w = Math.min(760, Math.ceil(maxLineW + padX * 2));
      node.h = Math.max(32, padY * 2 + maxVisRows * rowH + extraFooter);
      return;
    }

    // 1D Node (rank 0 or 1)
    const { activeCount, displayedLines } = getNodeDisplayedEntries(node);
    let maxLineW = min15CharW;
    for (const line of displayedLines) {
      const w = measureMonoWidth(line);
      if (w > maxLineW) maxLineW = w;
    }

    const padX = 8;
    const padY = 5;
    const visRows = Math.max(1, displayedLines.length);
    const extraFooter = activeCount > MAX_NODE_PAGE_ROWS ? 14 : 0;

    node.w = Math.min(760, Math.ceil(maxLineW + padX * 2));
    node.h = Math.max(30, padY * 2 + visRows * rowH + extraFooter);
  }

  togglePlainView(nodeIds) {
    const targets = Array.from(nodeIds || []).map(id => this.nodes.get(id)).filter(Boolean);
    if (!targets.length) return false;
    this.pushUndo();
    const nextPlain = !targets.every(n => Boolean(n.plainView));
    for (const n of targets) {
      n.plainView = nextPlain;
    }
    this.bringToFront(targets.map(n => n.id));
    this.evaluateAll();
    return nextPlain;
  }

  applyCellStateOverride(node, row, nextOn) {
    const defOn = node.defaultCellOn !== false;
    const shouldHaveOverride = defOn ? !nextOn : nextOn;
    const storeKey = node.tensor?.virtual ? (row.key || row.text) : row.text;
    if (shouldHaveOverride) {
      node.disabledCells.add(storeKey);
    } else {
      node.disabledCells.delete(row.text);
      if (row.key) node.disabledCells.delete(row.key);
    }
  }

  toggleRowState(nodeId, rowIndex) {
    const node = this.nodes.get(nodeId);
    if (!node) return;
    const row = getNodeRowAt(node, rowIndex);
    if (!row) return;
    this.pushUndo();
    if (row.manual) {
      const target = node.manualRows[row.manualIndex];
      if (target) target.on = !target.on;
    } else {
      this.applyCellStateOverride(node, row, !row.on);
    }
    this.evaluateAll();
  }

  setRowsState(nodeId, rowIndices, mode) {
    const node = this.nodes.get(nodeId);
    if (!node || !rowIndices) return;
    const idxList = Array.from(rowIndices);
    if (!idxList.length) return;
    this.pushUndo();
    for (const idx of idxList) {
      const row = getNodeRowAt(node, idx);
      if (!row) continue;
      const nextOn = mode === 'invert' ? !row.on : Boolean(mode);
      if (row.manual) {
        const target = node.manualRows[row.manualIndex];
        if (target) target.on = nextOn;
      } else {
        this.applyCellStateOverride(node, row, nextOn);
      }
    }
    this.evaluateAll();
  }

  toggleCellCoord(nodeId, x, y, z = null) {
    const node = this.nodes.get(nodeId);
    if (!node || !node.tensor) return false;
    const rank = node.tensor.rank;
    let idx = -1;
    if (rank === 2) {
      const [nx, ny] = node.tensor.dims;
      if (x >= 0 && x < nx && y >= 0 && y < ny) idx = y * nx + x;
    } else if (rank === 3) {
      const [nx, ny, nz] = node.tensor.dims;
      if (x >= 0 && x < nx && y >= 0 && y < ny && z >= 0 && z < nz) {
        idx = z * (nx * ny) + y * nx + x;
      }
    }
    if (idx >= 0 && idx < (node.tensor.totalLogical || 0)) {
      this.toggleRowState(nodeId, idx);
      return true;
    }
    return false;
  }

  setAllRowsState(nodeId, mode) {
    const node = this.nodes.get(nodeId);
    if (!node) return;
    this.pushUndo();
    const hasConnected = node.inputs.some(Boolean);
    if (!hasConnected) {
      for (const r of node.manualRows) {
        r.on = mode === 'invert' ? !r.on : Boolean(mode);
      }
    } else if (node.tensor?.virtual) {
      // O(1) instant All ON / All OFF / Invert for multi-million-row virtual tensors!
      if (mode === 'invert') {
        node.defaultCellOn = !(node.defaultCellOn !== false);
      } else {
        node.defaultCellOn = Boolean(mode);
        node.disabledCells.clear();
      }
      for (const r of node.manualRows) {
        r.on = mode === 'invert' ? !r.on : Boolean(mode);
      }
    } else {
      node.defaultCellOn = true;
      for (const c of (node.tensor?.cells || [])) {
        const nextOn = mode === 'invert' ? !c.on : Boolean(mode);
        if (!nextOn) node.disabledCells.add(c.text);
        else {
          node.disabledCells.delete(c.text);
          if (c.key) node.disabledCells.delete(c.key);
        }
      }
      for (const r of node.manualRows) {
        r.on = mode === 'invert' ? !r.on : Boolean(mode);
      }
    }
    this.evaluateAll();
  }

  addTextRow(nodeId, textStr) {
    const node = this.nodes.get(nodeId);
    if (!node) return 0;
    const items = String(textStr).split(/\t|\r?\n/).filter(s => s.length > 0);
    if (!items.length) return 0;
    this.pushUndo();
    for (const item of items) {
      node.manualRows.push({ text: item, on: true, manual: true });
    }
    this.evaluateAll();
    return items.length;
  }

  updateManualRowText(nodeId, manualIndex, newText) {
    const node = this.nodes.get(nodeId);
    if (!node || !node.manualRows[manualIndex]) return;
    if (node.manualRows[manualIndex].text === newText) return;
    this.pushUndo();
    node.manualRows[manualIndex].text = newText;
    this.evaluateAll();
  }

  deleteManualRow(nodeId, manualIndex) {
    const node = this.nodes.get(nodeId);
    if (!node || !node.manualRows[manualIndex]) return;
    this.pushUndo();
    node.manualRows.splice(manualIndex, 1);
    this.evaluateAll();
  }

  deleteManualRows(nodeId, manualIndices) {
    const node = this.nodes.get(nodeId);
    if (!node || !manualIndices) return 0;
    const sorted = Array.from(new Set(manualIndices))
      .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < node.manualRows.length)
      .sort((a, b) => b - a);
    if (!sorted.length) return 0;
    this.pushUndo();
    for (const idx of sorted) {
      node.manualRows.splice(idx, 1);
    }
    this.evaluateAll();
    return sorted.length;
  }

  createNode({ name = 'node', folder = '', x = 160, y = 160, onCanvas = true, items = [], mode = 'tensor' } = {}) {
    this.pushUndo();
    const id = this.mintNodeId();
    const cleanName = clampFsName(name, 'node');
    const cleanFolder = clampFolderPath(folder);
    if (cleanFolder) this.addFolderHierarchy(cleanFolder);
    const node = {
      id,
      name: cleanName,
      folder: cleanFolder,
      mode: mode === 'superposition' ? 'superposition' : 'tensor',
      onCanvas,
      x: Math.round(x),
      y: Math.round(y),
      w: 152,
      h: 132,
      inputs: [null, null, null],
      joinSep: '',
      rot: [-0.62, 0.38, 0],
      pageB: 0,
      pageC: 0,
      plainView: false,
      defaultCellOn: true,
      manualRows: items.map(t => (typeof t === 'string' ? { text: t, on: true, manual: true } : { ...t, manual: true })),
      disabledCells: new Set(),
      computedRows: [],
      tensor: null
    };
    this.nodes.set(id, node);
    this.evaluateAll();
    if (node.onCanvas) {
      this.placeWithoutCollision(node, node.x, node.y);
    }
    return node;
  }

  /**
   * Duplicates any list of node IDs, assigning guaranteed brand-new unique IDs while preserving display names!
   * Internal wires among the duplicated group map to the new IDs; external upstream inputs are preserved.
   */
  duplicateNodesByIds(ids, offsetX = 36, offsetY = 36, targetPos = null, avoidCollision = true) {
    const srcNodes = Array.from(ids).map(id => this.nodes.get(id)).filter(Boolean);
    if (!srcNodes.length) return [];
    this.pushUndo();

    const reserved = new Set(this.nodes.keys());
    const idMap = new Map();
    const cloned = srcNodes.map(n => {
      const newId = this.mintNodeId(reserved);
      idMap.set(n.id, newId);
      return {
        origId: n.id,
        origInputs: [...n.inputs],
        node: this.cloneNodeRecord(n, newId)
      };
    });

    const minX = Math.min(...cloned.map(p => p.node.x));
    const maxX = Math.max(...cloned.map(p => p.node.x + (p.node.w || 152)));
    const minY = Math.min(...cloned.map(p => p.node.y));
    const autoShiftX = offsetX > 0 ? Math.max(offsetX, (maxX - minX) + 34) : 0;
    const autoShiftY = offsetY > 0 ? 18 : 0;

    for (const p of cloned) {
      p.node.onCanvas = true;
      if (targetPos) {
        p.node.x = Math.round(targetPos.x + (p.node.x - minX));
        p.node.y = Math.round(targetPos.y + (p.node.y - minY));
      } else {
        p.node.x = Math.round(p.node.x + autoShiftX);
        p.node.y = Math.round(p.node.y + autoShiftY);
      }
    }

    this.selectedIds.clear();
    const created = [];
    for (const p of cloned) {
      p.node.inputs = p.origInputs.map(inp => {
        if (!inp) return null;
        if (idMap.has(inp)) return idMap.get(inp);
        return this.nodes.has(inp) ? inp : null;
      });
      this.nodes.set(p.node.id, p.node);
      this.selectedIds.add(p.node.id);
      created.push(p.node);
    }
    if (this.inspectedId && created.length) {
      this.inspectedId = created[0].id;
    }
    this.evaluateAll();
    if (avoidCollision) {
      this.placeGroupWithoutCollision(created);
    }
    return created;
  }

  duplicateSelected(offsetX = 36, offsetY = 36) {
    return this.duplicateNodesByIds(this.selectedIds, offsetX, offsetY);
  }

  copySelected() {
    const list = [];
    for (const id of this.selectedIds) {
      const n = this.nodes.get(id);
      if (n) {
        list.push({
          origId: n.id,
          origInputs: [...n.inputs],
          snapshot: this.cloneNodeRecord(n, n.id)
        });
      }
    }
    if (list.length) this.clipboard = list;
    return list.length;
  }

  cutSelected() {
    const count = this.copySelected();
    if (count) this.deleteSelected();
    return count;
  }

  pasteAt(worldX, worldY) {
    if (!this.clipboard.length) return [];
    this.pushUndo();
    const reserved = new Set(this.nodes.keys());
    const idMap = new Map();
    const cloned = this.clipboard.map(item => {
      const newId = this.mintNodeId(reserved);
      idMap.set(item.origId, newId);
      const srcRecord = item.snapshot || parseNodeTxt(item.txt);
      return {
        origId: item.origId,
        origInputs: item.origInputs || [null, null, null],
        node: this.cloneNodeRecord(srcRecord, newId)
      };
    });

    const minX = Math.min(...cloned.map(p => p.node.x));
    const minY = Math.min(...cloned.map(p => p.node.y));

    for (const p of cloned) {
      p.node.onCanvas = true;
      p.node.x = Math.round(worldX + (p.node.x - minX));
      p.node.y = Math.round(worldY + (p.node.y - minY));
    }

    this.selectedIds.clear();
    const created = [];
    for (const p of cloned) {
      p.node.inputs = p.origInputs.map(inp => {
        if (!inp) return null;
        if (idMap.has(inp)) return idMap.get(inp);
        return null;
      });
      this.nodes.set(p.node.id, p.node);
      this.selectedIds.add(p.node.id);
      created.push(p.node);
    }
    if (this.inspectedId && created.length) {
      this.inspectedId = created[0].id;
    }
    this.evaluateAll();
    this.placeGroupWithoutCollision(created);
    return created;
  }

  deleteSelected() {
    if (!this.selectedIds.size) return false;
    this.pushUndo();
    for (const id of this.selectedIds) {
      this.nodes.delete(id);
      if (this.inspectedId === id) this.inspectedId = null;
    }
    this.selectedIds.clear();
    this.evaluateAll();
    return true;
  }

  deleteNodeById(id) {
    if (!this.nodes.has(id)) return false;
    this.pushUndo();
    this.nodes.delete(id);
    this.selectedIds.delete(id);
    if (this.inspectedId === id) this.inspectedId = null;
    this.evaluateAll();
    return true;
  }
}

const STREAM_UTF8_ENC = new TextEncoder();

/**
 * Unbounded streaming UTF-8 generator for exporting active (ON / 1) plain-text strings
 * across arbitrarily large tensors (16M, 1B+ rows, multi-GB) with O(1) memory and zero upper bound.
 */
export function* streamActiveNodeUtf8Chunks(nodes, targetChunkChars = 2 * 1024 * 1024) {
  let buf = [];
  let bufferedChars = 0;
  let emittedAny = false;
  let totalExported = 0;

  const flushBuf = () => {
    const prefix = emittedAny ? '\n' : '';
    emittedAny = true;
    const str = prefix + buf.join('\n');
    buf = [];
    bufferedChars = 0;
    return STREAM_UTF8_ENC.encode(str);
  };

  for (const n of nodes) {
    if (!n) continue;
    const rank = n.tensor?.rank || 0;

    if (rank === 0) {
      const manual = n.manualRows || [];
      for (let i = 0; i < manual.length; i++) {
        const r = manual[i];
        if (!r?.on) continue;
        const s = String(r.text ?? '');
        buf.push(s);
        bufferedChars += s.length + 1;
        totalExported++;
        if (bufferedChars >= targetChunkChars) {
          yield { bytes: flushBuf(), totalExported };
        }
      }
      continue;
    }

    if (!n.tensor.virtual && n.tensor.cells && n.tensor.cells.length > 0) {
      const cells = n.tensor.cells;
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        if (!c?.on) continue;
        const s = String(c.text ?? '');
        buf.push(s);
        bufferedChars += s.length + 1;
        totalExported++;
        if (bufferedChars >= targetChunkChars) {
          yield { bytes: flushBuf(), totalExported };
        }
      }
    } else {
      const axes = n.tensor.axes || [];
      const [nx = 0, ny = 1, nz = 1] = n.tensor.dims || [];
      const sep = n.joinSep ?? '';
      const noOverrides = !n.disabledCells || n.disabledCells.size === 0;
      const defOn = n.defaultCellOn !== false;
      const ax0 = axes[0];
      const ax1 = axes[1];
      const ax2 = axes[2];

      if (noOverrides) {
        if (defOn && nx > 0) {
          if (rank === 1) {
            for (let x = 0; x < nx; x++) {
              const s = getAxisValue(ax0, x);
              buf.push(s);
              bufferedChars += s.length + 1;
              totalExported++;
              if (bufferedChars >= targetChunkChars) {
                yield { bytes: flushBuf(), totalExported };
              }
            }
          } else if (rank === 2) {
            for (let y = 0; y < ny; y++) {
              const suffixY = sep + getAxisValue(ax1, y);
              for (let x = 0; x < nx; x++) {
                const s = getAxisValue(ax0, x) + suffixY;
                buf.push(s);
                bufferedChars += s.length + 1;
                totalExported++;
                if (bufferedChars >= targetChunkChars) {
                  yield { bytes: flushBuf(), totalExported };
                }
              }
            }
          } else if (rank === 3) {
            for (let z = 0; z < nz; z++) {
              const sZ = sep + getAxisValue(ax2, z);
              for (let y = 0; y < ny; y++) {
                const suffixYZ = sep + getAxisValue(ax1, y) + sZ;
                for (let x = 0; x < nx; x++) {
                  const s = getAxisValue(ax0, x) + suffixYZ;
                  buf.push(s);
                  bufferedChars += s.length + 1;
                  totalExported++;
                  if (bufferedChars >= targetChunkChars) {
                    yield { bytes: flushBuf(), totalExported };
                  }
                }
              }
            }
          }
        }
      } else if (!defOn && Array.isArray(n.virtualOverrideIndices) && !n.hasPlainVirtualOverrides) {
        // Fast O(K) direct emission when defaultCellOn is false and only K coordinate overrides are ON
        for (const linearIdx of n.virtualOverrideIndices) {
          const s = getNodeTensorTextByLinearIndex(n, linearIdx);
          buf.push(s);
          bufferedChars += s.length + 1;
          totalExported++;
          if (bufferedChars >= targetChunkChars) {
            yield { bytes: flushBuf(), totalExported };
          }
        }
      } else if (nx > 0) {
        if (rank === 1) {
          for (let x = 0; x < nx; x++) {
            const s = getAxisValue(ax0, x);
            if (!isNodeCellOn(n, `${x}:${s}`, s)) continue;
            buf.push(s);
            bufferedChars += s.length + 1;
            totalExported++;
            if (bufferedChars >= targetChunkChars) {
              yield { bytes: flushBuf(), totalExported };
            }
          }
        } else if (rank === 2) {
          for (let y = 0; y < ny; y++) {
            const suffixY = sep + getAxisValue(ax1, y);
            for (let x = 0; x < nx; x++) {
              const s = getAxisValue(ax0, x) + suffixY;
              if (!isNodeCellOn(n, `${x},${y}:${s}`, s)) continue;
              buf.push(s);
              bufferedChars += s.length + 1;
              totalExported++;
              if (bufferedChars >= targetChunkChars) {
                yield { bytes: flushBuf(), totalExported };
              }
            }
          }
        } else if (rank === 3) {
          for (let z = 0; z < nz; z++) {
            const sZ = sep + getAxisValue(ax2, z);
            for (let y = 0; y < ny; y++) {
              const suffixYZ = sep + getAxisValue(ax1, y) + sZ;
              for (let x = 0; x < nx; x++) {
                const s = getAxisValue(ax0, x) + suffixYZ;
                if (!isNodeCellOn(n, `${x},${y},${z}:${s}`, s)) continue;
                buf.push(s);
                bufferedChars += s.length + 1;
                totalExported++;
                if (bufferedChars >= targetChunkChars) {
                  yield { bytes: flushBuf(), totalExported };
                }
              }
            }
          }
        }
      }
    }

    const manual = n.manualRows || [];
    for (let m = 0; m < manual.length; m++) {
      const r = manual[m];
      if (!r?.on) continue;
      const s = String(r.text ?? '');
      buf.push(s);
      bufferedChars += s.length + 1;
      totalExported++;
      if (bufferedChars >= targetChunkChars) {
        yield { bytes: flushBuf(), totalExported };
      }
    }
  }

  if (buf.length > 0) {
    yield { bytes: flushBuf(), totalExported };
  }
}

export function collectActiveNodeTextChunks(nodes) {
  const chunks = [];
  let count = 0;
  for (const { bytes, totalExported } of streamActiveNodeUtf8Chunks(nodes)) {
    chunks.push(bytes);
    count = totalExported;
  }
  return { chunks, count };
}

export function seedMockupWorkspace(graph) {
  graph.nodes.clear();
  graph.folders = new Set(['2d_matrix', '3d_cube', 'library']);

  const mk = (obj) => {
    const n = {
      w: 152, h: 132,
      inputs: [null, null, null],
      joinSep: '',
      rot: [-0.60, 0.36, 0],
      pageB: 0,
      pageC: 0,
      plainView: false,
      defaultCellOn: true,
      manualRows: [],
      disabledCells: new Set(),
      computedRows: [],
      tensor: null,
      onCanvas: true,
      ...obj
    };
    graph.nodes.set(n.id, n);
    return n;
  };

  // --- 2D Matrix Demo (node L, node R -> node LR) ---
  mk({
    id: 'nd_a101', name: 'node L', folder: '2d_matrix', x: 70, y: 60,
    manualRows: [
      { text: 'L1', on: true, manual: true },
      { text: 'L2', on: true, manual: true },
      { text: 'L3', on: true, manual: true }
    ]
  });
  mk({
    id: 'nd_a102', name: 'node R', folder: '2d_matrix', x: 520, y: 60,
    manualRows: [
      { text: 'R1', on: true, manual: true },
      { text: 'R2', on: true, manual: true },
      { text: 'R3', on: true, manual: true }
    ]
  });
  mk({
    id: 'nd_a103', name: 'node LR', folder: '2d_matrix', x: 255, y: 175,
    inputs: ['nd_a101', 'nd_a102', null],
    joinSep: '',
    disabledCells: new Set(['L3R1', 'L1R2', 'L3R2', 'L1R3', 'L2R3'])
  });

  // --- 3D Tensor Cube Demo (node A, node B, node C -> node ABC) ---
  mk({
    id: 'nd_b201', name: 'node A', folder: '3d_cube', x: 65, y: 470,
    manualRows: [
      { text: 'A1', on: true, manual: true },
      { text: 'A2', on: true, manual: true },
      { text: 'A3', on: true, manual: true }
    ]
  });
  mk({
    id: 'nd_b202', name: 'node B', folder: '3d_cube', x: 365, y: 395,
    manualRows: [
      { text: 'B1', on: true, manual: true },
      { text: 'B2', on: true, manual: true },
      { text: 'B3', on: true, manual: true }
    ]
  });
  mk({
    id: 'nd_b203', name: 'node C', folder: '3d_cube', x: 675, y: 410,
    manualRows: [
      { text: 'C1', on: true, manual: true },
      { text: 'C2', on: true, manual: true },
      { text: 'C3', on: true, manual: true }
    ]
  });
  mk({
    id: 'nd_b204', name: 'node ABC', folder: '3d_cube', x: 225, y: 605,
    inputs: ['nd_b201', 'nd_b202', 'nd_b203'],
    joinSep: '',
    rot: [-0.62, 0.36, 0],
    disabledCells: new Set([
      'A2B2C1', 'A2B3C1', 'A3B3C1',
      'A1B1C2', 'A2B2C2', 'A3B3C2',
      'A1B2C3', 'A3B1C3'
    ])
  });

  // --- Library nodes (off-canvas in tree, ready to drag & drop onto canvas!) ---
  mk({
    id: 'nd_c301', name: 'Modifiers', folder: 'library', x: 860, y: 120, onCanvas: false,
    manualRows: [
      { text: ' Raw', on: true, manual: true },
      { text: ' Prime', on: true, manual: true },
      { text: ' Legacy', on: false, manual: true }
    ]
  });
  mk({
    id: 'nd_c302', name: 'DTypes', folder: 'library', x: 860, y: 280, onCanvas: false,
    manualRows: [
      { text: 'fp16', on: true, manual: true },
      { text: 'bf16', on: true, manual: true },
      { text: 'int8', on: true, manual: true },
      { text: 'fp32', on: false, manual: true }
    ]
  });

  graph.evaluateAll();
  graph.undoStack.length = 0;
  graph.redoStack.length = 0;
}
