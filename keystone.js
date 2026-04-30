// Keystone / perspective warp for #vis-area.
// Press K to toggle calibration. Drag the 4 corners (or Tab + arrow keys) to
// warp the canvas so a projector aimed at an angle still shows a clean
// rectangle. Persists to localStorage.
(function () {
  const STORAGE_KEY = 'keystone_corners_v1';
  const vis = document.getElementById('vis-area');
  if (!vis) return;

  const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'];

  function viewportSize() {
    return { w: window.innerWidth, h: window.innerHeight };
  }

  // Source = the pre-warp rectangle, in the element's local (pre-transform)
  // coordinate space. transform-origin is 0,0 so this is just (0,0)..(w,h).
  function getSource() {
    const { w, h } = viewportSize();
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }

  function defaultDst() {
    const { w, h } = viewportSize();
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }

  function loadCorners() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length === 4) return arr;
    } catch (_) {}
    return null;
  }
  function saveCorners() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dst));
      if (typeof flashSaved === 'function') flashSaved();
    } catch (_) {}
  }

  let dst = loadCorners() || defaultDst();

  // --- Homography solver: 4 (src) -> 4 (dst) => 3x3 matrix H
  // u = (a x + b y + c) / (g x + h y + 1)
  // v = (d x + e y + f) / (g x + h y + 1)
  function solveHomography(src, dstP) {
    const A = [], rhs = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i];
      const u = dstP[i].x, v = dstP[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); rhs.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); rhs.push(v);
    }
    return gaussJordan(A, rhs);
  }

  function gaussJordan(A, b) {
    const n = A.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++)
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      [M[col], M[piv]] = [M[piv], M[col]];
      const pv = M[col][col];
      if (Math.abs(pv) < 1e-12) return null;
      for (let c = col; c <= n; c++) M[col][c] /= pv;
      for (let r = 0; r < n; r++) if (r !== col) {
        const f = M[r][col];
        if (f === 0) continue;
        for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map(row => row[n]);
  }

  function applyTransform() {
    const h = solveHomography(getSource(), dst);
    if (!h) return;
    const [a, b, c, d, e, f, g, hh] = h;
    // 2D homography embedded into CSS matrix3d (column-major 4x4).
    vis.style.transformOrigin = '0 0';
    vis.style.transform =
      `matrix3d(${a},${d},0,${g},${b},${e},0,${hh},0,0,1,0,${c},${f},0,1)`;
  }

  // --- Calibration overlay ---
  const overlay = document.createElement('div');
  overlay.id = 'keystone-overlay';
  Object.assign(overlay.style, {
    position: 'fixed', inset: '0',
    pointerEvents: 'none', zIndex: '99999', display: 'none',
    font: '12px/1.4 ui-monospace, Menlo, Consolas, monospace',
  });
  document.body.appendChild(overlay);

  const hint = document.createElement('div');
  Object.assign(hint.style, {
    position: 'absolute', top: '12px', left: '50%',
    transform: 'translateX(-50%)',
    background: 'rgba(0,0,0,0.8)', color: '#fff',
    padding: '8px 14px', borderRadius: '6px',
    border: '1px solid rgba(255,255,255,0.2)',
    pointerEvents: 'none', whiteSpace: 'nowrap',
  });
  hint.textContent =
    'KEYSTONE (auto-saved) · drag corners · Tab · arrows nudge (shift ×10) · G grid · K exit';
  overlay.appendChild(hint);

  // Small "Saved ✓" flash shown after every save so the user can trust persistence.
  const savedBadge = document.createElement('div');
  Object.assign(savedBadge.style, {
    position: 'absolute', top: '12px', right: '12px',
    background: 'rgba(0,230,118,0.9)', color: '#000',
    padding: '6px 12px', borderRadius: '6px',
    fontWeight: '700', opacity: '0',
    transition: 'opacity 0.2s ease',
    pointerEvents: 'none',
  });
  savedBadge.textContent = 'Saved ✓';
  overlay.appendChild(savedBadge);
  let savedFadeTimer = null;
  function flashSaved() {
    savedBadge.style.opacity = '1';
    clearTimeout(savedFadeTimer);
    savedFadeTimer = setTimeout(() => { savedBadge.style.opacity = '0'; }, 900);
  }

  // --- Reference grid (lives INSIDE #vis-area so it warps with the content).
  // Visible only while calibrating, so the user sees how the canvas is shaped.
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const grid = document.createElementNS(SVG_NS, 'svg');
  grid.setAttribute('id', 'keystone-grid');
  grid.setAttribute('preserveAspectRatio', 'none');
  grid.setAttribute('viewBox', '0 0 100 100');
  grid.setAttribute('width', '100%');
  grid.setAttribute('height', '100%');
  Object.assign(grid.style, {
    position: 'absolute', top: '0', left: '0',
    width: '100%', height: '100%',
    pointerEvents: 'none', zIndex: '99998',
    display: 'none', overflow: 'visible',
  });

  function addLine(x1, y1, x2, y2, w) {
    const el = document.createElementNS(SVG_NS, 'line');
    el.setAttribute('x1', x1); el.setAttribute('y1', y1);
    el.setAttribute('x2', x2); el.setAttribute('y2', y2);
    el.setAttribute('stroke', '#ffffff');
    el.setAttribute('stroke-width', String(w));
    el.setAttribute('vector-effect', 'non-scaling-stroke');
    grid.appendChild(el);
  }

  // 10×10 grid lines
  for (let i = 1; i < 10; i++) {
    const p = i * 10;
    addLine(p, 0, p, 100, 2);
    addLine(0, p, 100, p, 2);
  }
  // Outer rectangle (the target shape on the floor)
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', '0'); rect.setAttribute('y', '0');
  rect.setAttribute('width', '100'); rect.setAttribute('height', '100');
  rect.setAttribute('fill', 'none');
  rect.setAttribute('stroke', '#ffffff');
  rect.setAttribute('stroke-width', '5');
  rect.setAttribute('vector-effect', 'non-scaling-stroke');
  grid.appendChild(rect);
  // Diagonals
  addLine(0, 0, 100, 100, 2);
  addLine(100, 0, 0, 100, 2);
  // Center crosshair + dot
  addLine(50, 45, 50, 55, 3);
  addLine(45, 50, 55, 50, 3);
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '50'); dot.setAttribute('cy', '50');
  dot.setAttribute('r', '1.2'); dot.setAttribute('fill', '#ffffff');
  grid.appendChild(dot);

  vis.appendChild(grid);

  let gridOn = true;
  function setGridVisible(v) {
    grid.style.display = v ? 'block' : 'none';
  }

  const handles = [];
  let selected = 0;

  for (let i = 0; i < 4; i++) {
    const h = document.createElement('div');
    Object.assign(h.style, {
      position: 'absolute', width: '28px', height: '28px',
      border: '2px solid #00e676', borderRadius: '50%',
      background: 'rgba(0,230,118,0.25)',
      pointerEvents: 'auto', cursor: 'grab',
      transform: 'translate(-50%,-50%)',
      boxShadow: '0 0 10px rgba(0,230,118,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: '#fff', fontWeight: '600', userSelect: 'none',
      touchAction: 'none',
    });
    h.textContent = CORNER_LABELS[i];
    h.dataset.idx = String(i);
    overlay.appendChild(h);
    handles.push(h);

    let dragging = false;
    h.addEventListener('pointerdown', (ev) => {
      dragging = true; selected = i;
      h.setPointerCapture(ev.pointerId);
      h.style.cursor = 'grabbing';
      updateSelected();
      ev.preventDefault();
    });
    h.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      dst[i] = { x: ev.clientX, y: ev.clientY };
      layoutHandles();
      applyTransform();
      saveCorners();
    });
    const endDrag = (ev) => {
      if (!dragging) return;
      dragging = false;
      h.style.cursor = 'grab';
      saveCorners();
    };
    h.addEventListener('pointerup', endDrag);
    h.addEventListener('pointercancel', endDrag);
  }

  function updateSelected() {
    handles.forEach((h, i) => {
      const on = i === selected;
      h.style.borderColor = on ? '#ffeb3b' : '#00e676';
      h.style.background = on ? 'rgba(255,235,59,0.35)' : 'rgba(0,230,118,0.25)';
      h.style.boxShadow = on
        ? '0 0 14px rgba(255,235,59,0.8)'
        : '0 0 10px rgba(0,230,118,0.6)';
    });
  }

  function layoutHandles() {
    for (let i = 0; i < 4; i++) {
      handles[i].style.left = dst[i].x + 'px';
      handles[i].style.top  = dst[i].y + 'px';
    }
  }

  let calibrating = false;
  function setCalibrating(on) {
    calibrating = on;
    overlay.style.display = on ? 'block' : 'none';
    setGridVisible(on && gridOn);
    if (on) { layoutHandles(); updateSelected(); }
  }

  document.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'k' || e.key === 'K') {
      setCalibrating(!calibrating);
      return;
    }
    if (!calibrating) return;
    const step = e.shiftKey ? 10 : 1;
    let handled = true;
    switch (e.key) {
      case 'ArrowLeft':  dst[selected].x -= step; break;
      case 'ArrowRight': dst[selected].x += step; break;
      case 'ArrowUp':    dst[selected].y -= step; break;
      case 'ArrowDown':  dst[selected].y += step; break;
      case 'Tab':        selected = (selected + (e.shiftKey ? 3 : 1)) % 4; break;
      case 'g': case 'G': gridOn = !gridOn; setGridVisible(calibrating && gridOn); break;
      default: handled = false;
    }
    if (!handled) return;
    e.preventDefault();
    layoutHandles();
    applyTransform();
    updateSelected();
    saveCorners();
  });

  window.addEventListener('resize', () => {
    // If corners were never calibrated, keep them locked to the new viewport.
    if (!localStorage.getItem(STORAGE_KEY)) dst = defaultDst();
    layoutHandles();
    applyTransform();
  });

  applyTransform();
})();
