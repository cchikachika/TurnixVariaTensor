// TensorBuilder UI Controller — File Tree Drag & Drop, Canvas Interactions, Inspector Side Panel, Context Menu, Git History
import { ICONS } from './icons.js';
import {
  GitRepo, serializeNodeTxt, serializeNodeTxtHeaderLines, serializeNodeTxtUtf8Chunks, parseNodeTxt, nodeFilePath, sanitizeFileName,
  readWorkspaceFromDirectory, computeUnifiedDiff, saveStateIDB, loadStateIDB,
  generateNodeId, MAX_FS_NAME_LEN, clampFsName, clampFolderPath, areFilesMapsEqual
} from './git-fs.js';
import {
  TensorGraph, seedMockupWorkspace, getNodeTotalRows, getNodeRowAt,
  streamActiveNodeUtf8Chunks, EAGER_MATERIALIZE_LIMIT
} from './tensor-engine.js';
import {
  TensorCanvasRenderer, computeShortestSidePair,
  getNodeSides, resolveCanvasLayerHit
} from './renderer-webgpu.js';

const graph = new TensorGraph();
const git = new GitRepo();
let renderer = null;

// Block browser native context menu globally in capture phase so it never collides with #ctx-menu
// (including on Windows where contextmenu dispatches after pointerup onto the newly opened top-layer popover)
const blockBrowserContextMenu = (e) => {
  e.preventDefault();
};
window.addEventListener('contextmenu', blockBrowserContextMenu, { capture: true });
document.addEventListener('contextmenu', blockBrowserContextMenu, { capture: true });

const DPR_STEPS = [1.0, 1.25, 1.5, 1.75, 2.0];
const BASE_NATIVE_DPR = Math.max(0.75, Math.min(2.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
function nearestDprStep(val) {
  let best = DPR_STEPS[0], bestDiff = Infinity;
  for (const s of DPR_STEPS) {
    const d = Math.abs(s - val);
    if (d < bestDiff) { bestDiff = d; best = s; }
  }
  return best;
}
function formatDprLabel(step) {
  return Number.isInteger(step) ? `${step.toFixed(1)}x DPR` : `${step}x DPR`;
}
let activeUiDpr = nearestDprStep(BASE_NATIVE_DPR);

// UI State
let activeInspectorTab = 'list'; // 'list' | 'matrix' | 'raw'
let activeMatrixSlice = 0;
let inspectorFilter = '';
let selectedRowIndices = new Set();
let allRowsVirtualSelected = false;
let lastRenderedInspectedId = null;
let lastClickedRowIndex = -1;
let draggedPortSlot = null;
let collapsedFolders = new Set();
let lastContextWorld = { x: 240, y: 200 };
let selectedGitSha = null;
let promptCallback = null;
let promptSelectedMode = 'tensor';
let inspectorFullscreen = false;
let lastPageSwitchTs = 0;

// Multi-Workspace Registry (each browser workspace & mounted Disk Folder lives in its own isolated slot)
let workspaces = [];
let activeWorkspaceId = 'ws_default';
const workspaceSessionRuntime = new Map(); // wsId -> { undoStack, redoStack, gitObjects, collapsedFolders }

// Unsaved-Progress & Dynamic beforeunload Guard (bfcache-safe: attached only when unsaved progress exists)
let savedBaselineFiles = null;
let savedBaselineFoldersSig = '';
let headCommitFoldersSig = '';
let pendingDiskSyncCount = 0;
let pendingVersionIdbCount = 0;
let isBeforeUnloadArmed = false;

function mintWorkspaceId() {
  const used = new Set(workspaces.map(w => w.id));
  for (let i = 0; i < 64; i++) {
    const raw = generateNodeId().replace(/^nd_/, 'ws_');
    if (!used.has(raw)) return raw;
  }
  return `ws_${Date.now().toString(16)}`;
}

function normalizeStoredWorkspace(raw) {
  const filesMap = (raw && typeof raw.filesMap === 'object' && raw.filesMap) ? { ...raw.filesMap } : {};
  const folders = Array.isArray(raw?.folders) ? [...raw.folders] : [];
  const commits = Array.isArray(raw?.commits) ? [...raw.commits] : [];
  const head = raw?.head || (commits[0]?.sha ?? null);
  return {
    id: String(raw?.id || mintWorkspaceId()),
    name: clampFsName(raw?.name || 'Workspace', 'Workspace'),
    kind: raw?.kind === 'disk' ? 'disk' : 'browser',
    dirHandle: raw?.dirHandle || null,
    filesMap,
    folders,
    commits,
    head,
    knownDiskPaths: Array.isArray(raw?.knownDiskPaths) ? [...raw.knownDiskPaths] : Object.keys(filesMap),
    savedBaselineFiles: (raw?.savedBaselineFiles && typeof raw.savedBaselineFiles === 'object')
      ? { ...raw.savedBaselineFiles }
      : null,
    savedBaselineFoldersSig: typeof raw?.savedBaselineFoldersSig === 'string' ? raw.savedBaselineFoldersSig : '',
    headCommitFoldersSig: typeof raw?.headCommitFoldersSig === 'string' ? raw.headCommitFoldersSig : '',
    isUnsaved: Boolean(raw?.isUnsaved),
    camera: (raw?.camera && Number.isFinite(raw.camera.zoom)) ? { ...raw.camera } : null
  };
}

function getActiveWorkspaceRecord() {
  return workspaces.find(w => w.id === activeWorkspaceId) || workspaces[0] || null;
}

function getFoldersSignature(foldersIter = graph.folders) {
  return Array.from(foldersIter || []).filter(Boolean).sort().join('\n');
}

function extractFoldersFromFilesMap(filesMap) {
  const out = new Set();
  for (const relPath of Object.keys(filesMap || {})) {
    const parts = relPath.split('/').filter(Boolean);
    let acc = '';
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      out.add(acc);
    }
  }
  return out;
}

function markWorkspaceSaved(filesMap = graph.toFilesMap(), { updateHeadFolders = false } = {}) {
  const curFoldersSig = getFoldersSignature(graph.folders);
  savedBaselineFiles = { ...filesMap };
  savedBaselineFoldersSig = curFoldersSig;
  if (updateHeadFolders) {
    headCommitFoldersSig = curFoldersSig;
  }
  const activeWs = getActiveWorkspaceRecord();
  if (activeWs) {
    activeWs.savedBaselineFiles = { ...filesMap };
    activeWs.savedBaselineFoldersSig = curFoldersSig;
    if (updateHeadFolders) activeWs.headCommitFoldersSig = curFoldersSig;
    activeWs.isUnsaved = false;
  }
  renderWorkspaceSelect(filesMap);
  syncBeforeUnloadGuard(filesMap);
}

function isWorkspaceFilesSaved(filesMap = graph.toFilesMap()) {
  const curFoldersSig = getFoldersSignature(graph.folders);
  if (git.head && git.commits.length > 0) {
    const latest = git.commits.find(c => c.sha === git.head);
    if (latest && areFilesMapsEqual(latest.files, filesMap) && curFoldersSig === headCommitFoldersSig) {
      return true;
    }
  }
  if (savedBaselineFiles && areFilesMapsEqual(savedBaselineFiles, filesMap) && curFoldersSig === savedBaselineFoldersSig) {
    return true;
  }
  return false;
}

function hasUnappliedInputDrafts() {
  const gitMsgEl = document.getElementById('git-msg-input');
  if (gitMsgEl && gitMsgEl.value.trim().length > 0) return true;

  const promptDlg = document.getElementById('prompt-dialog');
  if (promptDlg?.open) {
    const promptInp = document.getElementById('prompt-dialog-input');
    if (promptInp && promptInp.value.trim().length > 0) return true;
  }

  const inspNode = graph.inspectedId ? graph.nodes.get(graph.inspectedId) : null;
  if (inspNode) {
    const newContentEl = document.getElementById('new-content-input');
    if (newContentEl && newContentEl.value.length > 0) return true;

    const inspNameEl = document.getElementById('insp-name');
    if (inspNameEl) {
      const nextName = clampFsName(inspNameEl.value, '');
      if (nextName && nextName !== inspNode.name) return true;
    }

    const inspFolderEl = document.getElementById('insp-folder');
    if (inspFolderEl && clampFolderPath(inspFolderEl.value) !== (inspNode.folder || '')) {
      return true;
    }

    const inspBody = document.getElementById('inspector-body');
    if (inspBody) {
      const rawTa = inspBody.querySelector('.raw-textarea');
      if (rawTa && rawTa.value !== rawTa.defaultValue) return true;
      for (const rowInp of inspBody.querySelectorAll('.row-text-input')) {
        if (rowInp.value !== rowInp.defaultValue) return true;
      }
    }
  }
  return false;
}

function hasUnsavedProgress(filesMap = null) {
  if (pendingDiskSyncCount > 0 || pendingVersionIdbCount > 0) return true;
  if (hasUnappliedInputDrafts()) return true;
  const map = filesMap || graph.toFilesMap();
  if (!isWorkspaceFilesSaved(map)) return true;
  return workspaces.some(ws => ws.id !== activeWorkspaceId && Boolean(ws.isUnsaved));
}

function handleBeforeUnload(e) {
  if (!hasUnsavedProgress()) return;
  e.preventDefault();
  e.returnValue = '';
  return '';
}

function syncBeforeUnloadGuard(filesMap = null) {
  const unsaved = hasUnsavedProgress(filesMap);
  if (unsaved && !isBeforeUnloadArmed) {
    window.addEventListener('beforeunload', handleBeforeUnload);
    isBeforeUnloadArmed = true;
  } else if (!unsaved && isBeforeUnloadArmed) {
    window.removeEventListener('beforeunload', handleBeforeUnload);
    isBeforeUnloadArmed = false;
  }
  const shell = document.getElementById('app-shell');
  if (shell) shell.dataset.unsaved = unsaved ? 'true' : 'false';
}

function renderWorkspaceSelect(filesMap = null) {
  const sel = document.getElementById('workspace-select');
  if (!sel || !workspaces.length) return;
  const map = filesMap || graph.toFilesMap();
  const activeUnsaved = !isWorkspaceFilesSaved(map);
  const opts = [];
  for (const ws of workspaces) {
    const opt = document.createElement('option');
    opt.value = ws.id;
    const isDirty = ws.id === activeWorkspaceId ? activeUnsaved : Boolean(ws.isUnsaved);
    const prefix = ws.kind === 'disk' ? 'Disk: ' : '';
    opt.textContent = `${prefix}${ws.name}${isDirty ? ' •' : ''}`;
    if (ws.id === activeWorkspaceId) opt.selected = true;
    opts.push(opt);
  }
  const newOpt = document.createElement('option');
  newOpt.value = '__new_workspace__';
  newOpt.textContent = '+ New Workspace…';
  opts.push(newOpt);
  sel.replaceChildren(...opts);
  sel.value = activeWorkspaceId;
}

function commitPendingInspectorInputsBeforeSwitch() {
  const activeEl = document.activeElement;
  if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
    activeEl.blur();
  }
  const newContentEl = document.getElementById('new-content-input');
  if (newContentEl) newContentEl.value = '';
  const gitMsgEl = document.getElementById('git-msg-input');
  if (gitMsgEl) gitMsgEl.value = '';
  const filterEl = document.getElementById('insp-filter');
  if (filterEl) filterEl.value = '';
  inspectorFilter = '';
}

function captureActiveWorkspaceSnapshot(precomputedFilesMap = null) {
  const ws = getActiveWorkspaceRecord();
  if (!ws) return null;
  const filesMap = precomputedFilesMap || graph.toFilesMap();
  ws.filesMap = filesMap;
  ws.folders = Array.from(graph.folders);
  ws.commits = [...git.commits];
  ws.head = git.head;
  if (ws.kind === 'disk' && git.dirHandle) {
    ws.dirHandle = git.dirHandle;
  }
  ws.knownDiskPaths = Array.from(git.knownDiskPaths || []);
  ws.savedBaselineFiles = savedBaselineFiles ? { ...savedBaselineFiles } : null;
  ws.savedBaselineFoldersSig = savedBaselineFoldersSig;
  ws.headCommitFoldersSig = headCommitFoldersSig;
  ws.isUnsaved = !isWorkspaceFilesSaved(filesMap);
  if (renderer) {
    ws.camera = { panX: renderer.pan.x, panY: renderer.pan.y, zoom: renderer.zoom };
  }
  workspaceSessionRuntime.set(ws.id, {
    undoStack: [...graph.undoStack],
    redoStack: [...graph.redoStack],
    gitObjects: new Map(git.objects),
    collapsedFolders: new Set(collapsedFolders)
  });
  return filesMap;
}

async function loadWorkspaceIntoEngine(ws, { freshHandle = null, requestPerm = false, preloadedDiskData = null } = {}) {
  if (!ws) return;
  activeWorkspaceId = ws.id;
  let activeHandle = null;

  if (ws.kind === 'disk') {
    const candidateHandle = freshHandle || ws.dirHandle;
    if (candidateHandle) {
      let perm = 'granted';
      try {
        if (!freshHandle && typeof candidateHandle.queryPermission === 'function') {
          perm = await candidateHandle.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted' && requestPerm && typeof candidateHandle.requestPermission === 'function') {
            perm = await candidateHandle.requestPermission({ mode: 'readwrite' });
          }
        }
      } catch (_) {
        perm = freshHandle ? 'granted' : 'prompt';
      }
      if (perm === 'granted') {
        activeHandle = candidateHandle;
        ws.dirHandle = candidateHandle;
        try {
          const diskData = preloadedDiskData || await readWorkspaceFromDirectory(candidateHandle);
          ws.filesMap = diskData.filesMap;
          ws.folders = diskData.folders;
          ws.knownDiskPaths = Object.keys(diskData.filesMap);
        } catch (err) {
          console.warn('Failed reading disk workspace directory:', err);
        }
      }
    }
  }

  const rt = workspaceSessionRuntime.get(ws.id);
  git.dirHandle = null; // Hold null during load/initial baseline commit so reading never triggers gratuitous rewrites
  git.commits = Array.isArray(ws.commits) ? [...ws.commits] : [];
  git.head = ws.head || (git.commits[0]?.sha ?? null);
  git.objects = rt?.gitObjects ? new Map(rt.gitObjects) : new Map();
  git.knownDiskPaths = new Set(ws.knownDiskPaths || Object.keys(ws.filesMap || {}));

  graph.loadFromFilesMap(ws.filesMap || {});
  for (const f of (ws.folders || [])) {
    graph.addFolderHierarchy(f);
  }
  graph.undoStack = rt?.undoStack ? [...rt.undoStack] : [];
  graph.redoStack = rt?.redoStack ? [...rt.redoStack] : [];

  collapsedFolders = rt?.collapsedFolders ? new Set(rt.collapsedFolders) : new Set();
  selectedRowIndices.clear();
  allRowsVirtualSelected = false;
  lastRenderedInspectedId = null;
  lastClickedRowIndex = -1;
  selectedGitSha = git.head;

  const loadedFiles = graph.toFilesMap();
  if (ws.kind === 'disk' && activeHandle) {
    if (git.commits.length === 0 && Object.keys(loadedFiles).length > 0) {
      await git.commit(loadedFiles, `Opened folder "${ws.name}"`);
      ws.commits = [...git.commits];
      ws.head = git.head;
      const fSig = getFoldersSignature(graph.folders);
      ws.headCommitFoldersSig = fSig;
      ws.savedBaselineFiles = { ...loadedFiles };
      ws.savedBaselineFoldersSig = fSig;
      ws.isUnsaved = false;
    } else if (ws.savedBaselineFiles === null) {
      const fSig = getFoldersSignature(graph.folders);
      ws.savedBaselineFiles = { ...loadedFiles };
      ws.savedBaselineFoldersSig = fSig;
      if (git.commits.length === 0) ws.headCommitFoldersSig = fSig;
      ws.isUnsaved = false;
    }
    git.dirHandle = activeHandle;
    git.knownDiskPaths = new Set(Object.keys(loadedFiles));
  }

  savedBaselineFiles = ws.savedBaselineFiles ? { ...ws.savedBaselineFiles } : null;
  savedBaselineFoldersSig = ws.savedBaselineFoldersSig ?? '';
  headCommitFoldersSig = ws.headCommitFoldersSig ?? '';
}

async function switchToWorkspace(targetId, { freshHandle = null, requestPerm = false, preloadedDiskData = null } = {}) {
  const targetWs = workspaces.find(w => w.id === targetId);
  if (!targetWs) return false;
  commitPendingInspectorInputsBeforeSwitch();
  if (activeWorkspaceId && activeWorkspaceId !== targetWs.id) {
    captureActiveWorkspaceSnapshot();
  }
  await loadWorkspaceIntoEngine(targetWs, { freshHandle, requestPerm, preloadedDiskData });
  refreshAllUI({ skipDiskWrite: true });
  if (renderer) {
    if (targetWs.camera && Number.isFinite(targetWs.camera.zoom)) {
      renderer.pan.x = targetWs.camera.panX;
      renderer.pan.y = targetWs.camera.panY;
      renderer.zoom = targetWs.camera.zoom;
      updateStatsBar();
      renderer.requestRender();
    } else {
      renderer.fitView();
    }
  }
  const label = targetWs.kind === 'disk' ? `Disk folder "${targetWs.name}"` : `workspace "${targetWs.name}"`;
  setStatus(`Switched to ${label} (${graph.nodes.size} node${graph.nodes.size === 1 ? '' : 's'}).`);
  return true;
}

