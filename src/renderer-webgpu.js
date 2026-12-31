// WebGPU Node-Based Tensor Canvas Renderer (4x MSAA, 1D Vector, 2D Matrix & 3D Paged Matrix Cards, High-DPI 1080p/1440p/2160p, Zero Animation)
// Includes seamless Canvas2D fallback when WebGPU adapter is unavailable.
import {
  NODE_FONT_MONO, NODE_TITLE_FONT, MAX_NODE_PAGE_ROWS, NAME_BANNER_H,
  ARROW_GAP_DP, ARROW_DEPTH_DP,
  getNodeDisplayedEntries, getNodePlainViewGrid
} from './tensor-engine.js';

/**
 * Computes local-space 4dp arrow triangles and hitboxes for paged 2D & 3D nodes:
 * - 4dp gap from the node's border edge (`ARROW_GAP_DP = 4`)
 * - 4dp arrow depth (`ARROW_DEPTH_DP = 4`, 8dp base span), zero text
 * - 2D nodes: Left & Right arrows (horizontal B switch)
 * - 3D nodes: Left, Right (horizontal B switch) + Up, Down (vertical C switch)
 * - Returns null in Plain View mode or on 1D nodes.
 */
export function getPageSwitcherLayout(node) {
  const rank = node?.tensor?.rank || 0;
  if (rank < 2 || node?.plainView) return null;

  const gap = ARROW_GAP_DP;     // 4dp gap from node border edge
  const d = ARROW_DEPTH_DP;     // 4dp arrow depth, 8dp base span (2 * d)
  const hitDepth = 11;          // [4 .. 15] inward from border — strictly >= 4dp away from edge!
  const hitHalfSpan = 10;       // 20dp span along the edge midpoint

  const nb = node.tensor.dims?.[1] || 0;
  const cx = node.w * 0.5;
  const cy = node.h * 0.5;

  const arrows = [
    {
      dir: 'left',
      axis: 'B',
      action: 'prev',
      count: nb,
      pts: [[gap, cy], [gap + d, cy - d], [gap + d, cy + d]],
      hit: { x: gap, y: cy - hitHalfSpan, w: hitDepth, h: hitHalfSpan * 2 }
    },
    {
      dir: 'right',
      axis: 'B',
      action: 'next',
      count: nb,
      pts: [[node.w - gap, cy], [node.w - gap - d, cy - d], [node.w - gap - d, cy + d]],
      hit: { x: node.w - gap - hitDepth, y: cy - hitHalfSpan, w: hitDepth, h: hitHalfSpan * 2 }
    }
  ];

  if (rank === 3) {
    const nc = node.tensor.dims?.[2] || 0;
    arrows.push(
      {
        dir: 'up',
        axis: 'C',
        action: 'prev',
        count: nc,
        pts: [[cx, gap], [cx - d, gap + d], [cx + d, gap + d]],
        hit: { x: cx - hitHalfSpan, y: gap, w: hitHalfSpan * 2, h: hitDepth }
      },
      {
        dir: 'down',
        axis: 'C',
        action: 'next',
        count: nc,
        pts: [[cx, node.h - gap], [cx - d, node.h - gap - d], [cx + d, node.h - gap - d]],
        hit: { x: cx - hitHalfSpan, y: node.h - gap - hitDepth, w: hitHalfSpan * 2, h: hitDepth }
      }
    );
  }

  return { arrows };
}

/**
 * Hit-tests the 4dp Left / Right / Up / Down page switch arrows inside 2D & 3D paged cards.
 */
export function hitTestNodePageSwitcher(node, wx, wy) {
  const layout = getPageSwitcherLayout(node);
  if (!layout) return null;
  const lx = wx - node.x;
  const ly = wy - node.y;
  if (lx < 0 || lx > node.w || ly < 0 || ly > node.h) return null;

  for (const a of layout.arrows) {
    if (a.count <= 0) continue;
    const r = a.hit;
    if (lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h) {
      return { dir: a.dir, axis: a.axis, action: a.action, count: a.count };
    }
  }
  return null;
}

const SQUARE_2D_PATH_D = 'M4 4h16v16H4V4zm2 2v5h5V6H6zm7 0v5h5V6h-5zm-7 7v5h5v-5H6zm7 0v5h5v-5h-5z';
const CUBE_3D_PATH_D = 'M21 16.5c0 .38-.21.71-.53.88l-7.9 4.44c-.32.24-.82.24-1.14 0l-7.9-4.44A1 1 0 0 1 3 16.5v-9c0-.38.21-.71.53-.88l7.9-4.44c.32-.24.82-.24 1.14 0l7.9 4.44c.32.17.53.5.53.88v9zM12 4.15 6.04 7.5 12 10.85l5.96-3.35L12 4.15zM5 15.91l6 3.38v-6.71L5 9.21v6.7zm14 0v-6.7l-6 3.37v6.71l6-3.38z';
const SUPERPOSITION_PATH_D = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm1 3h-2v3H8v2h3v3h2v-3h3v-2h-3V8z';

// Returns the 4 cardinal boundary sides (top, right, bottom, left).
// Top side sits tightly above the node name (`node.y - NAME_BANNER_H`) so arrows barely clear the name without wasting space.
export function getNodeSides(node) {
  const phantomTopY = node.y - NAME_BANNER_H;
  return [
    { side: 'top', x: node.x + node.w * 0.5, y: phantomTopY, nx: 0, ny: -1, tx: 1, ty: 0, span: node.w * 0.6 },
    { side: 'right', x: node.x + node.w, y: node.y + node.h * 0.5, nx: 1, ny: 0, tx: 0, ty: 1, span: node.h * 0.6 },
    { side: 'bottom', x: node.x + node.w * 0.5, y: node.y + node.h, nx: 0, ny: 1, tx: 1, ty: 0, span: node.w * 0.6 },
    { side: 'left', x: node.x, y: node.y + node.h * 0.5, nx: -1, ny: 0, tx: 0, ty: 1, span: node.h * 0.6 }
  ];
}

/**
 * Automatically selects the shortest side-to-side connection path between srcNode and dstNode,
 * treating each node's top phantom space (`y - NAME_BANNER_H`) as part of its bounding box.
 */
export function computeShortestSidePair(srcNode, dstNode, obstacles = []) {
  const sSides = getNodeSides(srcNode);
  const dSides = getNodeSides(dstNode);
  let bestScore = Infinity;
  let best = { src: sSides[2], dst: dSides[0] };

  for (const a of sSides) {
    for (const b of dSides) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const len = Math.max(1, dist);
      const facingA = (a.nx * dx + a.ny * dy) / len;
      const facingB = (b.nx * (-dx) + b.ny * (-dy)) / len;
      let penalty = 0;
      for (const ob of obstacles) {
        if (ob.id === srcNode.id || ob.id === dstNode.id || !ob.onCanvas) continue;
        const obTop = ob.y - NAME_BANNER_H - 2;
        for (let k = 1; k <= 4; k++) {
          const t = k * 0.2;
          const px = a.x + dx * t;
          const py = a.y + dy * t;
          if (px >= ob.x - 6 && px <= ob.x + ob.w + 6 && py >= obTop && py <= ob.y + ob.h + 6) {
            penalty += 220;
            break;
          }
        }
      }
      const score = dist - (facingA + facingB) * 10 + penalty;
      if (score < bestScore) {
        bestScore = score;
        best = { src: a, dst: b };
      }
    }
  }
  return best;
}

