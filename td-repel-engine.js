// td-repel-engine.js

class TdRepelEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.glyphs = [];
    this.circles = [];
    this.globalOpacity = 1.0;

    for (let i = 0; i < 6; i++) {
      this.circles.push({ x: -2000, y: -2000, r1: 1.0, active: false });
    }

    this.TEXT_CONTENT = [
      "Memory is not a single thread but a vast loom, weaving together sensation, time, and meaning in patterns the conscious mind can barely read.",
      "The geometry of cities contains the residue of every decision ever made about land and movement and power.",
      "Language does not merely describe the world; it partitions it. The categories your tongue reaches for are the categories your eye will find.",
      "Light behaves as both particle and wave depending on how it is observed, suggesting that observation is a form of participation.",
      "Every tool shapes the hand that uses it. The surgeon develops a sense of tissue resistance that bypasses language and lives in the fingers.",
      "Silence is not empty. It is the space in which the unspoken organises itself, where the listener fills in what the speaker could not say."
    ];

    this.settings = JSON.parse(localStorage.getItem('td-repel-settings-v6')) || {
      radius: 180, strength: 12000, spring: 0.08, damping: 0.92,
      fontSize: 20, speed: 5, count: 2000, circleCount: 1, visualMode: 'matrix'
    };

    this.devSettingsCache = JSON.parse(localStorage.getItem('fork-dev-settings')) || {};

    this.initLayout = this.initLayout.bind(this);
    this.animate = this.animate.bind(this);
    this.handleStorage = this.handleStorage.bind(this);

    window.addEventListener('resize', this.initLayout);
    window.addEventListener('storage', this.handleStorage);

    this.initLayout();
    requestAnimationFrame(this.animate);
  }

  handleStorage(e) {
    if (e.key === 'fork-dev-settings') {
      this.devSettingsCache = JSON.parse(e.newValue || '{}');
    }
    if (e.key === 'td-repel-settings-v6') {
      const newSettings = JSON.parse(e.newValue);
      const needsLayout = (this.settings.visualMode !== newSettings.visualMode ||
        this.settings.count !== newSettings.count ||
        this.settings.fontSize !== newSettings.fontSize);
      this.settings = newSettings;
      if (needsLayout) this.initLayout();
    }
  }

  setMode(mode) {
    this.settings.visualMode = mode;
    this.initLayout();
  }

  updateData(data) {
    // Parse x1-x6 and y1-y6
    for (let i = 0; i < 6; i++) {
      const id = i + 1;
      if (data[`x${id}`] !== undefined && data[`y${id}`] !== undefined) {
        this.circles[i].x = (data[`x${id}`] + 1) * 0.5 * this.w;
        this.circles[i].y = (1 - (data[`y${id}`] + 1) * 0.5) * this.h;
        // Check if this player is active in dev panel
        this.circles[i].active = this.devSettingsCache[`uiActive_${i}`] !== false;
      }
      if (data[`r${id}`] !== undefined) {
        this.circles[i].r1 = data[`r${id}`];
      } else if (data.r1 !== undefined) {
        this.circles[i].r1 = data.r1; // Fallback to global r1 if specific one missing
      }
    }

    if (data.opacity !== undefined) {
      this.globalOpacity = Math.max(0, Math.min(1, data.opacity));
    }
  }

  initLayout() {
    // For standalone window, use innerWidth/innerHeight. For integrated, use parent container size if possible.
    // In index.html, #vis-area or the window dictates the size. Since the canvas is 100% 100%, we use window.
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = window.devicePixelRatio || 1;

    this.canvas.width = this.w * this.dpr;
    this.canvas.height = this.h * this.dpr;
    this.ctx.resetTransform();
    this.ctx.scale(this.dpr, this.dpr);
    this.glyphs = [];

    if (this.settings.visualMode === 'text') {
      this.ctx.font = `300 ${this.settings.fontSize}px "Outfit"`;
      const cols = 4, gap = 60;
      const colWidth = (this.w - 80 - (gap * (cols - 1))) / cols;
      for (let c = 0; c < cols; c++) {
        let currentY = 40, colStartX = 40 + (c * (colWidth + gap)), paraIdx = 0;
        while (currentY < this.h - 40) {
          const para = this.TEXT_CONTENT[(paraIdx + c) % this.TEXT_CONTENT.length], words = para.split(' ');
          let currentX = colStartX;
          for (const word of words) {
            const wordWidth = this.ctx.measureText(word).width;
            if (currentX + wordWidth > colStartX + colWidth) { currentX = colStartX; currentY += this.settings.fontSize * 1.6; }
            if (currentY > this.h - 40) break;
            for (const char of word) {
              const charWidth = this.ctx.measureText(char).width;
              this.glyphs.push({ char, ox: currentX, oy: currentY, x: currentX, y: currentY, vx: 0, vy: 0 });
              currentX += charWidth;
            }
            currentX += this.ctx.measureText(' ').width;
          }
          currentY += this.settings.fontSize * 2.5; paraIdx++;
        }
      }
    } else if (this.settings.visualMode === 'matrix' || this.settings.visualMode === 'plexus') {
      const columnCount = Math.floor(this.w / (this.settings.fontSize * 0.8));
      const columnWidth = this.w / columnCount;
      const count = this.settings.visualMode === 'plexus' ? Math.min(this.settings.count, 800) : this.settings.count;

      for (let i = 0; i < count; i++) {
        const col = Math.floor(Math.random() * columnCount);
        const x = this.settings.visualMode === 'matrix' ? col * columnWidth : Math.random() * this.w;
        const y = Math.random() * this.h;

        this.glyphs.push({
          char: Math.random() > 0.5 ? '1' : '0',
          ox: x, oy: y,
          x: x, y: y,
          vx: 0, vy: 0
        });
      }
    }
  }

  animate() {
    this.ctx.fillStyle = 'black';
    this.ctx.fillRect(0, 0, this.w, this.h);

    this.ctx.save();
    if (this.settings.visualMode === 'text') {
      this.ctx.translate(this.w / 2, this.h / 2);
      this.ctx.rotate(Math.PI);
      this.ctx.translate(-this.w / 2, -this.h / 2);
    }

    for (let g of this.glyphs) {
      // 1. Move (Falling for Matrix/Plexus, Static for Text)
      if (this.settings.visualMode !== 'text') {
        g.oy += this.settings.speed;
        if (g.oy > this.h + 20) {
          if (this.settings.visualMode === 'matrix') {
            const columnCount = Math.floor(this.w / (this.settings.fontSize * 0.8));
            const col = Math.floor(Math.random() * columnCount);
            g.ox = col * (this.w / columnCount);
          } else {
            g.ox = Math.random() * this.w;
          }
          g.oy = -20 - Math.random() * 100;
          g.x = g.ox; g.y = g.oy;
          g.vx = 0; g.vy = 0;
        }
        if (Math.random() < 0.005) g.char = g.char === '1' ? '0' : '1';
      }

      // 2. Multi-Circle Repulsion
      for (let i = 0; i < 6; i++) {
        const c = this.circles[i];
        if (!c.active) continue;

        let cx = c.x;
        let cy = c.y;

        if (this.settings.visualMode === 'text') {
          cx = this.w - cx;
          cy = this.h - cy;
        }

        const circleScaleX = this.devSettingsCache.circleScaleX !== undefined ? this.devSettingsCache.circleScaleX : 1.0;
        const circleScaleY = this.devSettingsCache.circleScaleY !== undefined ? this.devSettingsCache.circleScaleY : 1.0;
        const rx = 30 * circleScaleX * c.r1;
        const ry = 30 * circleScaleY * c.r1;
        const dx = g.x - cx, dy = g.y - cy;
        const distSqNorm = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);

        if (distSqNorm < 1) {
          const dNorm = Math.sqrt(distSqNorm);
          const force = (1 - dNorm);
          const angle = Math.atan2(dy, dx);
          const dReal = Math.sqrt(dx * dx + dy * dy);
          g.vx += Math.cos(angle) * force * this.settings.strength / (dReal + 25);
          g.vy += Math.sin(angle) * force * this.settings.strength / (dReal + 25);
        }
      }

      // 3. Physics
      g.vx *= this.settings.damping; g.vy *= this.settings.damping;
      g.x += g.vx; g.y += g.vy;
      g.x += (g.ox - g.x) * this.settings.spring;
      g.y += (g.oy - g.y) * this.settings.spring;

      // 4. Render
      if (this.settings.visualMode === 'plexus') {
        this.ctx.fillStyle = `rgba(0, 242, 255, ${this.globalOpacity})`;
        this.ctx.beginPath();
        this.ctx.arc(g.x, g.y, 1.5, 0, Math.PI * 2);
        this.ctx.fill();
      } else {
        this.ctx.font = `${this.settings.visualMode === 'text' ? '300' : '400'} ${this.settings.fontSize}px ${this.settings.visualMode === 'text' ? 'Outfit' : 'monospace'}`;
        const color = this.settings.visualMode === 'text' ? '255, 255, 255' : '0, 255, 65';
        this.ctx.fillStyle = `rgba(${color}, ${this.globalOpacity})`;
        this.ctx.fillText(g.char, g.x, g.y);
      }
    }

    // 5. Plexus Connections
    if (this.settings.visualMode === 'plexus') {
      const maxDist = 100;
      for (let i = 0; i < this.glyphs.length; i++) {
        for (let j = i + 1; j < this.glyphs.length; j++) {
          const dx = this.glyphs[i].x - this.glyphs[j].x;
          const dy = this.glyphs[i].y - this.glyphs[j].y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDist * maxDist) {
            const opacity = (1 - Math.sqrt(d2) / maxDist) * this.globalOpacity;
            this.ctx.strokeStyle = `rgba(0, 242, 255, ${opacity * 0.3})`;
            this.ctx.lineWidth = 1;
            this.ctx.beginPath();
            this.ctx.moveTo(this.glyphs[i].x, this.glyphs[i].y);
            this.ctx.lineTo(this.glyphs[j].x, this.glyphs[j].y);
            this.ctx.stroke();
          }
        }
      }
    }

    this.ctx.restore();
    requestAnimationFrame(this.animate);
  }
}

window.TdRepelEngine = TdRepelEngine;