function createNewBrowserWorkspace(name) {
  commitPendingInspectorInputsBeforeSwitch();
  captureActiveWorkspaceSnapshot();
  const ws = normalizeStoredWorkspace({
    id: mintWorkspaceId(),
    name: clampFsName(name, `Workspace ${workspaces.length + 1}`),
    kind: 'browser',
    dirHandle: null,
    filesMap: {},
    folders: [],
    commits: [],
    head: null,
    knownDiskPaths: [],
    savedBaselineFiles: {},
    savedBaselineFoldersSig: '',
    headCommitFoldersSig: '',
    isUnsaved: false,
    camera: null
  });
  workspaces.push(ws);
  return ws;
}

async function openDiskFolderWorkspace(handle) {
  commitPendingInspectorInputsBeforeSwitch();
  captureActiveWorkspaceSnapshot();

  // Reuse existing workspace slot if this exact disk directory is already registered
  for (const ws of workspaces) {
    if (ws.kind === 'disk' && ws.dirHandle && typeof ws.dirHandle.isSameEntry === 'function') {
      try {
        if (await ws.dirHandle.isSameEntry(handle)) {
          ws.dirHandle = handle;
          await switchToWorkspace(ws.id, { freshHandle: handle, requestPerm: false });
          return ws;
        }
      } catch (_) {}
    }
  }

  // Otherwise create a brand-new isolated workspace for this Disk Folder (zero merging with previous workspace)
  const diskData = await readWorkspaceFromDirectory(handle);
  const fSig = getFoldersSignature(diskData.folders);
  const ws = normalizeStoredWorkspace({
    id: mintWorkspaceId(),
    name: clampFsName(handle.name || 'Disk Folder', 'Disk Folder'),
    kind: 'disk',
    dirHandle: handle,
    filesMap: diskData.filesMap,
    folders: diskData.folders,
    commits: [],
    head: null,
    knownDiskPaths: Object.keys(diskData.filesMap),
    savedBaselineFiles: { ...diskData.filesMap },
    savedBaselineFoldersSig: fSig,
    headCommitFoldersSig: fSig,
    isUnsaved: false,
    camera: null
  });
  workspaces.push(ws);
  await switchToWorkspace(ws.id, { freshHandle: handle, requestPerm: false, preloadedDiskData: diskData });
  const fileCount = Object.keys(diskData.filesMap).length;
  setStatus(
    fileCount > 0
      ? `Opened disk folder "${ws.name}" in its own workspace (${fileCount} .txt node file${fileCount === 1 ? '' : 's'}).`
      : `Opened empty disk folder "${ws.name}" as a clean new workspace.`
  );
  return ws;
}

// Populate all inline [data-icon] slots with Android Material standard SVGs
function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const k = el.getAttribute('data-icon');
    if (ICONS[k]) el.innerHTML = ICONS[k];
  }
}

function setStatus(msg) {
  const el = document.getElementById('status-msg');
  if (el) el.textContent = msg;
}

function getAvailableFolders() {
  const set = new Set();
  for (const f of graph.folders) {
    if (f) set.add(f);
  }
  for (const n of graph.nodes.values()) {
    if (n.folder) set.add(n.folder);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function syncFolderDatalist() {
  const dl = document.getElementById('all-folders-datalist');
  if (!dl) return;
  dl.innerHTML = '';
  for (const f of getAvailableFolders()) {
    const opt = document.createElement('option');
    opt.value = f;
    dl.appendChild(opt);
  }
}

// Synchronizes Right Inspector Panel highlight color with inspected node's canvas rim color (amber when selected, cyan when inspected-only)
function syncInspectorTheme() {
  const panel = document.getElementById('inspector-panel');
  if (!panel) return;
  const isCyan = Boolean(graph.inspectedId && !graph.selectedIds.has(graph.inspectedId));
  panel.classList.toggle('insp-theme-cyan', isCyan);
}

function updateStatsBar() {
  const onCanvasCount = Array.from(graph.nodes.values()).filter(n => n.onCanvas).length;
  const totalCount = graph.nodes.size;
  const zoomPct = renderer ? Math.round(renderer.zoom * 100) : 100;

  const statsEl = document.getElementById('status-stats');
  if (statsEl) {
    statsEl.textContent = `${onCanvasCount}/${totalCount} nodes on canvas · ${graph.selectedIds.size} selected · Zoom ${zoomPct}%`;
  }

  document.getElementById('btn-undo').disabled = graph.undoStack.length === 0;
  document.getElementById('btn-redo').disabled = graph.redoStack.length === 0;
  document.getElementById('btn-duplicate').disabled = graph.selectedIds.size === 0;
  syncInspectorTheme();
}

function applyUiDprStep(nextStep, { scaleCanvasZoom = true, save = true } = {}) {
  const prevScale = activeUiDpr / BASE_NATIVE_DPR;
  activeUiDpr = DPR_STEPS.includes(nextStep) ? nextStep : nearestDprStep(nextStep);
  const nextScale = activeUiDpr / BASE_NATIVE_DPR;
  document.documentElement.style.setProperty('--ui-scale', nextScale.toFixed(4));

  const dpiBtn = document.getElementById('dpi-badge');
  if (dpiBtn) dpiBtn.textContent = formatDprLabel(activeUiDpr);

  if (renderer) {
    if (scaleCanvasZoom && Math.abs(nextScale - prevScale) > 1e-4) {
      const cssW = renderer.canvas.clientWidth || 900;
      const cssH = renderer.canvas.clientHeight || 650;
      const cx = cssW * 0.5;
      const cy = cssH * 0.5;
      const wx = (cx - renderer.pan.x) / renderer.zoom;
      const wy = (cy - renderer.pan.y) / renderer.zoom;
      const nextZoom = Math.max(0.22, Math.min(4.0, renderer.zoom * (nextScale / prevScale)));
      renderer.zoom = nextZoom;
      renderer.pan.x = cx - wx * nextZoom;
      renderer.pan.y = cy - wy * nextZoom;
    }
    renderer.setUserDpr(activeUiDpr);
    updateStatsBar();
  }
  if (save) persistWorkspace();
}

// Persist all isolated workspaces to IndexedDB + sync active mounted disk directory if applicable
function persistWorkspace(precomputedFilesMap = null, { skipDiskWrite = false } = {}) {
  const filesMap = captureActiveWorkspaceSnapshot(precomputedFilesMap) || graph.toFilesMap();
  const activeWsAtCall = getActiveWorkspaceRecord();
  const payload = {
    schemaVersion: 2,
    activeWorkspaceId,
    uiDpr: activeUiDpr,
    workspaces
  };
  const idbPromise = saveStateIDB(payload);
  if (!skipDiskWrite && git.dirHandle && activeWsAtCall) {
    const targetWsId = activeWsAtCall.id;
    const syncedFoldersSig = getFoldersSignature(graph.folders);
    pendingDiskSyncCount++;
    syncBeforeUnloadGuard(filesMap);
    git.syncWorkingFilesToDisk(filesMap).then((ok) => {
      if (ok) {
        const ws = workspaces.find(w => w.id === targetWsId);
        if (ws) {
          ws.knownDiskPaths = Object.keys(filesMap);
          ws.savedBaselineFiles = { ...filesMap };
          ws.savedBaselineFoldersSig = syncedFoldersSig;
          ws.isUnsaved = !areFilesMapsEqual(ws.savedBaselineFiles, ws.filesMap);
        }
        if (activeWorkspaceId === targetWsId) {
          savedBaselineFiles = { ...filesMap };
          savedBaselineFoldersSig = syncedFoldersSig;
        }
      }
    }).finally(() => {
      pendingDiskSyncCount = Math.max(0, pendingDiskSyncCount - 1);
      updateGitIndicators();
    });
  }
  updateGitIndicators(filesMap);
  return idbPromise;
}

function updateGitIndicators(filesMap = graph.toFilesMap()) {
  document.getElementById('git-count').textContent = String(git.commits.length);
  const headEl = document.getElementById('git-head-label');
  const dirtyEl = document.getElementById('git-dirty-badge');
  const activeWs = getActiveWorkspaceRecord();
  if (activeWs) {
    activeWs.isUnsaved = !isWorkspaceFilesSaved(filesMap);
  }
  renderWorkspaceSelect(filesMap);

  if (!git.head || !git.commits.length) {
    headEl.textContent = 'current: none';
    const isCleanUntouched = isWorkspaceFilesSaved(filesMap);
    dirtyEl.textContent = isCleanUntouched ? 'saved' : 'unsaved';
    dirtyEl.style.color = isCleanUntouched ? 'var(--on-green)' : 'var(--accent)';
    dirtyEl.title = isCleanUntouched
      ? (git.dirHandle ? 'Synced to mounted disk folder' : 'Clean workspace — no unsaved changes')
      : 'Unsaved progress — save a New Version or Export .txt before leaving';
    syncBeforeUnloadGuard(filesMap);
    return;
  }
  const latest = git.commits.find(c => c.sha === git.head);
  headEl.textContent = `current: ${git.head.slice(0, 7)}`;
  const isVersionClean = Boolean(
    latest &&
    areFilesMapsEqual(latest.files, filesMap) &&
    getFoldersSignature(graph.folders) === headCommitFoldersSig
  );
  dirtyEl.textContent = isVersionClean ? 'saved' : 'modified';
  dirtyEl.style.color = isVersionClean ? 'var(--on-green)' : 'var(--accent)';
  if (isVersionClean) {
    dirtyEl.title = 'All changes saved to current version';
  } else if (isWorkspaceFilesSaved(filesMap)) {
    dirtyEl.title = 'Exported / synced to disk (differs from current version snapshot)';
  } else {
    dirtyEl.title = 'Unsaved progress — save a New Version or Export .txt before leaving';
  }
  syncBeforeUnloadGuard(filesMap);
}

function refreshAllUI({ keepInspectorInputs = false, skipDiskWrite = false } = {}) {
  syncFolderDatalist();
  renderFileTree();
  renderInspector(keepInspectorInputs);
  updateStatsBar();
  persistWorkspace(null, { skipDiskWrite });
  if (renderer) renderer.requestRender();
}

// ============================================================================
// Non-Blocking Modal Prompt Dialog (Modern Web Guidance <dialog>)
// ============================================================================
function syncPromptModeButtons(mode) {
  promptSelectedMode = mode === 'superposition' ? 'superposition' : 'tensor';
  const btnT = document.getElementById('prompt-mode-tensor');
  const btnS = document.getElementById('prompt-mode-superposition');
  if (btnT) btnT.setAttribute('aria-pressed', String(promptSelectedMode === 'tensor'));
  if (btnS) btnS.setAttribute('aria-pressed', String(promptSelectedMode === 'superposition'));
}

function openPromptDialog({ title, label, defaultValue = '', folderValue = '', showFolder = false, showMode = false, modeValue = 'tensor' }, onConfirm) {
  syncFolderDatalist();
  const dlg = document.getElementById('prompt-dialog');
  document.getElementById('prompt-dialog-title').textContent = title;
  document.getElementById('prompt-dialog-label').textContent = label;
  const inp = document.getElementById('prompt-dialog-input');
  const fWrap = document.getElementById('prompt-folder-wrap');
  const fInp = document.getElementById('prompt-dialog-folder');
  const mWrap = document.getElementById('prompt-mode-wrap');
  inp.value = String(defaultValue || '').slice(0, MAX_FS_NAME_LEN);
  fInp.value = String(folderValue || '').slice(0, MAX_FS_NAME_LEN);
  fWrap.style.display = showFolder ? 'flex' : 'none';
  if (mWrap) mWrap.style.display = showMode ? 'flex' : 'none';
  syncPromptModeButtons(modeValue);
  promptCallback = onConfirm;
  dlg.returnValue = '';
  dlg.showModal();
  syncBeforeUnloadGuard();
  inp.focus();
  inp.select();
}

// Destructive Tensor <-> Superposition switch guard: only warns for nodes already wired into the graph.
let modeConfirmCallback = null;
function requestNodeModeChange(nodeIds, targetMode, onApplied) {
  const ids = Array.from(nodeIds || []);
  const preview = graph.previewNodeModeChange(ids, targetMode);
  if (!preview.changed) return;
  const apply = () => {
    const res = graph.setNodeMode(ids, preview.mode);
    if (res.changed) onApplied(res);
  };
  if (!preview.atRisk.length) { apply(); return; }

  const toSuper = preview.mode === 'superposition';
  const modeLabel = toSuper ? 'Superposition (⊕)' : 'Tensor (⊗)';
  const fromLabel = toSuper ? 'Tensor (⊗)' : 'Superposition (⊕)';
  const risk = preview.atRisk;
  const sum = key => preview.affected.reduce((t, a) => t + (typeof a[key] === 'boolean' ? (a[key] ? 1 : 0) : a[key]), 0);
  const downstream = preview.uniqueDownstream;
  const resetStates = sum('resetStates');
  const droppedInputs = sum('droppedInputs');
  const plainOff = sum('plainViewOff');

  document.getElementById('mode-confirm-title').textContent = `Switch to ${toSuper ? 'Superposition' : 'Tensor'} mode?`;
  document.getElementById('mode-confirm-lead').textContent = risk.length === 1
    ? `"${risk[0].name}" is already connected. Switching it from ${fromLabel} to ${modeLabel} is destructive:`
    : `${risk.length} selected nodes are already connected. Switching them from ${fromLabel} to ${modeLabel} is destructive:`;
  const its = risk.length === 1 ? 'Its' : 'Their';
  const items = [
    toSuper
      ? `${its} output changes from every combination of the inputs to the inputs joined end-to-end.`
      : `${its} output changes from the inputs joined end-to-end to every combination of the inputs.`
  ];
  if (downstream > 0) {
    items.push(downstream === 1
      ? `1 node using ${its.toLowerCase()} output will be recalculated, and its ON/OFF choices may no longer match.`
      : `${downstream} nodes using ${its.toLowerCase()} output will be recalculated, and their ON/OFF choices may no longer match.`);
  }
  if (resetStates > 0) items.push(`${resetStates} entr${resetStates === 1 ? 'y' : 'ies'} switched OFF will be reset to ON.`);
  if (droppedInputs > 0) items.push(`Tensor mode takes at most 3 inputs: ${droppedInputs} extra connection${droppedInputs === 1 ? '' : 's'} will be removed.`);
  if (plainOff > 0) items.push('Plain View will be turned off.');
  const list = document.getElementById('mode-confirm-list');
  list.replaceChildren(...items.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  document.getElementById('mode-confirm-ok').textContent = `Switch to ${toSuper ? 'Superposition' : 'Tensor'}`;

  const dlg = document.getElementById('mode-confirm-dialog');
  modeConfirmCallback = apply;
  dlg.returnValue = '';
  dlg.showModal();
  document.getElementById('mode-confirm-cancel').focus();
}

function setupDialogs() {
  // Fallback for <dialog closedby="any"> where browser lacks closedBy property
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, d) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
      let downOut = false;
      d.addEventListener('pointerdown', e => { downOut = outside(e, d); });
      d.addEventListener('pointerup', e => { if (downOut && outside(e, d)) d.close(); });
    }
  }

  document.getElementById('prompt-mode-tensor')?.addEventListener('click', () => syncPromptModeButtons('tensor'));
  document.getElementById('prompt-mode-superposition')?.addEventListener('click', () => syncPromptModeButtons('superposition'));

  const mDlg = document.getElementById('mode-confirm-dialog');
  mDlg.addEventListener('close', () => {
    const cb = modeConfirmCallback;
    modeConfirmCallback = null;
    const ok = mDlg.returnValue === 'ok';
    mDlg.returnValue = '';
    if (ok && cb) cb();
    else setStatus('Mode switch cancelled.');
  });

  const pDlg = document.getElementById('prompt-dialog');
  pDlg.addEventListener('close', () => {
    const rv = pDlg.returnValue;
    pDlg.returnValue = '';
    if (rv === 'ok' && promptCallback) {
      const rawVal = document.getElementById('prompt-dialog-input').value.trim();
      const val = rawVal.slice(0, MAX_FS_NAME_LEN);
      const folder = clampFolderPath(document.getElementById('prompt-dialog-folder').value);
      const chosenMode = promptSelectedMode;
      const cb = promptCallback;
      promptCallback = null;
      if (val) cb(val, folder, chosenMode);
    } else {
      promptCallback = null;
    }
    syncBeforeUnloadGuard();
  });
}

// ============================================================================
// Left Panel: Hierarchical Plain-Text .txt Node File Tree + Drag & Drop
// ============================================================================
function buildTreeStructure() {
  const root = { folders: new Map(), nodes: [] };
  const ensureFolder = (path) => {
    const parts = path.split('/').filter(Boolean);
    let cur = root;
    let curPath = '';
    for (const p of parts) {
      curPath = curPath ? `${curPath}/${p}` : p;
      if (!cur.folders.has(p)) {
        cur.folders.set(p, { name: p, path: curPath, folders: new Map(), nodes: [] });
      }
      cur = cur.folders.get(p);
    }
    return cur;
  };

  for (const f of graph.folders) ensureFolder(f);
  for (const node of graph.nodes.values()) {
    if (node.folder) ensureFolder(node.folder).nodes.push(node);
    else root.nodes.push(node);
  }
  return root;
}