/**
 * Trimmed edge connection hitbox for a single node:
 * 1. Top edge / Name bar (`ly <= 4`) is 100% blocked so dragging the name bar NEVER triggers edge wiring.
 * 2. Node center area (`lx in (inBand, w - inBand)` and `ly < h - inBand`) is 100% blocked (`inBand <= 2.0px`).
 * 3. Active 4dp arrow midpoints are trimmed out (`±14px` notch) so arrows and edge hitboxes never collide.
 */
export function hitTestNodeBorderAnchor(node, wx, wy, zoom = 1, maxOutPx = 5.5) {
  const lx = wx - node.x;
  const ly = wy - node.y;
  const inBand = Math.min(2.0, 2.0 / zoom);
  const outBand = Math.max(0, Math.min(maxOutPx, maxOutPx / zoom));

  // Protect entire top name area & top edge from edge-connection initiation
  if (ly <= 4 || ly > node.h + outBand) return null;
  if (lx < -outBand || lx > node.w + outBand) return null;

  // Protect entire node center / interior area
  if (lx > inBand && lx < node.w - inBand && ly < node.h - inBand) return null;

  const rank = node?.tensor?.rank || 0;
  const hasHorizArrows = rank >= 2 && !node.plainView;
  const hasVertArrows = rank === 3 && !node.plainView;
  const arrowNotch = 14;

  const sides = getNodeSides(node);
  const candidates = [];

  // Left edge (index 3)
  if (lx >= -outBand && lx <= inBand && ly >= 4 && ly <= node.h + 2) {
    if (!hasHorizArrows || Math.abs(ly - node.h * 0.5) > arrowNotch) {
      candidates.push({ dist: Math.abs(lx), sideObj: sides[3] });
    }
  }
  // Right edge (index 1)
  if (lx >= node.w - inBand && lx <= node.w + outBand && ly >= 4 && ly <= node.h + 2) {
    if (!hasHorizArrows || Math.abs(ly - node.h * 0.5) > arrowNotch) {
      candidates.push({ dist: Math.abs(lx - node.w), sideObj: sides[1] });
    }
  }
  // Bottom edge (index 2)
  if (ly >= node.h - inBand && ly <= node.h + outBand && lx >= -2 && lx <= node.w + 2) {
    if (!hasVertArrows || Math.abs(lx - node.w * 0.5) > arrowNotch) {
      candidates.push({ dist: Math.abs(ly - node.h), sideObj: sides[2] });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  return { node, ...candidates[0].sideObj };
}

/**
 * Unified Strict Layer-Priority Canvas Hit Resolver (iterates strictly TOP layer -> BOTTOM layer):
 * - A node's Name Area (`[-NAME_BANNER_H .. 4]`) is purely for dragging/selecting that node and blocks ALL edge hitboxes from all layers.
 * - A node's Card Box (`[0..w] x [0..h]`) is opaque and unconditionally blocks ALL lower-layer hitboxes (including lower-layer edge anchors!).
 * - Outer border overhang is completely blocked over any lower node's center/name area.
 */
export function resolveCanvasLayerHit(graph, wx, wy, zoom = 1) {
  const visible = Array.from(graph.nodes.values()).filter(n => n.onCanvas);

  const isInsideAnyLowerNodeInterior = (belowIdx) => {
    for (let j = belowIdx - 1; j >= 0; j--) {
      const low = visible[j];
      const llx = wx - low.x;
      const lly = wy - low.y;
      if (llx >= -2 && llx <= low.w + 2 && lly >= -NAME_BANNER_H - 2 && lly <= low.h) {
        return true;
      }
    }
    return false;
  };

  for (let i = visible.length - 1; i >= 0; i--) {
    const node = visible[i];
    const lx = wx - node.x;
    const ly = wy - node.y;

    // 1. Protected Name Area above card (purely node drag/select; blocks all edge hitboxes from all layers)
    if (lx >= -2 && lx <= node.w + 2 && ly >= -NAME_BANNER_H - 2 && ly <= 4) {
      if (ly >= ARROW_GAP_DP && lx >= 0 && lx <= node.w) {
        const arrowHit = hitTestNodePageSwitcher(node, wx, wy);
        if (arrowHit) return { kind: 'arrow', node, ...arrowHit };
      }
      return { kind: 'node', node, region: 'name' };
    }

    // 2. Opaque Card Box: strictly owned by THIS layer — blocks ALL lower-layer edge/arrow/body hitboxes!
    if (lx >= 0 && lx <= node.w && ly > 4 && ly <= node.h) {
      const arrowHit = hitTestNodePageSwitcher(node, wx, wy);
      if (arrowHit) return { kind: 'arrow', node, ...arrowHit };

      const anchorHit = hitTestNodeBorderAnchor(node, wx, wy, zoom, 5.5);
      if (anchorHit) return { kind: 'anchor', ...anchorHit };

      return { kind: 'node', node, region: 'center' };
    }

    // 3. Outer border ring outside `[0..w] x [0..h]` — completely blocked over any lower node's center/name area!
    if (!isInsideAnyLowerNodeInterior(i)) {
      const outerAnchor = hitTestNodeBorderAnchor(node, wx, wy, zoom, 5.5);
      if (outerAnchor) return { kind: 'anchor', ...outerAnchor };
    }
  }

  return null;
}

// ----------------------------------------------------------------------------
// Actual Vector Text & SVG Icon Layer Builder (Zero Raster Bitmaps!)
// Renders crisp native vector <text> and <path> elements at exact device-pixel
// resolution across every zoom level (22% zoomed-out to 320% zoomed-in).
// ----------------------------------------------------------------------------
const SVG_NS = 'http://www.w3.org/2000/svg';

let _metricCtx = null;
let _cachedMetrics = null;
const _fitWidthCache = new Map();

function getMetricContext() {
  if (!_metricCtx && typeof document !== 'undefined') {
    const cvs = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(16, 16)
      : document.createElement('canvas');
    _metricCtx = cvs.getContext('2d');
  }
  return _metricCtx;
}

function getFontCapHalves() {
  if (_cachedMetrics) return _cachedMetrics;
  const ctx = getMetricContext();
  let titleCapHalf = 4.85;
  let monoCapHalf = 4.75;
  if (ctx) {
    ctx.font = NODE_TITLE_FONT;
    const tm = ctx.measureText('Hx');
    if (tm.actualBoundingBoxAscent) titleCapHalf = tm.actualBoundingBoxAscent * 0.5;
    ctx.font = NODE_FONT_MONO;
    const mm = ctx.measureText('Hx0');
    if (mm.actualBoundingBoxAscent) monoCapHalf = mm.actualBoundingBoxAscent * 0.5;
  }
  _cachedMetrics = { titleCapHalf, monoCapHalf };
  return _cachedMetrics;
}

function fitStringToWidth(font, rawStr, maxW) {
  const str = String(rawStr ?? '');
  if (!str) return '';
  const key = `${font}\x1f${Math.round(maxW)}\x1f${str}`;
  const hit = _fitWidthCache.get(key);
  if (hit !== undefined) return hit;

  const ctx = getMetricContext();
  let out = str;
  if (ctx) {
    ctx.font = font;
    if (ctx.measureText(str).width > maxW) {
      let lo = 0, hi = str.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(str.slice(0, mid) + '…').width <= maxW) lo = mid;
        else hi = mid - 1;
      }
      out = lo > 0 ? str.slice(0, lo) + '…' : '…';
    }
  }
  if (_fitWidthCache.size > 4096) _fitWidthCache.clear();
  _fitWidthCache.set(key, out);
  return out;
}

