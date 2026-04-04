/**
 * Main App Logic
 * Handles editor, diagram rendering, subprocess expansion, modals
 */

// State
let currentDsl = DEFAULT_DIAGRAM;
let zoomLevel = 1;
let panX = 0;
let panY = 0;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;

// Subprocess state - exposed to window for renderer access
window.expandedSubprocesses = new Set();
let modalNode = null;
let modalZoomLevel = 1;
let modalPanX = 0;
let modalPanY = 0;
let isModalDragging = false;
let modalDragStartX = 0;
let modalDragStartY = 0;

// Mobile view mode
let viewMode = 'split'; // 'split', 'code', 'diagram'
let isMobile = false;

// DOM Elements
let editor;
let diagramSvg;
let diagramGroup;
let diagramPane;
let editorPane;

// Taglines
const TAGLINES = [
  "BPMN diagrams, the chill way",
  "Flow charts, but make it cozy",
  "Mermaid's laid-back cousin",
  "Diagrams at manatee speed",
  "Zero stress diagramming",
  "Sea you later, complex tools",
];

// Initialize
function init() {
  editor = document.getElementById('editor');
  diagramSvg = document.getElementById('diagram');
  diagramPane = document.querySelector('.diagram-pane');
  editorPane = document.querySelector('.editor-pane');

  // Set random tagline
  const taglineEl = document.querySelector('.tagline');
  if (taglineEl) {
    taglineEl.textContent = TAGLINES[Math.floor(Math.random() * TAGLINES.length)];
  }

  // Set up subprocess callbacks
  setSubprocessCallbacks(
    toggleSubprocess,
    openModal
  );

  // Check mobile
  checkMobile();
  window.addEventListener('resize', checkMobile);

  // Load from URL or default
  const initialDsl = loadFromUrl();
  if (initialDsl) {
    currentDsl = initialDsl;
    editor.value = currentDsl;
  } else {
    currentDsl = DEFAULT_DIAGRAM;
    editor.value = currentDsl;
  }

  // Event listeners
  editor.addEventListener('input', handleEditorInput);
  
  // Setup resizer
  setupResizer();
  
  // Diagram pan/zoom
  const container = document.querySelector('.diagram-container');
  container.addEventListener('mousedown', handleMouseDown);
  container.addEventListener('mousemove', handleMouseMove);
  container.addEventListener('mouseup', handleMouseUp);
  container.addEventListener('mouseleave', handleMouseUp);
  container.addEventListener('wheel', handleWheel, { passive: false });

  // Touch support
  container.addEventListener('touchstart', handleTouchStart, { passive: false });
  container.addEventListener('touchmove', handleTouchMove, { passive: false });
  container.addEventListener('touchend', handleTouchEnd);

  // File input
  document.getElementById('file-input').addEventListener('change', handleFileUpload);

  // Modal events
  const modalContainer = document.querySelector('.modal-container');
  if (modalContainer) {
    modalContainer.addEventListener('mousedown', handleModalMouseDown);
    modalContainer.addEventListener('mousemove', handleModalMouseMove);
    modalContainer.addEventListener('mouseup', handleModalMouseUp);
    modalContainer.addEventListener('wheel', handleModalWheel, { passive: false });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', handleKeyDown);

  // Command palette
  const commandSearch = document.getElementById('command-search');
  if (commandSearch) {
    commandSearch.addEventListener('input', (e) => {
      filterCommands(e.target.value);
    });
  }
  
  const commandPalette = document.getElementById('command-palette');
  if (commandPalette) {
    commandPalette.addEventListener('close', () => {
      commandPaletteOpen = false;
      selectedCommandIndex = 0;
    });
  }

  // Initial render
  updateDiagram();
}

function checkMobile() {
  isMobile = window.innerWidth < 768;
  const mobileNav = document.querySelector('.mobile-nav');
  const editorLayout = document.querySelector('.editor-layout');
  
  if (isMobile) {
    if (mobileNav) mobileNav.style.display = 'flex';
    if (editorLayout) editorLayout.classList.add('mobile');
    // Default to code view on mobile initially
    if (viewMode === 'split') setViewMode('code');
  } else {
    if (mobileNav) mobileNav.style.display = 'none';
    if (editorLayout) editorLayout.classList.remove('mobile');
    setViewMode('split');
  }
}

function setViewMode(mode) {
  viewMode = mode;
  const editorPane = document.querySelector('.editor-pane');
  const diagramPane = document.querySelector('.diagram-pane');
  
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  document.querySelector(`.view-btn[data-mode="${mode}"]`)?.classList.add('active');
  
  if (mode === 'split') {
    editorPane.style.display = 'flex';
    diagramPane.style.display = 'flex';
    editorPane.style.width = '50%';
    diagramPane.style.width = '50%';
  } else if (mode === 'code') {
    editorPane.style.display = 'flex';
    diagramPane.style.display = 'none';
    editorPane.style.width = '100%';
  } else if (mode === 'diagram') {
    editorPane.style.display = 'none';
    diagramPane.style.display = 'flex';
    diagramPane.style.width = '100%';
  }
}

function handleEditorInput(e) {
  currentDsl = e.target.value;
  updateDiagram();
  updateUrl();
}

function updateDiagram() {
  try {
    const diagram = parseDSL(currentDsl);
    const layout = layoutDiagram(diagram.flow);
    
    // Update node count
    const countEl = document.getElementById('node-count');
    countEl.textContent = `${layout.nodes.length} nodes, ${layout.edges.length} edges`;
    
    // Store layout for modal reference
    window.currentLayout = layout;
    
    // Render
    renderDiagram(layout, 'diagram');
    
    // Apply current transform
    diagramGroup = document.getElementById('diagram-group');
    applyTransform();
    
  } catch (e) {
    console.error('Parse error:', e);
  }
}

// Subprocess handling
function toggleSubprocess(nodeId) {
  if (window.expandedSubprocesses.has(nodeId)) {
    window.expandedSubprocesses.delete(nodeId);
  } else {
    window.expandedSubprocesses.add(nodeId);
  }
  updateDiagram();
}

// Modal handling
function openModal(node) {
  modalNode = node;
  modalZoomLevel = 1;
  modalPanX = 0;
  modalPanY = 0;
  
  const modal = document.getElementById('subprocess-modal');
  const title = document.getElementById('modal-title');
  
  title.textContent = node.label;
  modal.showModal();
  
  // Render the subprocess flow in modal
  if (node.children) {
    // Need to layout the nested flow
    const nestedLayout = layoutNestedFlow(node.children);
    
    // Calculate proper viewBox
    const svg = document.getElementById('modal-diagram');
    const padding = 60;
    const width = Math.max(nestedLayout.bounds.width + padding * 2, 400);
    const height = Math.max(nestedLayout.bounds.height + padding * 2, 300);
    svg.setAttribute('viewBox', `${-padding} ${-padding} ${width} ${height}`);
    
    renderModalDiagram(nestedLayout, 'modal-diagram');
  }
}

function closeModal() {
  const modal = document.getElementById('subprocess-modal');
  modal.close();
  modalNode = null;
}

function modalZoomIn() {
  modalZoomLevel = Math.min(modalZoomLevel * 1.2, 4);
  applyModalTransform();
}

function modalZoomOut() {
  modalZoomLevel = Math.max(modalZoomLevel / 1.2, 0.25);
  applyModalTransform();
}

function modalReset() {
  modalZoomLevel = 1;
  modalPanX = 0;
  modalPanY = 0;
  applyModalTransform();
}

function applyModalTransform() {
  const modalGroup = document.querySelector('#modal-diagram > g');
  if (modalGroup) {
    modalGroup.style.transform = `translate(${modalPanX}px, ${modalPanY}px) scale(${modalZoomLevel})`;
    modalGroup.style.transformOrigin = '0 0';
    document.getElementById('modal-zoom-level').textContent = `${Math.round(modalZoomLevel * 100)}%`;
  }
}

// Command palette
const COMMANDS = [
  { name: 'Open Command Palette', action: toggleCommandPalette, shortcut: 'Ctrl/Cmd + K' },
  { name: 'Zoom In', action: zoomIn, shortcut: 'Ctrl/Cmd + +' },
  { name: 'Zoom Out', action: zoomOut, shortcut: 'Ctrl/Cmd + -' },
  { name: 'Reset Zoom', action: resetZoom, shortcut: 'Ctrl/Cmd + 0' },
  { name: 'Fit to View', action: fitToView, shortcut: 'Ctrl/Cmd + F' },
  { name: 'Show Help', action: toggleHelp, shortcut: '❓ Help button' },
  { name: 'Import File', action: importFile, shortcut: '📂 Import button' },
  { name: 'Export File', action: exportFile, shortcut: '💾 Export button' },
  { name: 'Share Link', action: shareLink, shortcut: '🔗 Share button' },
  { name: 'Focus Editor', action: () => document.getElementById('editor')?.focus(), shortcut: 'Click editor' },
  { name: 'Toggle Split/Code View', action: () => setViewMode(viewMode === 'split' ? 'code' : 'split'), shortcut: 'Mobile buttons' },
];

let commandPaletteOpen = false;
let selectedCommandIndex = 0;
let filteredCommands = [...COMMANDS];

function toggleCommandPalette() {
  const palette = document.getElementById('command-palette');
  if (!palette) return;
  
  if (palette.open) {
    palette.close();
    commandPaletteOpen = false;
    selectedCommandIndex = 0;
  } else {
    palette.showModal();
    commandPaletteOpen = true;
    filteredCommands = [...COMMANDS];
    selectedCommandIndex = 0;
    updateCommandList();
    const searchInput = document.getElementById('command-search');
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
      searchInput.select();
    }
  }
}