function renderFileTree() {
  const container = document.getElementById('file-tree');
  container.innerHTML = '';
  const tree = buildTreeStructure();

  const renderNodeRow = (node, parentEl) => {
    const row = document.createElement('div');
    row.className = 'tree-item' +
      (graph.selectedIds.has(node.id) ? ' selected' : '') +
      (graph.inspectedId === node.id ? ' inspected' : '');
    row.setAttribute('role', 'treeitem');
    row.draggable = true;
    row.title = `${nodeFilePath(node)} — Drag onto canvas to place or duplicate`;

    const isSuper = node.mode === 'superposition';
    const rank = node.tensor?.rank || 0;
    const srcDims = node.tensor?.sourceDims || [];
    const shapeBadge = isSuper
      ? (srcDims.length >= 2 ? srcDims.join('+') : `${node.tensor?.activeCount ?? 0}/${getNodeTotalRows(node)}`)
      : (rank >= 2
        ? node.tensor.dims.join('×')
        : `${node.tensor?.activeCount ?? 0}/${getNodeTotalRows(node)}`);
    const shortId = node.id.replace(/^nd_/, '#').slice(0, 6);

    const treeIcon = isSuper
      ? ICONS.superposition
      : (rank === 3 ? ICONS.cube : rank === 2 ? ICONS.square2d : ICONS.fileTxt);
    row.innerHTML = `
      <div class="tree-item-main">
        <span class="tree-dot ${node.onCanvas ? 'on-canvas' : ''}" title="${node.onCanvas ? 'Placed on canvas (drag to duplicate)' : 'Off-canvas .txt file (drag to place)'}"></span>
        <span class="tree-icon">${treeIcon}</span>
        <span class="tree-name"></span>
        <span class="tree-id"></span>
      </div>
      <div class="tree-meta">
        <span>${shapeBadge}</span>
        <button type="button" class="mini-btn btn-tree-dup" title="Duplicate Node (${node.id})" aria-label="Duplicate ${node.name}">${ICONS.copy}</button>
        <button type="button" class="mini-btn btn-tree-del" title="Delete .txt Node" aria-label="Delete ${node.name}">${ICONS.trash}</button>
      </div>
    `;
    row.querySelector('.tree-name').textContent = `${node.name}.txt`;
    row.querySelector('.tree-id').textContent = shortId;

    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', node.id);
      e.dataTransfer.effectAllowed = 'copyMove';
    });

    row.addEventListener('click', (e) => {
      if (e.target.closest('.mini-btn')) return;
      const isSingleSelect = !e.shiftKey && !e.ctrlKey && !e.metaKey;
      if (isSingleSelect) graph.selectedIds.clear();
      graph.selectedIds.add(node.id);
      graph.bringToFront(node.id);
      if (isSingleSelect && graph.inspectedId && graph.inspectedId !== node.id) {
        graph.inspectedId = node.id;
        renderInspector(false);
      }
      if (node.onCanvas && renderer) {
        renderer.requestRender();
      }
      renderFileTree();
      updateStatsBar();
    });

    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('.mini-btn')) return;
      if (!node.onCanvas) {
        graph.pushUndo();
        node.onCanvas = true;
        graph.evaluateAll();
        graph.placeWithoutCollision(node, node.x, node.y);
      }
      graph.bringToFront(node.id);
      graph.selectedIds.clear();
      graph.selectedIds.add(node.id);
      openInspector(node.id);
    });

    row.querySelector('.btn-tree-dup').addEventListener('click', (e) => {
      e.stopPropagation();
      const created = graph.duplicateNodesByIds([node.id], 42, 42);
      if (created.length) {
        setStatus(`Duplicated "${node.name}" -> new unique ID ${created[0].id}`);
        refreshAllUI();
      }
    });

    row.querySelector('.btn-tree-del').addEventListener('click', (e) => {
      e.stopPropagation();
      graph.deleteNodeById(node.id);
      setStatus(`Deleted ${node.name} (${node.id})`);
      refreshAllUI();
    });

    parentEl.appendChild(row);
  };

  const renderFolder = (folderObj, parentEl) => {
    const isCollapsed = collapsedFolders.has(folderObj.path);
    const hdr = document.createElement('div');
    hdr.className = 'tree-folder-hdr';
    hdr.innerHTML = `
      <div class="tree-folder-left">
        <span>${isCollapsed ? ICONS.chevronRight : ICONS.chevronDown}</span>
        <span>${isCollapsed ? ICONS.folder : ICONS.folderOpen}</span>
        <span class="folder-title"></span>
      </div>
      <div class="toolbar-group">
        <button type="button" class="mini-btn btn-rename-folder" title="Rename folder ${folderObj.path}" aria-label="Rename folder ${folderObj.path}">${ICONS.pen}</button>
        <button type="button" class="mini-btn btn-add-in-folder" title="New .txt Node in ${folderObj.path}" aria-label="New node in ${folderObj.path}">${ICONS.add}</button>
      </div>
    `;
    hdr.querySelector('.folder-title').textContent = folderObj.name;

    hdr.addEventListener('click', (e) => {
      if (e.target.closest('.mini-btn')) return;
      if (isCollapsed) collapsedFolders.delete(folderObj.path);
      else collapsedFolders.add(folderObj.path);
      renderFileTree();
    });

    hdr.querySelector('.btn-rename-folder').addEventListener('click', (e) => {
      e.stopPropagation();
      openPromptDialog({
        title: 'Edit Folder Metadata',
        label: 'Folder Path',
        defaultValue: folderObj.path,
        showFolder: false
      }, (newPath) => {
        if (graph.renameFolder(folderObj.path, newPath)) {
          setStatus(`Renamed folder "${folderObj.path}" -> "${newPath}"`);
          refreshAllUI();
        }
      });
    });

    hdr.querySelector('.btn-add-in-folder').addEventListener('click', (e) => {
      e.stopPropagation();
      promptCreateNode(folderObj.path);
    });

    parentEl.appendChild(hdr);

    if (!isCollapsed) {
      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'tree-folder-children';
      const sortedSub = Array.from(folderObj.folders.values()).sort((a, b) => a.name.localeCompare(b.name));
      for (const sub of sortedSub) renderFolder(sub, childrenWrap);
      for (const n of folderObj.nodes) renderNodeRow(n, childrenWrap);
      parentEl.appendChild(childrenWrap);
    }
  };

  const topFolders = Array.from(tree.folders.values()).sort((a, b) => a.name.localeCompare(b.name));
  for (const f of topFolders) renderFolder(f, container);
  for (const n of tree.nodes) renderNodeRow(n, container);
}

function promptCreateNode(defaultFolder = '', worldPos = null, defaultMode = 'tensor') {
  openPromptDialog({
    title: 'Create Plain-Text Node (.txt)',
    label: 'Node Name (nodes are tracked by unique ID, duplicate names allowed)',
    defaultValue: `node ${graph.nodes.size + 1}`,
    folderValue: defaultFolder,
    showFolder: true,
    showMode: true,
    modeValue: defaultMode
  }, (name, folder, chosenMode) => {
    const pos = worldPos || (renderer
      ? renderer.screenToWorld(window.innerWidth * 0.48, window.innerHeight * 0.42)
      : { x: 200, y: 200 });
    const node = graph.createNode({
      name,
      folder,
      mode: chosenMode,
      x: pos.x - 75,
      y: pos.y - 30,
      onCanvas: true,
      items: []
    });
    graph.selectedIds.clear();
    graph.selectedIds.add(node.id);
    openInspector(node.id);
    document.getElementById('new-content-input')?.focus();
    const modeSuffix = node.mode === 'superposition' ? ' [Superposition mode]' : '';
    setStatus(`Created ${nodeFilePath(node)} (${node.id})${modeSuffix}`);
  });
}

// ============================================================================
// Right Side Panel: Double-Click Node Content Inspector (with Full Screen Mode)
// ============================================================================
function setInspectorFullscreen(nextFlag, { skipRender = false } = {}) {
  inspectorFullscreen = Boolean(nextFlag);
  const panel = document.getElementById('inspector-panel');
  const fsBtn = document.getElementById('btn-fullscreen-inspector');
  if (panel) panel.classList.toggle('is-fullscreen', inspectorFullscreen);
  if (fsBtn) {
    fsBtn.setAttribute('aria-pressed', String(inspectorFullscreen));
    fsBtn.classList.toggle('is-toggled', inspectorFullscreen);
    fsBtn.innerHTML = inspectorFullscreen ? ICONS.fullscreenExit : ICONS.fullscreen;
    fsBtn.title = inspectorFullscreen ? 'Exit Full Screen (Esc)' : 'Full Screen Right Panel';
  }
  const bgIds = ['left-panel', 'left-splitter', 'canvas-wrap', 'right-splitter'];
  for (const id of bgIds) {
    const el = document.getElementById(id);
    if (el) el.inert = inspectorFullscreen;
  }
  const topbarEl = document.querySelector('.topbar');
  const statusbarEl = document.querySelector('.statusbar');
  if (topbarEl) topbarEl.inert = inspectorFullscreen;
  if (statusbarEl) statusbarEl.inert = inspectorFullscreen;

  if (!skipRender && graph.inspectedId) {
    renderInspector(true);
  }
}

function openInspector(nodeId, { fullscreen = null } = {}) {
  if (!graph.nodes.has(nodeId)) return;
  if (graph.inspectedId !== nodeId) {
    selectedRowIndices.clear();
    allRowsVirtualSelected = false;
    lastClickedRowIndex = -1;
  }
  graph.inspectedId = nodeId;
  activeMatrixSlice = graph.nodes.get(nodeId)?.pageC || 0;
  document.getElementById('workspace').classList.remove('inspector-closed');
  if (fullscreen !== null) {
    setInspectorFullscreen(fullscreen, { skipRender: true });
  }
  refreshAllUI();
}

function closeInspector() {
  setInspectorFullscreen(false, { skipRender: true });
  graph.inspectedId = null;
  lastRenderedInspectedId = null;
  selectedRowIndices.clear();
  allRowsVirtualSelected = false;
  lastClickedRowIndex = -1;
  document.getElementById('workspace').classList.add('inspector-closed');
  renderFileTree();
  syncInspectorTheme();
  if (renderer) renderer.requestRender();
}

const MAX_FILTER_SCAN_ROWS = 250000;
function getVisibleRowIndices(node) {
  const q = inspectorFilter.trim().toLowerCase();
  const total = getNodeTotalRows(node);
  const out = [];
  const limit = q ? Math.min(total, MAX_FILTER_SCAN_ROWS) : Math.min(total, EAGER_MATERIALIZE_LIMIT);
  for (let i = 0; i < limit; i++) {
    const row = getNodeRowAt(node, i);
    if (row && (!q || row.text.toLowerCase().includes(q))) out.push(i);
  }
  return out;
}

function syncBulkSelectionBar(node, precomputedVisible = null) {
  const totalRows = getNodeTotalRows(node);
  const hasFilter = inspectorFilter.trim().length > 0;

  if (totalRows <= EAGER_MATERIALIZE_LIMIT || hasFilter) {
    allRowsVirtualSelected = false;
  }
  for (const idx of Array.from(selectedRowIndices)) {
    if (idx < 0 || idx >= totalRows) selectedRowIndices.delete(idx);
  }

  let visibleCount = totalRows;
  let visibleList = null;
  if (hasFilter) {
    visibleList = precomputedVisible || getVisibleRowIndices(node);
    visibleCount = visibleList.length;
  }

  const selCount = allRowsVirtualSelected ? totalRows : selectedRowIndices.size;

  const lineCountEl = document.getElementById('insp-line-count');
  if (lineCountEl) {
    const shownCount = hasFilter ? visibleCount : totalRows;
    const countStr = String(shownCount);
    lineCountEl.textContent = countStr;
    if (countStr.length <= 4) {
      lineCountEl.style.fontSize = '0.84rem';
      lineCountEl.style.letterSpacing = '0';
    } else if (countStr.length <= 6) {
      lineCountEl.style.fontSize = '0.70rem';
      lineCountEl.style.letterSpacing = '-0.02em';
    } else if (countStr.length <= 8) {
      lineCountEl.style.fontSize = '0.58rem';
      lineCountEl.style.letterSpacing = '-0.04em';
    } else {
      lineCountEl.style.fontSize = '0.50rem';
      lineCountEl.style.letterSpacing = '-0.05em';
    }
    const filterTrunc = hasFilter && totalRows > MAX_FILTER_SCAN_ROWS ? ` (scanned first ${MAX_FILTER_SCAN_ROWS.toLocaleString()})` : '';
    lineCountEl.title = hasFilter
      ? `${visibleCount.toLocaleString()} / ${totalRows.toLocaleString()} lines${filterTrunc}`
      : `${totalRows.toLocaleString()} ${totalRows === 1 ? 'line' : 'lines'}`;
  }

  const selAllCb = document.getElementById('insp-select-all');
  if (selAllCb) {
    if (allRowsVirtualSelected && !hasFilter) {
      selAllCb.checked = totalRows > 0;
      selAllCb.indeterminate = false;
    } else if (hasFilter) {
      const visSel = visibleList.filter(i => selectedRowIndices.has(i)).length;
      selAllCb.checked = visibleCount > 0 && visSel === visibleCount;
      selAllCb.indeterminate = visSel > 0 && visSel < visibleCount;
    } else {
      selAllCb.checked = totalRows > 0 && selectedRowIndices.size === totalRows;
      selAllCb.indeterminate = selectedRowIndices.size > 0 && selectedRowIndices.size < totalRows;
    }
  }

  document.getElementById('btn-all-on').textContent = selCount > 0 ? `ON (${selCount})` : 'All ON';
  document.getElementById('btn-all-off').textContent = selCount > 0 ? `OFF (${selCount})` : 'All OFF';
  document.getElementById('btn-invert-on').textContent = selCount > 0 ? `Invert (${selCount})` : 'Invert';

  const tensorCells = (node.tensor?.rank || 0) === 0 ? 0 : (node.tensor?.totalLogical || 0);
  const hasSelectedManual = allRowsVirtualSelected
    ? (node.manualRows?.length || 0) > 0
    : Array.from(selectedRowIndices).some(i => i >= tensorCells && Boolean(getNodeRowAt(node, i)?.manual));
  const delBtn = document.getElementById('btn-del-rows');
  if (delBtn) delBtn.disabled = !hasSelectedManual;
}

