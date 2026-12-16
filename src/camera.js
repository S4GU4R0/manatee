/**
 * Camera for an SVG diagram: pan and zoom by changing the viewBox, so lines and
 * text stay sharp at every zoom level.
 *
 * Touch: one finger pans, two fingers pinch. Mouse: drag pans; the wheel zooms
 * toward the pointer. Trackpad: two-finger scroll pans; pinch zooms.
 */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 4;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Camera {
  /**
   * @param {SVGSVGElement} svg
   * @param {{onChange?: (cam: Camera) => void}} opts
   */
  constructor(svg, opts = {}) {
    this.svg = svg;
    this.onChange = opts.onChange || (() => {});
    this.x = 0; // diagram coordinate at the pane's left edge
    this.y = 0; // diagram coordinate at the pane's top edge
    this.scale = 1; // screen pixels per diagram unit
    this.content = { x: 0, y: 0, w: 1, h: 1 };
    this.pointers = new Map();
    this.dragged = false;
    this.userMoved = false;
    this.bind();
    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(svg);
  }

  get width() {
    return this.svg.clientWidth || 1;
  }

  get height() {
    return this.svg.clientHeight || 1;
  }

  apply() {
    const w = this.width / this.scale;
    const h = this.height / this.scale;
    this.svg.setAttribute('viewBox', `${this.x} ${this.y} ${w} ${h}`);
    this.onChange(this);
  }

  /** Keep at least part of the diagram on screen. */
  constrain() {
    const c = this.content;
    const w = this.width / this.scale;
    const h = this.height / this.scale;
    const margin = Math.min(80 / this.scale, Math.min(w, h) / 3);
    this.x = clamp(this.x, c.x - w + margin, c.x + c.w - margin);
    this.y = clamp(this.y, c.y - h + margin, c.y + c.h - margin);
  }

  setContent(box) {
    this.content = box;
  }

  /** Zoom by factor, keeping the diagram point under (sx, sy) in place. */
  zoomAt(factor, sx = this.width / 2, sy = this.height / 2) {
    const next = clamp(this.scale * factor, MIN_SCALE, MAX_SCALE);
    const px = this.x + sx / this.scale;
    const py = this.y + sy / this.scale;
    this.scale = next;
    this.x = px - sx / next;
    this.y = py - sy / next;
    this.userMoved = true;
    this.constrain();
    this.apply();
  }

  panBy(dx, dy) {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.userMoved = true;
    this.constrain();
    this.apply();
  }

  /**
   * Fit the diagram to the pane. If fitting everything would make text too small
   * to read, fit the narrow side instead and start at the beginning of the flow.
   * @param {'TD'|'LR'} direction
   * @param {number} minReadable smallest scale at which 12px labels stay readable
   */
  fit(direction = 'TD', minReadable = 0.7) {
    const c = this.content;
    const W = this.width;
    const H = this.height;
    const all = Math.min(W / c.w, H / c.h);
    let s = Math.min(all, 1.25);
    if (all < minReadable) {
      const cross = direction === 'TD' ? W / c.w : H / c.h;
      s = clamp(Math.min(cross, 1.25), minReadable, 1.25);
    }
    this.scale = clamp(s, MIN_SCALE, MAX_SCALE);
    const vw = W / this.scale;
    const vh = H / this.scale;
    this.x = vw >= c.w ? c.x - (vw - c.w) / 2 : c.x;
    this.y = vh >= c.h ? c.y - (vh - c.h) / 2 : c.y;
    this.userMoved = false;
    this.apply();
  }

  /** Bring a box (diagram coordinates) into view without changing zoom if it fits. */
  reveal(b, pad = 24) {
    const vw = this.width / this.scale;
    const vh = this.height / this.scale;
    if (b.w + pad * 2 > vw || b.h + pad * 2 > vh) {
      this.scale = clamp(Math.min(this.width / (b.w + pad * 2), this.height / (b.h + pad * 2)), MIN_SCALE, MAX_SCALE);
    }
    const w = this.width / this.scale;
    const h = this.height / this.scale;
    if (b.x - pad < this.x || b.x + b.w + pad > this.x + w) this.x = b.x + b.w / 2 - w / 2;
    if (b.y - pad < this.y || b.y + b.h + pad > this.y + h) this.y = b.y + b.h / 2 - h / 2;
    this.apply();
  }

  onResize() {
    if (!this.userMoved && this.onAutoFit) this.onAutoFit();
    else {
      this.constrain();
      this.apply();
    }
  }

  bind() {
    const svg = this.svg;
    svg.style.touchAction = 'none';
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragged = false;
      this.start = { x: e.clientX, y: e.clientY };
      if (this.pointers.size === 2) this.pinch = this.pinchState();
    });
    svg.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const prev = { ...p };
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 1) {
        if (!this.dragged && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) < 6) return;
        if (!this.dragged) {
          this.dragged = true;
          svg.setPointerCapture(e.pointerId);
          svg.classList.add('panning');
        }
        this.panBy(e.clientX - prev.x, e.clientY - prev.y);
      } else if (this.pointers.size === 2 && this.pinch) {
        this.dragged = true;
        const now = this.pinchState();
        const rect = svg.getBoundingClientRect();
        this.panBy(now.cx - this.pinch.cx, now.cy - this.pinch.cy);
        this.zoomAt(now.dist / this.pinch.dist, now.cx - rect.left, now.cy - rect.top);
        this.pinch = now;
      }
    });
    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 1) {
        const [only] = this.pointers.values();
        this.start = { ...only };
      }
      if (!this.pointers.size) svg.classList.remove('panning');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    // A drag must not also count as a tap on a node.
    svg.addEventListener(
      'click',
      (e) => {
        if (this.dragged) {
          e.stopPropagation();
          e.preventDefault();
          this.dragged = false;
        }
      },
      true,
    );
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = svg.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : 1;
        const dx = e.deltaX * unit;
        const dy = e.deltaY * unit;
        // Pinch on a trackpad arrives as ctrl+wheel. A mouse wheel moves in whole
        // steps with no sideways part. Anything else is two-finger scrolling.
        const mouseWheel = e.deltaMode === 1 || (dx === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
        if (e.ctrlKey || e.metaKey || mouseWheel) {
          this.zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), sx, sy);
        } else {
          this.panBy(-dx, -dy);
        }
      },
      { passive: false },
    );
  }

  pinchState() {
    const [a, b] = [...this.pointers.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
}