function updateCommandList() {
  const list = document.getElementById('command-list');
  if (!list) return;
  
  list.innerHTML = '';
  
  filteredCommands.forEach((cmd, index) => {
    const item = document.createElement('div');
    item.className = `command-item ${index === selectedCommandIndex ? 'selected' : ''}`;
    item.innerHTML = `
      <div class="command-name">${cmd.name}</div>
      <div class="command-shortcut">${cmd.shortcut}</div>
    `;
    item.addEventListener('click', () => executeCommand(cmd));
    list.appendChild(item);
  });
}

function filterCommands(searchTerm) {
  const term = searchTerm.toLowerCase().trim();
  if (!term) {
    filteredCommands = [...COMMANDS];
  } else {
    filteredCommands = COMMANDS.filter(cmd => 
      cmd.name.toLowerCase().includes(term) || 
      cmd.shortcut.toLowerCase().includes(term)
    );
  }
  selectedCommandIndex = Math.min(selectedCommandIndex, filteredCommands.length - 1);
  if (selectedCommandIndex < 0) selectedCommandIndex = 0;
  updateCommandList();
}

function executeCommand(cmd) {
  toggleCommandPalette();
  cmd.action();
}

function handleCommandPaletteKeyDown(e) {
  if (!commandPaletteOpen) return;
  
  const searchInput = document.getElementById('command-search');
  
  // Escape closes palette (or clears search if there's text)
  if (e.key === 'Escape') {
    if (searchInput && searchInput.value.trim() !== '') {
      searchInput.value = '';
      filterCommands('');
    } else {
      toggleCommandPalette();
    }
    e.preventDefault();
    return;
  }
  
  // Handle arrow navigation regardless of focus within palette
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    // Ensure search input is focused for typing
    if (searchInput && document.activeElement !== searchInput) {
      searchInput.focus();
    }
    if (filteredCommands.length === 0) return;
    
    if (e.key === 'ArrowDown') {
      selectedCommandIndex = (selectedCommandIndex + 1) % filteredCommands.length;
    } else {
      selectedCommandIndex = (selectedCommandIndex - 1 + filteredCommands.length) % filteredCommands.length;
    }
    updateCommandList();
    const selectedItem = document.querySelector('.command-item.selected');
    if (selectedItem) {
      selectedItem.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  
  // Enter executes selected command
  if (e.key === 'Enter' && filteredCommands.length > 0) {
    e.preventDefault();
    executeCommand(filteredCommands[selectedCommandIndex]);
    return;
  }
  
  // If palette is open but search not focused, focus search on typing
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (searchInput) {
      if (document.activeElement !== searchInput) {
        searchInput.focus();
        // If the input already has text, don't append - replace? Actually we want to start new search.
        // But typical behavior: typing while list focused starts new search.
        // Let's clear if the search input is not focused
        searchInput.value = e.key;
        filterCommands(e.key);
      } else {
        // Already focused, let the input handle it naturally (default behavior)
        // We'll still filter on input event via listener
        return;
      }
      e.preventDefault();
    }
  }
}