function renderInspector(keepInputs = false) {
  const ws = document.getElementById('workspace');
  const node = graph.inspectedId ? graph.nodes.get(graph.inspectedId) : null;
  if (!node) {
    if (inspectorFullscreen) setInspectorFullscreen(false, { skipRender: true });
    lastRenderedInspectedId = null;
    ws.classList.add('inspector-closed');
    return;
  }
  ws.classList.remove('inspector-closed');

  if (lastRenderedInspectedId !== node.id) {
    lastRenderedInspectedId = node.id;
    selectedRowIndices.clear();
    allRowsVirtualSelected = false;
    lastClickedRowIndex = -1;
    keepInputs = false;
  }

  document.getElementById('insp-header-title').textContent = `${node.name}.txt`;
  document.getElementById('insp-node-id').textContent = node.id;

  const isSuper = node.mode === 'superposition';
  const btnModeTensor = document.getElementById('btn-mode-tensor');
  const btnModeSuper = document.getElementById('btn-mode-superposition');
  if (btnModeTensor) btnModeTensor.setAttribute('aria-pressed', String(!isSuper));
  if (btnModeSuper) btnModeSuper.setAttribute('aria-pressed', String(isSuper));

  const joinInp = document.getElementById('insp-join');
  const preset = document.getElementById('insp-join-preset');
  if (joinInp) {
    joinInp.disabled = isSuper;
    joinInp.title = isSuper ? 'Join separator is only used in Tensor mode' : '';
  }
  if (preset) {
    preset.disabled = isSuper;
    preset.title = isSuper ? 'Join separator is only used in Tensor mode' : '';
  }

  if (!keepInputs) {
    document.getElementById('insp-name').value = node.name;
    document.getElementById('insp-folder').value = node.folder || '';
    document.getElementById('insp-join').value = node.joinSep ?? '';
    const known = ['', ' ', '_', '-', '/', ', '];
    preset.value = known.includes(node.joinSep ?? '') ? (node.joinSep ?? '') : '__custom__';
  }

  // Render draggable input ports summary (3 slots for Tensor mode; 2, 3, 4+ unbounded slots for Superposition mode!)
  const portsBox = document.getElementById('insp-ports');
  portsBox.innerHTML = '';
  let lastConnectedSlot = -1;
  for (let i = 0; i < (node.inputs?.length || 0); i++) {
    if (node.inputs[i]) lastConnectedSlot = i;
  }
  const displaySlotCount = isSuper
    ? Math.max(3, lastConnectedSlot + 2)
    : 3;
  const getSlotLabel = (s) => isSuper
    ? `Input ${s + 1} (Join ${s + 1})`
    : ['Input 1 (Dim A)', 'Input 2 (Dim B)', 'Input 3 (Dim C)'][s];

  const performSlotSwap = (fromSlot, toSlot) => {
    if (fromSlot === null || fromSlot === undefined || fromSlot === toSlot) return;
    if (graph.swapInputSlots(node.id, fromSlot, toSlot)) {
      setStatus(`Swapped ${getSlotLabel(fromSlot)} ↔ ${getSlotLabel(toSlot)} on ${node.name}`);
      refreshAllUI({ keepInspectorInputs: true });
    }
  };

  for (let s = 0; s < displaySlotCount; s++) {
    const srcId = node.inputs[s];
    const srcNode = srcId ? graph.nodes.get(srcId) : null;
    const slotLabel = getSlotLabel(s);
    const line = document.createElement('div');
    line.className = 'port-line';
    line.draggable = true;
    line.dataset.portSlot = String(s);
    line.title = 'Drag to reorder / swap input places';

    const grip = document.createElement('span');
    grip.className = 'port-grip';
    grip.innerHTML = ICONS.grip;

    const span = document.createElement('span');
    span.style.overflow = 'hidden';
    span.style.textOverflow = 'ellipsis';
    span.style.whiteSpace = 'nowrap';

    const actionSlot = document.createElement('span');
    actionSlot.style.display = 'inline-flex';
    actionSlot.style.justifyContent = 'flex-end';

    if (srcNode) {
      const srcActiveCount = srcNode.tensor?.activeCount ?? srcNode.activeOutputs.length;
      span.textContent = `${slotLabel}: ${srcNode.name} (${srcNode.id.slice(0, 7)}) [${srcActiveCount}]`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn';
      btn.title = 'Disconnect input wire';
      btn.innerHTML = ICONS.linkOff;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        graph.disconnectPort(node.id, s);
        setStatus(`Disconnected ${slotLabel} from ${node.name}`);
        refreshAllUI();
      });
      actionSlot.appendChild(btn);
    } else {
      span.style.color = 'var(--text-dim)';
      span.textContent = isSuper && s >= 3
        ? `${slotLabel}: — drag edge to join another node`
        : `${slotLabel}: — unconnected`;
    }

    // HTML5 Drag-and-Drop slot swapping
    line.addEventListener('dragstart', (e) => {
      draggedPortSlot = s;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(s));
    });
    line.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      line.classList.add('drag-over');
    });
    line.addEventListener('dragleave', () => {
      line.classList.remove('drag-over');
    });
    line.addEventListener('drop', (e) => {
      e.preventDefault();
      line.classList.remove('drag-over');
      const from = draggedPortSlot !== null ? draggedPortSlot : Number(e.dataTransfer.getData('text/plain'));
      draggedPortSlot = null;
      if (Number.isInteger(from)) performSlotSwap(from, s);
    });
    line.addEventListener('dragend', () => {
      draggedPortSlot = null;
      for (const el of portsBox.querySelectorAll('.port-line')) el.classList.remove('drag-over');
    });

    // Pointer-drag fallback so dragging works seamlessly even where HTML5 DnD is suppressed
    line.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      let startY = e.clientY;
      let pointerMoved = false;
      const onMove = (me) => {
        if (Math.abs(me.clientY - startY) < 5 && !pointerMoved) return;
        pointerMoved = true;
        for (const el of portsBox.querySelectorAll('.port-line')) el.classList.remove('drag-over');
        const over = document.elementFromPoint(me.clientX, me.clientY)?.closest('[data-port-slot]');
        if (over && portsBox.contains(over)) over.classList.add('drag-over');
      };
      const onUp = (ue) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        for (const el of portsBox.querySelectorAll('.port-line')) el.classList.remove('drag-over');
        if (!pointerMoved) return;
        const over = document.elementFromPoint(ue.clientX, ue.clientY)?.closest('[data-port-slot]');
        if (over && portsBox.contains(over)) {
          performSlotSwap(s, Number(over.dataset.portSlot));
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    line.append(grip, span, actionSlot);
    portsBox.appendChild(line);
  }

  syncInspectorTheme();

  const statLine = document.createElement('div');
  statLine.className = 'ports-stat-line';
  const rank = node.tensor?.rank || 0;
  const srcDims = node.tensor?.sourceDims || [];
  const rankDesc = isSuper
    ? (srcDims.length >= 2
      ? `Superposition (${srcDims.length} nodes: ${srcDims.join('+')})`
      : srcDims.length === 1
        ? `Superposition (1 node — connect 2+ nodes to join)`
        : 'Superposition (0 inputs — connect 2+ nodes to join)')
    : rank === 0
      ? 'Source Vector (1D)'
      : rank === 1
        ? '1D Derived Vector'
        : rank === 2
          ? `2D Paged Matrix (${node.tensor.dims.join('×')})`
          : `3D Paged Matrix (${node.tensor.dims.join('×')})`;
  const totalRows = getNodeTotalRows(node);
  const activeCount = node.tensor?.activeCount ?? 0;
  statLine.textContent = `${rankDesc} · ${activeCount.toLocaleString()} / ${totalRows.toLocaleString()} active`;
  portsBox.appendChild(statLine);

  // Sync tab states
  for (const b of document.querySelectorAll('.tab-btn')) {
    const active = b.dataset.tab === activeInspectorTab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  }

  const hasFilter = inspectorFilter.trim().length > 0;
  const filteredIndices = hasFilter ? getVisibleRowIndices(node) : null;

  document.getElementById('insp-bulk-bar').style.display = activeInspectorTab === 'raw' ? 'none' : 'flex';
  syncBulkSelectionBar(node, filteredIndices);

  const body = document.getElementById('inspector-body');
  const savedScrollTop = keepInputs ? body.scrollTop : 0;
  body.onscroll = null;
  body.innerHTML = '';

  if (activeInspectorTab === 'list') {
    renderInspectorList(node, body, filteredIndices, savedScrollTop);
  } else if (activeInspectorTab === 'matrix') {
    renderInspectorMatrix(node, body);
  } else {
    renderInspectorRawTxt(node, body);
  }
}

function renderInspectorList(node, body, precomputedFiltered = null, savedScrollTop = 0) {
  const q = inspectorFilter.trim().toLowerCase();
  const totalRows = getNodeTotalRows(node);
  const filtered = q ? (precomputedFiltered || getVisibleRowIndices(node)) : null;
  const count = filtered ? filtered.length : totalRows;

  if (count === 0) {
    const empty = document.createElement('div');
    empty.style.padding = '18px 12px';
    empty.style.color = 'var(--text-dim)';
    empty.style.fontSize = '0.81rem';
    empty.textContent = q ? 'No strings match current filter.' : 'No plain text rows yet — add one above.';
    body.appendChild(empty);
    return;
  }

  const isIdxSelected = (idx) => allRowsVirtualSelected || selectedRowIndices.has(idx);

  const handleRowSelection = (idx, e, fromCheckbox = false) => {
    if (allRowsVirtualSelected) {
      allRowsVirtualSelected = false;
      selectedRowIndices.clear();
    }
    if (e.shiftKey && lastClickedRowIndex >= 0) {
      const lo = Math.min(lastClickedRowIndex, idx);
      const hi = Math.max(lastClickedRowIndex, idx);
      if (!e.ctrlKey && !e.metaKey && !fromCheckbox) selectedRowIndices.clear();
      const rangeCap = Math.min(hi, lo + EAGER_MATERIALIZE_LIMIT);
      for (let k = lo; k <= rangeCap; k++) {
        if (!q || getNodeRowAt(node, k)?.text.toLowerCase().includes(q)) {
          selectedRowIndices.add(k);
        }
      }
    } else if (fromCheckbox || e.ctrlKey || e.metaKey) {
      if (selectedRowIndices.has(idx)) selectedRowIndices.delete(idx);
      else selectedRowIndices.add(idx);
      lastClickedRowIndex = idx;
    } else {
      if (selectedRowIndices.size === 1 && selectedRowIndices.has(idx)) {
        selectedRowIndices.clear();
      } else {
        selectedRowIndices.clear();
        selectedRowIndices.add(idx);
      }
      lastClickedRowIndex = idx;
    }
    syncBulkSelectionBar(node, filtered);
    for (const el of body.querySelectorAll('.content-row')) {
      const rIdx = Number(el.dataset.rowIdx);
      const sel = isIdxSelected(rIdx);
      el.classList.toggle('row-selected', sel);
      const cb = el.querySelector('.row-sel-cb');
      if (cb) cb.checked = sel;
    }
  };

  const buildRowEl = (idx) => {
    const row = getNodeRowAt(node, idx);
    if (!row) return null;
    const isSel = isIdxSelected(idx);
    const div = document.createElement('div');
    div.className = 'content-row' + (row.on ? '' : ' is-off') + (isSel ? ' row-selected' : '');
    div.dataset.rowIdx = String(idx);

    const lbl = document.createElement('label');
    lbl.className = 'state-switch-label';
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.setAttribute('switch', '');
    sw.checked = row.on;
    sw.setAttribute('aria-label', `Set ${row.text} state`);

    sw.addEventListener('change', () => {
      if (allRowsVirtualSelected) {
        graph.setAllRowsState(node.id, sw.checked);
        setStatus(`Set all ${totalRows.toLocaleString()} entries to ${sw.checked ? '1' : '0'}.`);
      } else if (selectedRowIndices.size > 1 && selectedRowIndices.has(idx)) {
        graph.setRowsState(node.id, selectedRowIndices, sw.checked);
        setStatus(`Set ${selectedRowIndices.size} selected entries to ${sw.checked ? '1' : '0'}.`);
      } else {
        graph.toggleRowState(node.id, idx);
      }
      refreshAllUI({ keepInspectorInputs: true });
    });
    lbl.appendChild(sw);

    const cbWrap = document.createElement('span');
    cbWrap.className = 'row-cb-cell';
    const selCb = document.createElement('input');
    selCb.type = 'checkbox';
    selCb.className = 'row-sel-cb';
    selCb.checked = isSel;
    selCb.setAttribute('aria-label', `Select ${row.text}`);
    selCb.addEventListener('click', (e) => {
      e.stopPropagation();
      handleRowSelection(idx, e, true);
    });
    cbWrap.addEventListener('click', (e) => {
      if (e.target === selCb) return;
      e.stopPropagation();
      selCb.checked = !selCb.checked;
      handleRowSelection(idx, e, true);
    });
    cbWrap.appendChild(selCb);

    let textEl;
    if (row.manual) {
      textEl = document.createElement('input');
      textEl.type = 'text';
      textEl.className = 'row-text-input';
      textEl.defaultValue = row.text;
      textEl.value = row.text;
      textEl.setAttribute('aria-label', `Edit row ${idx + 1}`);
      textEl.addEventListener('change', () => {
        textEl.defaultValue = textEl.value;
        graph.updateManualRowText(node.id, row.manualIndex, textEl.value);
        refreshAllUI({ keepInspectorInputs: true });
      });
    } else {
      textEl = document.createElement('span');
      textEl.className = 'row-text-display';
      textEl.textContent = row.text;
      textEl.title = row.text;
    }

    div.addEventListener('click', (e) => {
      if (e.target.closest('.state-switch-label') || e.target.closest('.row-text-input') || e.target.closest('.row-cb-cell')) return;
      handleRowSelection(idx, e, false);
    });

    div.append(lbl, cbWrap, textEl);
    return div;
  };

  // Direct DOM render for small lists (<= 160 rows)
  if (count <= 160) {
    const frag = document.createDocumentFragment();
    for (let pos = 0; pos < count; pos++) {
      const idx = filtered ? filtered[pos] : pos;
      const el = buildRowEl(idx);
      if (el) frag.appendChild(el);
    }
    body.appendChild(frag);
    if (savedScrollTop > 0) body.scrollTop = savedScrollTop;
    return;
  }

  // Scaled Virtual Scroller for large & multi-million-row tensors (e.g. 4096 × 4096 = 16,777,216 rows)
  const uiScale = activeUiDpr / BASE_NATIVE_DPR;
  const rowH = Math.max(20, Math.round(28 * uiScale));
  const MAX_SCROLL_PX = 8_000_000;
  const naturalHeight = count * rowH;
  const virtualHeight = Math.min(naturalHeight, MAX_SCROLL_PX);

  const spacer = document.createElement('div');
  spacer.style.position = 'relative';
  spacer.style.width = '100%';
  spacer.style.height = `${virtualHeight}px`;

  const win = document.createElement('div');
  win.style.position = 'absolute';
  win.style.left = '0';
  win.style.right = '0';
  win.style.top = '0';
  spacer.appendChild(win);
  body.appendChild(spacer);

  let renderedFirstPos = -1;
  let renderedCap = -1;

  const renderWindow = () => {
    const viewH = body.clientHeight || 560;
    const visibleRows = Math.max(12, Math.ceil(viewH / rowH));
    const renderCap = Math.min(count, visibleRows + 8);
    const scrollTop = Math.max(0, body.scrollTop);

    let firstPos = 0;
    let topPx = 0;
    if (naturalHeight <= MAX_SCROLL_PX) {
      firstPos = Math.max(0, Math.min(count - renderCap, Math.floor(scrollTop / rowH)));
      topPx = firstPos * rowH;
    } else {
      const maxScroll = Math.max(1, virtualHeight - viewH);
      const maxFirst = Math.max(0, count - visibleRows);
      const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
      firstPos = Math.max(0, Math.min(count - renderCap, Math.round(ratio * maxFirst)));
      topPx = Math.max(0, Math.min(virtualHeight - renderCap * rowH, scrollTop));
    }

    win.style.top = `${topPx}px`;
    if (firstPos === renderedFirstPos && renderCap === renderedCap) return;
    renderedFirstPos = firstPos;
    renderedCap = renderCap;

    const frag = document.createDocumentFragment();
    for (let pos = firstPos; pos < firstPos + renderCap && pos < count; pos++) {
      const idx = filtered ? filtered[pos] : pos;
      const el = buildRowEl(idx);
      if (el) {
        el.style.height = `${rowH}px`;
        frag.appendChild(el);
      }
    }
    win.textContent = '';
    win.appendChild(frag);
  };

  body.onscroll = renderWindow;
  if (savedScrollTop > 0) body.scrollTop = savedScrollTop;
  renderWindow();
}