function computeNodeTextSignature(node) {
  const rank = node.tensor?.rank || 0;
  const modeTag = node.mode === 'superposition' ? 'SUP' : 'TEN';
  if (rank >= 2 && node.plainView) {
    const grid = getNodePlainViewGrid(node);
    let parts = `${node.name}\x1f${modeTag}\x1f${rank}\x1fP\x1f${grid.cols}x${grid.rows}\x1f${node.w}x${node.h}`;
    for (const tile of grid.tiles) {
      parts += `\x1f${tile.activeEntries.length}:${tile.displayedLines.join('\x1e')}`;
    }
    return parts;
  }
  const { activeEntries, displayedLines } = getNodeDisplayedEntries(node);
  return `${node.name}\x1f${modeTag}\x1f${rank}\x1fS\x1f${node.w}x${node.h}\x1f${activeEntries.length}\x1f${displayedLines.join('\x1e')}`;
}

function createSvgText(cls, x, y, content, _preserveSpace = false, anchor = null) {
  const el = document.createElementNS(SVG_NS, 'text');
  el.setAttribute('class', cls);
  el.setAttribute('x', String(x));
  el.setAttribute('y', y.toFixed(2));
  if (anchor) el.setAttribute('text-anchor', anchor);
  el.textContent = content;
  return el;
}

function populateNodeVectorGroup(node, g) {
  g.textContent = '';
  const rank = node.tensor?.rank || 0;
  const isSuper = node.mode === 'superposition';
  const { titleCapHalf, monoCapHalf } = getFontCapHalves();
  const rowH = 20;

  // 1. Clean node name bar above card with vertically-centered Superposition (⊕) / 2D square / 3D cube vector <path> icon
  const centerY = -9.5;
  let titleX = 1;
  if (isSuper || rank === 2 || rank === 3) {
    const iconBox = isSuper ? 14.5 : (rank === 3 ? 14.5 : 14);
    const s = iconBox / 24;
    const iconCenterX = 7.5;
    const pathEl = document.createElementNS(SVG_NS, 'path');
    pathEl.setAttribute('d', isSuper ? SUPERPOSITION_PATH_D : (rank === 3 ? CUBE_3D_PATH_D : SQUARE_2D_PATH_D));
    pathEl.setAttribute('fill', isSuper ? '#7dd3fc' : '#dce4f0');
    pathEl.setAttribute(
      'transform',
      `translate(${(iconCenterX - 12 * s).toFixed(3)}, ${(centerY - 12 * s).toFixed(3)}) scale(${s.toFixed(4)})`
    );
    g.appendChild(pathEl);
    titleX = 18;
  }

  const fittedTitle = fitStringToWidth(NODE_TITLE_FONT, node.name, Math.max(24, node.w - titleX - 2));
  g.appendChild(createSvgText('svg-node-title', titleX, centerY + titleCapHalf, fittedTitle, false));

  // 2A. Plain View Mode (2D -> (1..3)×1 horizontal grid, 3D -> (1..3)×(1..3) grid, min=1, max=3)
  if (rank >= 2 && node.plainView) {
    const grid = getNodePlainViewGrid(node);
    const tileW = node.plainTileW || Math.floor(node.w / grid.cols);
    const tileH = node.plainTileH || Math.floor(node.h / grid.rows);
    const padX = 8;
    const padY = 5;
    const maxLineW = Math.max(16, tileW - padX * 2);

    for (const tile of grid.tiles) {
      const tx = tile.col * tileW;
      const ty = tile.row * tileH;
      for (let i = 0; i < tile.displayedLines.length; i++) {
        const ry = ty + padY + i * rowH + rowH * 0.5 + monoCapHalf;
        const txt = fitStringToWidth(NODE_FONT_MONO, tile.displayedLines[i], maxLineW);
        g.appendChild(createSvgText('svg-node-row', tx + padX, ry, txt, true));
      }
      if (tile.activeEntries.length > MAX_NODE_PAGE_ROWS) {
        g.appendChild(
          createSvgText(
            'svg-node-more',
            tx + tileW - padX,
            ty + tileH - 4,
            `+${tile.activeEntries.length - MAX_NODE_PAGE_ROWS} more`,
            false,
            'end'
          )
        );
      }
    }
    return;
  }

  // 2B. Standard 1D / Paged 2D / Paged 3D Vertical Entry List (up to 10 rows)
  const { activeEntries, displayedLines } = getNodeDisplayedEntries(node);
  const padX = rank >= 2 ? 12 : 8;
  const padY = rank === 3 ? 10 : 5;
  const maxLineW = Math.max(16, node.w - padX * 2);

  for (let i = 0; i < displayedLines.length; i++) {
    const ry = padY + i * rowH + rowH * 0.5 + monoCapHalf;
    const txt = fitStringToWidth(NODE_FONT_MONO, displayedLines[i], maxLineW);
    g.appendChild(createSvgText('svg-node-row', padX, ry, txt, true));
  }

  if (activeEntries.length > MAX_NODE_PAGE_ROWS) {
    g.appendChild(
      createSvgText(
        'svg-node-more',
        node.w - padX,
        node.h - (rank === 3 ? 9 : 4),
        `+${activeEntries.length - MAX_NODE_PAGE_ROWS} more`,
        false,
        'end'
      )
    );
  }
}

// ----------------------------------------------------------------------------
// WGSL Shaders (Background Drafting Surface, 4x MSAA Geometry, Perspective 3D/2D Textures)
// ----------------------------------------------------------------------------
const WGSL_BG = /* wgsl */`
struct ViewUniforms {
  res: vec2f,
  pan: vec2f,
  zoom: f32,
  dpr: f32,
  showGrid: f32,
  _pad1: f32,
};
@group(0) @binding(0) var<uniform> u: ViewUniforms;

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VSOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var out: VSOut;
  out.pos = vec4f(p[vi], 0.0, 1.0);
  // Screen pixel coordinates (top-left origin)
  out.px = vec2f((p[vi].x * 0.5 + 0.5) * u.res.x, (0.5 - p[vi].y * 0.5) * u.res.y);
  return out;
}

fn gridMask(world: vec2f, stepSize: f32) -> f32 {
  let g = abs(fract(world / stepSize - 0.5) - 0.5) / fwidth(world / stepSize);
  let line = min(g.x, g.y);
  return 1.0 - clamp(line, 0.0, 1.0);
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  if (u.showGrid < 0.5) {
    return vec4f(0.0, 0.0, 0.0, 0.0);
  }
  let cssPx = in.px / u.dpr;
  let world = (cssPx - u.pan) / u.zoom;
  let minorFade = clamp((u.zoom - 0.35) * 2.0, 0.0, 1.0);
  let m1 = gridMask(world, 28.0) * 0.038 * minorFade;
  let m2 = gridMask(world, 140.0) * 0.068;
  let g = max(m1, m2);
  return vec4f(g, g, g, g);
}
`;