// Modal mouse handlers
function handleModalMouseDown(e) {
  if (e.target.closest('button') || e.target.closest('.diagram-node')) return;
  isModalDragging = true;
  modalDragStartX = e.clientX - modalPanX;
  modalDragStartY = e.clientY - modalPanY;
  document.getElementById('modal-diagram').style.cursor = 'grabbing';
}

function handleModalMouseMove(e) {
  if (!isModalDragging) return;
  modalPanX = e.clientX - modalDragStartX;
  modalPanY = e.clientY - modalDragStartY;
  applyModalTransform();
}

function handleModalMouseUp() {
  isModalDragging = false;
  document.getElementById('modal-diagram').style.cursor = 'grab';
}

function handleModalWheel(e) {
  e.preventDefault();
  const delta = e.deltaY > 0 ? 0.9 : 1.1;
  modalZoomLevel = Math.min(Math.max(modalZoomLevel * delta, 0.25), 4);
  applyModalTransform();
}

// URL handling
function updateUrl() {
  if (typeof window === 'undefined') return;
  try {
    const encoded = btoa(encodeURIComponent(currentDsl));
    const url = new URL(window.location.href.split('?')[0]);
    url.searchParams.set('d', encoded);
    window.history.replaceState({}, '', url.toString());
  } catch (e) {
    console.error('Failed to encode URL:', e);
  }
}