function renderInspectorMatrix(node, body) {
  const rank = node.tensor?.rank || 0;
  if (node.mode === 'superposition') {
    const note = document.createElement('div');
    note.style.padding = '16px 12px';
    note.style.color = 'var(--text-muted)';
    note.style.fontSize = '0.82rem';
    note.textContent = 'Superposition mode joins 2 or more connected nodes directly into a 1D list without producing a multi-dimensional tensor.';
    body.appendChild(note);
    renderInspectorList(node, body);
    return;
  }
  if (rank < 2) {
    const note = document.createElement('div');
    note.style.padding = '16px 12px';
    note.style.color = 'var(--text-muted)';
    note.style.fontSize = '0.82rem';
    note.textContent = 'Connect 2 input nodes to build a 2D Matrix, or 3 input nodes to build a 3D Paged Matrix.';
    body.appendChild(note);
    renderInspectorList(node, body);
    return;
  }

  const [nx, ny, nz = 1] = node.tensor.dims;
  const activePageB = ny > 0 ? (((node.pageB || 0) % ny + ny) % ny) : 0;
  if (rank === 3 && nz > 0) {
    activeMatrixSlice = ((node.pageC || 0) % nz + nz) % nz;
    const sliceBar = document.createElement('div');
    sliceBar.className = 'matrix-controls';
    const lbl = document.createElement('span');
    lbl.style.fontSize = '0.76rem';
    lbl.style.color = 'var(--text-muted)';
    lbl.textContent = `C Page (${node.tensor.axes[2]?.name || 'Dim C'}):`;
    sliceBar.appendChild(lbl);

    if (nz <= 16) {
      for (let z = 0; z < nz; z++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn' + (z === activeMatrixSlice ? ' btn-primary' : '');
        b.style.height = '24px';
        b.style.padding = '0 8px';
        b.textContent = `${node.tensor.axes[2]?.values[z] ?? ('C' + (z + 1))}`;
        b.addEventListener('click', () => {
          activeMatrixSlice = z;
          node.pageC = z;
          graph.computeNodeBounds(node);
          graph.markTextureDirty(node.id);
          renderInspector(true);
          persistWorkspace();
          if (renderer) renderer.requestRender();
        });
        sliceBar.appendChild(b);
      }
    } else {
      const sel = document.createElement('select');
      sel.className = 'input input-sm';
      sel.style.maxWidth = '200px';
      const maxOpts = Math.min(nz, 512);
      for (let z = 0; z < maxOpts; z++) {
        const opt = document.createElement('option');
        opt.value = String(z);
        opt.textContent = `[${z + 1}/${nz}] ${node.tensor.axes[2]?.values[z] ?? ('C' + (z + 1))}`;
        if (z === activeMatrixSlice) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        const z = Number(sel.value) || 0;
        activeMatrixSlice = z;
        node.pageC = z;
        graph.computeNodeBounds(node);
        graph.markTextureDirty(node.id);
        renderInspector(true);
        persistWorkspace();
        if (renderer) renderer.requestRender();
      });
      sliceBar.appendChild(sel);
    }
    body.appendChild(sliceBar);
  }

  const MAX_COLS = inspectorFullscreen ? 64 : 32;
  const MAX_ROWS = inspectorFullscreen ? 128 : 64;
  const colCount = Math.min(nx, MAX_COLS);
  const yStart = ny > MAX_ROWS ? Math.max(0, Math.min(ny - MAX_ROWS, activePageB - Math.floor(MAX_ROWS / 2))) : 0;
  const yEnd = Math.min(ny, yStart + MAX_ROWS);

  if (nx > MAX_COLS || ny > MAX_ROWS) {
    const winInfo = document.createElement('div');
    winInfo.style.padding = '6px 10px';
    winInfo.style.fontSize = '0.75rem';
    winInfo.style.color = 'var(--text-muted)';
    winInfo.style.borderBottom = '1px solid var(--border)';
    winInfo.textContent = `Showing ${colCount}×${yEnd - yStart} window of ${nx.toLocaleString()}×${ny.toLocaleString()} matrix (use List tab to scroll all ${(node.tensor.totalLogical || 0).toLocaleString()} rows).`;
    body.appendChild(winInfo);
  }

  const wrap = document.createElement('div');
  wrap.className = 'table-wrapper';
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', `${node.name} tensor table`);

  const tbl = document.createElement('table');
  tbl.className = 'tensor-table';

  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  const corner = document.createElement('th');
  corner.textContent = `${node.tensor.axes[1]?.name || 'B'} \\ ${node.tensor.axes[0]?.name || 'A'}`;
  hr.appendChild(corner);

  const ax0 = node.tensor.axes[0]?.values || [];
  const ax1 = node.tensor.axes[1]?.values || [];
  for (let x = 0; x < colCount; x++) {
    const th = document.createElement('th');
    th.textContent = ax0[x] ?? `A${x + 1}`;
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  tbl.appendChild(thead);

  const tbody = document.createElement('tbody');
  const zOff = rank === 3 ? activeMatrixSlice * (nx * ny) : 0;
  for (let y = yStart; y < yEnd; y++) {
    const tr = document.createElement('tr');
    const rth = document.createElement('th');
    rth.textContent = ax1[y] ?? `B${y + 1}`;
    rth.style.cursor = 'pointer';
    if (y === activePageB) {
      rth.style.color = 'var(--insp-accent)';
    }
    rth.title = `Switch horizontal B page to ${ax1[y] ?? ('B' + (y + 1))}`;
    rth.addEventListener('click', () => {
      node.pageB = y;
      graph.computeNodeBounds(node);
      graph.markTextureDirty(node.id);
      renderInspector(true);
      persistWorkspace();
      if (renderer) renderer.requestRender();
    });
    tr.appendChild(rth);
    for (let x = 0; x < colCount; x++) {
      const idx = zOff + y * nx + x;
      const cell = getNodeRowAt(node, idx);
      const td = document.createElement('td');
      if (cell) {
        td.className = 'tensor-cell-btn';
        td.textContent = cell.on ? cell.text : '';
        td.title = cell.on ? `${cell.text} (click to turn OFF)` : `(${cell.text} hidden — click to turn ON)`;
        td.addEventListener('click', () => {
          graph.toggleRowState(node.id, idx);
          refreshAllUI({ keepInspectorInputs: true });
        });
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);
  body.appendChild(wrap);
}

function renderInspectorRawTxt(node, body) {
  const wrap = document.createElement('div');
  wrap.className = 'raw-editor-wrap';

  const totalRows = getNodeTotalRows(node);
  const isHugeVirtual = Boolean(node.tensor?.virtual);
  const RAW_PREVIEW_CAP = 1000;

  const info = document.createElement('div');
  info.style.fontSize = '0.75rem';
  info.style.color = 'var(--text-muted)';
  info.style.fontFamily = 'var(--font-mono)';
  info.textContent = isHugeVirtual
    ? `File: ${nodeFilePath(node)} — Previewing first ${Math.min(totalRows, RAW_PREVIEW_CAP).toLocaleString()} of ${totalRows.toLocaleString()} TSV rows; click Download .txt for full uncapped file`
    : `File: ${nodeFilePath(node)} (Metadata header + ${totalRows.toLocaleString()} TSV rows)`;

  const ta = document.createElement('textarea');
  ta.className = 'raw-textarea';
  ta.setAttribute('aria-label', 'Raw plain-text .txt file content');

  let serializedTxt = '';
  if (isHugeVirtual) {
    const previewLines = serializeNodeTxtHeaderLines(node, { useCompactVirtual: false });
    const previewCount = Math.min(totalRows, RAW_PREVIEW_CAP);
    for (let i = 0; i < previewCount; i++) {
      const r = getNodeRowAt(node, i);
      if (!r) continue;
      const escaped = String(r.text ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\t/g, '\\t')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');
      previewLines.push(`${r.on ? '1' : '0'}\t${escaped}`);
    }
    serializedTxt = previewLines.join('\n') + '\n';
    ta.readOnly = true;
  } else {
    serializedTxt = serializeNodeTxt(node, { materializeFullRows: true });
  }
  ta.defaultValue = serializedTxt;
  ta.value = serializedTxt;

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = '6px';

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'btn btn-primary';
  applyBtn.textContent = 'Apply .txt Changes';
  applyBtn.disabled = isHugeVirtual;
  if (isHugeVirtual) {
    applyBtn.title = 'Use List / Tensor Grid controls on virtual multi-million-row tensors, or Download .txt to export all rows';
  }
  applyBtn.addEventListener('click', () => {
    if (isHugeVirtual) return;
    graph.pushUndo();
    const parsed = parseNodeTxt(ta.value, node.name);
    // Keep immutable unique ID unless user explicitly kept valid unique @id
    parsed.id = node.id;
    graph.nodes.set(node.id, parsed);
    graph.evaluateAll();
    ta.defaultValue = ta.value;
    setStatus(`Applied raw .txt edits to ${nodeFilePath(parsed)}`);
    refreshAllUI();
  });

  const dlBtn = document.createElement('button');
  dlBtn.type = 'button';
  dlBtn.className = 'btn';
  dlBtn.innerHTML = `${ICONS.download} Download .txt`;
  dlBtn.addEventListener('click', () => {
    const fname = nodeFilePath(node).split('/').pop();
    const estRows = getNodeTotalRows(node);
    exportUtf8ChunksToFile(serializeNodeTxtUtf8Chunks(node), fname, { estimatedItems: estRows }).then((res) => {
      if (res.canceled) {
        setStatus('Export canceled.');
      } else {
        setStatus(`Exported ${res.count.toLocaleString()} TSV row(s) to ${res.fileName}`);
      }
    }).catch((err) => {
      setStatus(`Export failed: ${err?.message || 'error'}`);
    });
  });

  actions.append(applyBtn, dlBtn);
  wrap.append(info, ta, actions);
  body.appendChild(wrap);
}

// ============================================================================
// Right-Click Context Menu (Modern Web Guidance Popover + Viewport Fallback)
// ============================================================================
function openContextMenu(clientX, clientY) {
  const menu = document.getElementById('ctx-menu');
  const anchor = document.getElementById('ctx-anchor');
  lastContextWorld = renderer ? renderer.screenToWorld(clientX, clientY) : { x: 200, y: 200 };

  const hasSel = graph.selectedIds.size > 0;
  const selNodes = Array.from(graph.selectedIds).map(id => graph.nodes.get(id)).filter(Boolean);
  const allSuper = hasSel && selNodes.every(n => n.mode === 'superposition');
  const plainEligible = selNodes.filter(n => n.mode !== 'superposition' && ((n.tensor?.rank || 0) >= 2 || n.plainView));
  const hasPlainEligible = plainEligible.length > 0;
  const allPlain = hasPlainEligible && plainEligible.every(n => Boolean(n.plainView));

  document.getElementById('ctx-copy').disabled = !hasSel;
  document.getElementById('ctx-cut').disabled = !hasSel;
  document.getElementById('ctx-duplicate').disabled = !hasSel;
  document.getElementById('ctx-delete').disabled = !hasSel;
  document.getElementById('ctx-inspect').disabled = !hasSel;
  document.getElementById('ctx-inspect-fullscreen').disabled = !hasSel;
  document.getElementById('ctx-superposition').disabled = !hasSel;
  document.getElementById('ctx-superposition-badge').textContent = allSuper ? 'ON ✓' : 'OFF';
  document.getElementById('ctx-copy-tsv').disabled = !hasSel;
  document.getElementById('ctx-export-active-txt').disabled = !hasSel;
  document.getElementById('ctx-plain-view').disabled = !hasPlainEligible;
  document.getElementById('ctx-plain-badge').textContent = allPlain ? 'ON ✓' : 'OFF';
  document.getElementById('ctx-paste').disabled = graph.clipboard.length === 0;
  document.getElementById('ctx-undo').disabled = graph.undoStack.length === 0;
  document.getElementById('ctx-redo').disabled = graph.redoStack.length === 0;

  const clampedX = Math.max(6, Math.min(window.innerWidth - 255, clientX));
  const clampedY = Math.max(6, Math.min(window.innerHeight - 445, clientY));

  if (CSS.supports('anchor-name: --ctx-a')) {
    anchor.style.left = `${clientX}px`;
    anchor.style.top = `${clientY}px`;
  } else {
    menu.style.left = `${clampedX}px`;
    menu.style.top = `${clampedY}px`;
  }

  try {
    menu.showPopover({ source: anchor });
  } catch (_) {
    if (menu.showPopover) menu.showPopover();
  }
  const firstEnabled = menu.querySelector('button:not(:disabled)');
  if (firstEnabled) firstEnabled.focus();
}

function closeContextMenu() {
  const menu = document.getElementById('ctx-menu');
  try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch (_) {}
}

function executeContextCommand(cmd) {
  closeContextMenu();
  if (cmd === 'copy') {
    const n = graph.copySelected();
    setStatus(`Copied ${n} node(s) to clipboard.`);
  } else if (cmd === 'cut') {
    const n = graph.cutSelected();
    setStatus(`Cut ${n} node(s) to clipboard.`);
    refreshAllUI();
  } else if (cmd === 'paste') {
    const created = graph.pasteAt(lastContextWorld.x, lastContextWorld.y);
    setStatus(`Pasted ${created.length} node(s) with new unique IDs.`);
    refreshAllUI();
  } else if (cmd === 'duplicate') {
    const created = graph.duplicateSelected(38, 38);
    setStatus(`Duplicated ${created.length} node(s) [${created.map(c => c.id).join(', ')}].`);
    refreshAllUI();
  } else if (cmd === 'delete') {
    graph.deleteSelected();
    setStatus('Deleted selected node(s).');
    refreshAllUI();
  } else if (cmd === 'undo') {
    if (graph.undo()) { setStatus('Undo applied.'); refreshAllUI(); }
  } else if (cmd === 'redo') {
    if (graph.redo()) { setStatus('Redo applied.'); refreshAllUI(); }
  } else if (cmd === 'new-node') {
    promptCreateNode('', lastContextWorld);
  } else if (cmd === 'superposition-mode') {
    requestNodeModeChange(graph.selectedIds, 'toggle', (res) => {
      if (res.mode === 'superposition') {
        setStatus('Switched node(s) to Superposition mode (joins 2 or more connected nodes directly without producing a tensor).');
      } else {
        const trimNote = res.trimmedInputs > 0 ? ` (kept first 3 connected inputs)` : '';
        setStatus(`Switched node(s) to Tensor mode${trimNote}.`);
      }
      refreshAllUI();
    });
  } else if (cmd === 'plain-view') {
    const enabled = graph.togglePlainView(graph.selectedIds);
    setStatus(enabled
      ? 'Enabled Plain View for Node (1–3× horizontal for 2D / up to 3×3 grid for 3D, min 1, max 3).'
      : 'Disabled Plain View for Node (restored 4dp page switch arrows).');
    refreshAllUI();
  } else if (cmd === 'inspect') {
    const firstId = Array.from(graph.selectedIds)[0];
    if (firstId) openInspector(firstId, { fullscreen: false });
  } else if (cmd === 'inspect-fullscreen') {
    const firstId = Array.from(graph.selectedIds)[0];
    if (firstId) {
      openInspector(firstId, { fullscreen: true });
      const node = graph.nodes.get(firstId);
      if (node) setStatus(`Opened ${nodeFilePath(node)} in Full Screen Right Panel (press Esc to exit).`);
    }
  } else if (cmd === 'copy-tsv') {
    const selNodes = Array.from(graph.selectedIds).map(id => graph.nodes.get(id)).filter(Boolean);
    if (selNodes.length && navigator.clipboard) {
      (async () => {
        const blobSlices = [];
        let count = 0;
        let bytesSinceYield = 0;
        for (const { bytes, totalExported } of streamActiveNodeUtf8Chunks(selNodes)) {
          count = totalExported;
          if (bytes && bytes.byteLength > 0) {
            blobSlices.push(new Blob([bytes]));
            bytesSinceYield += bytes.byteLength;
          }
          if (bytesSinceYield >= 16 * 1024 * 1024) {
            bytesSinceYield = 0;
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
        const textBlob = new Blob(blobSlices, { type: 'text/plain' });
        if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function') {
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': textBlob })]);
        } else {
          await navigator.clipboard.writeText(await textBlob.text());
        }
        const srcLabel = selNodes.length === 1
          ? `${selNodes[0].name} (${selNodes[0].id})`
          : `${selNodes.length} selected nodes`;
        setStatus(`Copied ${count.toLocaleString()} active ON strings from ${srcLabel}.`);
      })().catch((err) => {
        setStatus(`Clipboard copy failed: ${err?.message || 'error'}`);
      });
    }
  } else if (cmd === 'export-active-txt') {
    const selNodes = Array.from(graph.selectedIds).map(id => graph.nodes.get(id)).filter(Boolean);
    if (!selNodes.length) return;
    const baseStem = selNodes.length === 1
      ? sanitizeFileName(selNodes[0].name).slice(0, MAX_FS_NAME_LEN - 11)
      : 'selected_nodes';
    const fileName = `${baseStem || 'node'}_active.txt`;
    const estimatedItems = selNodes.reduce((sum, n) => sum + (n.tensor?.activeCount || 0), 0);
    exportUtf8ChunksToFile(streamActiveNodeUtf8Chunks(selNodes), fileName, { estimatedItems }).then((res) => {
      if (res.canceled) {
        setStatus('Export canceled.');
      } else {
        setStatus(`Exported ${res.count.toLocaleString()} active plain-text item(s) to ${res.fileName}`);
      }
    }).catch((err) => {
      setStatus(`Export failed: ${err?.message || 'error'}`);
    });
  }
}

// ============================================================================
// Canvas Pointer, Strict Layer-Priority Hitboxes, 4dp Arrows & Drag-Drop Logic
// ============================================================================
function layerHitAt(wx, wy) {
  return resolveCanvasLayerHit(graph, wx, wy, renderer?.zoom || 1);
}

function closestSideTowardPoint(srcNode, tx, ty) {
  const sides = getNodeSides(srcNode);
  let best = sides[0], bestD = Infinity;
  for (const s of sides) {
    const d = Math.hypot(tx - s.x, ty - s.y);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function applyNodePageSwitch(node, swHit) {
  lastPageSwitchTs = performance.now();
  const isC = swHit.axis === 'C';
  const count = Math.max(1, swHit.count || (isC ? node.tensor?.dims?.[2] : node.tensor?.dims?.[1]) || 1);
  const rawCur = isC ? (node.pageC || 0) : (node.pageB || 0);
  const cur = ((rawCur % count) + count) % count;
  let next = cur;
  if (swHit.action === 'prev') next = (cur - 1 + count) % count;
  else if (swHit.action === 'next') next = (cur + 1) % count;
  else if (swHit.action === 'page' && Number.isInteger(swHit.index)) next = ((swHit.index % count) + count) % count;

  if (isC) node.pageC = next;
  else node.pageB = next;

  graph.computeNodeBounds(node);
  graph.resolveCanvasCollisions([node.id]);
  graph.markTextureDirty(node.id);
  if (graph.inspectedId === node.id) {
    if (isC) activeMatrixSlice = next;
    if (activeInspectorTab === 'matrix') renderInspector(true);
  }

  const rank = node.tensor?.rank || 0;
  const bLabel = node.tensor?.axes?.[1]?.values?.[node.pageB || 0] ?? `B${(node.pageB || 0) + 1}`;
  if (rank === 3) {
    const cLabel = node.tensor?.axes?.[2]?.values?.[node.pageC || 0] ?? `C${(node.pageC || 0) + 1}`;
    const switchedLabel = isC ? `C ${next + 1}/${count} (${cLabel})` : `B ${next + 1}/${count} (${bLabel})`;
    setStatus(`${node.name}: switched ${switchedLabel} [B: ${bLabel}, C: ${cLabel}]`);
  } else {
    setStatus(`${node.name}: switched B page ${next + 1}/${count} (${bLabel})`);
  }
  persistWorkspace();
  if (renderer) renderer.requestRender();
}

function setupCanvasInteractions(canvas) {
  let dragState = null;
  let spaceDown = false;

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      spaceDown = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') spaceDown = false;
  });

  // Prevent browser context menu AND browser middle/right-mouse default actions on canvas
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 1 || e.button === 2) e.preventDefault();
  });
  canvas.addEventListener('auxclick', (e) => {
    if (e.button === 1 || e.button === 2) e.preventDefault();
  });

  // Drag-and-drop .txt node files from Left File Tree onto Canvas (collision-avoided!)
  canvas.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  canvas.addEventListener('drop', (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    const srcNode = id && graph.nodes.get(id);
    if (!srcNode) return;
    const world = renderer.screenToWorld(e.clientX, e.clientY);

    if (!srcNode.onCanvas && !e.altKey) {
      graph.pushUndo();
      srcNode.onCanvas = true;
      srcNode.x = Math.round(world.x - srcNode.w * 0.5);
      srcNode.y = Math.round(world.y - srcNode.h * 0.5);
      graph.bringToFront(srcNode.id);
      graph.selectedIds.clear();
      graph.selectedIds.add(srcNode.id);
      graph.evaluateAll();
      graph.placeWithoutCollision(srcNode, srcNode.x, srcNode.y);
      setStatus(`Placed ${srcNode.name}.txt (${srcNode.id}) onto canvas.`);
    } else {
      const created = graph.duplicateNodesByIds([srcNode.id], 0, 0, {
        x: world.x - srcNode.w * 0.5,
        y: world.y - srcNode.h * 0.5
      });
      if (created.length) {
        setStatus(`Duplicated ${srcNode.name} onto canvas with unique ID ${created[0].id}.`);
      }
    }
    refreshAllUI();
  });

  // Wheel Zoom (centered directly on cursor, instant zero-animation)
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const wx = (sx - renderer.pan.x) / renderer.zoom;
    const wy = (sy - renderer.pan.y) / renderer.zoom;
    const factor = e.deltaY < 0 ? 1.11 : (1 / 1.11);
    const nextZoom = Math.max(0.22, Math.min(3.2, renderer.zoom * factor));
    renderer.zoom = nextZoom;
    renderer.pan.x = sx - wx * nextZoom;
    renderer.pan.y = sy - wy * nextZoom;
    updateStatsBar();
    renderer.requestRender();
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    closeContextMenu();
    const world = renderer.screenToWorld(e.clientX, e.clientY);
    const hit = layerHitAt(world.x, world.y);

    // Right click: select topmost node under cursor & promote to top layer, open menu on pointerup
    if (e.button === 2) {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      const hitNode = hit?.node || null;
      if (hitNode) {
        graph.bringToFront(hitNode.id);
        if (!graph.selectedIds.has(hitNode.id)) {
          graph.selectedIds.clear();
          graph.selectedIds.add(hitNode.id);
        }
        renderFileTree();
        updateStatsBar();
        renderer.requestRender();
      }
      dragState = { mode: 'rightClick', startX: e.clientX, startY: e.clientY };
      return;
    }

    // Middle mouse button (button === 1 or buttons & 4) or Space + drag => Pan canvas everywhere!
    if (e.button === 1 || (e.buttons & 4) || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      canvas.style.cursor = 'grabbing';
      dragState = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        panX: renderer.pan.x,
        panY: renderer.pan.y
      };
      return;
    }

    if (e.button !== 0) return;

    // 0. Topmost node's 4dp directional page-switch arrow
    if (hit?.kind === 'arrow' && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      graph.bringToFront(hit.node.id);
      applyNodePageSwitch(hit.node, hit);
      return;
    }

    // 1. Topmost node's trimmed border ring (strictly excluded from ALL node center & name areas!)
    if (hit?.kind === 'anchor' && !e.altKey && !e.shiftKey) {
      canvas.setPointerCapture(e.pointerId);
      renderer.hoveredArrow = null;
      dragState = {
        mode: 'wireAuto',
        sourceId: hit.node.id
      };
      renderer.wirePreview = {
        x1: hit.x, y1: hit.y, nx1: hit.nx, ny1: hit.ny,
        x2: world.x, y2: world.y, nx2: -hit.nx, ny2: -hit.ny
      };
      renderer.requestRender();
      return;
    }

    // 2. Topmost Node Body or Protected Name Area Hit => Select, Promote to Top Layer & Drag Node
    const hitNode = hit?.node || null;
    if (hitNode) {
      canvas.setPointerCapture(e.pointerId);
      renderer.hoveredAnchor = null;
      renderer.hoveredArrow = null;

      if (e.altKey) {
        const idsToDup = graph.selectedIds.has(hitNode.id) ? Array.from(graph.selectedIds) : [hitNode.id];
        const created = graph.duplicateNodesByIds(idsToDup, 0, 0, null, false);
        setStatus(`Alt-drag duplicated ${created.length} node(s) -> [${created.map(n => n.id).join(', ')}]`);
        const origins = new Map();
        for (const id of graph.selectedIds) {
          const n = graph.nodes.get(id);
          if (n) origins.set(id, { x: n.x, y: n.y });
        }
        dragState = {
          mode: 'moveNodes',
          alreadyPushedUndo: true,
          moved: false,
          startWX: world.x,
          startWY: world.y,
          origins
        };
        refreshAllUI();
        return;
      }

      let toggleDeselectOnClick = false;
      const isModifierClick = e.shiftKey || e.ctrlKey || e.metaKey;
      if (isModifierClick) {
        if (graph.selectedIds.has(hitNode.id)) toggleDeselectOnClick = true;
        else graph.selectedIds.add(hitNode.id);
      } else if (!graph.selectedIds.has(hitNode.id)) {
        graph.selectedIds.clear();
        graph.selectedIds.add(hitNode.id);
      }

      if (!isModifierClick && graph.inspectedId && graph.inspectedId !== hitNode.id) {
        graph.inspectedId = hitNode.id;
        renderInspector(false);
      }

      // Obey layer priority: bring active node(s) to the front layer!
      graph.bringToFront(graph.selectedIds.has(hitNode.id) ? graph.selectedIds : [hitNode.id]);

      const origins = new Map();
      for (const id of graph.selectedIds) {
        const n = graph.nodes.get(id);
        if (n) origins.set(id, { x: n.x, y: n.y });
      }

      dragState = {
        mode: 'moveNodes',
        clickedNodeId: hitNode.id,
        toggleDeselectOnClick,
        alreadyPushedUndo: false,
        moved: false,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startWX: world.x,
        startWY: world.y,
        origins
      };
      renderFileTree();
      updateStatsBar();
      renderer.requestRender();
      return;
    }

    // 3. Empty Canvas: Shift + Drag = Marquee Selection; Plain Left Drag = Pan Canvas
    canvas.setPointerCapture(e.pointerId);
    if (e.shiftKey) {
      dragState = { mode: 'marquee', x1: world.x, y1: world.y };
      renderer.marquee = { x1: world.x, y1: world.y, x2: world.x, y2: world.y };
    } else {
      graph.selectedIds.clear();
      renderFileTree();
      updateStatsBar();
      canvas.style.cursor = 'grabbing';
      dragState = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        panX: renderer.pan.x,
        panY: renderer.pan.y
      };
    }
    renderer.requestRender();
  });

  canvas.addEventListener('pointermove', (e) => {
    const world = renderer.screenToWorld(e.clientX, e.clientY);

    if (!dragState) {
      const hit = layerHitAt(world.x, world.y);
      const nextArrow = hit?.kind === 'arrow' ? { nodeId: hit.node.id, dir: hit.dir } : null;
      const nextAnchor = hit?.kind === 'anchor' ? { nodeId: hit.node.id, side: hit.side, x: hit.x, y: hit.y } : null;
      const arrowChanged = JSON.stringify(nextArrow) !== JSON.stringify(renderer.hoveredArrow);
      const anchorChanged = JSON.stringify(nextAnchor) !== JSON.stringify(renderer.hoveredAnchor);
      renderer.hoveredArrow = nextArrow;
      renderer.hoveredAnchor = nextAnchor;

      if (hit?.kind === 'arrow') {
        canvas.style.cursor = 'pointer';
      } else if (hit?.kind === 'anchor') {
        canvas.style.cursor = 'crosshair';
      } else if (hit?.kind === 'node' && hit.region === 'name') {
        canvas.style.cursor = 'grab';
      } else {
        canvas.style.cursor = 'default';
      }
      if (arrowChanged || anchorChanged) renderer.requestRender();
      return;
    }

    if (dragState.mode === 'pan') {
      renderer.pan.x = dragState.panX + (e.clientX - dragState.startX);
      renderer.pan.y = dragState.panY + (e.clientY - dragState.startY);
      renderer.requestRender();
    } else if (dragState.mode === 'moveNodes') {
      const distPx = Math.hypot(e.clientX - (dragState.startClientX ?? e.clientX), e.clientY - (dragState.startClientY ?? e.clientY));
      if (!dragState.moved && distPx < 4) return;
      if (!dragState.moved && !dragState.alreadyPushedUndo) {
        graph.pushUndo();
        dragState.alreadyPushedUndo = true;
      }
      dragState.moved = true;
      canvas.style.cursor = 'grabbing';
      const rawDx = world.x - dragState.startWX;
      const rawDy = world.y - dragState.startWY;
      const { dx, dy } = graph.resolveDragOffset(
        Array.from(dragState.origins.keys()),
        dragState.origins,
        rawDx,
        rawDy
      );
      for (const [id, orig] of dragState.origins.entries()) {
        const n = graph.nodes.get(id);
        if (n) {
          n.x = Math.round(orig.x + dx);
          n.y = Math.round(orig.y + dy);
        }
      }
      renderer.requestRender();
    } else if (dragState.mode === 'wireAuto') {
      const srcNode = graph.nodes.get(dragState.sourceId);
      if (!srcNode) return;
      const dropHit = layerHitAt(world.x, world.y);
      const targetNode = dropHit?.node || null;
      if (targetNode && targetNode.id !== srcNode.id) {
        const visibleObstacles = Array.from(graph.nodes.values()).filter(n => n.onCanvas);
        const pair = computeShortestSidePair(srcNode, targetNode, visibleObstacles);
        renderer.hoveredAnchor = { nodeId: targetNode.id, side: pair.dst.side, x: pair.dst.x, y: pair.dst.y };
        renderer.wirePreview = {
          x1: pair.src.x, y1: pair.src.y, nx1: pair.src.nx, ny1: pair.src.ny,
          x2: pair.dst.x, y2: pair.dst.y, nx2: pair.dst.nx, ny2: pair.dst.ny
        };
      } else {
        const sSide = closestSideTowardPoint(srcNode, world.x, world.y);
        renderer.hoveredAnchor = null;
        const dx = world.x - sSide.x, dy = world.y - sSide.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        renderer.wirePreview = {
          x1: sSide.x, y1: sSide.y, nx1: sSide.nx, ny1: sSide.ny,
          x2: world.x, y2: world.y, nx2: -dx / len, ny2: -dy / len
        };
      }
      renderer.requestRender();
    } else if (dragState.mode === 'marquee') {
      renderer.marquee = { x1: dragState.x1, y1: dragState.y1, x2: world.x, y2: world.y };
      renderer.requestRender();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    const world = renderer.screenToWorld(e.clientX, e.clientY);
    if (!dragState) {
      if (e.button === 2) {
        e.preventDefault();
        openContextMenu(e.clientX, e.clientY);
      }
      return;
    }
    const st = dragState;
    dragState = null;
    canvas.style.cursor = 'default';

    if (st.mode === 'rightClick' || (e.button === 2)) {
      e.preventDefault();
      openContextMenu(e.clientX, e.clientY);
      return;
    }

    if (st.mode === 'moveNodes') {
      if (!st.moved && st.toggleDeselectOnClick && st.clickedNodeId) {
        graph.selectedIds.delete(st.clickedNodeId);
        renderFileTree();
        updateStatsBar();
        renderer.requestRender();
      } else if (st.moved || st.alreadyPushedUndo) {
        if (graph.resolveCanvasCollisions(graph.selectedIds)) {
          renderer.requestRender();
        }
        persistWorkspace();
      }
      return;
    }

    if (st.mode === 'wireAuto') {
      renderer.wirePreview = null;
      renderer.hoveredAnchor = null;
      const targetNode = layerHitAt(world.x, world.y)?.node || null;
      if (targetNode && targetNode.id !== st.sourceId) {
        if (targetNode.inputs.includes(st.sourceId)) {
          setStatus(`"${graph.nodes.get(st.sourceId)?.name}" is already connected to "${targetNode.name}".`);
        } else {
          const isSuper = targetNode.mode === 'superposition';
          let freeSlot = targetNode.inputs.findIndex(v => !v);
          if (freeSlot === -1 && isSuper) {
            freeSlot = targetNode.inputs.length;
          }
          if (freeSlot === -1) {
            setStatus(`Maximum 3 input nodes reached on Tensor node "${targetNode.name}" — switch it to Superposition mode to join 4+ nodes, or disconnect an input.`);
          } else {
            const res = graph.connectPort(st.sourceId, targetNode.id, freeSlot);
            const slotMsg = isSuper
              ? `Superposition Input ${freeSlot + 1}`
              : `Input ${freeSlot + 1}/3`;
            setStatus(res.ok ? `Connected -> "${targetNode.name}" (${slotMsg}).` : res.reason);
          }
        }
      }
      refreshAllUI();
      return;
    }

    if (st.mode === 'marquee') {
      const m = renderer.marquee;
      renderer.marquee = null;
      if (m) {
        const x0 = Math.min(m.x1, m.x2), x1 = Math.max(m.x1, m.x2);
        const y0 = Math.min(m.y1, m.y2), y1 = Math.max(m.y1, m.y2);
        graph.selectedIds.clear();
        for (const n of graph.nodes.values()) {
          if (!n.onCanvas) continue;
          if (n.x + n.w >= x0 && n.x <= x1 && n.y + n.h >= y0 && n.y <= y1) {
            graph.selectedIds.add(n.id);
          }
        }
      }
      renderFileTree();
      updateStatsBar();
      renderer.requestRender();
    }
  });

  canvas.addEventListener('pointercancel', () => {
    if (!dragState) return;
    dragState = null;
    renderer.wirePreview = null;
    renderer.hoveredAnchor = null;
    renderer.marquee = null;
    canvas.style.cursor = 'default';
    renderer.requestRender();
  });

  // Double click Node -> Open Content Inspector Side Panel (ignoring rapid 4dp arrow page-switch clicks!)
  canvas.addEventListener('dblclick', (e) => {
    if (performance.now() - lastPageSwitchTs < 450) return;
    const world = renderer.screenToWorld(e.clientX, e.clientY);
    const hit = layerHitAt(world.x, world.y);
    if (!hit || hit.kind === 'arrow') return;
    const hitNode = hit.node;
    if (hitNode) {
      graph.bringToFront(hitNode.id);
      graph.selectedIds.clear();
      graph.selectedIds.add(hitNode.id);
      openInspector(hitNode.id);
      setStatus(`Inspecting ${nodeFilePath(hitNode)} (${hitNode.id})`);
    }
  });
}

