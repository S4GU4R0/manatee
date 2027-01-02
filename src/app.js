import { parseDSL, DEFAULT_DIAGRAM } from './parser.js';
import { layoutFlow } from './layout.js';
import { renderDiagram, FONT_FAMILY } from './renderer.js';
import { Camera } from './camera.js';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
const svg = $('diagram');
const workspace = $('workspace');
const PHONE = window.matchMedia('(max-width: 768px)');
const DARK = window.matchMedia('(prefers-color-scheme: dark)');

// Storage can be blocked (private browsing, sandboxed frames, strict privacy
// settings); then the choice just lasts for this visit.
const store = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { window.localStorage.setItem(key, value); } catch { /* not saved */ } },
};

const state = {
  text: '',
  flow: { nodes: [], edges: [] },
  errors: [],
  expanded: new Set(),
  directionPref: store.get('manatee.direction') || 'auto', // auto | TD | LR
  direction: 'TD',
  layout: null,
  mode: 'diagram', // phone only: code | diagram
  selected: null,
};

// ---------- text measuring (real fonts in the browser) ----------
const ctx = document.createElement('canvas').getContext('2d');
const widthCache = new Map();
function measure(text, size, weight = 500) {
  const key = `${weight}|${size}|${text}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    ctx.font = `${weight} ${size}px ${FONT_FAMILY}`;
    w = ctx.measureText(text).width;
    if (widthCache.size > 5000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

// ---------- camera ----------
const camera = new Camera(svg, {
  onChange: (cam) => {
    $('zoom-level').textContent = `${Math.round(cam.scale * 100)}%`;
  },
});
camera.onAutoFit = () => {
  // While the person hasn't moved the view, keep the diagram fitted, and let
  // Auto direction follow the pane's shape (for example when a phone turns).
  if (state.directionPref === 'auto' && state.flow.nodes.length) {
    const dir = chooseDirection();
    if (dir !== state.direction) {
      state.direction = dir;
      draw();
    }
  }
  fitView();
};

// ---------- parse, lay out, draw ----------
function layoutFor(direction) {
  return layoutFlow(state.flow, { direction, measure, expanded: state.expanded });
}

const PAD = 24;
function fitScale(L) {
  return Math.min(camera.width / (L.width + PAD * 2), camera.height / (L.height + PAD * 2));
}

/** Auto: pick the direction that shows the diagram largest. Ties go to left-to-right. */
function chooseDirection() {
  const td = layoutFor('TD');
  const lr = layoutFor('LR');
  const sTD = fitScale(td);
  const sLR = fitScale(lr);
  // a little stickiness so the diagram doesn't flip back and forth while typing
  const keep = state.direction === 'TD' ? sTD * 1.15 >= sLR : sLR * 1.15 >= sTD;
  if (state.layout && keep) return state.direction;
  return sLR >= sTD * 0.95 ? 'LR' : 'TD';
}

function parse() {
  const { flow, errors } = parseDSL(state.text);
  state.flow = flow;
  state.errors = errors;
  // forget folded/open state for subprocesses that no longer exist
  const ids = new Set();
  const walk = (f) => f.nodes.forEach((n) => (ids.add(n.id), n.children && walk(n.children)));
  walk(flow);
  state.expanded.forEach((id) => ids.has(id) || state.expanded.delete(id));
  showProblems();
}

function draw() {
  if (!state.flow.nodes.length) {
    svg.innerHTML = '';
    $('empty').hidden = false;
    state.layout = null;
    updateDirectionButton();
    return;
  }
  $('empty').hidden = true;
  if (state.directionPref !== 'auto') state.direction = state.directionPref;
  const L = layoutFor(state.direction);
  state.layout = L;
  const { inner } = renderDiagram(L, { theme: DARK.matches ? 'dark' : 'light', idPrefix: 'mt', padding: PAD });
  svg.innerHTML = inner;
  svg.setAttribute('font-family', FONT_FAMILY);
  camera.setContent({ x: -PAD, y: -PAD, w: L.width + PAD * 2, h: L.height + PAD * 2 });
  if (state.selected) markSelected(state.selected);
  updateDirectionButton();
}

function fitView() {
  if (!state.layout) return;
  camera.fit(state.direction);
}

/** Full update after the text changed. */
function refresh({ refit = false } = {}) {
  parse();
  if (state.directionPref === 'auto' && state.flow.nodes.length) state.direction = chooseDirection();
  const hadLayout = !!state.layout;
  draw();
  if (refit || !hadLayout || !camera.userMoved) fitView();
  else camera.apply();
  updateUrl();
}

// ---------- problems list ----------
function showProblems() {
  const box = $('problems');
  const badge = $('error-badge');
  const errs = state.errors;
  const count = errs.filter((e) => e.severity !== 'warning').length;
  badge.hidden = !errs.length;
  badge.textContent = errs.length;
  badge.className = `badge ${count ? 'error' : 'warning'}`;
  badge.setAttribute('aria-label', `${errs.length} problem${errs.length === 1 ? '' : 's'}`);
  if (!errs.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  box.innerHTML = '';
  errs.slice(0, 50).forEach((e) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `problem ${e.severity === 'warning' ? 'warning' : 'error'}`;
    const line = document.createElement('span');
    line.className = 'line';
    line.textContent = `Line ${e.line}`;
    const msg = document.createElement('span');
    msg.textContent = e.message;
    b.append(line, msg);
    b.addEventListener('click', () => goToLine(e.line));
    box.append(b);
  });
}

function goToLine(lineNo) {
  const lines = editor.value.split('\n');
  let start = 0;
  for (let i = 0; i < lineNo - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[lineNo - 1] || '').length;
  if (PHONE.matches) setMode('code');
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(start, end);
  // scroll the line into view
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
  editor.scrollTop = Math.max(0, (lineNo - 3) * lh);
}

// ---------- nodes: select, open, fold ----------
function findNode(id, L = state.layout, ox = 0, oy = 0) {
  if (!L) return null;
  for (const n of L.nodes) {
    if (n.id === id) return { node: n, box: { x: n.x + ox, y: n.y + oy, w: n.w, h: n.h } };
    if (n.expanded) {
      const hit = findNode(id, n.child, ox + n.x + n.childOffset.x, oy + n.y + n.childOffset.y);
      if (hit) return hit;
    }
  }
  return null;
}

function markSelected(id) {
  svg.querySelectorAll('.node.selected').forEach((g) => g.classList.remove('selected'));
  const g = svg.querySelector(`.node[data-id="${CSS.escape(id)}"]`);
  if (g) g.classList.add('selected');
}

function toggleSubprocess(id) {
  if (state.expanded.has(id)) state.expanded.delete(id);
  else state.expanded.add(id);
  if (state.directionPref === 'auto') state.direction = chooseDirection();
  draw();
  const hit = findNode(id);
  if (hit) camera.reveal(hit.box);
  const g = svg.querySelector(`.node[data-id="${CSS.escape(id)}"]`);
  if (g) g.focus({ preventScroll: true });
}

function activateNode(g, viaKeyboard) {
  const id = g.dataset.id;
  state.selected = id;
  markSelected(id);
  if (g.dataset.toggle) {
    toggleSubprocess(id);
    return;
  }
  const line = Number(g.dataset.line);
  if (!line) return;
  if (PHONE.matches && !viaKeyboard) {
    toast(`Line ${line}. Open Code to edit it.`);
    return;
  }
  goToLine(line);
}

svg.addEventListener('click', (e) => {
  const g = e.target.closest('.node');
  if (!g) {
    state.selected = null;
    markSelected('');
    return;
  }
  activateNode(g, false);
});

svg.addEventListener('keydown', (e) => {
  const g = e.target.closest && e.target.closest('.node');
  if (g && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    activateNode(g, true);
    return;
  }
  const step = 60;
  const keys = {
    ArrowLeft: () => camera.panBy(step, 0),
    ArrowRight: () => camera.panBy(-step, 0),
    ArrowUp: () => camera.panBy(0, step),
    ArrowDown: () => camera.panBy(0, -step),
    '+': () => camera.zoomAt(1.2),
    '=': () => camera.zoomAt(1.2),
    '-': () => camera.zoomAt(1 / 1.2),
    _: () => camera.zoomAt(1 / 1.2),
    0: fitView,
    f: fitView,
    F: fitView,
  };
  if (keys[e.key] && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    keys[e.key]();
  }
});

// Keep a focused step on screen when moving through steps with Tab.
svg.addEventListener('focusin', (e) => {
  const g = e.target.closest && e.target.closest('.node');
  if (!g) return;
  const hit = findNode(g.dataset.id);
  if (hit) camera.reveal(hit.box, 32);
});

// ---------- direction ----------
const DIR_LABEL = { auto: 'Auto', TD: 'Down', LR: 'Right' };
function updateDirectionButton() {
  const arrow = state.direction === 'LR' ? '→' : '↓';
  const btn = $('direction-btn');
  btn.textContent = state.directionPref === 'auto' ? `Auto ${arrow}` : `${arrow}`;
  btn.setAttribute('aria-label', `Flow direction: ${DIR_LABEL[state.directionPref]}${state.directionPref === 'auto' ? `, now ${state.direction === 'LR' ? 'right' : 'down'}` : ''}. Change`);
}

function cycleDirection() {
  const order = ['auto', 'TD', 'LR'];
  state.directionPref = order[(order.indexOf(state.directionPref) + 1) % order.length];
  store.set('manatee.direction', state.directionPref);
  state.direction = state.directionPref === 'auto' ? chooseDirection() : state.directionPref;
  draw();
  fitView();
  toast(`Flow: ${DIR_LABEL[state.directionPref]}${state.directionPref === 'auto' ? ' (fits the screen)' : ''}`);
}

// ---------- phone: one pane at a time ----------
function setMode(mode) {
  state.mode = mode;
  applyMode();
}

function applyMode() {
  const phone = PHONE.matches;
  workspace.dataset.mode = phone ? state.mode : 'split';
  document.querySelectorAll('.view-btn').forEach((b) => b.setAttribute('aria-pressed', String(phone && b.dataset.mode === state.mode)));
}
document.querySelectorAll('.view-btn').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
PHONE.addEventListener('change', applyMode);

// ---------- desktop: resizable split ----------
(function setupResizer() {
  const handle = $('resizer');
  const setWidth = (px) => {
    const max = workspace.clientWidth - 280;
    const w = Math.max(220, Math.min(px, max));
    workspace.style.setProperty('--code-width', `${w}px`);
  };
  handle.addEventListener('pointerdown', (e) => {
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => setWidth(ev.clientX - workspace.getBoundingClientRect().left);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
  handle.addEventListener('keydown', (e) => {
    const cur = $('editor').closest('.pane').getBoundingClientRect().width;
    if (e.key === 'ArrowLeft') setWidth(cur - 32);
    else if (e.key === 'ArrowRight') setWidth(cur + 32);
    else return;
    e.preventDefault();
  });
})();

// ---------- editor ----------
let typingTimer;
editor.addEventListener('input', () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    state.text = editor.value;
    refresh();
  }, 150);
});
// Tab inserts two spaces in the editor; Escape then Tab leaves it.
let escaped = false;
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    escaped = true;
    return;
  }
  if (e.key === 'Tab' && !escaped && !e.shiftKey) {
    e.preventDefault();
    const { selectionStart: s, selectionEnd: en } = editor;
    editor.setRangeText('  ', s, en, 'end');
    editor.dispatchEvent(new Event('input'));
  }
  escaped = false;
});

// ---------- link, files ----------
// Same format as earlier versions, so old links keep working.
const encode = (text) => btoa(encodeURIComponent(text));
const decode = (data) => decodeURIComponent(atob(data));
function linkFor(text) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('d', encode(text));
  return url.toString();
}
const IMAGE_BASE = 'https://n8n.saguaroprole.com/webhook/manatee';
function imageLinkFor(text) {
  return IMAGE_BASE + '.png?d=' + encodeURIComponent(encode(text));
}
let urlTimer;
function updateUrl() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    try {
      window.history.replaceState(null, '', linkFor(state.text));
    } catch {
      /* very long diagrams can exceed URL limits; the editor still has the text */
    }
  }, 400);
}
function loadFromUrl() {
  const data = new URLSearchParams(window.location.search).get('d');
  if (!data) return null;
  try {
    return decode(data);
  } catch {
    toast('That link could not be read, so the example is shown instead.', 'error');
    return null;
  }
}

async function share() {
  const url = linkFor(state.text);
  try {
    if (navigator.share && PHONE.matches) {
      await navigator.share({ title: 'Manatee diagram', url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    window.prompt('Copy this link:', url);
  }
}

async function copyImageLink() {
  const url = imageLinkFor(state.text);
  try {
    await navigator.clipboard.writeText(url);
    toast('Image link copied');
  } catch {
    window.prompt('Copy this image link:', url);
  }
}

function exportFile() {
  const blob = new Blob([state.text], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'diagram.manatee';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Saved diagram.manatee');
}

$('file-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  file.text().then((text) => {
    editor.value = text;
    state.text = text;
    state.expanded.clear();
    refresh({ refit: true });
    toast(`Opened ${file.name}`);
  });
  e.target.value = '';
});

// ---------- toast ----------
let toastTimer;
function toast(message, type = 'ok') {
  const t = $('toast');
  t.textContent = message;
  t.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2600);
}

// ---------- commands ----------
const COMMANDS = [
  { id: 'fit', name: 'Fit diagram to screen', keys: 'F', run: fitView },
  { id: 'zoom-in', name: 'Zoom in', keys: '+', run: () => camera.zoomAt(1.2) },
  { id: 'zoom-out', name: 'Zoom out', keys: '-', run: () => camera.zoomAt(1 / 1.2) },
  { id: 'direction', name: 'Change flow direction (Auto, down, right)', run: cycleDirection },
  { id: 'open-all', name: 'Open all subprocesses', run: () => setAllSubprocesses(true) },
  { id: 'fold-all', name: 'Fold all subprocesses', run: () => setAllSubprocesses(false) },
  { id: 'import', name: 'Open a file', run: () => $('file-input').click() },
  { id: 'export', name: 'Save as a file', run: exportFile },
  { id: 'share', name: 'Copy share link', run: share },
  { id: 'image-link', name: 'Copy PNG image link', run: copyImageLink },
  { id: 'example', name: 'Load the example diagram', run: loadExample },
  { id: 'code', name: 'Go to the code', run: () => (PHONE.matches ? setMode('code') : editor.focus()) },
  { id: 'diagram', name: 'Go to the diagram', run: () => (PHONE.matches && setMode('diagram'), svg.focus()) },
  { id: 'help', name: 'Help', run: () => $('help-modal').showModal() },
];
const byCmd = Object.fromEntries(COMMANDS.map((c) => [c.id, c]));
byCmd.palette = { run: openPalette };

function setAllSubprocesses(open) {
  state.expanded.clear();
  if (open) {
    const walk = (f) => f.nodes.forEach((n) => n.type === 'subprocess' && n.children && n.children.nodes.length && (state.expanded.add(n.id), walk(n.children)));
    walk(state.flow);
  }
  if (state.directionPref === 'auto') state.direction = chooseDirection();
  draw();
  fitView();
}

function loadExample() {
  if (state.text.trim() && state.text !== DEFAULT_DIAGRAM && !window.confirm('Replace your diagram with the example?')) return;
  editor.value = DEFAULT_DIAGRAM;
  state.text = DEFAULT_DIAGRAM;
  state.expanded.clear();
  refresh({ refit: true });
}

let paletteItems = [];
let paletteIndex = 0;
function renderPalette() {
  const q = $('command-search').value.toLowerCase().trim();
  paletteItems = COMMANDS.filter((c) => !q || c.name.toLowerCase().includes(q));
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  const list = $('command-list');
  list.innerHTML = '';
  paletteItems.forEach((c, i) => {
    const li = document.createElement('li');
    li.role = 'option';
    li.id = `cmd-${c.id}`;
    li.setAttribute('aria-selected', String(i === paletteIndex));
    li.textContent = c.name;
    if (c.keys) {
      const k = document.createElement('kbd');
      k.textContent = c.keys;
      li.append(k);
    }
    li.addEventListener('click', () => runFromPalette(c));
    list.append(li);
  });
  $('command-search').setAttribute('aria-activedescendant', paletteItems[paletteIndex] ? `cmd-${paletteItems[paletteIndex].id}` : '');
}
function openPalette() {
  const d = $('command-palette');
  if (d.open) return d.close();
  $('command-search').value = '';
  paletteIndex = 0;
  renderPalette();
  d.showModal();
  // on a phone, don't pop the keyboard up over the list
  if (!PHONE.matches) $('command-search').focus();
  else $('command-list').firstElementChild?.focus?.();
}
function runFromPalette(c) {
  $('command-palette').close();
  c.run();
}
$('command-search').addEventListener('input', () => {
  paletteIndex = 0;
  renderPalette();
});
$('command-search').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') paletteIndex = Math.min(paletteIndex + 1, paletteItems.length - 1);
  else if (e.key === 'ArrowUp') paletteIndex = Math.max(paletteIndex - 1, 0);
  else if (e.key === 'Enter') {
    if (paletteItems[paletteIndex]) runFromPalette(paletteItems[paletteIndex]);
    e.preventDefault();
    return;
  } else return;
  e.preventDefault();
  renderPalette();
  const sel = $('command-list').children[paletteIndex];
  if (sel) sel.scrollIntoView({ block: 'nearest' });
});

document.querySelectorAll('[data-cmd]').forEach((b) =>
  b.addEventListener('click', () => {
    const c = byCmd[b.dataset.cmd];
    if (c) c.run();
  }),
);
document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((d) =>
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close(); // tap outside closes
  }),
);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
  }
});

// ---------- theme ----------
DARK.addEventListener('change', () => {
  draw();
  camera.apply();
});

// ---------- start ----------
function start() {
  const fromUrl = loadFromUrl();
  state.text = fromUrl ?? DEFAULT_DIAGRAM;
  editor.value = state.text;
  applyMode();
  // wait one frame so the panes have their real size before fitting
  requestAnimationFrame(() => {
    parse();
    if (state.directionPref === 'auto' && state.flow.nodes.length) state.direction = chooseDirection();
    draw();
    fitView();
  });
}
document.fonts && document.fonts.ready.then(() => widthCache.clear());
start();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    try {
      navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline mode is not available:', err));
    } catch (err) {
      console.warn('Offline mode is not available:', err);
    }
  });
}

// for tests and the console
window.manatee = { state, camera, refresh, fitView };