function loadFromUrl() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const data = params.get('d');
  if (data) {
    try {
      return decodeURIComponent(atob(data));
    } catch {
      return null;
    }
  }
  return null;
}

// File operations
function importFile() {
  document.getElementById('file-input').click();
}

function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    const text = event.target?.result;
    if (typeof text === 'string') {
      editor.value = text;
      currentDsl = text;
      updateDiagram();
      updateUrl();
      showToast('File imported!');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

function exportFile() {
  const blob = new Blob([currentDsl], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'diagram.manatee';
  a.click();
  URL.revokeObjectURL(url);
  showToast('File downloaded!');
}

function shareLink() {
  try {
    const encoded = btoa(encodeURIComponent(currentDsl));
    const url = new URL(window.location.href.split('?')[0]);
    url.searchParams.set('d', encoded);
    navigator.clipboard.writeText(url.toString());
    showToast('Link copied to clipboard!');
  } catch (e) {
    console.error('Failed to copy:', e);
    showToast('Failed to copy link', 'error');
  }
}

// Help modal
function toggleHelp() {
  const modal = document.getElementById('help-modal');
  if (modal.open) {
    modal.close();
  } else {
    modal.showModal();
  }
}

// Toast notifications
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  
  setTimeout(() => {
    toast.classList.remove('show');
  }, 2000);
}

// Pan/Zoom handling
function applyTransform() {
  if (diagramGroup) {
    diagramGroup.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;
    diagramGroup.style.transformOrigin = '0 0';
    document.getElementById('zoom-level').textContent = `${Math.round(zoomLevel * 100)}%`;
  }
}

function handleMouseDown(e) {
  if (e.target.closest('.diagram-node') || e.target.closest('.subprocess-btn') || e.target.closest('button')) return;
  isDragging = true;
  dragStartX = e.clientX - panX;
  dragStartY = e.clientY - panY;
  diagramSvg.style.cursor = 'grabbing';
}

function handleMouseMove(e) {
  if (!isDragging) return;
  panX = e.clientX - dragStartX;
  panY = e.clientY - dragStartY;
  applyTransform();
}

function handleMouseUp() {
  isDragging = false;
  diagramSvg.style.cursor = 'grab';
}

function handleWheel(e) {
  e.preventDefault();
  const delta = e.deltaY > 0 ? 0.9 : 1.1;
  zoomLevel = Math.min(Math.max(zoomLevel * delta, 0.25), 4);
  applyTransform();
}

// Touch handling
function handleTouchStart(e) {
  if (e.touches.length === 1) {
    const target = e.target;
    if (target.closest('.diagram-node') || target.closest('.subprocess-btn') || target.closest('button')) return;
    isDragging = true;
    dragStartX = e.touches[0].clientX - panX;
    dragStartY = e.touches[0].clientY - panY;
  }
}

function handleTouchMove(e) {
  if (isDragging && e.touches.length === 1) {
    panX = e.touches[0].clientX - dragStartX;
    panY = e.touches[0].clientY - dragStartY;
    applyTransform();
  }
}

function handleTouchEnd() {
  isDragging = false;
}

function zoomIn() {
  zoomLevel = Math.min(zoomLevel * 1.2, 4);
  applyTransform();
}

function zoomOut() {
  zoomLevel = Math.max(zoomLevel / 1.2, 0.25);
  applyTransform();
}

function resetZoom() {
  zoomLevel = 1;
  panX = 0;
  panY = 0;
  applyTransform();
}

function fitToView() {
  if (!window.currentLayout) return;
  
  const diagramContainer = document.querySelector('.diagram-container');
  if (!diagramContainer) return;
  
  const containerWidth = diagramContainer.clientWidth;
  const containerHeight = diagramContainer.clientHeight;
  const bounds = window.currentLayout.bounds;
  
  // Add padding (60px on each side, matching renderer's padding)
  const padding = 60;
  const contentWidth = bounds.width + padding * 2;
  const contentHeight = bounds.height + padding * 2;
  
  // Calculate zoom to fit container
  const zoomX = containerWidth / contentWidth;
  const zoomY = containerHeight / contentHeight;
  const zoom = Math.min(zoomX, zoomY, 1); // Don't zoom in more than 100%
  
  // Center the diagram
  zoomLevel = Math.max(zoom, 0.25); // Minimum zoom 25%
  panX = (containerWidth - contentWidth * zoomLevel) / 2;
  panY = (containerHeight - contentHeight * zoomLevel) / 2;
  
  applyTransform();
}

function handleKeyDown(e) {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const cmdKey = isMac ? e.metaKey : e.ctrlKey;
  
  // Command palette toggle (Cmd/Ctrl+K) - works even from input/textarea
  if (cmdKey && e.key === 'k') {
    e.preventDefault();
    toggleCommandPalette();
    return;
  }
  
  // If command palette is open, let it handle keys - works even from input/textarea
  if (commandPaletteOpen) {
    handleCommandPaletteKeyDown(e);
    return;
  }
  
  // Only handle other shortcuts if not in text input/textarea
  if (e.target.matches('input, textarea, [contenteditable="true"]')) return;
  
  // Zoom shortcuts
  if (cmdKey) {
    switch (e.key) {
      case '=':
      case '+':
        e.preventDefault();
        zoomIn();
        break;
      case '-':
      case '_':
        e.preventDefault();
        zoomOut();
        break;
      case '0':
        e.preventDefault();
        resetZoom();
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        fitToView();
        break;
    }
  }
  
  // Arrow key panning (when diagram is visible)
  if (viewMode !== 'code' && !cmdKey && !e.altKey && !e.shiftKey) {
    const panAmount = 30;
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        panY += panAmount;
        applyTransform();
        break;
      case 'ArrowDown':
        e.preventDefault();
        panY -= panAmount;
        applyTransform();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        panX += panAmount;
        applyTransform();
        break;
      case 'ArrowRight':
        e.preventDefault();
        panX -= panAmount;
        applyTransform();
        break;
    }
  }
}