// ============================================================================
// Version History Dialog + Disk Directory Sync + .txt Import / Export
// ============================================================================
function formatDiffHtml(diffText) {
  const frag = document.createDocumentFragment();
  for (const line of diffText.split('\n')) {
    const div = document.createElement('div');
    if (line.startsWith('=== ') || line.startsWith('# ') || line.startsWith('@@') || line.startsWith('---') || line.startsWith('+++')) {
      div.className = 'diff-hdr';
    } else if (line.startsWith('+')) {
      div.className = 'diff-add';
    } else if (line.startsWith('-')) {
      div.className = 'diff-del';
    }
    div.textContent = line;
    frag.appendChild(div);
  }
  return frag;
}

function renderGitHistoryDialog(showWorkingTree = false) {
  const listEl = document.getElementById('git-commit-list');
  const diffEl = document.getElementById('git-diff-view');
  const checkoutBtn = document.getElementById('btn-git-checkout');
  listEl.innerHTML = '';
  diffEl.innerHTML = '';

  if (!git.commits.length) {
    listEl.innerHTML = `<div style="padding:12px;color:var(--text-dim);font-size:0.80rem">No versions yet. Enter a change log in the left sidebar and click New Version.</div>`;
    diffEl.appendChild(formatDiffHtml(computeUnifiedDiff({}, graph.toFilesMap())));
    checkoutBtn.disabled = true;
    return;
  }

  if (!selectedGitSha && !showWorkingTree) {
    selectedGitSha = git.commits[0].sha;
  }

  for (const c of git.commits) {
    const item = document.createElement('div');
    item.className = 'commit-item' + (!showWorkingTree && selectedGitSha === c.sha ? ' active' : '');
    const dt = new Date(c.timestamp).toLocaleString();
    item.innerHTML = `
      <div class="commit-sha">${c.sha.slice(0, 7)}${c.sha === git.head ? ' (current)' : ''}</div>
      <div class="commit-msg"></div>
      <div class="commit-time">${dt} · ${Object.keys(c.files).length} .txt files</div>
    `;
    item.querySelector('.commit-msg').textContent = c.message;
    item.addEventListener('click', () => {
      selectedGitSha = c.sha;
      renderGitHistoryDialog(false);
    });
    listEl.appendChild(item);
  }

  if (showWorkingTree) {
    checkoutBtn.disabled = true;
    const headCommit = git.commits.find(c => c.sha === git.head);
    const diff = computeUnifiedDiff(headCommit ? headCommit.files : {}, graph.toFilesMap());
    diffEl.appendChild(formatDiffHtml(`# Current Changes vs current (${git.head?.slice(0, 7) || 'none'})\n` + diff));
  } else {
    const sel = git.commits.find(c => c.sha === selectedGitSha) || git.commits[0];
    checkoutBtn.disabled = !sel;
    const parent = sel.parent ? git.commits.find(c => c.sha === sel.parent) : null;
    const diff = computeUnifiedDiff(parent ? parent.files : {}, sel.files);
    diffEl.appendChild(formatDiffHtml(
      `Version:    ${sel.sha.slice(0, 7)}\nDate:       ${new Date(sel.timestamp).toLocaleString()}\nChange log: ${sel.message}\n\n` + diff
    ));
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Streams arbitrarily large UTF-8 byte chunks to disk with ZERO export size upper bound:
 * - For massive exports (>= 2,000,000 items) where File System Access API is available, writes 2–4 MB chunks
 *   directly to an OS disk file via FileSystemWritableFileStream using O(1) (~4 MB) constant RAM.
 * - Otherwise (or in environments without showSaveFilePicker), wraps each chunk immediately in disk-pageable
 *   Blob slices while yielding periodically so V8 garbage-collects Uint8Arrays without hitting JS heap limits.
 */
async function exportUtf8ChunksToFile(chunkIterable, suggestedFileName, { estimatedItems = 0 } = {}) {
  const preferDirectDiskStream = estimatedItems >= 500_000 && typeof window !== 'undefined' && 'showSaveFilePicker' in window;
  if (preferDirectDiskStream) {
    let handle = null;
    let pickerBlocked = false;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: suggestedFileName,
        types: [{ description: 'Plain Text (.txt)', accept: { 'text/plain': ['.txt'] } }]
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { canceled: true, count: 0, bytes: 0, fileName: suggestedFileName };
      }
      pickerBlocked = true;
    }

    if (handle && !pickerBlocked) {
      const writable = await handle.createWritable();
      let totalBytes = 0;
      let totalCount = 0;
      let lastReportTs = performance.now();
      const targetName = handle.name || suggestedFileName;
      try {
        for (const chunk of chunkIterable) {
          const bytes = chunk.bytes;
          totalCount = chunk.totalExported ?? totalCount;
          if (bytes && bytes.byteLength > 0) {
            await writable.write(bytes);
            totalBytes += bytes.byteLength;
          }
          const now = performance.now();
          if (now - lastReportTs >= 220) {
            lastReportTs = now;
            setStatus(`Exporting ${targetName}… ${totalCount.toLocaleString()} items (${(totalBytes / 1048576).toFixed(1)} MB)`);
          }
        }
        await writable.close();
        return { canceled: false, count: totalCount, bytes: totalBytes, fileName: targetName };
      } catch (err) {
        try { await writable.abort(); } catch (_) {}
        throw err;
      }
    }
  }

  const blobSlices = [];
  let totalBytes = 0;
  let totalCount = 0;
  let bytesSinceYield = 0;
  let lastReportTs = performance.now();

  for (const chunk of chunkIterable) {
    const bytes = chunk.bytes;
    totalCount = chunk.totalExported ?? totalCount;
    if (bytes && bytes.byteLength > 0) {
      blobSlices.push(new Blob([bytes]));
      totalBytes += bytes.byteLength;
      bytesSinceYield += bytes.byteLength;
    }
    if (bytesSinceYield >= 16 * 1024 * 1024) {
      bytesSinceYield = 0;
      const now = performance.now();
      if (now - lastReportTs >= 220) {
        lastReportTs = now;
        setStatus(`Preparing ${suggestedFileName}… ${totalCount.toLocaleString()} items (${(totalBytes / 1048576).toFixed(1)} MB)`);
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  downloadBlob(new Blob(blobSlices, { type: 'text/plain;charset=utf-8' }), suggestedFileName);
  return { canceled: false, count: totalCount, bytes: totalBytes, fileName: suggestedFileName };
}

// ============================================================================
// Resizable Splitters, Folder Combobox & Global Keyboard Shortcuts
// ============================================================================
function setupFolderCombobox() {
  const combo = document.getElementById('insp-folder-combo');
  const inp = document.getElementById('insp-folder');
  const btn = document.getElementById('btn-folder-dropdown');
  const menu = document.getElementById('insp-folder-menu');
  if (!combo || !inp || !btn || !menu) return;

  let activeIdx = -1;
  let currentOptions = [];

  const commitFolderValue = (rawVal) => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node) return;
    const cleaned = clampFolderPath(rawVal);
    inp.value = cleaned;
    if (cleaned === (node.folder || '')) return;
    graph.pushUndo();
    node.folder = cleaned;
    if (cleaned) graph.addFolderHierarchy(cleaned);
    setStatus(`Moved ${node.name} to folder "${cleaned || 'root'}"`);
    refreshAllUI({ keepInspectorInputs: true });
  };

  const closeMenu = () => {
    menu.hidden = true;
    inp.setAttribute('aria-expanded', 'false');
    activeIdx = -1;
  };

  const highlightActive = () => {
    const els = menu.querySelectorAll('.folder-option');
    els.forEach((el, i) => {
      const act = i === activeIdx;
      el.classList.toggle('is-active', act);
      if (act) el.scrollIntoView({ block: 'nearest' });
    });
  };

  const renderMenu = (filterQuery = '', autoHighlightFirst = false) => {
    const allFolders = getAvailableFolders();
    const q = filterQuery.trim().toLowerCase();
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    const currentFolder = node?.folder || '';

    const entries = [];
    if (!q || 'root'.includes(q)) {
      entries.push({ value: '', label: '(root)', tag: currentFolder === '' ? 'current' : 'root' });
    }

    const prefixMatches = [];
    const subMatches = [];
    for (const f of allFolders) {
      const fl = f.toLowerCase();
      if (!q || fl.startsWith(q)) prefixMatches.push(f);
      else if (fl.includes(q)) subMatches.push(f);
    }

    for (const f of [...prefixMatches, ...subMatches]) {
      entries.push({ value: f, label: f, tag: f === currentFolder ? 'current' : 'folder' });
    }

    const rawTrimmed = clampFolderPath(filterQuery);
    if (rawTrimmed && !allFolders.some(f => f.toLowerCase() === rawTrimmed.toLowerCase())) {
      entries.push({ value: rawTrimmed, label: rawTrimmed, tag: '+ new folder' });
    }

    currentOptions = entries;
    menu.innerHTML = '';

    entries.forEach((opt, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'folder-option';
      item.setAttribute('role', 'option');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = opt.label;
      const tagSpan = document.createElement('span');
      tagSpan.className = 'folder-option-tag';
      tagSpan.textContent = opt.tag;
      item.append(nameSpan, tagSpan);

      item.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        commitFolderValue(opt.value);
        closeMenu();
      });
      menu.appendChild(item);

      if (!autoHighlightFirst && opt.value === currentFolder && activeIdx === -1) {
        activeIdx = idx;
      }
    });

    if (autoHighlightFirst && entries.length > 0) {
      const firstMatchIdx = q ? entries.findIndex(e => e.value !== '') : 0;
      activeIdx = firstMatchIdx >= 0 ? firstMatchIdx : 0;
    }

    menu.hidden = entries.length === 0;
    inp.setAttribute('aria-expanded', String(!menu.hidden));
    highlightActive();
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!menu.hidden) {
      closeMenu();
    } else {
      activeIdx = -1;
      renderMenu('', false);
      inp.focus();
    }
  });

  inp.addEventListener('focus', () => {
    activeIdx = -1;
    renderMenu('', false);
  });

  inp.addEventListener('input', (e) => {
    if (inp.value.length > MAX_FS_NAME_LEN) {
      inp.value = inp.value.slice(0, MAX_FS_NAME_LEN);
    }
    const typed = inp.value;
    activeIdx = -1;
    renderMenu(typed, true);

    if (e.inputType === 'insertText' && typed.length > 0) {
      const lower = typed.toLowerCase();
      const match = getAvailableFolders().find(f => f.toLowerCase().startsWith(lower));
      if (match && match.length > typed.length && match.slice(0, typed.length) === typed) {
        inp.value = match;
        inp.setSelectionRange(typed.length, match.length);
      }
    }
  });

  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (menu.hidden) {
        activeIdx = -1;
        renderMenu('', true);
      } else if (currentOptions.length > 0) {
        activeIdx = (activeIdx + 1) % currentOptions.length;
        highlightActive();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (menu.hidden) {
        activeIdx = -1;
        renderMenu('', true);
      } else if (currentOptions.length > 0) {
        activeIdx = (activeIdx - 1 + currentOptions.length) % currentOptions.length;
        highlightActive();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!menu.hidden && activeIdx >= 0 && currentOptions[activeIdx]) {
        commitFolderValue(currentOptions[activeIdx].value);
      } else {
        commitFolderValue(inp.value);
      }
      closeMenu();
    } else if (e.key === 'Escape') {
      if (!menu.hidden) {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      }
    }
  });

  inp.addEventListener('change', () => {
    commitFolderValue(inp.value);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !combo.contains(e.target)) {
      closeMenu();
    }
  });
}