const WGSL_SOLID = /* wgsl */`
struct VSIn {
  @location(0) clip: vec2f,
  @location(1) color: vec4f,
};
struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) color: vec4f,
};
@vertex
fn vs(in: VSIn) -> VSOut {
  var out: VSOut;
  out.pos = vec4f(in.clip, 0.0, 1.0);
  out.color = in.color;
  return out;
}
@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  return in.color;
}
`;

// ----------------------------------------------------------------------------
// Main Canvas Renderer Class
// ----------------------------------------------------------------------------
export class TensorCanvasRenderer {
  constructor(canvas, graph, onStatus) {
    this.canvas = canvas;
    this.graph = graph;
    this.onStatus = onStatus || (() => {});
    this.backend = 'initializing';
    this.dpr = window.devicePixelRatio || 1;
    this.pan = { x: 80, y: 40 };
    this.zoom = 1.0;
    this.showGrid = true;

    // Interactive wire drag, box marquee & hover state
    this.wirePreview = null;   // { x1, y1, nx1, ny1, x2, y2, nx2, ny2 }
    this.marquee = null;       // { x1, y1, x2, y2 } in world space
    this.hoveredAnchor = null; // { nodeId, side, x, y }
    this.hoveredArrow = null;  // { nodeId, dir }

    this.rafPending = false;
    this.device = null;
    this.ctxGPU = null;
    this.ctx2D = null;
    this.msaaTex = null;
    this.msaaView = null;
    this.resizeObserver = null;

    // Synchronized Actual Vector Text Layer (<svg> <text> & <path>, zero raster textures)
    this.textLayer = typeof document !== 'undefined' ? document.getElementById('canvas-text-layer') : null;
    this.textDefs = typeof document !== 'undefined' ? document.getElementById('canvas-text-defs') : null;
    this.textNodesRoot = typeof document !== 'undefined' ? document.getElementById('canvas-text-nodes') : null;
    this.wireEntangleEl = typeof document !== 'undefined' ? document.getElementById('wire-entangle-badge') : null;
    this.nodeTextEntries = new Map(); // nodeId -> { g, sig, x, y, masked }
  }