// Resizer functionality
function setupResizer() {
  const resizer = document.getElementById('resizer');
  const editorPane = document.getElementById('editor-pane');
  const diagramPane = document.getElementById('diagram-pane');
  const container = document.getElementById('editor-layout');
  
  if (!resizer || !editorPane || !diagramPane || !container) return;

  let isResizing = false;
  let startX;
  let startEditorWidth;
  let startDiagramWidth;

  resizer.addEventListener('mousedown', (e) => {
    if (viewMode !== 'split' || isMobile) return;
    isResizing = true;
    startX = e.clientX;
    startEditorWidth = editorPane.offsetWidth;
    startDiagramWidth = diagramPane.offsetWidth;
    resizer.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  function handleResize(e) {
    if (!isResizing) return;
    
    const deltaX = e.clientX - startX;
    const newEditorWidth = startEditorWidth + deltaX;
    const newDiagramWidth = startDiagramWidth - deltaX;
    
    // Enforce minimum widths (200px)
    const containerWidth = container.offsetWidth - 12; // minus resizer width
    const minWidth = 200;
    const maxWidth = containerWidth - minWidth;
    
    const clampedEditorWidth = Math.max(minWidth, Math.min(newEditorWidth, maxWidth));
    const ratio = clampedEditorWidth / containerWidth;
    
    editorPane.style.flex = `0 0 ${ratio * 100}%`;
    diagramPane.style.flex = `0 0 ${(1 - ratio) * 100}%`;
  }

  function stopResize() {
    if (!isResizing) return;
    isResizing = false;
    resizer.classList.remove('resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }

  document.addEventListener('mousemove', handleResize);
  document.addEventListener('mouseup', stopResize);

  // Touch support for resizer
  resizer.addEventListener('touchstart', (e) => {
    if (viewMode !== 'split' || isMobile) return;
    isResizing = true;
    startX = e.touches[0].clientX;
    startEditorWidth = editorPane.offsetWidth;
    startDiagramWidth = diagramPane.offsetWidth;
    resizer.classList.add('resizing');
  }, { passive: true });

  function handleTouchResize(e) {
    if (!isResizing) return;
    
    const deltaX = e.touches[0].clientX - startX;
    const newEditorWidth = startEditorWidth + deltaX;
    const containerWidth = container.offsetWidth - 12;
    const minWidth = 200;
    const maxWidth = containerWidth - minWidth;
    
    const clampedEditorWidth = Math.max(minWidth, Math.min(newEditorWidth, maxWidth));
    const ratio = clampedEditorWidth / containerWidth;
    
    editorPane.style.flex = `0 0 ${ratio * 100}%`;
    diagramPane.style.flex = `0 0 ${(1 - ratio) * 100}%`;
  }

  function stopTouchResize() {
    if (!isResizing) return;
    isResizing = false;
    resizer.classList.remove('resizing');
  }

  document.addEventListener('touchmove', handleTouchResize, { passive: true });
  document.addEventListener('touchend', stopTouchResize);
}

// Start
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