function setupSplitters() {
  const root = document.documentElement;
  const bindSplitter = (el, side) => {
    let active = false;
    el.addEventListener('pointerdown', (e) => {
      active = true;
      el.classList.add('dragging');
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!active) return;
      if (side === 'left') {
        const w = Math.max(190, Math.min(520, e.clientX));
        root.style.setProperty('--left-w', `${w}px`);
      } else {
        const w = Math.max(280, Math.min(680, window.innerWidth - e.clientX));
        root.style.setProperty('--right-w', `${w}px`);
      }
    });
    el.addEventListener('pointerup', () => {
      active = false;
      el.classList.remove('dragging');
    });
  };
  bindSplitter(document.getElementById('left-splitter'), 'left');
  bindSplitter(document.getElementById('right-splitter'), 'right');
}

function setupControlsAndShortcuts() {
  document.getElementById('btn-new-node').addEventListener('click', () => promptCreateNode());
  document.getElementById('btn-tree-add-node').addEventListener('click', () => promptCreateNode());
  document.getElementById('btn-tree-add-folder').addEventListener('click', () => {
    openPromptDialog({
      title: 'Create New Folder',
      label: 'Folder Path (max 127 characters)',
      defaultValue: 'tensors',
      showFolder: false
    }, (folderPath) => {
      const clean = clampFolderPath(folderPath);
      if (!clean) return;
      graph.addFolderHierarchy(clean);
      setStatus(`Created folder "${clean}"`);
      refreshAllUI();
    });
  });

  document.getElementById('btn-duplicate').addEventListener('click', () => executeContextCommand('duplicate'));
  document.getElementById('btn-undo').addEventListener('click', () => executeContextCommand('undo'));
  document.getElementById('btn-redo').addEventListener('click', () => executeContextCommand('redo'));
  document.getElementById('btn-fit').addEventListener('click', () => renderer?.fitView());

  const gridBtn = document.getElementById('btn-grid');
  const toggleGrid = () => {
    if (!renderer) return;
    renderer.showGrid = !renderer.showGrid;
    gridBtn.classList.toggle('is-toggled', renderer.showGrid);
    gridBtn.setAttribute('aria-pressed', String(renderer.showGrid));
    renderer.requestRender();
    setStatus(`Background grid ${renderer.showGrid ? 'enabled' : 'hidden'}.`);
  };
  gridBtn.addEventListener('click', toggleGrid);

  // Inspector bindings (Close, Full Screen toggle, Duplicate, Mode switcher)
  document.getElementById('btn-close-inspector').addEventListener('click', closeInspector);
  document.getElementById('btn-fullscreen-inspector').addEventListener('click', () => {
    if (!graph.inspectedId) return;
    const next = !inspectorFullscreen;
    setInspectorFullscreen(next);
    const node = graph.nodes.get(graph.inspectedId);
    setStatus(next
      ? `Full Screen Right Panel enabled for ${node ? nodeFilePath(node) : 'node'} (press Esc to exit).`
      : 'Restored docked Right Panel.');
  });

  const applyInspectedNodeMode = (targetMode) => {
    const nodeId = graph.inspectedId;
    if (!nodeId) return;
    requestNodeModeChange([nodeId], targetMode, (res) => {
      const node = graph.nodes.get(nodeId);
      if (res.mode === 'superposition') {
        setStatus(`Switched ${node?.name || 'node'} to Superposition mode (joins 2 or more nodes without producing a tensor).`);
      } else {
        const trimNote = res.trimmedInputs > 0 ? ` (kept first 3 connected inputs)` : '';
        setStatus(`Switched ${node?.name || 'node'} to Tensor mode${trimNote}.`);
      }
      refreshAllUI({ keepInspectorInputs: true });
    });
  };
  document.getElementById('btn-mode-tensor').addEventListener('click', () => applyInspectedNodeMode('tensor'));
  document.getElementById('btn-mode-superposition').addEventListener('click', () => applyInspectedNodeMode('superposition'));

  document.getElementById('btn-insp-dup').addEventListener('click', () => {
    if (!graph.inspectedId) return;
    const created = graph.duplicateNodesByIds([graph.inspectedId], 40, 40);
    if (created.length) {
      graph.inspectedId = created[0].id;
      setStatus(`Duplicated node -> new unique ID ${created[0].id}`);
      refreshAllUI();
    }
  });

  const inspNameInput = document.getElementById('insp-name');
  inspNameInput.addEventListener('input', () => {
    if (inspNameInput.value.length > MAX_FS_NAME_LEN) {
      inspNameInput.value = inspNameInput.value.slice(0, MAX_FS_NAME_LEN);
    }
  });
  inspNameInput.addEventListener('change', (e) => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node) return;
    const next = clampFsName(e.target.value, '');
    e.target.value = next || node.name;
    if (!next || next === node.name) return;
    graph.pushUndo();
    node.name = next;
    graph.evaluateAll();
    refreshAllUI({ keepInspectorInputs: true });
  });

  setupFolderCombobox();

  const applyJoinSep = (val) => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node || node.joinSep === val) return;
    graph.pushUndo();
    node.joinSep = val;
    graph.evaluateAll();
    refreshAllUI({ keepInspectorInputs: true });
  };

  document.getElementById('insp-join-preset').addEventListener('change', (e) => {
    if (e.target.value !== '__custom__') {
      document.getElementById('insp-join').value = e.target.value;
      applyJoinSep(e.target.value);
    } else {
      document.getElementById('insp-join').focus();
    }
  });

  document.getElementById('insp-join').addEventListener('input', (e) => {
    applyJoinSep(e.target.value);
  });

  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.addEventListener('click', () => {
      activeInspectorTab = btn.dataset.tab;
      renderInspector(true);
    });
  }

  const newContentInput = document.getElementById('new-content-input');
  let newContentCompEndAt = null;
  newContentInput.addEventListener('compositionend', (e) => {
    newContentCompEndAt = e.timeStamp;
  });
  newContentInput.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.isComposing || e.keyCode === 229) return;
      if (newContentCompEndAt !== null && Math.abs(e.timeStamp - newContentCompEndAt) < 50) return;
      if (newContentInput.value.length > 0) {
        e.preventDefault();
        const start = newContentInput.selectionStart ?? newContentInput.value.length;
        const end = newContentInput.selectionEnd ?? newContentInput.value.length;
        newContentInput.setRangeText('\t', start, end, 'end');
        newContentInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });
  newContentInput.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text/plain');
    if (pasted && /[\r\n]/.test(pasted)) {
      e.preventDefault();
      const normalized = pasted.replace(/\r?\n/g, '\t');
      const start = newContentInput.selectionStart ?? newContentInput.value.length;
      const end = newContentInput.selectionEnd ?? newContentInput.value.length;
      newContentInput.setRangeText(normalized, start, end, 'end');
      newContentInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  document.getElementById('add-content-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!graph.inspectedId || !newContentInput.value.length) return;
    const added = graph.addTextRow(graph.inspectedId, newContentInput.value);
    const node = graph.nodes.get(graph.inspectedId);
    newContentInput.value = '';
    if (added > 1 && node) {
      setStatus(`Batch-appended ${added} entries to ${node.name}.`);
    }
    refreshAllUI({ keepInspectorInputs: true });
  });

  document.getElementById('insp-select-all').addEventListener('change', (e) => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node) return;
    const totalRows = getNodeTotalRows(node);
    const hasFilter = inspectorFilter.trim().length > 0;
    if (!hasFilter && totalRows > EAGER_MATERIALIZE_LIMIT) {
      allRowsVirtualSelected = Boolean(e.target.checked);
      selectedRowIndices.clear();
      renderInspector(true);
      return;
    }
    allRowsVirtualSelected = false;
    const vis = getVisibleRowIndices(node);
    if (e.target.checked) {
      for (const idx of vis) selectedRowIndices.add(idx);
    } else {
      for (const idx of vis) selectedRowIndices.delete(idx);
    }
    renderInspector(true);
  });

  document.getElementById('insp-filter').addEventListener('input', (e) => {
    inspectorFilter = e.target.value;
    allRowsVirtualSelected = false;
    renderInspector(true);
  });

  const applyBatchMode = (mode) => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node) return;
    const totalRows = getNodeTotalRows(node);
    if (allRowsVirtualSelected && !inspectorFilter.trim()) {
      graph.setAllRowsState(node.id, mode);
      setStatus(`Updated all ${totalRows.toLocaleString()} entries on ${node.name}.`);
    } else if (selectedRowIndices.size > 0) {
      graph.setRowsState(node.id, selectedRowIndices, mode);
      setStatus(`Updated ${selectedRowIndices.size.toLocaleString()} selected entries on ${node.name}.`);
    } else if (inspectorFilter.trim()) {
      const vis = getVisibleRowIndices(node);
      graph.setRowsState(node.id, vis, mode);
      setStatus(`Updated ${vis.length.toLocaleString()} filtered entries on ${node.name}.`);
    } else {
      graph.setAllRowsState(node.id, mode);
      setStatus(`Updated all ${totalRows.toLocaleString()} entries on ${node.name}.`);
    }
    refreshAllUI({ keepInspectorInputs: true });
  };

  document.getElementById('btn-all-on').addEventListener('click', () => applyBatchMode(true));
  document.getElementById('btn-all-off').addEventListener('click', () => applyBatchMode(false));
  document.getElementById('btn-invert-on').addEventListener('click', () => applyBatchMode('invert'));

  document.getElementById('btn-del-rows').addEventListener('click', () => {
    const node = graph.inspectedId && graph.nodes.get(graph.inspectedId);
    if (!node || (!selectedRowIndices.size && !allRowsVirtualSelected)) return;
    const manualIdxs = [];
    if (allRowsVirtualSelected) {
      for (let m = 0; m < (node.manualRows?.length || 0); m++) manualIdxs.push(m);
    } else {
      for (const rIdx of selectedRowIndices) {
        const row = getNodeRowAt(node, rIdx);
        if (row?.manual && Number.isInteger(row.manualIndex)) {
          manualIdxs.push(row.manualIndex);
        }
      }
    }
    if (!manualIdxs.length) return;
    const removed = graph.deleteManualRows(node.id, manualIdxs);
    selectedRowIndices.clear();
    allRowsVirtualSelected = false;
    lastClickedRowIndex = -1;
    setStatus(`Deleted ${removed} entry(s) from ${node.name}.`);
    refreshAllUI({ keepInspectorInputs: true });
  });

  // Context menu buttons & explicit native contextmenu suppression on top-layer popover
  const ctxMenuEl = document.getElementById('ctx-menu');
  ctxMenuEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  ctxMenuEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cmd]');
    if (btn && !btn.disabled) executeContextCommand(btn.dataset.cmd);
  });

  // New Version & Version History Dialog
  document.getElementById('git-quick-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = document.getElementById('git-msg-input');
    const msg = inp.value.trim() || `Update ${graph.nodes.size} plain-text tensor nodes`;
    const filesMap = graph.toFilesMap();
    const res = await git.commit(filesMap, msg);
    inp.value = '';
    markWorkspaceSaved(filesMap, { updateHeadFolders: true });
    if (res.skipped) {
      setStatus(`No changes from current version ${res.sha.slice(0, 7)}.`);
    } else {
      setStatus(`Saved new version ${res.sha.slice(0, 7)}: "${msg}"`);
    }
    pendingVersionIdbCount++;
    syncBeforeUnloadGuard(filesMap);
    try {
      await persistWorkspace(filesMap);
    } finally {
      pendingVersionIdbCount = Math.max(0, pendingVersionIdbCount - 1);
      syncBeforeUnloadGuard();
    }
  });

  document.getElementById('btn-git-history').addEventListener('click', () => {
    selectedGitSha = git.head;
    renderGitHistoryDialog(false);
    document.getElementById('git-dialog').showModal();
  });

  document.getElementById('btn-git-diff-working').addEventListener('click', () => {
    renderGitHistoryDialog(true);
  });

  document.getElementById('btn-git-checkout').addEventListener('click', async () => {
    const commit = git.commits.find(c => c.sha === selectedGitSha);
    if (!commit) return;
    graph.pushUndo();
    graph.loadFromFilesMap(commit.files);
    git.head = commit.sha;
    markWorkspaceSaved(graph.toFilesMap(), { updateHeadFolders: true });
    document.getElementById('git-dialog').close();
    setStatus(`Using version ${commit.sha.slice(0, 7)}: "${commit.message}"`);
    pendingVersionIdbCount++;
    try {
      refreshAllUI();
    } finally {
      pendingVersionIdbCount = Math.max(0, pendingVersionIdbCount - 1);
      syncBeforeUnloadGuard();
    }
  });

  // Workspace Switcher (<select id="workspace-select">) + Isolated Disk Folder Workspaces
  const wsSelectEl = document.getElementById('workspace-select');
  if (wsSelectEl) {
    wsSelectEl.addEventListener('change', async () => {
      const targetId = wsSelectEl.value;
      if (targetId === '__new_workspace__') {
        wsSelectEl.value = activeWorkspaceId;
        openPromptDialog({
          title: 'New Workspace',
          label: 'Workspace Name (max 127 characters)',
          defaultValue: `Workspace ${workspaces.length + 1}`,
          showFolder: false
        }, async (rawName) => {
          const cleanName = clampFsName(rawName, `Workspace ${workspaces.length + 1}`);
          const ws = createNewBrowserWorkspace(cleanName);
          await switchToWorkspace(ws.id);
          setStatus(`Switched to new workspace "${ws.name}".`);
        });
        return;
      }
      if (targetId && targetId !== activeWorkspaceId) {
        await switchToWorkspace(targetId, { requestPerm: true });
      }
    });
  }

  // Open Local Disk Directory as an Isolated Switchable Workspace (never merges into existing workspace)
  document.getElementById('btn-mount-dir').addEventListener('click', async () => {
    if (!('showDirectoryPicker' in window)) {
      setStatus('File System Access API unavailable in this browser — use workspace switcher or Import/Export .txt.');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      await openDiskFolderWorkspace(handle);
    } catch (err) {
      if (err?.name !== 'AbortError') setStatus(`Folder open canceled or blocked: ${err.message}`);
    }
  });

  // Import .txt files
  const fileInp = document.getElementById('file-import-input');
  document.getElementById('btn-import-txt').addEventListener('click', () => fileInp.click());
  fileInp.addEventListener('change', async () => {
    const files = Array.from(fileInp.files || []);
    if (!files.length) return;
    graph.pushUndo();
    const reserved = new Set(graph.nodes.keys());
    let count = 0;
    const importedNodes = [];
    for (const f of files) {
      const txt = await f.text();
      if (
        txt.startsWith('=== TURNIXVARIATENSOR PLAIN-TEXT BUNDLE v1 ===') ||
        txt.startsWith('=== TENSORBUILDER PLAIN-TEXT BUNDLE v1 ===')
      ) {
        const chunks = txt.split(/^=== FILE: (.+?) ===$/m);
        const batch = [];
        const idMap = new Map();
        for (let i = 1; i < chunks.length; i += 2) {
          const path = chunks[i].trim();
          const body = (chunks[i + 1] || '').trimStart();
          const node = parseNodeTxt(body, path.split('/').pop());
          const origId = node.id;
          if (!node.id || reserved.has(node.id)) {
            node.id = graph.mintNodeId(reserved);
            if (origId) idMap.set(origId, node.id);
          } else {
            reserved.add(node.id);
          }
          batch.push(node);
        }
        for (const node of batch) {
          node.inputs = (node.inputs || [null, null, null]).map(inp => (inp && idMap.has(inp)) ? idMap.get(inp) : inp);
          if (node.folder) graph.addFolderHierarchy(node.folder);
          graph.nodes.set(node.id, node);
          importedNodes.push(node);
          count++;
        }
      } else {
        const node = parseNodeTxt(txt, f.name);
        if (!node.id || reserved.has(node.id)) {
          node.id = graph.mintNodeId(reserved);
        } else {
          reserved.add(node.id);
        }
        if (node.folder) graph.addFolderHierarchy(node.folder);
        graph.nodes.set(node.id, node);
        importedNodes.push(node);
        count++;
      }
    }
    fileInp.value = '';
    graph.evaluateAll();
    if (importedNodes.length) {
      graph.placeGroupWithoutCollision(importedNodes);
      if (graph.inspectedId) {
        graph.inspectedId = importedNodes[0].id;
      }
    }
    setStatus(`Imported ${count} plain-text .txt node(s).`);
    refreshAllUI();
  });

  // Export all nodes as plain-text .txt bundle (or single .txt if 1 node selected) — unbounded streaming
  document.getElementById('btn-export-txt').addEventListener('click', async () => {
    if (graph.selectedIds.size === 1) {
      const id = Array.from(graph.selectedIds)[0];
      const node = graph.nodes.get(id);
      if (node) {
        const fullPath = nodeFilePath(node);
        const fname = fullPath.split('/').pop();
        const estRows = getNodeTotalRows(node);
        const res = await exportUtf8ChunksToFile(
          serializeNodeTxtUtf8Chunks(node),
          fname,
          { estimatedItems: estRows }
        );
        if (res.canceled) {
          setStatus('Export canceled.');
          return;
        }
        try {
          const filesMap = graph.toFilesMap();
          const serialized = filesMap[fullPath] ?? serializeNodeTxt(node);
          const latest = git.head ? git.commits.find(c => c.sha === git.head) : null;
          const base = savedBaselineFiles ? { ...savedBaselineFiles } : (latest ? { ...latest.files } : {});
          const idSuffix = `__${node.id}.txt`;
          for (const k of Object.keys(base)) {
            if (k.endsWith(idSuffix)) delete base[k];
          }
          base[fullPath] = serialized;
          savedBaselineFiles = base;
          if (areFilesMapsEqual(savedBaselineFiles, filesMap)) {
            savedBaselineFoldersSig = getFoldersSignature(graph.folders);
          }
          updateGitIndicators(filesMap);
        } catch (_) {
          syncBeforeUnloadGuard();
        }
        setStatus(`Exported ${res.count.toLocaleString()} TSV row(s) to ${res.fileName}`);
        return;
      }
    }
    const enc = new TextEncoder();
    const sortedNodes = Array.from(graph.nodes.values())
      .map(n => ({ path: nodeFilePath(n), node: n }))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const estTotalRows = sortedNodes.reduce(
      (sum, { node: n }) => sum + getNodeTotalRows(n),
      0
    );
    const res = await exportUtf8ChunksToFile(
      (function* () {
        let cumulativeRows = 0;
        yield { bytes: enc.encode('=== TURNIXVARIATENSOR PLAIN-TEXT BUNDLE v1 ===\n\n'), totalExported: 0 };
        for (let i = 0; i < sortedNodes.length; i++) {
          const { path, node: n } = sortedNodes[i];
          yield { bytes: enc.encode(`=== FILE: ${path} ===\n`), totalExported: cumulativeRows };
          let nodeRows = 0;
          for (const { bytes, totalExported } of serializeNodeTxtUtf8Chunks(n)) {
            nodeRows = totalExported;
            yield { bytes, totalExported: cumulativeRows + nodeRows };
          }
          cumulativeRows += nodeRows;
          if (i < sortedNodes.length - 1) {
            yield { bytes: enc.encode('\n'), totalExported: cumulativeRows };
          }
        }
      })(),
      'TurnixVariaTensor_nodes.txt',
      { estimatedItems: estTotalRows }
    );
    if (res.canceled) {
      setStatus('Export canceled.');
      return;
    }
    try {
      const filesMap = graph.toFilesMap();
      markWorkspaceSaved(filesMap);
      updateGitIndicators(filesMap);
    } catch (_) {
      syncBeforeUnloadGuard();
    }
    setStatus(`Exported all ${sortedNodes.length} plain-text .txt node files (${res.count.toLocaleString()} TSV rows).`);
  });

  // Sync live unapplied input draft detection whenever user types or commits any input field
  document.addEventListener('input', () => syncBeforeUnloadGuard());
  document.addEventListener('change', () => syncBeforeUnloadGuard());

  window.addEventListener('resize', () => {
    if (inspectorFullscreen && graph.inspectedId && activeInspectorTab === 'list') {
      document.getElementById('inspector-body')?.onscroll?.();
    }
  });

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && inspectorFullscreen && !e.defaultPrevented) {
      const anyDialogOpen = Boolean(document.querySelector('dialog[open]'));
      const folderMenuOpen = !document.getElementById('insp-folder-menu')?.hidden;
      let ctxOpen = false;
      try { ctxOpen = Boolean(document.getElementById('ctx-menu')?.matches(':popover-open')); } catch (_) {}
      if (!anyDialogOpen && !folderMenuOpen && !ctxOpen) {
        e.preventDefault();
        setInspectorFullscreen(false);
        setStatus('Restored docked Right Panel.');
        return;
      }
    }

    // Never run canvas shortcuts (Delete, Ctrl+Z, ...) behind an open modal dialog
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault(); executeContextCommand('undo');
    } else if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
      e.preventDefault(); executeContextCommand('redo');
    } else if (inspectorFullscreen) {
      // Prevent invisible background canvas mutations while Right Panel occupies Full Screen
      return;
    } else if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault(); executeContextCommand('copy');
    } else if (mod && e.key.toLowerCase() === 'x') {
      e.preventDefault(); executeContextCommand('cut');
    } else if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault(); executeContextCommand('paste');
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault(); executeContextCommand('duplicate');
    } else if (e.key === 'Delete') {
      if (graph.selectedIds.size > 0) {
        e.preventDefault(); executeContextCommand('delete');
      }
    } else if (e.key.toLowerCase() === 'n' && !mod) {
      e.preventDefault(); promptCreateNode();
    } else if (e.key.toLowerCase() === 'f' && !mod) {
      e.preventDefault(); renderer?.fitView();
    } else if (e.key.toLowerCase() === 'g' && !mod) {
      e.preventDefault(); toggleGrid();
    }
  });
}

