(() => {
  "use strict";

  const CONFIG = {
    STORAGE_KEY: "lighthouse_keeper_best_score_v1",
    MAX_HULL: 3,
    MAX_OIL: 100,
    OIL_DRAIN_PER_SEC: 18,
    OIL_REGEN_PER_SEC: 4.5,
    NORMAL_BEAM_HALF_ANGLE: 0.145,
    HIGH_BEAM_HALF_ANGLE: 0.225,
    NORMAL_BEAM_LENGTH_FACTOR: 0.92,
    HIGH_BEAM_LENGTH_FACTOR: 1.08,
    KEYBOARD_TURN_SPEED: 1.75,
    BEAM_SMOOTHING: 10.5,
    WAVE_DURATION_SEC: 24,
    HORIZON_RATIO: 0.42,
    LIGHTHOUSE_X_RATIO: 0.5,
    SHIP_GUIDE_RATE: 0.72,
    SHIP_HIGH_GUIDE_RATE: 1.35,
    SHIP_SAFE_SCORE: 100,
    OIL_PICKUP_AMOUNT: 30,
    OIL_PICKUP_SCORE: 50,
    MAX_DT: 0.05,
  };

  /* --------------------------------------------------------------------------
   * AudioSystem (Procedural Web Audio API - no external audio files required)
   * ------------------------------------------------------------------------ */
  class AudioSystem {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.volume = 0.7;
      this.muted = false;
      this.ambienceStarted = false;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0 : this.volume;
          this.master.connect(this.ctx.destination);
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      if (this.ctx && !this.ambienceStarted) {
        this._startAmbience();
      }
    }

    _startAmbience() {
      if (!this.ctx || !this.master) return;
      this.ambienceStarted = true;
      // Gentle looping ocean/wind filtered noise buffer
      const length = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 340;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.045;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      noise.start();
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.master && !this.muted) {
        this.master.gain.value = this.volume;
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) {
        this.master.gain.value = this.muted ? 0 : this.volume;
      }
      return this.muted;
    }

    _playTone(freq, endFreq, duration, type, volume, delay = 0) {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.master || this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playClick() {
      this._playTone(520, 420, 0.06, "sine", 0.06);
    }

    playThunder() {
      this._playTone(85, 34, 0.75, "sawtooth", 0.11);
      this._playTone(62, 28, 0.9, "triangle", 0.12, 0.08);
    }

    playStart() {
      this._playTone(130, 98, 0.75, "triangle", 0.14);
      this._playTone(196, 146, 0.8, "sine", 0.08, 0.08);
    }

    playWaveUp() {
      this._playTone(392, 392, 0.28, "sine", 0.11, 0);
      this._playTone(494, 494, 0.28, "sine", 0.11, 0.14);
      this._playTone(587, 587, 0.45, "sine", 0.12, 0.28);
    }

    playShipGuided() {
      this._playTone(523.25, 659.25, 0.22, "sine", 0.11, 0);
      this._playTone(783.99, 783.99, 0.35, "triangle", 0.07, 0.1);
    }

    playShipSafe() {
      this._playTone(659.25, 659.25, 0.22, "sine", 0.09, 0);
      this._playTone(987.77, 987.77, 0.3, "sine", 0.08, 0.08);
    }

    playCrash() {
      this._playTone(120, 42, 0.45, "sawtooth", 0.14, 0);
      this._playTone(88, 30, 0.52, "triangle", 0.16, 0.04);
    }

    playOilPickup() {
      this._playTone(440, 660, 0.16, "sine", 0.1, 0);
      this._playTone(660, 880, 0.22, "sine", 0.09, 0.09);
    }

    playGameOver() {
      this._playTone(220, 146.8, 0.55, "triangle", 0.14, 0);
      this._playTone(164.8, 98, 0.85, "sawtooth", 0.08, 0.22);
    }
  }

  /* --------------------------------------------------------------------------
   * InputSystem (Unified Mouse, Touch & Keyboard)
   * ------------------------------------------------------------------------ */
  class InputSystem {
    constructor(canvas, onTogglePause, onToggleMute) {
      this.canvas = canvas;
      this.pointerActive = false;
      this.pointerX = 0;
      this.pointerY = 0;
      this.pointerDown = false;
      this.keys = new Set();
      this.justPressed = new Set();

      this._bindEvents(onTogglePause, onToggleMute);
    }

    _updatePointer(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      this.pointerX = clientX - rect.left;
      this.pointerY = clientY - rect.top;
      this.pointerActive = true;
    }

    _bindEvents(onTogglePause, onToggleMute) {
      this.canvas.addEventListener("pointermove", (e) => {
        this._updatePointer(e.clientX, e.clientY);
      });

      this.canvas.addEventListener("pointerdown", (e) => {
        if (e.button === 0 || e.pointerType === "touch") {
          this._updatePointer(e.clientX, e.clientY);
          this.pointerDown = true;
        }
      });

      window.addEventListener("pointerup", () => {
        this.pointerDown = false;
      });

      window.addEventListener("keydown", (e) => {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key) || e.code === "Space") {
          e.preventDefault();
        }
        if (!this.keys.has(e.code)) {
          this.justPressed.add(e.code);
        }
        this.keys.add(e.code);
        if (e.code === "KeyP" || e.code === "Escape") {
          onTogglePause();
        } else if (e.code === "KeyM") {
          onToggleMute();
        }
      });

      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.code);
      });
    }

    isTurnLeft() {
      return this.keys.has("ArrowLeft") || this.keys.has("KeyA");
    }

    isTurnRight() {
      return this.keys.has("ArrowRight") || this.keys.has("KeyD");
    }

    isHighBeamRequested() {
      return this.pointerDown || this.keys.has("Space");
    }

    isKeeperLeft() {
      return this.keys.has("ArrowLeft") || this.keys.has("KeyA") || this.keys.has("KeyJ");
    }

    isKeeperRight() {
      return this.keys.has("ArrowRight") || this.keys.has("KeyD") || this.keys.has("KeyL");
    }

    isKeeperUp() {
      return this.keys.has("ArrowUp") || this.keys.has("KeyW");
    }

    isKeeperDown() {
      return this.keys.has("ArrowDown") || this.keys.has("KeyS");
    }

    consumeInteract() {
      const pressed = this.justPressed.has("KeyE");
      this.justPressed.delete("KeyE");
      return pressed;
    }

    isInteractPressed() {
      return this.keys.has("KeyE");
    }

    isRepairPressed() {
      return this.keys.has("KeyR");
    }
  }

  /* --------------------------------------------------------------------------
   * Game Entities
   * ------------------------------------------------------------------------ */
  class Reef {
    constructor(x, y, radius) {
      this.x = x;
      this.y = y;
      this.radius = radius;
      this.reveal = 0;
      this.seed = Math.random() * 100;
      this.peaks = [];
      const count = 5 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const dist = radius * (0.55 + Math.random() * 0.45);
        this.peaks.push({
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist * 0.55,
        });
      }
    }

    update(dt, lit) {
      const target = lit ? 1 : 0.14;
      this.reveal += (target - this.reveal) * Math.min(1, dt * (lit ? 7 : 1.6));
    }
  }

  class OilCrate {
    constructor(x, y, vx) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.bobPhase = Math.random() * Math.PI * 2;
      this.progress = 0;
      this.collected = false;
      this.expired = false;
    }

    update(dt, width, lit, highBeam) {
      this.bobPhase += dt * 2.8;
      this.x += this.vx * dt;
      if (lit) {
        this.progress = Math.min(1, this.progress + dt * (highBeam ? 1.55 : 0.95));
        if (this.progress >= 1) {
          this.collected = true;
        }
      } else {
        this.progress = Math.max(0, this.progress - dt * 0.35);
      }

      if (this.x < -80 || this.x > width + 80) {
        this.expired = true;
      }
    }
  }

  class Ship {
    constructor(x, y, direction, speed, scale) {
      this.x = x;
      this.y = y;
      this.baseY = y;
      this.direction = direction; // 1 = left->right, -1 = right->left
      this.speed = speed;
      this.scale = scale;
      this.bobPhase = Math.random() * Math.PI * 2;
      this.guideProgress = 0;
      this.guided = false;
      this.lit = false;
      this.crashed = false;
      this.saved = false;
      this.warningLevel = 0;
      this.hullColor = direction > 0 ? "#8da3ba" : "#9c8f88";
      this.sailColor = direction > 0 ? "#d9e4f0" : "#e8dfd2";
    }

    update(dt, width, highBeam, reefs) {
      this.bobPhase += dt * 2.2;
      const moveSpeed = this.guided ? this.speed * 1.28 : this.speed;
      this.x += this.direction * moveSpeed * dt;

      if (this.lit && !this.guided) {
        const rate = highBeam ? CONFIG.SHIP_HIGH_GUIDE_RATE : CONFIG.SHIP_GUIDE_RATE;
        this.guideProgress = Math.min(1, this.guideProgress + rate * dt);
        if (this.guideProgress >= 1) {
          this.guided = true;
        }
      } else if (!this.guided) {
        this.guideProgress = Math.max(0, this.guideProgress - dt * 0.22);
      }

      // Compute gentle steering away from reefs once guided
      let targetY = this.baseY;
      let minReefDist = Infinity;
      for (const reef of reefs) {
        const dx = reef.x - this.x;
        const dy = reef.y - this.y;
        const dist = Math.hypot(dx, dy);
        if (dist < minReefDist) {
          minReefDist = dist;
        }
        if (this.guided && Math.abs(dx) < 130 && Math.abs(dy) < reef.radius + 34) {
          const pushDir = this.y >= reef.y ? 1 : -1;
          targetY += pushDir * (reef.radius + 42 - Math.abs(dy)) * 0.9;
        }
      }
      this.y += (targetY - this.y) * Math.min(1, dt * 3.5);
      this.warningLevel = !this.guided && minReefDist < 120 ? 1 - minReefDist / 120 : 0;

      // Safe exit across screen edge
      if (this.direction > 0 && this.x > width + 70) {
        this.saved = true;
      } else if (this.direction < 0 && this.x < -70) {
        this.saved = true;
      }
    }
  }

  class Particle {
    constructor(x, y, vx, vy, size, life, color, gravity = 0) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.size = size;
      this.life = life;
      this.maxLife = life;
      this.color = color;
      this.gravity = gravity;
    }

    update(dt) {
      this.vy += this.gravity * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.life -= dt;
    }
  }

  class FloatingText {
    constructor(x, y, text, color) {
      this.x = x;
      this.y = y;
      this.text = text;
      this.color = color;
      this.life = 1.05;
      this.maxLife = 1.05;
    }

    update(dt) {
      this.y -= 34 * dt;
      this.life -= dt;
    }
  }

  /* --------------------------------------------------------------------------
   * Keeper (Player Character with Idle, Walking, Interacting & Repairing)
   * ------------------------------------------------------------------------ */
  class Keeper {
    constructor(lampX, baseY) {
      this.offsetX = 0; // Relative to lampX so resizing stays exact
      this.offsetY = 6; // Depth on island terrace relative to baseY - 9
      this.vx = 0;
      this.vy = 0;
      this.x = lampX + this.offsetX;
      this.y = baseY - 9 + this.offsetY;
      this.facing = 1; // 1 = right, -1 = left
      this.state = "idle"; // idle | walking | interacting | repairing
      this.animTime = 0;
      this.actionTimer = 0;
      this.patrolTarget = 52;
      this.patrolWait = 1.8;

      // Playable island boundaries (keeps keeper on solid ground/beach ledge)
      this.minOffsetX = -96;
      this.maxOffsetX = 104;
      this.minOffsetY = -12;
      this.maxOffsetY = 18;
      this.radiusX = 6;
      this.radiusY = 4;

      this.maxSpeed = 68;
      this.accel = 420;
      this.friction = 10;

      // Solid obstacle footprints (relative to lampX, baseY - 9)
      this.obstacles = [
        { minX: -66, maxX: -32, minY: -22, maxY: 0 }, // Generator shed
        { minX: -22, maxX: 22, minY: -22, maxY: 0 },  // Lighthouse tower walls
        { minX: 30, maxX: 76, minY: -22, maxY: 0 },   // Repair station workshop
      ];
    }

    syncToIsland(lampX, baseY) {
      this.x = lampX + this.offsetX;
      this.y = baseY - 9 + this.offsetY;
    }

    _hitsObstacle(ox, oy) {
      for (const box of this.obstacles) {
        if (
          ox + this.radiusX > box.minX &&
          ox - this.radiusX < box.maxX &&
          oy + this.radiusY > box.minY &&
          oy - this.radiusY < box.maxY
        ) {
          return true;
        }
      }
      return false;
    }

    update(dt, lampX, baseY, moveX, moveY, wantInteract, wantRepair, isMenu) {
      this.animTime += dt;

      if (wantRepair) {
        this.state = "repairing";
        this.actionTimer = Math.max(this.actionTimer, 0.9);
      } else if (wantInteract) {
        this.state = "interacting";
        this.actionTimer = Math.max(this.actionTimer, 0.7);
      }

      if (this.actionTimer > 0) {
        this.vx *= Math.max(0, 1 - this.friction * dt);
        this.vy *= Math.max(0, 1 - this.friction * dt);
        this.actionTimer = Math.max(0, this.actionTimer - dt);
        if (this.actionTimer === 0) {
          this.state = "idle";
        }
        this.syncToIsland(lampX, baseY);
        return;
      }

      let ix = moveX;
      let iy = moveY;

      // Normalize diagonal input
      const mag = Math.hypot(ix, iy);
      if (mag > 1) {
        ix /= mag;
        iy /= mag;
      }

      if (mag > 0.01) {
        if (Math.abs(ix) > 0.01) this.facing = ix > 0 ? 1 : -1;
        this.vx += ix * this.accel * dt;
        this.vy += iy * (this.accel * 0.75) * dt;
        const speed = Math.hypot(this.vx, this.vy);
        if (speed > this.maxSpeed) {
          this.vx = (this.vx / speed) * this.maxSpeed;
          this.vy = (this.vy / speed) * this.maxSpeed;
        }
        this.state = "walking";
      } else if (isMenu) {
        // Gentle autonomous patrol along the front path on the main menu
        this.offsetY += (6 - this.offsetY) * Math.min(1, dt * 4);
        const dist = this.patrolTarget - this.offsetX;
        if (Math.abs(dist) > 2) {
          const dir = dist > 0 ? 1 : -1;
          this.facing = dir;
          this.vx = dir * (this.maxSpeed * 0.42);
          this.vy = 0;
          this.state = "walking";
        } else {
          this.vx = 0;
          this.vy = 0;
          this.patrolWait -= dt;
          if (this.patrolWait <= 0) {
            if (Math.abs(this.offsetX - 52) < 8) {
              this.state = "repairing";
              this.actionTimer = 1.6;
              this.patrolTarget = -50;
            } else {
              this.state = "interacting";
              this.actionTimer = 1.2;
              this.patrolTarget = 52;
            }
            this.patrolWait = 1.5;
          } else {
            this.state = "idle";
          }
        }
      } else {
        const damp = Math.max(0, 1 - this.friction * dt);
        this.vx *= damp;
        this.vy *= damp;
        if (Math.hypot(this.vx, this.vy) < 4) {
          this.vx = 0;
          this.vy = 0;
          this.state = "idle";
        } else {
          this.state = "walking";
        }
      }

      // Axis-separated movement with boundary clamp & solid wall collision
      const nextX = Math.max(this.minOffsetX, Math.min(this.maxOffsetX, this.offsetX + this.vx * dt));
      if (!this._hitsObstacle(nextX, this.offsetY)) {
        this.offsetX = nextX;
      } else {
        this.vx = 0;
      }

      const nextY = Math.max(this.minOffsetY, Math.min(this.maxOffsetY, this.offsetY + this.vy * dt));
      if (!this._hitsObstacle(this.offsetX, nextY)) {
        this.offsetY = nextY;
      } else {
        this.vy = 0;
      }

      this.syncToIsland(lampX, baseY);
    }
  }

  /* --------------------------------------------------------------------------
   * Renderer (Layered HTML5 Canvas Drawing)
   * ------------------------------------------------------------------------ */
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = 1280;
      this.height = 720;
      this.stars = [];
      this.rainDrops = [];
      this.fogBands = [];
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = this.canvas.clientWidth || window.innerWidth;
      this.height = this.canvas.clientHeight || window.innerHeight;
      this.canvas.width = Math.round(this.width * dpr);
      this.canvas.height = Math.round(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      this._initAtmosphere();
    }

    _initAtmosphere() {
      const horizonY = this.height * CONFIG.HORIZON_RATIO;
      this.stars = Array.from({ length: 85 }, () => ({
        x: Math.random() * this.width,
        y: Math.random() * horizonY * 0.92,
        r: 0.6 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
      }));

      this.clouds = Array.from({ length: 6 }, (_, i) => ({
        x: (i / 6) * this.width + Math.random() * 90,
        y: horizonY * (0.16 + (i % 3) * 0.2),
        scale: 0.75 + Math.random() * 0.75,
        speed: 6 + Math.random() * 8,
        alpha: 0.14 + Math.random() * 0.1,
      }));

      this.fogBands = Array.from({ length: 4 }, (_, i) => ({
        x: Math.random() * this.width,
        y: horizonY + 18 + i * ((this.height - horizonY) * 0.18),
        w: 260 + Math.random() * 240,
        h: 48 + Math.random() * 28,
        speed: 10 + Math.random() * 14,
      }));

      this.rainDrops = Array.from({ length: 90 }, () => ({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        len: 12 + Math.random() * 12,
        speed: 480 + Math.random() * 220,
      }));
    }

    render(state, time) {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const horizonY = h * CONFIG.HORIZON_RATIO;

      ctx.save();
      if (state.shake > 0.2) {
        const sx = (Math.random() - 0.5) * state.shake * 2;
        const sy = (Math.random() - 0.5) * state.shake * 2;
        ctx.translate(sx, sy);
      }

      this._drawSky(ctx, w, horizonY, time, state.wave);
      this._drawOcean(ctx, w, h, horizonY, time, state.wave);
      this._drawReefs(ctx, state.reefs, time);
      this._drawOilCrates(ctx, state.oilCrates, time);
      this._drawShips(ctx, state.ships, time);
      this._drawFog(ctx, w, time, state.wave);
      this._drawBeam(ctx, state, w, h);
      this._drawLighthouse(ctx, state.lampX, state.lampY, horizonY, state.highBeam, time, state);
      if (state.keeper) {
        this._drawKeeper(ctx, state.keeper, time);
      }
      if (state.collectibles && state.collectibles.length > 0) {
        this._drawCollectibles(ctx, state.collectibles, state.lampX, horizonY + 18, time);
      }
      if (state.lightningHazards && state.lightningHazards.length > 0 && state.mode === "playing") {
        this._drawLightningHazards(ctx, state.lightningHazards, state.lampX, horizonY + 18, time);
      }
      if (state.nearbyInteractable && state.mode === "playing") {
        this._drawInteractPrompt(ctx, state.nearbyInteractable, state.lampX, horizonY + 18, time);
      }
      if (state.activeRepairTarget && state.mode === "playing") {
        this._drawRepairBar(ctx, state.activeRepairTarget, state.lampX, horizonY + 18);
      }
      this._drawParticles(ctx, state.particles);
      this._drawFloatingTexts(ctx, state.floatingTexts);
      if (state.wave >= 2) {
        this._drawRain(ctx, w, h, Math.min(1, (state.wave - 1) * 0.34));
      }
      if (state.lightningFlash > 0.01) {
        ctx.fillStyle = `rgba(215, 232, 255, ${(state.lightningFlash * 0.32).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      this._drawVignette(ctx, w, h);

      ctx.restore();
    }

    _drawSky(ctx, w, horizonY, time, wave = 1) {
      const storm = Math.min(1, Math.max(0, (wave - 1) * 0.32));
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, storm > 0.5 ? "#02050a" : "#040a14");
      sky.addColorStop(0.55, storm > 0.5 ? "#07111f" : "#0b1a30");
      sky.addColorStop(1, storm > 0.5 ? "#0d1f33" : "#162d4a");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // Stars
      for (const s of this.stars) {
        const alpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(time * 1.4 + s.phase));
        ctx.fillStyle = `rgba(225, 238, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crescent moon
      const mx = w * 0.82;
      const my = horizonY * 0.34;
      const glow = ctx.createRadialGradient(mx, my, 12, mx, my, 92);
      glow.addColorStop(0, "rgba(215, 232, 255, 0.28)");
      glow.addColorStop(1, "rgba(215, 232, 255, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(mx, my, 92, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e8f1ff";
      ctx.beginPath();
      ctx.arc(mx, my, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0b1a30";
      ctx.beginPath();
      ctx.arc(mx + 9, my - 5, 21, 0, Math.PI * 2);
      ctx.fill();

      // Drifting layered clouds (darker & faster in higher storm waves)
      if (this.clouds) {
        const cloudBoost = 1 + storm * 1.4;
        for (const cl of this.clouds) {
          const cx = ((cl.x + time * cl.speed * cloudBoost) % (w + 260)) - 130;
          ctx.save();
          ctx.translate(cx, cl.y);
          ctx.scale(cl.scale, cl.scale);
          ctx.fillStyle =
            storm > 0.35
              ? `rgba(62, 82, 108, ${(cl.alpha + storm * 0.16).toFixed(3)})`
              : `rgba(145, 178, 214, ${cl.alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(-36, 6, 20, 0, Math.PI * 2);
          ctx.arc(-10, -4, 26, 0, Math.PI * 2);
          ctx.arc(20, 0, 22, 0, Math.PI * 2);
          ctx.arc(42, 8, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Distant coastline silhouette
      ctx.fillStyle = "#091526";
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(w * 0.12, horizonY - 18);
      ctx.lineTo(w * 0.24, horizonY - 8);
      ctx.lineTo(w * 0.35, horizonY - 22);
      ctx.lineTo(w * 0.44, horizonY);
      ctx.lineTo(w * 0.62, horizonY);
      ctx.lineTo(w * 0.76, horizonY - 16);
      ctx.lineTo(w * 0.88, horizonY - 10);
      ctx.lineTo(w, horizonY - 20);
      ctx.lineTo(w, horizonY + 4);
      ctx.lineTo(0, horizonY + 4);
      ctx.closePath();
      ctx.fill();
    }

    _drawOcean(ctx, w, h, horizonY, time, wave = 1) {
      const storm = Math.min(1, Math.max(0, (wave - 1) * 0.32));
      const sea = ctx.createLinearGradient(0, horizonY, 0, h);
      sea.addColorStop(0, "#102842");
      sea.addColorStop(0.45, "#0a1d33");
      sea.addColorStop(1, "#050f1c");
      ctx.fillStyle = sea;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Moon reflection shimmer
      const rx = w * 0.82;
      for (let i = 0; i < 8; i++) {
        const y = horizonY + 14 + i * 24;
        const rw = 26 + i * 10 + Math.sin(time * 2 + i) * 8;
        ctx.fillStyle = `rgba(210, 232, 255, ${(0.08 - i * 0.007).toFixed(3)})`;
        ctx.fillRect(rx - rw * 0.5, y, rw, 2.5);
      }

      // Animated wave lines (stronger swell during storms)
      ctx.lineWidth = 1.4 + storm * 0.6;
      const ampScale = 1 + storm * 0.9;
      const speedScale = 1 + storm * 0.85;
      for (let row = 0; row < 10; row++) {
        const yBase = horizonY + 20 + row * ((h - horizonY) / 10);
        ctx.strokeStyle = `rgba(120, 175, 225, ${(0.05 + row * 0.01 + storm * 0.03).toFixed(3)})`;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 28) {
          const y =
            yBase +
            Math.sin(x * 0.016 + time * (1.2 + row * 0.08) * speedScale + row) *
              (2.5 + row * 0.45) *
              ampScale;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    _drawReefs(ctx, reefs, time) {
      for (const reef of reefs) {
        const alpha = Math.max(0.12, reef.reveal);
        ctx.save();
        ctx.translate(reef.x, reef.y);

        // Whitewater foam ring
        const foamR = reef.radius + 5 + Math.sin(time * 3 + reef.seed) * 2.5;
        ctx.strokeStyle = `rgba(185, 220, 245, ${(alpha * 0.42).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 4, foamR, foamR * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Dark jagged rock body
        ctx.fillStyle = `rgba(26, 36, 48, ${(0.35 + alpha * 0.65).toFixed(3)})`;
        ctx.strokeStyle = `rgba(130, 155, 180, ${(alpha * 0.48).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        reef.peaks.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.dx, p.dy - 8);
          else ctx.lineTo(p.dx, p.dy + (idx % 2 === 0 ? -9 : 3));
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (alpha > 0.55) {
          ctx.fillStyle = `rgba(240, 101, 87, ${((alpha - 0.55) * 1.4).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, -14, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawOilCrates(ctx, crates, time) {
      for (const c of crates) {
        const bob = Math.sin(c.bobPhase + time) * 3.5;
        ctx.save();
        ctx.translate(c.x, c.y + bob);

        // Beacon pulse
        const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
        glow.addColorStop(0, "rgba(255, 200, 87, 0.45)");
        glow.addColorStop(1, "rgba(255, 200, 87, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();

        // Barrel
        ctx.fillStyle = "#d9822b";
        ctx.strokeStyle = "#ffe09a";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(-10, -8, 20, 16, 4);
        ctx.fill();
        ctx.stroke();

        // Stripes
        ctx.fillStyle = "#4a2a0a";
        ctx.fillRect(-10, -3, 20, 3);

        // Progress ring if being illuminated
        if (c.progress > 0.02) {
          ctx.strokeStyle = "#ffd97d";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c.progress);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawShips(ctx, ships, time) {
      for (const ship of ships) {
        const bob = Math.sin(ship.bobPhase + time) * 3;
        ctx.save();
        ctx.translate(ship.x, ship.y + bob);
        ctx.scale(ship.direction * ship.scale, ship.scale);

        // Wake ripple
        ctx.strokeStyle = "rgba(180, 220, 255, 0.25)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-26, 8);
        ctx.lineTo(-42 - Math.sin(time * 5 + ship.bobPhase) * 4, 11);
        ctx.stroke();

        // Hull
        ctx.fillStyle = ship.lit || ship.guided ? ship.hullColor : "#253447";
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(24, 0);
        ctx.lineTo(32, -7);
        ctx.lineTo(-22, -7);
        ctx.closePath();
        ctx.fill();

        // Cabin & mast
        ctx.fillStyle = ship.lit || ship.guided ? "#3a4f66" : "#1c2838";
        ctx.fillRect(-12, -14, 14, 7);
        ctx.fillRect(4, -29, 2.5, 22);

        // Sail
        ctx.fillStyle = ship.lit || ship.guided ? ship.sailColor : "#364659";
        ctx.beginPath();
        ctx.moveTo(6.5, -27);
        ctx.quadraticCurveTo(22, -18, 6.5, -10);
        ctx.closePath();
        ctx.fill();

        // Lantern on mast
        const lanternColor = ship.guided ? "#57d1a5" : ship.warningLevel > 0.2 ? "#ff6b5c" : "#ffd97d";
        ctx.fillStyle = lanternColor;
        ctx.beginPath();
        ctx.arc(6, -30, ship.guided ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();

        // Non-flipped progress / status ring
        if (ship.guideProgress > 0.02 && !ship.guided) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 217, 125, 0.9)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(ship.x, ship.y + bob - 14, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ship.guideProgress);
          ctx.stroke();
          ctx.restore();
        } else if (ship.guided) {
          ctx.save();
          ctx.strokeStyle = "rgba(87, 209, 165, 0.5)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ship.x, ship.y + bob - 14, 26, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    _drawFog(ctx, w, time, wave) {
      const density = Math.min(0.24, 0.07 + (wave - 1) * 0.03);
      for (const band of this.fogBands) {
        const x = ((band.x + time * band.speed) % (w + band.w)) - band.w * 0.5;
        const grad = ctx.createRadialGradient(x, band.y, 10, x, band.y, band.w * 0.5);
        grad.addColorStop(0, `rgba(170, 200, 230, ${density.toFixed(3)})`);
        grad.addColorStop(1, "rgba(170, 200, 230, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(x, band.y, band.w * 0.5, band.h, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    _drawBeam(ctx, state, w, h) {
      const halfAngle = state.highBeam
        ? CONFIG.HIGH_BEAM_HALF_ANGLE
        : CONFIG.NORMAL_BEAM_HALF_ANGLE;
      const length =
        Math.hypot(w, h) *
        (state.highBeam ? CONFIG.HIGH_BEAM_LENGTH_FACTOR : CONFIG.NORMAL_BEAM_LENGTH_FACTOR);

      ctx.save();
      ctx.translate(state.lampX, state.lampY);
      ctx.rotate(state.beamAngle);

      const grad = ctx.createRadialGradient(0, 0, 12, 0, 0, length);
      if (state.highBeam) {
        grad.addColorStop(0, "rgba(255, 240, 180, 0.56)");
        grad.addColorStop(0.35, "rgba(255, 224, 130, 0.24)");
        grad.addColorStop(1, "rgba(255, 210, 110, 0)");
      } else {
        grad.addColorStop(0, "rgba(255, 232, 165, 0.38)");
        grad.addColorStop(0.4, "rgba(255, 218, 125, 0.14)");
        grad.addColorStop(1, "rgba(255, 210, 110, 0)");
      }

      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, length, -halfAngle, halfAngle);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawLighthouse(ctx, lampX, lampY, horizonY, highBeam, time = 0, state = null) {
      const baseY = horizonY + 18;
      ctx.save();

      // 1. Shoreline foam hugging the island beach
      const foamPulse = Math.sin(time * 2.4) * 3;
      ctx.fillStyle = "rgba(180, 220, 245, 0.2)";
      ctx.beginPath();
      ctx.ellipse(lampX + 4, baseY + 18, 152 + foamPulse, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // 2. Sandy beach cove along base of island
      const sandGrad = ctx.createLinearGradient(lampX - 135, baseY, lampX + 135, baseY + 22);
      sandGrad.addColorStop(0, "#5e503d");
      sandGrad.addColorStop(0.5, "#877153");
      sandGrad.addColorStop(1, "#524535");
      ctx.fillStyle = sandGrad;
      ctx.beginPath();
      ctx.moveTo(lampX - 142, baseY + 20);
      ctx.quadraticCurveTo(lampX - 72, baseY + 2, lampX, baseY + 6);
      ctx.quadraticCurveTo(lampX + 76, baseY + 2, lampX + 144, baseY + 20);
      ctx.closePath();
      ctx.fill();

      // 3. Wooden dock / pier extending right into water
      ctx.fillStyle = "#3d2c1e";
      ctx.fillRect(lampX + 106, baseY + 11, 58, 5);
      ctx.fillStyle = "#291d14";
      for (let px = 112; px <= 160; px += 16) {
        ctx.fillRect(lampX + px, baseY + 12, 4, 15);
      }
      // Small mooring bollard
      ctx.fillStyle = "#5a4636";
      ctx.fillRect(lampX + 154, baseY + 6, 4, 6);

      // 4. Layered rocky cliff island ground
      ctx.fillStyle = "#122030";
      ctx.beginPath();
      ctx.moveTo(lampX - 122, baseY + 16);
      ctx.quadraticCurveTo(lampX - 88, baseY - 22, lampX - 38, baseY - 14);
      ctx.quadraticCurveTo(lampX, baseY - 22, lampX + 42, baseY - 14);
      ctx.quadraticCurveTo(lampX + 94, baseY - 20, lampX + 120, baseY + 16);
      ctx.closePath();
      ctx.fill();

      // Lighter cliff face highlight / rocky ledge
      ctx.fillStyle = "#1e3247";
      ctx.beginPath();
      ctx.moveTo(lampX - 96, baseY + 10);
      ctx.quadraticCurveTo(lampX - 42, baseY - 12, lampX + 6, baseY - 8);
      ctx.quadraticCurveTo(lampX + 54, baseY - 14, lampX + 96, baseY + 10);
      ctx.closePath();
      ctx.fill();

      // Grassy top edge
      ctx.fillStyle = "#26473b";
      ctx.beginPath();
      ctx.ellipse(lampX, baseY - 10, 88, 7, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      // Scattered rocks / boulders
      ctx.fillStyle = "#314254";
      ctx.beginPath();
      ctx.arc(lampX - 110, baseY + 12, 7, Math.PI, 0);
      ctx.arc(lampX - 98, baseY + 14, 5, Math.PI, 0);
      ctx.arc(lampX + 96, baseY + 12, 6, Math.PI, 0);
      ctx.fill();

      // 5. Coastal pine trees (left & right decorations)
      const drawPine = (tx, ty, h) => {
        ctx.fillStyle = "#3a291c";
        ctx.fillRect(tx - 2, ty - 6, 4, 8);
        ctx.fillStyle = "#19362d";
        ctx.beginPath();
        ctx.moveTo(tx, ty - h);
        ctx.lineTo(tx - 10, ty - 6);
        ctx.lineTo(tx + 10, ty - 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#234a3d";
        ctx.beginPath();
        ctx.moveTo(tx, ty - h + 3);
        ctx.lineTo(tx - 8, ty - h * 0.45);
        ctx.lineTo(tx + 8, ty - h * 0.45);
        ctx.closePath();
        ctx.fill();
      };
      drawPine(lampX - 96, baseY - 6, 26);
      drawPine(lampX - 82, baseY - 7, 20);
      drawPine(lampX + 92, baseY - 6, 24);

      // 6. Generator Area (Left side of island)
      const genX = lampX - 66;
      const genY = baseY - 9;
      ctx.fillStyle = "#2c3947";
      ctx.fillRect(genX, genY - 22, 34, 22);
      // Sloped metal roof
      ctx.fillStyle = "#485869";
      ctx.beginPath();
      ctx.moveTo(genX - 3, genY - 22);
      ctx.lineTo(genX + 37, genY - 22);
      ctx.lineTo(genX + 34, genY - 27);
      ctx.lineTo(genX, genY - 27);
      ctx.closePath();
      ctx.fill();
      // Generator door
      ctx.fillStyle = "#1b242e";
      ctx.fillRect(genX + 5, genY - 14, 10, 14);
      // Fuel tank cylinder
      ctx.fillStyle = "#b55d35";
      ctx.fillRect(genX + 20, genY - 13, 9, 13);
      // Exhaust pipe & pulsing power light
      const genOn = state ? state.generatorActive : true;
      ctx.fillStyle = "#627487";
      ctx.fillRect(genX + 28, genY - 34, 3, 12);
      const genLight = genOn ? 0.65 + 0.35 * Math.sin(time * 7) : 0.25;
      ctx.fillStyle = genOn
        ? `rgba(87, 209, 165, ${genLight.toFixed(3)})`
        : `rgba(240, 101, 87, ${genLight.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(genX + 18, genY - 18, genOn ? 2.6 : 2.1, 0, Math.PI * 2);
      ctx.fill();

      // 7. Repair Station Workshop (Right side of island)
      const repX = lampX + 30;
      const repY = baseY - 9;
      ctx.fillStyle = "#4a3c32";
      ctx.fillRect(repX, repY - 24, 46, 24);
      // Pitched timber roof
      ctx.fillStyle = "#7a3b2e";
      ctx.beginPath();
      ctx.moveTo(repX - 4, repY - 24);
      ctx.lineTo(repX + 23, repY - 36);
      ctx.lineTo(repX + 50, repY - 24);
      ctx.closePath();
      ctx.fill();
      // Workshop door (open/closed state)
      const repOpen = state ? state.repairDoorOpen : false;
      ctx.fillStyle = repOpen ? "#12100e" : "#291f19";
      ctx.fillRect(repX + 8, repY - 16, 11, 16);
      if (repOpen) {
        ctx.fillStyle = "rgba(255, 217, 125, 0.32)";
        ctx.fillRect(repX + 9, repY - 15, 9, 15);
      } else {
        ctx.fillStyle = "#d9b36a";
        ctx.beginPath();
        ctx.arc(repX + 16, repY - 8, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      // Warm lit workshop window
      ctx.fillStyle = "#ffd97d";
      ctx.fillRect(repX + 26, repY - 16, 12, 9);
      ctx.strokeStyle = "#3a2d24";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(repX + 26, repY - 16, 12, 9);

      // Small harbor path lantern post
      const postX = lampX + 82;
      ctx.fillStyle = "#23303d";
      ctx.fillRect(postX, baseY - 22, 2, 16);
      ctx.fillStyle = "#ffe08a";
      ctx.beginPath();
      ctx.arc(postX + 1, baseY - 23, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Collectable supply materials crate on the island terrace (when available)
      if (!state || state.materialsAvailable) {
        const mx = lampX - 88;
        const my = baseY + 2;
        ctx.fillStyle = "#785334";
        ctx.strokeStyle = "#ffd97d";
        ctx.lineWidth = 1.2;
        ctx.fillRect(mx - 6, my - 9, 12, 9);
        ctx.strokeRect(mx - 6, my - 9, 12, 9);
        ctx.fillStyle = "#4a311d";
        ctx.fillRect(mx - 6, my - 5, 12, 1.5);
      }

      // 8. Lighthouse Stone Foundation
      ctx.fillStyle = "#3a4a5c";
      ctx.fillRect(lampX - 25, baseY - 12, 50, 9);

      // 9. Lighthouse Tower Body
      ctx.fillStyle = "#e4ecf5";
      ctx.beginPath();
      ctx.moveTo(lampX - 21, baseY - 10);
      ctx.lineTo(lampX - 13, lampY + 10);
      ctx.lineTo(lampX + 13, lampY + 10);
      ctx.lineTo(lampX + 21, baseY - 10);
      ctx.closePath();
      ctx.fill();

      // Red stripes
      ctx.fillStyle = "#c94a38";
      ctx.beginPath();
      ctx.moveTo(lampX - 19, baseY - 26);
      ctx.lineTo(lampX - 16.5, baseY - 46);
      ctx.lineTo(lampX + 16.5, baseY - 46);
      ctx.lineTo(lampX + 19, baseY - 26);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(lampX - 15.2, baseY - 62);
      ctx.lineTo(lampX - 13.8, baseY - 76);
      ctx.lineTo(lampX + 13.8, baseY - 76);
      ctx.lineTo(lampX + 15.2, baseY - 62);
      ctx.closePath();
      ctx.fill();

      // Lighthouse Entrance Door (open/closed state) & Window
      const lhOpen = state ? state.lighthouseDoorOpen : false;
      ctx.fillStyle = lhOpen ? "#0f151d" : "#2b3847";
      ctx.beginPath();
      ctx.roundRect(lampX - 5, baseY - 23, 10, 13, [4, 4, 0, 0]);
      ctx.fill();
      if (lhOpen) {
        ctx.fillStyle = "rgba(255, 217, 125, 0.35)";
        ctx.beginPath();
        ctx.roundRect(lampX - 4, baseY - 22, 8, 12, [3, 3, 0, 0]);
        ctx.fill();
      }
      ctx.fillStyle = "#ffd97d";
      ctx.fillRect(lampX - 3.5, baseY - 58, 7, 9);

      // Gallery deck & railing
      ctx.fillStyle = "#1c2c40";
      ctx.fillRect(lampX - 17, lampY + 6, 34, 6);
      ctx.strokeStyle = "#95abc2";
      ctx.lineWidth = 1;
      ctx.strokeRect(lampX - 17, lampY + 3, 34, 3);
      ctx.fillRect(lampX - 11, lampY - 8, 22, 14);

      // Dome roof & lightning finial
      ctx.fillStyle = "#c94a38";
      ctx.beginPath();
      ctx.arc(lampX, lampY - 8, 12, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#d9e4f0";
      ctx.fillRect(lampX - 1, lampY - 26, 2, 7);

      // Lantern core glow
      const coreR = highBeam ? 28 : 19;
      const coreGrad = ctx.createRadialGradient(lampX, lampY, 2, lampX, lampY, coreR);
      coreGrad.addColorStop(0, "rgba(255, 252, 220, 1)");
      coreGrad.addColorStop(0.5, "rgba(255, 220, 120, 0.7)");
      coreGrad.addColorStop(1, "rgba(255, 200, 90, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(lampX, lampY, coreR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    _drawLightningHazards(ctx, hazards, lampX, baseY, time) {
      for (const hz of hazards) {
        const hx = lampX + hz.offsetX;
        const hy = baseY - 2;
        const ratio = Math.max(0, Math.min(1, 1 - hz.timer / hz.duration));
        ctx.save();
        // Ground telegraph ring
        ctx.strokeStyle = ratio > 0.7 ? "#ff6b5c" : "#ffd97d";
        ctx.fillStyle = `rgba(255, 107, 92, ${(0.08 + ratio * 0.28).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(hx, hy, hz.radius, hz.radius * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Warning bolt icon pulsing above zone
        const pulse = 0.65 + 0.35 * Math.sin(time * 16);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = ratio > 0.7 ? "#ff6b5c" : "#ffe066";
        ctx.font = "700 14px 'Segoe UI', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("⚡", hx, hy - 14 - Math.sin(time * 8) * 2);
        ctx.restore();
      }
    }

    _drawCollectibles(ctx, collectibles, lampX, baseY, time) {
      const styleMap = {
        tools: { color: "#6ec1ff", icon: "🔧" },
        elec: { color: "#ffe066", icon: "⚡" },
        parts: { color: "#57d1a5", icon: "⚙" },
        materials: { color: "#e6a96a", icon: "🪵" },
      };
      for (const c of collectibles) {
        const cx = lampX + c.offsetX;
        const cy = baseY - 12 + c.offsetY + Math.sin(time * 3.6 + c.phase) * 3.2;
        const st = styleMap[c.type] || styleMap.materials;

        ctx.save();
        ctx.translate(cx, cy);
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
        glow.addColorStop(0, `${st.color}88`);
        glow.addColorStop(1, `${st.color}00`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(8, 18, 34, 0.85)";
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = "11px 'Segoe UI Emoji', system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(st.icon, 0, 0.5);
        ctx.restore();
      }
    }

    _drawRepairBar(ctx, target, lampX, baseY) {
      const bx = lampX + target.offsetX;
      const by = baseY - 62;
      const bw = 64;
      const bh = 8;
      ctx.save();
      ctx.fillStyle = "rgba(6, 14, 28, 0.9)";
      ctx.strokeStyle = "rgba(255, 217, 125, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx - bw / 2, by, bw, bh, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#57d1a5";
      ctx.beginPath();
      ctx.roundRect(bx - bw / 2 + 1, by + 1, (bw - 2) * Math.max(0, Math.min(1, target.progress)), bh - 2, 3);
      ctx.fill();
      ctx.restore();
    }

    _drawInteractPrompt(ctx, item, lampX, baseY, time) {
      const ix = lampX + item.offsetX;
      const iy = baseY - 46 + Math.sin(time * 4.5) * 2.5;
      const label = `[E] ${item.prompt}`;

      ctx.save();
      ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif";
      const tw = ctx.measureText(label).width;
      const pw = tw + 18;
      const ph = 24;

      // Subtle glowing target ring on ground
      ctx.strokeStyle = "rgba(255, 217, 125, 0.65)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(ix, baseY - 4, 15, 5, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Floating contextual prompt pill
      ctx.fillStyle = "rgba(8, 18, 34, 0.92)";
      ctx.strokeStyle = "rgba(255, 217, 125, 0.85)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(ix - pw / 2, iy - ph / 2, pw, ph, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffe699";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, ix, iy + 0.5);
      ctx.restore();
    }

    _drawKeeper(ctx, keeper, time) {
      const t = keeper.animTime;
      const isWalk = keeper.state === "walking";
      const isInteract = keeper.state === "interacting";
      const isRepair = keeper.state === "repairing";

      const bob = isWalk
        ? Math.abs(Math.sin(t * 9.5)) * 2.4
        : Math.sin(t * 2.6) * 0.7;
      const legSwing = isWalk ? Math.sin(t * 9.5) * 4.5 : 0;
      const armSwing = isWalk
        ? -Math.sin(t * 9.5) * 0.45
        : isInteract
          ? -0.95 + Math.sin(t * 6) * 0.2
          : isRepair
            ? -0.6 + Math.sin(t * 14) * 0.75
            : Math.sin(t * 2.6) * 0.06;

      ctx.save();
      ctx.translate(keeper.x, keeper.y - bob);
      ctx.scale(keeper.facing, 1);

      // Ground contact shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(0, bob + 1, 6, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Boots / legs
      ctx.strokeStyle = "#1e2733";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-2, -7);
      ctx.lineTo(-2 + legSwing, 0);
      ctx.moveTo(2, -7);
      ctx.lineTo(2 - legSwing, 0);
      ctx.stroke();

      // Yellow maritime raincoat torso
      ctx.fillStyle = "#e5b53d";
      ctx.beginPath();
      ctx.moveTo(-4.8, -16);
      ctx.lineTo(4.8, -16);
      ctx.lineTo(6.2, -6);
      ctx.lineTo(-6.2, -6);
      ctx.closePath();
      ctx.fill();

      // Raincoat dark trim
      ctx.fillStyle = "#26384d";
      ctx.fillRect(-5.4, -7.2, 10.8, 1.5);

      // Back arm
      ctx.save();
      ctx.translate(0, -14);
      ctx.rotate(armSwing * 0.5);
      ctx.strokeStyle = "#c99a28";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(5, 5.5);
      ctx.stroke();
      ctx.restore();

      // Head
      ctx.fillStyle = "#f2cfb1";
      ctx.beginPath();
      ctx.arc(0, -19.5, 4.1, 0, Math.PI * 2);
      ctx.fill();

      // Eye
      ctx.fillStyle = "#1b2430";
      ctx.beginPath();
      ctx.arc(1.8, -19.8, 0.9, 0, Math.PI * 2);
      ctx.fill();

      // Sou'wester keeper hat
      ctx.fillStyle = "#1c2d42";
      ctx.beginPath();
      ctx.ellipse(0, -22, 6, 1.8, -0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -22.2, 3.8, Math.PI, 0);
      ctx.fill();

      // Front arm + tool/lantern
      ctx.save();
      ctx.translate(1.5, -14);
      ctx.rotate(armSwing);
      ctx.strokeStyle = "#f0c34e";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(6.2, 4.5);
      ctx.stroke();

      if (isRepair) {
        // Wrench in hand
        ctx.strokeStyle = "#cbd8e6";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(6, 4.2);
        ctx.lineTo(11, 2);
        ctx.stroke();
      } else if (isInteract) {
        // Raised warm inspection lantern
        ctx.fillStyle = "#ffd97d";
        ctx.beginPath();
        ctx.arc(7, 5, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Spark burst when repairing
      if (isRepair && Math.sin(t * 22) > 0.35) {
        ctx.fillStyle = "#ffe699";
        ctx.beginPath();
        ctx.arc(11.5, -10.5 + Math.sin(time * 30) * 1.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    _drawParticles(ctx, particles) {
      for (const p of particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    _drawFloatingTexts(ctx, texts) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "700 15px 'Segoe UI', system-ui, sans-serif";
      for (const ft of texts) {
        const alpha = Math.max(0, ft.life / ft.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.restore();
    }

    _drawRain(ctx, w, h, intensity) {
      ctx.save();
      ctx.strokeStyle = `rgba(175, 210, 245, ${(0.22 * intensity).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const count = Math.floor(this.rainDrops.length * intensity);
      for (let i = 0; i < count; i++) {
        const d = this.rainDrops[i];
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 4, d.y + d.len);
        d.y += d.speed * 0.016;
        d.x -= 90 * 0.016;
        if (d.y > h) {
          d.y = -20;
          d.x = Math.random() * w;
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawVignette(ctx, w, h) {
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(2, 6, 14, 0.55)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /* --------------------------------------------------------------------------
   * GameEngine (Main Loop, State Machine, Spawning & HUD Sync)
   * ------------------------------------------------------------------------ */
  class GameEngine {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.renderer = new Renderer(this.canvas);
      this.audio = new AudioSystem();
      this.input = new InputSystem(
        this.canvas,
        () => this.togglePause(),
        () => this.toggleMute()
      );

      this.ui = {
        hud: document.getElementById("hud"),
        score: document.getElementById("hud-score"),
        saved: document.getElementById("hud-saved"),
        wave: document.getElementById("hud-wave"),
        timer: document.getElementById("hud-timer"),
        objective: document.getElementById("hud-objective"),
        oilFill: document.getElementById("hud-oil-fill"),
        oilText: document.getElementById("hud-oil-text"),
        restore: document.getElementById("hud-restore"),
        invTools: document.getElementById("inv-tools"),
        invElec: document.getElementById("inv-elec"),
        invParts: document.getElementById("inv-parts"),
        invMaterials: document.getElementById("inv-materials"),
        lives: document.getElementById("hud-lives"),
        muteIcon: document.getElementById("mute-icon"),
        menuSoundBtn: document.getElementById("btn-menu-sound"),
        screenStart: document.getElementById("screen-start"),
        screenInstructions: document.getElementById("screen-instructions"),
        screenLevels: document.getElementById("screen-levels"),
        screenExit: document.getElementById("screen-exit"),
        screenPause: document.getElementById("screen-pause"),
        screenGameOver: document.getElementById("screen-gameover"),
        screenLevelComplete: document.getElementById("screen-levelcomplete"),
        screenVictory: document.getElementById("screen-victory"),
        victoryScore: document.getElementById("victory-score"),
        victorySaved: document.getElementById("victory-saved"),
        victoryBest: document.getElementById("victory-best"),
        completeScore: document.getElementById("complete-score"),
        completeSaved: document.getElementById("complete-saved"),
        startBest: document.getElementById("start-best"),
        finalScore: document.getElementById("final-score"),
        finalSaved: document.getElementById("final-saved"),
        finalWave: document.getElementById("final-wave"),
        finalBest: document.getElementById("final-best"),
      };
      this.selectedWave = 1;

      this.mode = "menu"; // menu | playing | paused | gameover
      this.unlockedLevel = 1;
      this.completedLevels = new Set();
      this.bestScore = this._loadBestScore();
      this.ui.startBest.textContent = this.bestScore;

      this.state = this._createFreshState();
      this.lastFrameTime = performance.now();
      this.elapsedTime = 0;

      this._bindButtons();
      window.addEventListener("resize", () => this._handleResize());
      this._renderHullIcons();
      requestAnimationFrame((t) => this._loop(t));
    }

    _loadBestScore() {
      try {
        return Number(localStorage.getItem(CONFIG.STORAGE_KEY)) || 0;
      } catch {
        return 0;
      }
    }

    _saveBestScore(score) {
      if (score > this.bestScore) {
        this.bestScore = score;
        try {
          localStorage.setItem(CONFIG.STORAGE_KEY, String(score));
        } catch {
          // Ignore storage errors in restricted environments
        }
      }
    }

    _createFreshState() {
      const w = this.renderer.width;
      const h = this.renderer.height;
      const horizonY = h * CONFIG.HORIZON_RATIO;
      return {
        score: 0,
        savedCount: 0,
        wave: 1,
        waveTimer: 0,
        hull: CONFIG.MAX_HULL,
        oil: CONFIG.MAX_OIL,
        lampX: w * CONFIG.LIGHTHOUSE_X_RATIO,
        lampY: horizonY - 94,
        beamAngle: Math.PI * 0.3,
        targetBeamAngle: Math.PI * 0.3,
        highBeam: false,
        shake: 0,
        lightningFlash: 0,
        lightningTimer: 7.5,
        lightningHazards: [],
        hazardTimer: 6.5,
        invulnTimer: 0,
        shipSpawnTimer: 1.4,
        oilSpawnTimer: 9.5,
        mode: "menu",
        materials: 0,
        materialsAvailable: true,
        materialsRespawnTimer: 0,
        inventory: { tools: 0, elec: 0, parts: 0, materials: 0 },
        collectibles: [],
        collectibleSpawnTimer: 4.5,
        generatorActive: true,
        lighthouseDoorOpen: false,
        repairDoorOpen: false,
        restoration: {
          generator: { name: "Generator", offsetX: -49, progress: 0, fixed: false, reward: 120 },
          tower: { name: "Lighthouse Lamp", offsetX: 0, progress: 0, fixed: false, reward: 150 },
          workshop: { name: "Repair Station", offsetX: 46, progress: 0, fixed: false, reward: 120 },
        },
        activeRepairTarget: null,
        nearbyInteractable: null,
        keeper: new Keeper(w * CONFIG.LIGHTHOUSE_X_RATIO, horizonY + 18),
        ships: [],
        reefs: this._generateReefs(w, h, horizonY, 3),
        oilCrates: [],
        particles: [],
        floatingTexts: [],
      };
    }

    _generateReefs(w, h, horizonY, count) {
      const reefs = [];
      const seaHeight = h - horizonY;
      let attempts = 0;
      while (reefs.length < count && attempts < 60) {
        attempts++;
        const x = w * 0.14 + Math.random() * (w * 0.72);
        const y = horizonY + 86 + Math.random() * Math.max(90, seaHeight - 150);
        const r = 24 + Math.random() * 14;
        if (Math.abs(x - w * 0.5) < 75 && y < horizonY + 115) continue;
        const overlaps = reefs.some((rf) => Math.hypot(rf.x - x, rf.y - y) < rf.radius + r + 80);
        if (!overlaps) {
          reefs.push(new Reef(x, y, r));
        }
      }
      return reefs;
    }

    _bindButtons() {
      document.getElementById("btn-start").addEventListener("click", () => this.startGame(this.selectedWave));
      document.getElementById("btn-restart").addEventListener("click", () => this.startGame(this.selectedWave));
      document.getElementById("btn-restart-pause").addEventListener("click", () => this.startGame(this.state.wave));
      document.getElementById("btn-resume").addEventListener("click", () => this.resumeGame());
      document.getElementById("btn-pause").addEventListener("click", () => this.togglePause());
      document.getElementById("btn-mute").addEventListener("click", () => this.toggleMute());

      // Main menu navigation
      document.getElementById("btn-instructions").addEventListener("click", () => this._showOverlay(this.ui.screenInstructions));
      document.getElementById("btn-instructions-back").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-levels").addEventListener("click", () => {
        this._refreshLevelTiles();
        this._showOverlay(this.ui.screenLevels);
      });
      document.getElementById("btn-levels-back").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-menu-sound").addEventListener("click", () => this.toggleMute());
      document.getElementById("btn-exit").addEventListener("click", () => this._showOverlay(this.ui.screenExit));
      document.getElementById("btn-exit-back").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-pause-menu").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-gameover-menu").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-next-level").addEventListener("click", () => this.startGame(this.state.wave + 1));
      document.getElementById("btn-complete-menu").addEventListener("click", () => this.showMainMenu());
      document.getElementById("btn-victory-replay").addEventListener("click", () => this.startGame(1));
      document.getElementById("btn-victory-menu").addEventListener("click", () => this.showMainMenu());

      document.querySelectorAll(".level-tile").forEach((tile) => {
        tile.addEventListener("click", () => {
          const wave = Number(tile.dataset.wave) || 1;
          if (wave > this.unlockedLevel) return;
          this.selectedWave = wave;
          this.startGame(wave);
        });
      });
    }

    _refreshLevelTiles() {
      document.querySelectorAll(".level-tile").forEach((tile) => {
        const wave = Number(tile.dataset.wave) || 1;
        const locked = wave > this.unlockedLevel;
        const done = this.completedLevels.has(wave);
        tile.classList.toggle("locked", locked);
        tile.classList.toggle("completed", done);
        tile.disabled = locked;
        const numEl = tile.querySelector(".level-num");
        if (numEl) {
          numEl.textContent = locked
            ? `Level ${wave} 🔒`
            : done
              ? `Level ${wave} ✓`
              : `Level ${wave}`;
        }
      });
    }

    _hideAllOverlays() {
      this.ui.screenStart.classList.add("hidden");
      this.ui.screenInstructions.classList.add("hidden");
      this.ui.screenLevels.classList.add("hidden");
      this.ui.screenExit.classList.add("hidden");
      this.ui.screenPause.classList.add("hidden");
      this.ui.screenGameOver.classList.add("hidden");
      if (this.ui.screenLevelComplete) this.ui.screenLevelComplete.classList.add("hidden");
      if (this.ui.screenVictory) this.ui.screenVictory.classList.add("hidden");
    }

    _showOverlay(el) {
      this._hideAllOverlays();
      el.classList.remove("hidden");
    }

    showMainMenu() {
      this.mode = "menu";
      this.ui.hud.classList.add("hidden");
      this.ui.startBest.textContent = this.bestScore;
      this._showOverlay(this.ui.screenStart);
    }

    _handleResize() {
      const prevW = this.renderer.width || 1;
      const prevH = this.renderer.height || 1;
      this.renderer.resize();
      const nextW = this.renderer.width;
      const nextH = this.renderer.height;
      const scaleX = nextW / prevW;
      const scaleY = nextH / prevH;
      const horizonY = nextH * CONFIG.HORIZON_RATIO;

      this.state.lampX = nextW * CONFIG.LIGHTHOUSE_X_RATIO;
      this.state.lampY = horizonY - 94;

      if (this.state.keeper) {
        this.state.keeper.syncToIsland(this.state.lampX, horizonY + 18);
      }

      if (this.state.reefs) {
        for (const reef of this.state.reefs) {
          reef.x *= scaleX;
          reef.y *= scaleY;
        }
      }
      if (this.state.ships) {
        for (const ship of this.state.ships) {
          ship.x *= scaleX;
          ship.y *= scaleY;
          ship.baseY *= scaleY;
        }
      }
      if (this.state.oilCrates) {
        for (const crate of this.state.oilCrates) {
          crate.x *= scaleX;
          crate.y *= scaleY;
        }
      }
    }

    startGame(startWave = 1) {
      this.audio.unlock();
      this.state = this._createFreshState();
      this.state.wave = startWave;
      if (startWave > 1) {
        const extraReefs = this._generateReefs(
          this.renderer.width,
          this.renderer.height,
          this.renderer.height * CONFIG.HORIZON_RATIO,
          Math.min(3, startWave - 1)
        );
        this.state.reefs.push(...extraReefs);
      }
      this.mode = "playing";
      this._hideAllOverlays();
      this.ui.hud.classList.remove("hidden");
      this._updateHud();
      this._renderHullIcons();
      this.audio.playStart();
    }

    togglePause() {
      if (this.mode === "playing") {
        this.mode = "paused";
        this.ui.screenPause.classList.remove("hidden");
      } else if (this.mode === "paused") {
        this.resumeGame();
      }
    }

    resumeGame() {
      if (this.mode === "paused") {
        this.mode = "playing";
        this.ui.screenPause.classList.add("hidden");
        this.lastFrameTime = performance.now();
      }
    }

    toggleMute() {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      this.ui.muteIcon.textContent = muted ? "🔇" : "🔊";
      if (this.ui.menuSoundBtn) {
        this.ui.menuSoundBtn.textContent = muted ? "Sound: OFF" : "Sound: ON";
      }
    }

    _triggerGameOver() {
      this.mode = "gameover";
      this._saveBestScore(this.state.score);
      this.ui.finalScore.textContent = this.state.score;
      this.ui.finalSaved.textContent = this.state.savedCount;
      this.ui.finalWave.textContent = this.state.wave;
      this.ui.finalBest.textContent = this.bestScore;
      this.ui.startBest.textContent = this.bestScore;
      this.ui.screenGameOver.classList.remove("hidden");
      this.audio.playGameOver();
    }

    _isPointInBeam(px, py) {
      const s = this.state;
      const dx = px - s.lampX;
      const dy = py - s.lampY;
      const angle = Math.atan2(dy, dx);
      let diff = angle - s.beamAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const half = s.highBeam ? CONFIG.HIGH_BEAM_HALF_ANGLE : CONFIG.NORMAL_BEAM_HALF_ANGLE;
      return Math.abs(diff) <= half;
    }

    _spawnShip() {
      const w = this.renderer.width;
      const h = this.renderer.height;
      const horizonY = h * CONFIG.HORIZON_RATIO;
      const direction = Math.random() < 0.5 ? 1 : -1;
      const x = direction > 0 ? -55 : w + 55;
      const minY = horizonY + 56;
      const maxY = h - 62;
      const y = minY + Math.random() * Math.max(80, maxY - minY);
      const baseSpeed = 48 + Math.random() * 24 + (this.state.wave - 1) * 7;
      const scale = 0.9 + Math.random() * 0.25;
      this.state.ships.push(new Ship(x, y, direction, baseSpeed, scale));
    }

    _spawnOilCrate() {
      const w = this.renderer.width;
      const h = this.renderer.height;
      const horizonY = h * CONFIG.HORIZON_RATIO;
      const fromLeft = Math.random() < 0.5;
      const x = fromLeft ? -30 : w + 30;
      const y = horizonY + 70 + Math.random() * Math.max(80, h - horizonY - 140);
      const vx = (fromLeft ? 1 : -1) * (28 + Math.random() * 16);
      this.state.oilCrates.push(new OilCrate(x, y, vx));
    }

    _spawnBurst(x, y, count, color, speed = 130, gravity = 90) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 30 + Math.random() * speed;
        this.state.particles.push(
          new Particle(x, y, Math.cos(a) * v, Math.sin(a) * v - 25, 2 + Math.random() * 3, 0.45 + Math.random() * 0.45, color, gravity)
        );
      }
    }

    _renderHullIcons() {
      this.ui.lives.innerHTML = "";
      for (let i = 0; i < CONFIG.MAX_HULL; i++) {
        const dot = document.createElement("span");
        dot.className = i < this.state.hull ? "hull-dot" : "hull-dot lost";
        this.ui.lives.appendChild(dot);
      }
    }

    _updateHud() {
      const s = this.state;
      this.ui.score.textContent = s.score;
      this.ui.saved.textContent = s.savedCount;
      this.ui.wave.textContent = s.wave;
      if (this.ui.timer) {
        const limit = this._getWaveTimeLimit(s.wave);
        const rem = Math.max(0, Math.ceil(limit - s.waveTimer));
        this.ui.timer.textContent = `${rem}s`;
        this.ui.timer.classList.toggle("low", rem <= 12);
      }
      if (this.ui.objective && s.restoration) {
        const nextComp = Object.values(s.restoration).find((c) => !c.fixed);
        this.ui.objective.textContent = nextComp
          ? `Objective: Hold [R] near ${nextComp.name} (${Math.round(nextComp.progress * 100)}%)`
          : "Objective: All Systems Restored — Guide Ships!";
      }
      const pct = Math.round((s.oil / CONFIG.MAX_OIL) * 100);
      this.ui.oilFill.style.width = `${pct}%`;
      this.ui.oilFill.classList.toggle("low", pct <= 25);
      this.ui.oilText.textContent = `${pct}%`;
      if (this.ui.restore && s.restoration) {
        const list = Object.values(s.restoration);
        const total = list.reduce((sum, item) => sum + (item.fixed ? 1 : item.progress), 0);
        this.ui.restore.textContent = `${Math.round((total / list.length) * 100)}%`;
      }
      if (this.ui.invTools && s.inventory) {
        this.ui.invTools.textContent = s.inventory.tools;
        this.ui.invElec.textContent = s.inventory.elec;
        this.ui.invParts.textContent = s.inventory.parts;
        this.ui.invMaterials.textContent = s.inventory.materials;
      }
    }

    _getWaveTimeLimit(wave) {
      return Math.max(45, 85 - wave * 10);
    }

    _update(dt) {
      const s = this.state;
      const w = this.renderer.width;

      const horizonY = this.renderer.height * CONFIG.HORIZON_RATIO;
      s.mode = this.mode;
      const interactJustPressed = this.mode === "playing" && this.input.consumeInteract();
      let didInteract = false;

      // Respawn beach materials crate periodically after collection
      if (!s.materialsAvailable && this.mode === "playing") {
        s.materialsRespawnTimer -= dt;
        if (s.materialsRespawnTimer <= 0) {
          s.materialsAvailable = true;
        }
      }

      // Build list of island interactables and find the closest one within valid range
      s.nearbyInteractable = null;
      if (this.mode === "playing" && s.keeper) {
        const interactables = [
          {
            id: "generator",
            offsetX: -49,
            range: 28,
            prompt: s.generatorActive ? "Boost Generator (+Oil)" : "Activate Generator",
          },
          {
            id: "lighthouse_door",
            offsetX: 0,
            range: 24,
            prompt: s.lighthouseDoorOpen ? "Close Lighthouse Door" : "Open Lighthouse Door",
          },
          {
            id: "repair_station",
            offsetX: 46,
            range: 30,
            prompt: s.repairDoorOpen ? "Repair Station" : "Open Workshop Door",
          },
          {
            id: "lantern",
            offsetX: 83,
            range: 24,
            prompt: "Inspect Lantern Post",
          },
        ];
        if (s.materialsAvailable) {
          interactables.push({
            id: "materials",
            offsetX: -88,
            range: 24,
            prompt: "Collect Materials",
          });
        }

        let best = null;
        let bestDist = Infinity;
        for (const item of interactables) {
          const dist = Math.abs(s.keeper.offsetX - item.offsetX);
          if (dist <= item.range && dist < bestDist) {
            best = item;
            bestDist = dist;
          }
        }
        s.nearbyInteractable = best;

        if (interactJustPressed && best) {
          didInteract = true;
          const fx = s.lampX + best.offsetX;
          const fy = horizonY - 12;
          if (best.id === "generator") {
            s.generatorActive = true;
            s.oil = Math.min(CONFIG.MAX_OIL, s.oil + 20);
            this.audio.playOilPickup();
            this._spawnBurst(fx, fy, 10, "#57d1a5", 80, 30);
            s.floatingTexts.push(new FloatingText(fx, fy - 18, "GENERATOR +20% OIL", "#57d1a5"));
          } else if (best.id === "lighthouse_door") {
            s.lighthouseDoorOpen = !s.lighthouseDoorOpen;
            this.audio.playShipSafe();
            s.floatingTexts.push(
              new FloatingText(fx, fy - 18, s.lighthouseDoorOpen ? "DOOR OPENED" : "DOOR CLOSED", "#ffd97d")
            );
          } else if (best.id === "repair_station") {
            if (!s.repairDoorOpen) {
              s.repairDoorOpen = true;
              this.audio.playShipSafe();
              s.floatingTexts.push(new FloatingText(fx, fy - 18, "WORKSHOP OPEN", "#ffd97d"));
            } else if (s.materials > 0) {
              s.materials--;
              s.score += 75;
              this.audio.playShipGuided();
              this._spawnBurst(fx, fy, 12, "#ffe699", 95, 60);
              s.floatingTexts.push(new FloatingText(fx, fy - 18, "REPAIRED! +75", "#57d1a5"));
            } else {
              s.repairDoorOpen = false;
              s.floatingTexts.push(new FloatingText(fx, fy - 18, "NEED MATERIALS", "#ff9c92"));
            }
          } else if (best.id === "materials") {
            s.materials++;
            s.inventory.materials++;
            s.materialsAvailable = false;
            s.materialsRespawnTimer = 18;
            s.score += 30;
            this.audio.playOilPickup();
            this._spawnBurst(fx, fy + 16, 10, "#ffd97d", 70, 50);
            s.floatingTexts.push(new FloatingText(fx, fy - 10, "+1 MATERIAL", "#ffd97d"));
          } else if (best.id === "lantern") {
            this.audio.playShipSafe();
            s.floatingTexts.push(new FloatingText(fx, fy - 18, "LANTERN OK", "#ffe699"));
          }
        }
      }

      // Lighthouse Restoration Mechanic: hold [R] near any damaged component to repair
      s.activeRepairTarget = null;
      if (this.mode === "playing" && s.keeper && s.restoration) {
        const holdingRepair = this.input.isRepairPressed();
        let target = null;
        for (const comp of Object.values(s.restoration)) {
          if (!comp.fixed && Math.abs(s.keeper.offsetX - comp.offsetX) <= 32) {
            target = comp;
            break;
          }
        }
        if (target && holdingRepair && s.oil > 1) {
          s.activeRepairTarget = target;
          s.oil = Math.max(0, s.oil - 6 * dt);
          target.progress = Math.min(1, target.progress + dt * 0.45);
          if (target.progress >= 1) {
            target.fixed = true;
            s.score += target.reward;
            s.oil = Math.min(CONFIG.MAX_OIL, s.oil + 25);
            if (target.name === "Repair Station" && s.hull < CONFIG.MAX_HULL) {
              s.hull++;
              this._renderHullIcons();
            }
            if (target.name === "Generator") {
              s.generatorActive = true;
            }
            const rx = s.lampX + target.offsetX;
            const ry = horizonY - 14;
            this.audio.playShipGuided();
            this._spawnBurst(rx, ry, 16, "#57d1a5", 110, 50);
            s.floatingTexts.push(new FloatingText(rx, ry - 20, `${target.name.toUpperCase()} RESTORED!`, "#57d1a5"));

            const allFixed = Object.values(s.restoration).every((c) => c.fixed);
            if (allFixed) {
              const timeLeft = Math.max(0, Math.ceil(CONFIG.WAVE_DURATION_SEC - s.waveTimer));
              const timeBonus = timeLeft * 10;
              const hullBonus = s.hull * 50;
              s.score += timeBonus + hullBonus;
              s.floatingTexts.push(
                new FloatingText(s.lampX, horizonY - 56, `BONUS +${timeBonus + hullBonus}`, "#ffd97d")
              );
              this.completedLevels.add(s.wave);
              this.unlockedLevel = Math.max(this.unlockedLevel, Math.min(4, s.wave + 1));
              this._refreshLevelTiles();
              this._saveBestScore(s.score);
              this._updateHud();
              this.mode = "paused";
              if (s.wave >= 4 && this.ui.screenVictory) {
                this.audio.playWaveUp();
                this._spawnBurst(s.lampX, s.lampY, 28, "#ffe699", 180, 40);
                if (this.ui.victoryScore) this.ui.victoryScore.textContent = s.score;
                if (this.ui.victorySaved) this.ui.victorySaved.textContent = s.savedCount;
                if (this.ui.victoryBest) this.ui.victoryBest.textContent = this.bestScore;
                this._showOverlay(this.ui.screenVictory);
              } else if (this.ui.screenLevelComplete) {
                if (this.ui.completeScore) this.ui.completeScore.textContent = s.score;
                if (this.ui.completeSaved) this.ui.completeSaved.textContent = s.savedCount;
                this._showOverlay(this.ui.screenLevelComplete);
              }
            }
          }
        }
      }

      if (s.keeper) {
        const moveX = (this.input.isKeeperRight() ? 1 : 0) - (this.input.isKeeperLeft() ? 1 : 0);
        const moveY = (this.input.isKeeperDown() ? 1 : 0) - (this.input.isKeeperUp() ? 1 : 0);
        s.keeper.update(
          dt,
          s.lampX,
          horizonY + 18,
          this.mode === "playing" ? moveX : 0,
          this.mode === "playing" ? moveY : 0,
          didInteract,
          this.mode === "playing" && this.input.isRepairPressed(),
          this.mode === "menu"
        );
      }

      // Collectible spawning & keeper collision pickup
      if (this.mode === "playing" && s.keeper) {
        s.collectibleSpawnTimer -= dt;
        if (s.collectibleSpawnTimer <= 0 && s.collectibles.length < 3) {
          const types = ["tools", "elec", "parts", "materials"];
          const type = types[Math.floor(Math.random() * types.length)];
          const offsetX = -86 + Math.random() * 176;
          const offsetY = 4 + Math.random() * 11;
          s.collectibles.push({ type, offsetX, offsetY, phase: Math.random() * Math.PI * 2 });
          s.collectibleSpawnTimer = 6 + Math.random() * 4;
        }

        const remaining = [];
        for (const c of s.collectibles) {
          const dist = Math.hypot(s.keeper.offsetX - c.offsetX, s.keeper.offsetY - c.offsetY);
          if (dist < 18) {
            const px = s.lampX + c.offsetX;
            const py = horizonY + 8 + c.offsetY;
            s.inventory[c.type]++;
            this.audio.playOilPickup();
            if (c.type === "tools") {
              if (s.hull < CONFIG.MAX_HULL) {
                s.hull++;
                this._renderHullIcons();
                s.floatingTexts.push(new FloatingText(px, py - 14, "+1 HULL (TOOL)", "#6ec1ff"));
              } else {
                s.score += 100;
                s.floatingTexts.push(new FloatingText(px, py - 14, "+100 TOOLS", "#6ec1ff"));
              }
              this._spawnBurst(px, py, 10, "#6ec1ff", 80, 40);
            } else if (c.type === "elec") {
              s.score += 60;
              s.oil = Math.min(CONFIG.MAX_OIL, s.oil + 15);
              s.floatingTexts.push(new FloatingText(px, py - 14, "+15% BEAM (ELEC)", "#ffe066"));
              this._spawnBurst(px, py, 10, "#ffe066", 90, 20);
            } else if (c.type === "parts") {
              s.oil = Math.min(CONFIG.MAX_OIL, s.oil + 35);
              s.score += 80;
              s.floatingTexts.push(new FloatingText(px, py - 14, "+35% OIL (PART)", "#57d1a5"));
              this._spawnBurst(px, py, 12, "#57d1a5", 85, 35);
            } else {
              s.materials++;
              s.score += 40;
              s.floatingTexts.push(new FloatingText(px, py - 14, "+1 MATERIAL", "#e6a96a"));
              this._spawnBurst(px, py, 10, "#e6a96a", 75, 50);
            }
          } else {
            remaining.push(c);
          }
        }
        s.collectibles = remaining;
      }

      if (this.mode === "menu") {
        s.beamAngle = Math.PI * 0.5 + Math.sin(this.elapsedTime * 0.55) * 0.85;
        return;
      }

      if (this.mode !== "playing") return;

      // Beam aiming (mouse / touch smoothly guides the lantern beam)
      if (this.input.pointerActive) {
        s.targetBeamAngle = Math.atan2(this.input.pointerY - s.lampY, this.input.pointerX - s.lampX);
      }
      let angleDiff = s.targetBeamAngle - s.beamAngle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      s.beamAngle += angleDiff * Math.min(1, dt * CONFIG.BEAM_SMOOTHING);

      // High beam & oil
      const wantsHigh = this.input.isHighBeamRequested();
      if (wantsHigh && s.oil > 1) {
        s.highBeam = true;
        s.oil = Math.max(0, s.oil - CONFIG.OIL_DRAIN_PER_SEC * dt);
      } else {
        s.highBeam = false;
        s.oil = Math.min(CONFIG.MAX_OIL, s.oil + CONFIG.OIL_REGEN_PER_SEC * dt);
      }

      // Wave progression
      s.waveTimer += dt;
      if (s.waveTimer >= CONFIG.WAVE_DURATION_SEC) {
        s.waveTimer = 0;
        s.wave++;
        this.audio.playWaveUp();
        s.floatingTexts.push(new FloatingText(w * 0.5, this.renderer.height * 0.34, `NIGHT ${s.wave}`, "#ffd97d"));
        if (s.reefs.length < 6) {
          const extra = this._generateReefs(w, this.renderer.height, this.renderer.height * CONFIG.HORIZON_RATIO, 1);
          s.reefs.push(...extra);
        }
      }

      // Spawning
      s.shipSpawnTimer -= dt;
      if (s.shipSpawnTimer <= 0) {
        this._spawnShip();
        const interval = Math.max(1.75, 4.2 - (s.wave - 1) * 0.38);
        s.shipSpawnTimer = interval * (0.8 + Math.random() * 0.4);
      }

      s.oilSpawnTimer -= dt;
      if (s.oilSpawnTimer <= 0) {
        this._spawnOilCrate();
        s.oilSpawnTimer = 11 + Math.random() * 6;
      }

      // Update reefs
      for (const reef of s.reefs) {
        reef.update(dt, this._isPointInBeam(reef.x, reef.y));
      }

      // Update oil crates
      for (const c of s.oilCrates) {
        c.update(dt, w, this._isPointInBeam(c.x, c.y), s.highBeam);
        if (c.collected) {
          s.oil = Math.min(CONFIG.MAX_OIL, s.oil + CONFIG.OIL_PICKUP_AMOUNT);
          s.score += CONFIG.OIL_PICKUP_SCORE;
          this.audio.playOilPickup();
          this._spawnBurst(c.x, c.y, 12, "#ffd97d", 95, 40);
          s.floatingTexts.push(new FloatingText(c.x, c.y - 16, `+${CONFIG.OIL_PICKUP_AMOUNT}% OIL`, "#ffd97d"));
        }
      }
      s.oilCrates = s.oilCrates.filter((c) => !c.collected && !c.expired);

      // Update ships & check collisions
      for (const ship of s.ships) {
        const wasGuided = ship.guided;
        ship.lit = this._isPointInBeam(ship.x, ship.y - 12);
        ship.update(dt, w, s.highBeam, s.reefs);

        if (!wasGuided && ship.guided) {
          this.audio.playShipGuided();
          s.score += 25;
          this._spawnBurst(ship.x, ship.y - 12, 10, "#57d1a5", 75, -15);
          s.floatingTexts.push(new FloatingText(ship.x, ship.y - 26, "GUIDED!", "#57d1a5"));
        }

        // Reef collision (only unguided ships crash into rocks)
        if (!ship.guided) {
          for (const reef of s.reefs) {
            if (Math.hypot(ship.x - reef.x, ship.y - reef.y) < reef.radius + 14) {
              ship.crashed = true;
              s.hull = Math.max(0, s.hull - 1);
              s.shake = 10;
              this.audio.playCrash();
              this._spawnBurst(ship.x, ship.y - 6, 20, "#ff7b6b", 150, 140);
              s.floatingTexts.push(new FloatingText(ship.x, ship.y - 20, "WRECKED!", "#ff7b6b"));
              this._renderHullIcons();
              if (s.hull <= 0) {
                this._triggerGameOver();
              }
              break;
            }
          }
        }

        if (ship.saved) {
          s.savedCount++;
          const bonus = ship.guided ? CONFIG.SHIP_SAFE_SCORE : 35;
          s.score += bonus;
          this.audio.playShipSafe();
          const labelX = ship.direction > 0 ? w - 65 : 65;
          s.floatingTexts.push(new FloatingText(labelX, ship.y - 20, `+${bonus}`, "#9de8c9"));
        }
      }
      s.ships = s.ships.filter((sh) => !sh.crashed && !sh.saved);

      // Update particles & texts
      for (const p of s.particles) p.update(dt);
      s.particles = s.particles.filter((p) => p.life > 0);

      for (const ft of s.floatingTexts) ft.update(dt);
      s.floatingTexts = s.floatingTexts.filter((ft) => ft.life > 0);

      s.shake = Math.max(0, s.shake - dt * 24);
      s.lightningFlash = Math.max(0, s.lightningFlash - dt * 3.8);
      if (s.wave >= 2) {
        s.lightningTimer -= dt;
        if (s.lightningTimer <= 0) {
          s.lightningFlash = 0.85;
          s.shake = Math.max(s.shake, 3.2);
          s.lightningTimer = Math.max(4.5, 11 - s.wave * 1.4) + Math.random() * 4;
        }
      }

      // Environmental Storm Hazard Zones (readable telegraph -> fair strike with i-frames)
      s.invulnTimer = Math.max(0, s.invulnTimer - dt);
      if (this.mode === "playing" && s.keeper && s.wave >= 2) {
        // Gentle storm wind push during heavy gales
        const windPush = Math.sin(this.elapsedTime * 0.8) * (s.wave - 1) * 3.5;
        s.keeper.offsetX = Math.max(
          s.keeper.minOffsetX,
          Math.min(s.keeper.maxOffsetX, s.keeper.offsetX + windPush * dt)
        );

        s.hazardTimer -= dt;
        if (s.hazardTimer <= 0 && s.lightningHazards.length < 2) {
          s.lightningHazards.push({
            offsetX: -82 + Math.random() * 168,
            radius: 18,
            duration: 1.5,
            timer: 1.5,
          });
          s.hazardTimer = Math.max(3.8, 7.5 - s.wave * 0.7);
        }

        const activeHazards = [];
        for (const hz of s.lightningHazards) {
          hz.timer -= dt;
          if (hz.timer <= 0) {
            const hx = s.lampX + hz.offsetX;
            const hy = horizonY + 8;
            s.lightningFlash = 0.9;
            s.shake = Math.max(s.shake, 6);
            this.audio.playThunder();
            this._spawnBurst(hx, hy, 14, "#ffe066", 120, 90);
            const dist = Math.abs(s.keeper.offsetX - hz.offsetX);
            if (dist <= hz.radius && s.invulnTimer <= 0) {
              s.hull = Math.max(0, s.hull - 1);
              s.invulnTimer = 1.4;
              this.audio.playCrash();
              s.floatingTexts.push(new FloatingText(hx, hy - 24, "-1 HULL (STRIKE!)", "#ff6b5c"));
              this._renderHullIcons();
              if (s.hull <= 0) {
                this._triggerGameOver();
              }
            }
          } else {
            activeHazards.push(hz);
          }
        }
        s.lightningHazards = activeHazards;
      }
      this._updateHud();
    }

    _loop(now) {
      const dt = Math.min(CONFIG.MAX_DT, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.elapsedTime += dt;

      this._update(dt);
      this.renderer.render(this.state, this.elapsedTime);

      requestAnimationFrame((t) => this._loop(t));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    new GameEngine();
  });
})();