  async init() {
    let gpuOk = false;
    if (typeof navigator !== 'undefined' && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          const device = await adapter.requestDevice();
          const ctx = this.canvas.getContext('webgpu');
          if (ctx) {
            const format = navigator.gpu.getPreferredCanvasFormat();
            ctx.configure({ device, format, alphaMode: 'premultiplied' });
            this.device = device;
            this.ctxGPU = ctx;
            this.format = format;
            this.initPipelines();
            this.backend = 'WebGPU';
            gpuOk = true;
          }
        }
      } catch (err) {
        console.warn('WebGPU unavailable, falling back to Canvas2D:', err);
      }
    }

    if (!gpuOk) {
      this.ctx2D = this.canvas.getContext('2d');
      this.backend = 'Canvas2D Fallback';
    }

    this.setupResizeObserver();
    this.onStatus(this.backend, this.dpr);
    this.requestRender();
  }

  initPipelines() {
    const device = this.device;
    const sampleCount = 4;
    this.sampleCount = sampleCount;

    this.uniformBuf = device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    const bgMod = device.createShaderModule({ code: WGSL_BG });
    this.bgPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: bgMod, entryPoint: 'vs' },
      fragment: { module: bgMod, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
      multisample: { count: sampleCount }
    });
    this.bgBindGroup = device.createBindGroup({
      layout: this.bgPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.uniformBuf } }]
    });

    const blendAlpha = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
    };

    const solidMod = device.createShaderModule({ code: WGSL_SOLID });
    this.solidPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: solidMod,
        entryPoint: 'vs',
        buffers: [{
          arrayStride: 24,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x4' }
          ]
        }]
      },
      fragment: {
        module: solidMod,
        entryPoint: 'fs',
        targets: [{ format: this.format, blend: blendAlpha }]
      },
      primitive: { topology: 'triangle-list' },
      multisample: { count: sampleCount }
    });

    this.solidCapacity = 65536;
    this.solidBuf = device.createBuffer({
      size: this.solidCapacity * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
  }

  setUserDpr(targetDpr) {
    this.userDpr = targetDpr;
    this.refreshBackingSize();
    this.graph.markTextureDirty();
    this.onStatus(this.backend, this.userDpr || this.dpr);
    this.requestRender();
  }

  refreshBackingSize(entry = null) {
    const maxDim = this.device ? this.device.limits.maxTextureDimension2D : 8192;
    const cssW = Math.max(1, entry?.contentBoxSize?.[0]?.inlineSize || this.canvas.clientWidth || 800);
    const cssH = Math.max(1, entry?.contentBoxSize?.[0]?.blockSize || this.canvas.clientHeight || 600);
    const nativeDpr = window.devicePixelRatio || 1;
    const effDpr = Math.max(nativeDpr, this.userDpr || nativeDpr);
    const physW = Math.round(cssW * effDpr);
    const physH = Math.round(cssH * effDpr);
    const w = Math.max(1, Math.min(maxDim, physW));
    const h = Math.max(1, Math.min(maxDim, physH));
    this.dpr = w / cssW;

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.device) {
        if (this.msaaTex) this.msaaTex.destroy();
        this.msaaTex = this.device.createTexture({
          size: [w, h],
          sampleCount: this.sampleCount,
          format: this.format,
          usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.msaaView = this.msaaTex.createView();
      }
      this.onStatus(this.backend, this.userDpr || this.dpr);
    }
  }

  setupResizeObserver() {
    const updateSize = (entry) => {
      this.refreshBackingSize(entry);
      this.renderNow();
    };

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) updateSize(entry);
    });
    try {
      this.resizeObserver.observe(this.canvas, { box: 'device-pixel-content-box' });
    } catch (_) {
      this.resizeObserver.observe(this.canvas, { box: 'content-box' });
    }
  }

  screenToWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const sx = clientX - r.left;
    const sy = clientY - r.top;
    return {
      x: (sx - this.pan.x) / this.zoom,
      y: (sy - this.pan.y) / this.zoom
    };
  }

  worldToCss(wx, wy) {
    return {
      x: wx * this.zoom + this.pan.x,
      y: wy * this.zoom + this.pan.y
    };
  }

  worldToClip(wx, wy, cssW, cssH) {
    const sx = wx * this.zoom + this.pan.x;
    const sy = wy * this.zoom + this.pan.y;
    return [
      (sx / cssW) * 2.0 - 1.0,
      1.0 - (sy / cssH) * 2.0
    ];
  }

  fitView() {
    const visible = Array.from(this.graph.nodes.values()).filter(n => n.onCanvas);
    const cssW = this.canvas.clientWidth || 900;
    const cssH = this.canvas.clientHeight || 650;
    if (!visible.length) {
      this.pan = { x: 80, y: 60 };
      this.zoom = 1.0;
      this.requestRender();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of visible) {
      minX = Math.min(minX, n.x - 24);
      minY = Math.min(minY, n.y - 36);
      maxX = Math.max(maxX, n.x + n.w + 24);
      maxY = Math.max(maxY, n.y + n.h + 36);
    }
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const topPad = 46, botPad = 42;
    const usableH = Math.max(160, cssH - topPad - botPad);
    const z = Math.max(0.32, Math.min(1.35, Math.min((cssW - 110) / bw, (usableH - 30) / bh)));
    this.zoom = z;
    this.pan.x = (cssW - bw * z) * 0.5 - minX * z;
    this.pan.y = topPad + (usableH - bh * z) * 0.5 - minY * z;
    this.requestRender();
  }

  // Zero idle animation: schedules at most a single frame on interaction/mutation
  requestRender() {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.renderNow();
    });
  }

  syncVectorTextLayer(visibleNodes, cssW, cssH) {
    if (!this.textLayer || !this.textNodesRoot) return;
    const z = Math.max(0.05, this.zoom);
    const vx = -this.pan.x / z;
    const vy = -this.pan.y / z;
    const vw = cssW / z;
    const vh = cssH / z;
    this.textLayer.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);

    // Remove off-canvas or deleted nodes
    const visibleSet = new Set();
    for (const n of visibleNodes) visibleSet.add(n.id);
    for (const [id, entry] of this.nodeTextEntries.entries()) {
      if (!visibleSet.has(id)) {
        entry.g.remove();
        this.nodeTextEntries.delete(id);
      }
    }

    let anyOverlapMasks = false;
    if (this.textDefs && this.textDefs.firstChild) {
      this.textDefs.textContent = '';
    }

    for (let i = 0; i < visibleNodes.length; i++) {
      const node = visibleNodes[i];
      let entry = this.nodeTextEntries.get(node.id);
      if (!entry) {
        const g = document.createElementNS(SVG_NS, 'g');
        g.setAttribute('class', 'svg-node-group');
        g.setAttribute('data-node-id', node.id);
        entry = { g, sig: '', x: NaN, y: NaN, masked: false };
        this.nodeTextEntries.set(node.id, entry);
        this.textNodesRoot.appendChild(g);
      }

      const sig = computeNodeTextSignature(node);
      if (entry.sig !== sig || this.graph.dirtyNodeTextures.has(node.id)) {
        populateNodeVectorGroup(node, entry.g);
        entry.sig = sig;
      }

      if (entry.x !== node.x || entry.y !== node.y) {
        entry.g.setAttribute('transform', `translate(${node.x}, ${node.y})`);
        entry.x = node.x;
        entry.y = node.y;
      }

      if (this.textNodesRoot.children[i] !== entry.g) {
        this.textNodesRoot.insertBefore(entry.g, this.textNodesRoot.children[i] || null);
      }

      // Multi-layer occlusion check: mask out any higher-layer node's opaque card overlapping this node's text
      let overlaps = null;
      const ny0 = node.y - NAME_BANNER_H;
      const ny1 = node.y + node.h;
      const nx0 = node.x;
      const nx1 = node.x + node.w;
      for (let j = i + 1; j < visibleNodes.length; j++) {
        const up = visibleNodes[j];
        if (up.x < nx1 && up.x + up.w > nx0 && up.y < ny1 && up.y + up.h > ny0) {
          if (!overlaps) overlaps = [];
          overlaps.push(up);
        }
      }

      if (overlaps && this.textDefs) {
        anyOverlapMasks = true;
        const maskId = `tb-occ-${node.id}`;
        const maskEl = document.createElementNS(SVG_NS, 'mask');
        maskEl.setAttribute('id', maskId);
        maskEl.setAttribute('maskUnits', 'userSpaceOnUse');

        const baseRect = document.createElementNS(SVG_NS, 'rect');
        baseRect.setAttribute('x', '-8');
        baseRect.setAttribute('y', String(-NAME_BANNER_H - 8));
        baseRect.setAttribute('width', String(node.w + 16));
        baseRect.setAttribute('height', String(node.h + NAME_BANNER_H + 16));
        baseRect.setAttribute('fill', '#ffffff');
        maskEl.appendChild(baseRect);

        for (const up of overlaps) {
          const cut = document.createElementNS(SVG_NS, 'rect');
          cut.setAttribute('x', String(up.x - node.x));
          cut.setAttribute('y', String(up.y - node.y));
          cut.setAttribute('width', String(up.w));
          cut.setAttribute('height', String(up.h));
          cut.setAttribute('fill', '#000000');
          maskEl.appendChild(cut);
        }
        this.textDefs.appendChild(maskEl);
        entry.g.setAttribute('mask', `url(#${maskId})`);
        entry.masked = true;
      } else if (entry.masked) {
        entry.g.removeAttribute('mask');
        entry.masked = false;
      }
    }

    if (!anyOverlapMasks && this.textDefs && this.textDefs.firstChild) {
      this.textDefs.textContent = '';
    }
    this.graph.dirtyNodeTextures.clear();
  }

  syncWireEntangleOverlay() {
    const el = this.wireEntangleEl;
    if (!el) return;
    const wp = this.wirePreview;
    if (!wp) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    const dist = Math.max(36, Math.min(150, Math.hypot(wp.x2 - wp.x1, wp.y2 - wp.y1) * 0.42));
    const cp1x = wp.x1 + wp.nx1 * dist;
    const cp1y = wp.y1 + wp.ny1 * dist;
    const cp2x = wp.x2 + wp.nx2 * dist;
    const cp2y = wp.y2 + wp.ny2 * dist;
    // Exact cubic Bezier midpoint B(0.5) = 1/8 P0 + 3/8 CP1 + 3/8 CP2 + 1/8 P3
    const midWX = 0.125 * wp.x1 + 0.375 * cp1x + 0.375 * cp2x + 0.125 * wp.x2;
    const midWY = 0.125 * wp.y1 + 0.375 * cp1y + 0.375 * cp2y + 0.125 * wp.y2;
    const sx = midWX * this.zoom + this.pan.x;
    const sy = midWY * this.zoom + this.pan.y;
    if (el.hidden) el.hidden = false;
    el.style.transform = `translate3d(calc(${sx.toFixed(1)}px - 50%), calc(${sy.toFixed(1)}px - 50%), 0)`;
  }

  renderNow() {
    if (!this.canvas.width || !this.canvas.height) return;
    const cssW = this.canvas.width / this.dpr;
    const cssH = this.canvas.height / this.dpr;
    const visibleNodes = Array.from(this.graph.nodes.values()).filter(n => n.onCanvas);
    if (this.device && this.ctxGPU && this.msaaView) {
      this.renderWebGPU(visibleNodes, cssW, cssH);
    } else if (this.ctx2D) {
      this.renderCanvas2D(visibleNodes, cssW, cssH);
    }
    this.syncVectorTextLayer(visibleNodes, cssW, cssH);
    this.syncWireEntangleOverlay();
  }

  computeAutoRoutedWires(visibleNodes) {
    const out = [];
    for (const dstNode of visibleNodes) {
      const incoming = [];
      const slotLen = Array.isArray(dstNode.inputs) ? dstNode.inputs.length : 0;
      for (let s = 0; s < slotLen; s++) {
        const srcId = dstNode.inputs[s];
        const srcNode = srcId && this.graph.nodes.get(srcId);
        if (!srcNode || !srcNode.onCanvas) continue;
        const pair = computeShortestSidePair(srcNode, dstNode, visibleNodes);
        incoming.push({ s, srcNode, dstNode, src: pair.src, dst: pair.dst });
      }
      // Group incoming wires landing on the same side of dstNode so multiple arrows spread neatly without overlapping
      const bySide = new Map();
      for (const w of incoming) {
        if (!bySide.has(w.dst.side)) bySide.set(w.dst.side, []);
        bySide.get(w.dst.side).push(w);
      }
      for (const group of bySide.values()) {
        group.sort((a, b) => (a.src.x * a.dst.tx + a.src.y * a.dst.ty) - (b.src.x * b.dst.tx + b.src.y * b.dst.ty));
        const k = group.length;
        for (let i = 0; i < k; i++) {
          const item = group[i];
          const availSpan = item.dst.span || 60;
          const step = k > 1 ? Math.min(24, availSpan / k) : 0;
          const offset = (i - (k - 1) * 0.5) * step;
          let x2 = item.dst.x + item.dst.tx * offset;
          let y2 = item.dst.y + item.dst.ty * offset;
          if (item.dst.minX !== undefined && item.dst.maxX !== undefined) {
            x2 = Math.max(item.dst.minX, Math.min(item.dst.maxX, x2));
          }
          if (item.dst.minY !== undefined && item.dst.maxY !== undefined) {
            y2 = Math.max(item.dst.minY, Math.min(item.dst.maxY, y2));
          }
          out.push({
            srcNode: item.srcNode,
            dstNode: item.dstNode,
            x1: item.src.x,
            y1: item.src.y,
            nx1: item.src.nx,
            ny1: item.src.ny,
            x2,
            y2,
            nx2: item.dst.nx,
            ny2: item.dst.ny
          });
        }
      }
    }
    return out;
  }

  renderWebGPU(visibleNodes, cssW, cssH) {
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Update view uniforms
    const uData = new Float32Array([w, h, this.pan.x, this.pan.y, this.zoom, this.dpr, this.showGrid ? 1 : 0, 0]);
    this.device.queue.writeBuffer(this.uniformBuf, 0, uData);

    const solidVerts = [];
    const toClip = (wx, wy) => this.worldToClip(wx, wy, cssW, cssH);

    const pushTri = (x0, y0, x1, y1, x2, y2, c) => {
      solidVerts.push(
        x0, y0, c[0], c[1], c[2], c[3],
        x1, y1, c[0], c[1], c[2], c[3],
        x2, y2, c[0], c[1], c[2], c[3]
      );
    };

    const pushTriWorld = (ax, ay, bx, by, cx, cy, c) => {
      const [x0, y0] = toClip(ax, ay);
      const [x1, y1] = toClip(bx, by);
      const [x2, y2] = toClip(cx, cy);
      pushTri(x0, y0, x1, y1, x2, y2, c);
    };

    const pushQuadWorld = (wx0, wy0, wx1, wy1, c) => {
      const [x0, y0] = toClip(wx0, wy0);
      const [x1, y1] = toClip(wx1, wy1);
      pushTri(x0, y0, x1, y0, x1, y1, c);
      pushTri(x0, y0, x1, y1, x0, y1, c);
    };

    const pushLineWorld = (ax, ay, bx, by, thickWorld, c) => {
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) return;
      const nx = (-dy / len) * (thickWorld * 0.5);
      const ny = (dx / len) * (thickWorld * 0.5);
      const [p0x, p0y] = toClip(ax + nx, ay + ny);
      const [p1x, p1y] = toClip(ax - nx, ay - ny);
      const [p2x, p2y] = toClip(bx - nx, by - ny);
      const [p3x, p3y] = toClip(bx + nx, by + ny);
      pushTri(p0x, p0y, p1x, p1y, p2x, p2y, c);
      pushTri(p0x, p0y, p2x, p2y, p3x, p3y, c);
    };

    const pushRectStroke = (wx, wy, ww, wh, thickWorld, c) => {
      pushLineWorld(wx, wy, wx + ww, wy, thickWorld, c);
      pushLineWorld(wx + ww, wy, wx + ww, wy + wh, thickWorld, c);
      pushLineWorld(wx + ww, wy + wh, wx, wy + wh, thickWorld, c);
      pushLineWorld(wx, wy + wh, wx, wy, thickWorld, c);
    };

    const pushCircleWorld = (cx, cy, r, c, segs = 14) => {
      const [ccx, ccy] = toClip(cx, cy);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const [x0, y0] = toClip(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
        const [x1, y1] = toClip(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
        pushTri(ccx, ccy, x0, y0, x1, y1, c);
      }
    };

    const pushBezierWire = (x1, y1, nx1, ny1, x2, y2, nx2, ny2, c, thickPx = 1.8) => {
      const thickW = thickPx / this.zoom;
      const dist = Math.max(36, Math.min(150, Math.hypot(x2 - x1, y2 - y1) * 0.42));
      const cp1x = x1 + nx1 * dist;
      const cp1y = y1 + ny1 * dist;
      const cp2x = x2 + nx2 * dist;
      const cp2y = y2 + ny2 * dist;

      const steps = 26;
      let px = x1, py = y1;
      let prevX = x1, prevY = y1;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const nx = mt * mt * mt * x1 + 3 * mt * mt * t * cp1x + 3 * mt * t * t * cp2x + t * t * t * x2;
        const ny = mt * mt * mt * y1 + 3 * mt * mt * t * cp1y + 3 * mt * t * t * cp2y + t * t * t * y2;
        pushLineWorld(px, py, nx, ny, thickW, c);
        if (i === steps - 1) { prevX = px; prevY = py; }
        px = nx; py = ny;
      }

      const ang = Math.atan2(y2 - prevY, x2 - prevX);
      const aLen = 10 / this.zoom;
      const aWid = 5.0 / this.zoom;
      const tipX = x2 - Math.cos(ang) * (1.0 / this.zoom);
      const tipY = y2 - Math.sin(ang) * (1.0 / this.zoom);
      const bx = tipX - Math.cos(ang) * aLen;
      const by = tipY - Math.sin(ang) * aLen;
      const lx = bx - Math.sin(ang) * aWid;
      const ly = by + Math.cos(ang) * aWid;
      const rx = bx + Math.sin(ang) * aWid;
      const ry = by - Math.cos(ang) * aWid;
      pushTriWorld(tipX, tipY, lx, ly, rx, ry, c);
    };

    // 1. Draw auto-routed shortest-path DAG wires behind nodes
    for (const wObj of this.computeAutoRoutedWires(visibleNodes)) {
      const isHighlighted = this.graph.selectedIds.has(wObj.dstNode.id) || this.graph.selectedIds.has(wObj.srcNode.id);
      const wireCol = isHighlighted ? [0.92, 0.94, 0.98, 0.96] : [0.76, 0.79, 0.85, 0.78];
      pushBezierWire(wObj.x1, wObj.y1, wObj.nx1, wObj.ny1, wObj.x2, wObj.y2, wObj.nx2, wObj.ny2, wireCol, isHighlighted ? 2.2 : 1.7);
    }

    // 2. Draw all nodes in STRICT back-to-front layer order (opaque card -> Plain View grid -> border -> 4dp arrows)
    for (const node of visibleNodes) {
      const rank = node.tensor?.rank || 0;
      const selected = this.graph.selectedIds.has(node.id);
      const inspected = this.graph.inspectedId === node.id;
      const activeRim = selected || inspected;
      const borderPx = activeRim ? 2.2 : 1.35;
      const borderCol = selected
        ? [0.96, 0.76, 0.26, 1.0]
        : inspected
          ? [0.38, 0.75, 0.96, 0.96]
          : [0.82, 0.84, 0.89, 0.86];
      const haloRgb = selected
        ? [0.96, 0.76, 0.26]
        : inspected
          ? [0.38, 0.75, 0.96]
          : [0.82, 0.86, 0.93];
      const haloBands = activeRim
        ? [[12.0, 0.038], [8.5, 0.062], [5.5, 0.105], [3.2, 0.17], [1.6, 0.25]]
        : [[4.5, 0.038], [2.0, 0.085]];

      const sh = 5 / this.zoom;
      pushQuadWorld(node.x + sh, node.y + sh, node.x + node.w + sh, node.y + node.h + sh, [0, 0, 0, 0.34]);
      for (const [expandPx, alpha] of haloBands) {
        const p = expandPx / this.zoom;
        pushQuadWorld(node.x - p, node.y - p, node.x + node.w + p, node.y + node.h + p, [haloRgb[0], haloRgb[1], haloRgb[2], alpha]);
      }
      // Opaque #202227 card background
      pushQuadWorld(node.x, node.y, node.x + node.w, node.y + node.h, [0.125, 0.133, 0.153, 1.0]);

      if (rank >= 2 && node.plainView) {
        const [, nyRaw = 0, nzRaw = 1] = node.tensor?.dims || [];
        const cols = node.plainCols || Math.max(1, Math.min(3, nyRaw));
        const rows = rank === 3 ? (node.plainRows || Math.max(1, Math.min(3, nzRaw))) : 1;
        const tileW = node.plainTileW || Math.floor(node.w / cols);
        const tileH = node.plainTileH || Math.floor(node.h / rows);
        const divThick = 1.0 / this.zoom;
        const divCol = [0.886, 0.91, 0.941, 0.16];
        for (let c = 1; c < cols; c++) {
          const lx = node.x + c * tileW;
          pushLineWorld(lx, node.y + 1, lx, node.y + node.h - 1, divThick, divCol);
        }
        for (let r = 1; r < rows; r++) {
          const ly = node.y + r * tileH;
          pushLineWorld(node.x + 1, ly, node.x + node.w - 1, ly, divThick, divCol);
        }
      }

      pushRectStroke(node.x, node.y, node.w, node.h, borderPx / this.zoom, borderCol);

      // Crisp 4dp directional page-switch arrows (4dp gap from border, zero text)
      const layout = getPageSwitcherLayout(node);
      if (layout) {
        for (const a of layout.arrows) {
          const isHov = this.hoveredArrow?.nodeId === node.id && this.hoveredArrow?.dir === a.dir;
          const col = a.count <= 0
            ? [0.42, 0.45, 0.52, 0.45]
            : isHov
              ? (selected ? [0.98, 0.82, 0.34, 1.0] : inspected ? [0.46, 0.82, 0.99, 1.0] : [0.98, 0.99, 1.0, 1.0])
              : [0.72, 0.76, 0.84, 0.88];
          const [[x0, y0], [x1, y1], [x2, y2]] = a.pts;
          pushTriWorld(node.x + x0, node.y + y0, node.x + x1, node.y + y1, node.x + x2, node.y + y2, col);
        }
      }
    }

    // 3. Topmost interactive overlays (wire preview, hovered edge anchor, selection marquee)
    if (this.wirePreview) {
      const wp = this.wirePreview;
      pushBezierWire(wp.x1, wp.y1, wp.nx1, wp.ny1, wp.x2, wp.y2, wp.nx2, wp.ny2, [0.38, 0.78, 0.98, 0.95], 2.2);
    }
    if (this.hoveredAnchor) {
      pushCircleWorld(this.hoveredAnchor.x, this.hoveredAnchor.y, 6.2 / this.zoom, [0.09, 0.10, 0.12, 1.0]);
      pushCircleWorld(this.hoveredAnchor.x, this.hoveredAnchor.y, 4.2 / this.zoom, [0.96, 0.76, 0.26, 1.0]);
    }
    if (this.marquee) {
      const mx0 = Math.min(this.marquee.x1, this.marquee.x2);
      const my0 = Math.min(this.marquee.y1, this.marquee.y2);
      const mx1 = Math.max(this.marquee.x1, this.marquee.x2);
      const my1 = Math.max(this.marquee.y1, this.marquee.y2);
      pushQuadWorld(mx0, my0, mx1, my1, [0.38, 0.75, 0.96, 0.12]);
      pushRectStroke(mx0, my0, mx1 - mx0, my1 - my0, 1.2 / this.zoom, [0.38, 0.75, 0.96, 0.85]);
    }

    if (solidVerts.length > this.solidCapacity) {
      this.solidCapacity = Math.pow(2, Math.ceil(Math.log2(solidVerts.length + 1024)));
      this.solidBuf.destroy();
      this.solidBuf = this.device.createBuffer({
        size: this.solidCapacity * 4,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
      });
    }
    const vertCount = solidVerts.length / 6;
    if (vertCount > 0) {
      this.device.queue.writeBuffer(this.solidBuf, 0, new Float32Array(solidVerts));
    }

    const encoder = this.device.createCommandEncoder();
    const resolveView = this.ctxGPU.getCurrentTexture().createView();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.msaaView,
        resolveTarget: resolveView,
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'discard'
      }]
    });

    pass.setPipeline(this.bgPipeline);
    pass.setBindGroup(0, this.bgBindGroup);
    pass.draw(3);

    if (vertCount > 0) {
      pass.setPipeline(this.solidPipeline);
      pass.setVertexBuffer(0, this.solidBuf);
      pass.draw(vertCount);
    }

    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  // --------------------------------------------------------------------------
  // Compact High-DPI Canvas2D Fallback (Strict Back-to-Front Layer Order + 4dp Arrows)
  // --------------------------------------------------------------------------
  renderCanvas2D(visibleNodes, cssW, cssH) {
    const ctx = this.ctx2D;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.scale(this.dpr, this.dpr);

    if (this.showGrid) {
      const step = 28 * this.zoom;
      if (step >= 10) {
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        const ox = ((this.pan.x % step) + step) % step;
        const oy = ((this.pan.y % step) + step) % step;
        ctx.beginPath();
        for (let x = ox; x < cssW; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, cssH); }
        for (let y = oy; y < cssH; y += step) { ctx.moveTo(0, y); ctx.lineTo(cssW, y); }
        ctx.stroke();
      }
    }

    ctx.translate(this.pan.x, this.pan.y);
    ctx.scale(this.zoom, this.zoom);

    const drawWire2D = (x1, y1, nx1, ny1, x2, y2, nx2, ny2, color, lw) => {
      const dist = Math.max(36, Math.min(150, Math.hypot(x2 - x1, y2 - y1) * 0.42));
      const cp1x = x1 + nx1 * dist, cp1y = y1 + ny1 * dist;
      const cp2x = x2 + nx2 * dist, cp2y = y2 + ny2 * dist;
      ctx.strokeStyle = color;
      ctx.lineWidth = lw / this.zoom;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x2, y2);
      ctx.stroke();
      const ang = Math.atan2(y2 - cp2y, x2 - cp2x);
      const aLen = 10 / this.zoom, aWid = 5 / this.zoom;
      const tx = x2 - Math.cos(ang) * (1.0 / this.zoom);
      const ty = y2 - Math.sin(ang) * (1.0 / this.zoom);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(ang) * aLen - Math.sin(ang) * aWid, ty - Math.sin(ang) * aLen + Math.cos(ang) * aWid);
      ctx.lineTo(tx - Math.cos(ang) * aLen + Math.sin(ang) * aWid, ty - Math.sin(ang) * aLen - Math.cos(ang) * aWid);
      ctx.closePath();
      ctx.fill();
    };

    for (const wObj of this.computeAutoRoutedWires(visibleNodes)) {
      const isHighlighted = this.graph.selectedIds.has(wObj.dstNode.id) || this.graph.selectedIds.has(wObj.srcNode.id);
      drawWire2D(
        wObj.x1, wObj.y1, wObj.nx1, wObj.ny1,
        wObj.x2, wObj.y2, wObj.nx2, wObj.ny2,
        isHighlighted ? 'rgba(238,242,248,0.96)' : 'rgba(205,212,224,0.80)',
        isHighlighted ? 2.2 : 1.7
      );
    }

    for (const node of visibleNodes) {
      const rank = node.tensor?.rank || 0;
      const selected = this.graph.selectedIds.has(node.id);
      const inspected = this.graph.inspectedId === node.id;
      const activeRim = selected || inspected;
      const stroke = selected ? '#f5c242' : inspected ? '#60bef5' : '#d1d5db';
      const haloShadow = selected
        ? 'rgba(245, 194, 66, 0.82)'
        : inspected
          ? 'rgba(96, 190, 245, 0.78)'
          : 'rgba(214, 224, 242, 0.34)';
      const haloStroke = selected
        ? 'rgba(245, 194, 66, 0.34)'
        : inspected
          ? 'rgba(96, 190, 245, 0.30)'
          : 'rgba(214, 224, 242, 0.13)';
      const haloBlurPx = (activeRim ? 18 : 8) * this.dpr;

      ctx.save();
      ctx.shadowColor = haloShadow;
      ctx.shadowBlur = haloBlurPx;
      ctx.strokeStyle = haloStroke;
      ctx.lineWidth = (activeRim ? 5.2 : 2.8) / this.zoom;
      const hp = (activeRim ? 1.4 : 0.7) / this.zoom;
      ctx.strokeRect(node.x - hp, node.y - hp, node.w + hp * 2, node.h + hp * 2);
      ctx.restore();

      ctx.fillStyle = '#202227';
      ctx.fillRect(node.x, node.y, node.w, node.h);

      if (rank >= 2 && node.plainView) {
        const [, nyRaw = 0, nzRaw = 1] = node.tensor?.dims || [];
        const cols = node.plainCols || Math.max(1, Math.min(3, nyRaw));
        const rows = rank === 3 ? (node.plainRows || Math.max(1, Math.min(3, nzRaw))) : 1;
        const tileW = node.plainTileW || Math.floor(node.w / cols);
        const tileH = node.plainTileH || Math.floor(node.h / rows);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
        ctx.lineWidth = 1.0 / this.zoom;
        ctx.beginPath();
        for (let c = 1; c < cols; c++) {
          const lx = node.x + c * tileW;
          ctx.moveTo(lx, node.y + 1);
          ctx.lineTo(lx, node.y + node.h - 1);
        }
        for (let r = 1; r < rows; r++) {
          const ly = node.y + r * tileH;
          ctx.moveTo(node.x + 1, ly);
          ctx.lineTo(node.x + node.w - 1, ly);
        }
        ctx.stroke();
      }

      ctx.strokeStyle = stroke;
      ctx.lineWidth = (activeRim ? 2.2 : 1.35) / this.zoom;
      ctx.strokeRect(node.x, node.y, node.w, node.h);

      const layout = getPageSwitcherLayout(node);
      if (layout) {
        for (const a of layout.arrows) {
          const isHov = this.hoveredArrow?.nodeId === node.id && this.hoveredArrow?.dir === a.dir;
          ctx.fillStyle = a.count <= 0
            ? 'rgba(107, 114, 128, 0.45)'
            : isHov
              ? (selected ? '#facc15' : inspected ? '#7dd3fc' : '#ffffff')
              : 'rgba(184, 194, 214, 0.88)';
          const [[x0, y0], [x1, y1], [x2, y2]] = a.pts;
          ctx.beginPath();
          ctx.moveTo(node.x + x0, node.y + y0);
          ctx.lineTo(node.x + x1, node.y + y1);
          ctx.lineTo(node.x + x2, node.y + y2);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    if (this.wirePreview) {
      const wp = this.wirePreview;
      drawWire2D(wp.x1, wp.y1, wp.nx1, wp.ny1, wp.x2, wp.y2, wp.nx2, wp.ny2, '#60a5fa', 2.2);
    }

    if (this.hoveredAnchor) {
      ctx.fillStyle = '#18191c';
      ctx.beginPath(); ctx.arc(this.hoveredAnchor.x, this.hoveredAnchor.y, 6.2 / this.zoom, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f5c242';
      ctx.beginPath(); ctx.arc(this.hoveredAnchor.x, this.hoveredAnchor.y, 4.2 / this.zoom, 0, Math.PI * 2); ctx.fill();
    }

    if (this.marquee) {
      const mx = Math.min(this.marquee.x1, this.marquee.x2);
      const my = Math.min(this.marquee.y1, this.marquee.y2);
      const mw = Math.abs(this.marquee.x2 - this.marquee.x1);
      const mh = Math.abs(this.marquee.y2 - this.marquee.y1);
      ctx.fillStyle = 'rgba(96,190,245,0.12)';
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeStyle = '#60bef5';
      ctx.lineWidth = 1.2 / this.zoom;
      ctx.strokeRect(mx, my, mw, mh);
    }

    ctx.restore();
  }
}