function startFpsMeter() {
  const el = document.getElementById('fps-counter');
  if (!el) return;
  let frames = 0;
  let lastTs = performance.now();
  const tick = (now) => {
    frames++;
    const dt = now - lastTs;
    if (dt >= 500) {
      const fps = Math.round((frames * 1000) / dt);
      el.textContent = `${fps} FPS`;
      frames = 0;
      lastTs = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ============================================================================
// Bootstrap Application
// ============================================================================
async function boot() {
  hydrateIcons();
  setupDialogs();
  setupSplitters();
  setupControlsAndShortcuts();
  startFpsMeter();

  const saved = await loadStateIDB();
  if (saved && Array.isArray(saved.workspaces) && saved.workspaces.length > 0) {
    workspaces = saved.workspaces.map(normalizeStoredWorkspace);
    activeWorkspaceId = workspaces.some(w => w.id === saved.activeWorkspaceId)
      ? saved.activeWorkspaceId
      : workspaces[0].id;
    if (DPR_STEPS.includes(saved.uiDpr)) {
      activeUiDpr = saved.uiDpr;
    }
    await loadWorkspaceIntoEngine(getActiveWorkspaceRecord(), { requestPerm: false });
  } else if (saved && saved.filesMap && Object.keys(saved.filesMap).length > 0) {
    // Migrate legacy single-workspace IndexedDB state seamlessly into 'ws_default'
    if (DPR_STEPS.includes(saved.uiDpr)) {
      activeUiDpr = saved.uiDpr;
    }
    const commits = Array.isArray(saved.commits) ? saved.commits : [];
    const head = saved.head || (commits[0]?.sha ?? null);
    const headCommit = head ? commits.find(c => c.sha === head) : null;
    const isCleanAtBoot = Boolean(headCommit && areFilesMapsEqual(headCommit.files, saved.filesMap));
    const foldersList = Array.isArray(saved.folders) ? saved.folders : [];
    const hFoldersSig = isCleanAtBoot
      ? getFoldersSignature(foldersList)
      : getFoldersSignature(extractFoldersFromFilesMap(headCommit?.files));
    const defaultWs = normalizeStoredWorkspace({
      id: 'ws_default',
      name: 'Default',
      kind: 'browser',
      dirHandle: null,
      filesMap: saved.filesMap,
      folders: foldersList,
      commits,
      head,
      knownDiskPaths: [],
      savedBaselineFiles: headCommit ? { ...headCommit.files } : null,
      savedBaselineFoldersSig: hFoldersSig,
      headCommitFoldersSig: hFoldersSig,
      isUnsaved: !isCleanAtBoot,
      camera: null
    });
    workspaces = [defaultWs];
    activeWorkspaceId = defaultWs.id;
    await loadWorkspaceIntoEngine(defaultWs, { requestPerm: false });
  } else {
    seedMockupWorkspace(graph);
    const bootFiles = graph.toFilesMap();
    await git.commit(bootFiles, 'Initial mockup workspace (2D LR matrix & 3D ABC tensor cube)');
    const foldersSig = getFoldersSignature(graph.folders);
    const defaultWs = normalizeStoredWorkspace({
      id: 'ws_default',
      name: 'Default',
      kind: 'browser',
      dirHandle: null,
      filesMap: bootFiles,
      folders: Array.from(graph.folders),
      commits: git.commits,
      head: git.head,
      knownDiskPaths: [],
      savedBaselineFiles: { ...bootFiles },
      savedBaselineFoldersSig: foldersSig,
      headCommitFoldersSig: foldersSig,
      isUnsaved: false,
      camera: null
    });
    workspaces = [defaultWs];
    activeWorkspaceId = defaultWs.id;
    markWorkspaceSaved(bootFiles, { updateHeadFolders: true });
  }

  const dpiBadge = document.getElementById('dpi-badge');
  dpiBadge.addEventListener('click', () => {
    const idx = DPR_STEPS.indexOf(activeUiDpr);
    const nextStep = DPR_STEPS[(idx + 1) % DPR_STEPS.length];
    applyUiDprStep(nextStep, { scaleCanvasZoom: true, save: true });
    setStatus(`Cycled UI DPR scale to ${formatDprLabel(nextStep)}`);
  });

  const canvas = document.getElementById('tensor-canvas');
  renderer = new TensorCanvasRenderer(canvas, graph, (backend) => {
    const gpuBadge = document.getElementById('gpu-badge');
    gpuBadge.textContent = backend;
    gpuBadge.classList.toggle('gpu-active', backend === 'WebGPU');
    dpiBadge.textContent = formatDprLabel(activeUiDpr);
  });

  setupCanvasInteractions(canvas);
  await renderer.init();
  applyUiDprStep(activeUiDpr, { scaleCanvasZoom: false, save: false });
  const activeWs = getActiveWorkspaceRecord();
  refreshAllUI({ skipDiskWrite: true });
  if (activeWs?.camera && Number.isFinite(activeWs.camera.zoom)) {
    renderer.pan.x = activeWs.camera.panX;
    renderer.pan.y = activeWs.camera.panY;
    renderer.zoom = activeWs.camera.zoom;
    updateStatsBar();
    renderer.requestRender();
  } else {
    renderer.fitView();
  }
}

boot();
