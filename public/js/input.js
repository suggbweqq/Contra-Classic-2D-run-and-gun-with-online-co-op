// Unified keyboard + classic NES/TV multi-touch controller input.
// - Left: single connected cross-shaped D-Pad with smooth 8-way thumb tracking.
// - Right: red circular B (Shoot) & A (Jump), amber AUTO toggle, BOMB pill.
// - Optimized for low-end Android devices: zero unnecessary DOM churn, cached
//   D-Pad bounds invalidated on resize/orientation/fullscreen, strict pointer tracking.

const CONTROL_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
  'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyZ', 'KeyX', 'KeyB',
]);

const AUTO_STORAGE_KEY = 'contra_auto_fire_v1';

function loadSessionAuto() {
  try { return sessionStorage.getItem(AUTO_STORAGE_KEY) === '1'; }
  catch { return false; }
}

function saveSessionAuto(v) {
  try { sessionStorage.setItem(AUTO_STORAGE_KEY, v ? '1' : '0'); }
  catch { /* private mode */ }
}

export class InputManager {
  constructor(opts = {}) {
    this.enabled = false;
    this.autoAllowed = false;
    this.autoFire = loadSessionAuto();
    this.keys = new Set();
    this.touch = {
      left: false, right: false, up: false, down: false,
      jump: false, shoot: false, special: false,
    };
    this.touchPointers = new Map(); // action -> Set<pointerId>
    this.dpadPointers = new Map();  // pointerId -> { x, y }
    this.dpadEl = null;
    this.dpadRect = null;
    this.dpadDirEls = { up: null, down: null, left: null, right: null };
    this.dpadState = { up: false, down: false, left: false, right: false };
    this.autoBtnEl = null;
    this.autoStateEl = null;
    this.btnEls = new Map(); // action -> button element

    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;

    this.onAnyInput = opts.onAnyInput || null;
    this.onSystemKey = opts.onSystemKey || null;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onVisibility = () => { if (document.hidden) this.clearAll(); };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp, { passive: false });
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (!this.enabled) {
      this.autoAllowed = false;
      this.clearAll();
    }
  }

  setAutoAllowed(v) {
    this.autoAllowed = !!v;
  }

  invalidateLayout() {
    this.dpadRect = null;
  }

  clearAll() {
    this.keys.clear();
    this.touch.left = false;
    this.touch.right = false;
    this.touch.up = false;
    this.touch.down = false;
    this.touch.jump = false;
    this.touch.shoot = false;
    this.touch.special = false;
    for (const set of this.touchPointers.values()) set.clear();
    this.dpadPointers.clear();
    this.dpadRect = null;
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    this._applyDpadState(false, false, false, false);
    this.refreshButtons();
  }

  _onKeyDown(e) {
    if (this.onAnyInput) this.onAnyInput(e);
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (typing) {
      if (e.code === 'Escape') { try { e.target.blur(); } catch { /* ignore */ } }
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.onSystemKey && !e.repeat) this.onSystemKey(e.code);
    }
    if (!this.enabled) return;
    if (CONTROL_KEYS.has(e.code)) {
      e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'KeyZ') this.edgeJump = true;
      if (e.code === 'KeyJ' || e.code === 'KeyX') this.edgeShoot = true;
      if (e.code === 'KeyK' || e.code === 'KeyB') this.edgeSpecial = true;
    }
  }

  _onKeyUp(e) {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!this.enabled) return;
    if (CONTROL_KEYS.has(e.code)) {
      e.preventDefault();
      this.keys.delete(e.code);
    }
  }

  _onBlur() { this.clearAll(); }

  _pointersFor(action) {
    let set = this.touchPointers.get(action);
    if (!set) { set = new Set(); this.touchPointers.set(action, set); }
    return set;
  }

  _syncTouchFlag(action, btn) {
    const set = this._pointersFor(action);
    const on = set.size > 0;
    if (this.touch[action] !== on) {
      this.touch[action] = on;
      if (btn) btn.classList.toggle('active', on);
    }
  }

  // --------------------------------------------------------------- D-Pad
  _applyDpadState(up, down, left, right) {
    const st = this.dpadState;
    const dpad = this.dpadEl;
    if (st.up !== up) {
      st.up = up;
      this.touch.up = up;
      if (dpad) dpad.classList.toggle('press-up', up);
      if (this.dpadDirEls.up) this.dpadDirEls.up.classList.toggle('on', up);
    }
    if (st.down !== down) {
      st.down = down;
      this.touch.down = down;
      if (dpad) dpad.classList.toggle('press-down', down);
      if (this.dpadDirEls.down) this.dpadDirEls.down.classList.toggle('on', down);
    }
    if (st.left !== left) {
      st.left = left;
      this.touch.left = left;
      if (dpad) dpad.classList.toggle('press-left', left);
      if (this.dpadDirEls.left) this.dpadDirEls.left.classList.toggle('on', left);
    }
    if (st.right !== right) {
      st.right = right;
      this.touch.right = right;
      if (dpad) dpad.classList.toggle('press-right', right);
      if (this.dpadDirEls.right) this.dpadDirEls.right.classList.toggle('on', right);
    }
  }

  _recomputeDpad() {
    if (!this.dpadEl || this.dpadPointers.size === 0) {
      this._applyDpadState(false, false, false, false);
      return;
    }
    const rect = this.dpadRect || (this.dpadRect = this.dpadEl.getBoundingClientRect());
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      this._applyDpadState(false, false, false, false);
      return;
    }
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const half = Math.max(1, Math.min(rect.width, rect.height) * 0.5);
    const dead = 0.22;
    const diag = 0.34;
    let up = false, down = false, left = false, right = false;

    for (const pt of this.dpadPointers.values()) {
      const dx = (pt.x - cx) / half;
      const dy = (pt.y - cy) / half;
      const mag = Math.hypot(dx, dy);
      if (mag < dead) continue;
      // 8-way NES cross response: pure axes + responsive diagonals.
      const nx = dx / mag;
      const ny = dy / mag;
      if (nx < -diag) left = true;
      else if (nx > diag) right = true;
      if (ny < -diag) up = true;
      else if (ny > diag) down = true;
    }
    this._applyDpadState(up, down, left, right);
  }

  // --------------------------------------------------------------- touch UI
  bindTouch(root = document) {
    this.dpadEl = root.querySelector('#dpad');
    if (this.dpadEl) {
      this.dpadDirEls.up = this.dpadEl.querySelector('[data-dir="up"]');
      this.dpadDirEls.down = this.dpadEl.querySelector('[data-dir="down"]');
      this.dpadDirEls.left = this.dpadEl.querySelector('[data-dir="left"]');
      this.dpadDirEls.right = this.dpadEl.querySelector('[data-dir="right"]');

      const onDown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onAnyInput) this.onAnyInput(e);
        if (!this.enabled) return;
        this.dpadRect = this.dpadEl.getBoundingClientRect();
        try { this.dpadEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        const existing = this.dpadPointers.get(pid);
        if (existing) { existing.x = e.clientX; existing.y = e.clientY; }
        else this.dpadPointers.set(pid, { x: e.clientX, y: e.clientY });
        this._recomputeDpad();
      };
      const onMove = (e) => {
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        const pt = this.dpadPointers.get(pid);
        if (!pt) return;
        e.preventDefault();
        e.stopPropagation();
        pt.x = e.clientX;
        pt.y = e.clientY;
        this._recomputeDpad();
      };
      const onUp = (e) => {
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        if (!this.dpadPointers.has(pid)) return;
        e.preventDefault();
        e.stopPropagation();
        this.dpadPointers.delete(pid);
        this._recomputeDpad();
      };

      this.dpadEl.addEventListener('pointerdown', onDown, { passive: false });
      this.dpadEl.addEventListener('pointermove', onMove, { passive: false });
      this.dpadEl.addEventListener('pointerup', onUp, { passive: false });
      this.dpadEl.addEventListener('pointercancel', onUp, { passive: false });
      this.dpadEl.addEventListener('lostpointercapture', onUp, { passive: false });
      this.dpadEl.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    this.autoBtnEl = root.querySelector('[data-touch="auto"]');
    this.autoStateEl = root.querySelector('#auto-state');
    this._syncAutoVisual();

    for (const btn of root.querySelectorAll('[data-touch]')) {
      const action = btn.dataset.touch;
      if (action === 'auto') {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.onAnyInput) this.onAnyInput(e);
          this.setAutoFire(!this.autoFire);
        }, { passive: false });
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        continue;
      }

      this.btnEls.set(action, btn);
      const pointers = this._pointersFor(action);

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onAnyInput) this.onAnyInput(e);
        if (!this.enabled) return;
        try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        const prevSize = pointers.size;
        pointers.add(pid);
        this._syncTouchFlag(action, btn);
        if (prevSize === 0) {
          if (action === 'jump') this.edgeJump = true;
          else if (action === 'shoot') this.edgeShoot = true;
          else if (action === 'special') this.edgeSpecial = true;
        }
      }, { passive: false });

      const release = (e) => {
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        if (!pointers.has(pid)) return;
        e.preventDefault();
        e.stopPropagation();
        pointers.delete(pid);
        this._syncTouchFlag(action, btn);
      };
      btn.addEventListener('pointerup', release, { passive: false });
      btn.addEventListener('pointercancel', release, { passive: false });
      btn.addEventListener('lostpointercapture', release, { passive: false });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  setAutoFire(v) {
    this.autoFire = !!v;
    saveSessionAuto(this.autoFire);
    this._syncAutoVisual();
  }

  _syncAutoVisual() {
    if (this.autoBtnEl) {
      this.autoBtnEl.classList.toggle('toggled', this.autoFire);
      this.autoBtnEl.classList.toggle('active', this.autoFire);
      this.autoBtnEl.setAttribute('aria-pressed', this.autoFire ? 'true' : 'false');
    }
    if (this.autoStateEl) {
      this.autoStateEl.textContent = this.autoFire ? 'ON' : 'OFF';
    }
  }

  refreshButtons() {
    for (const btn of this.btnEls.values()) btn.classList.remove('active');
    this._syncAutoVisual();
  }

  // --------------------------------------------------------------- sampling
  sample(seq) {
    const k = this.keys;
    const t = this.touch;
    const left = k.has('ArrowLeft') || k.has('KeyA') || t.left;
    const right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    const up = k.has('ArrowUp') || k.has('KeyW') || t.up;
    const down = k.has('ArrowDown') || k.has('KeyS') || t.down;
    const jump = k.has('Space') || k.has('KeyZ') || t.jump;
    const autoShoot = this.enabled && this.autoFire && this.autoAllowed;
    const shoot = k.has('KeyJ') || k.has('KeyX') || t.shoot || this.edgeShoot || autoShoot;
    const jumpPressed = this.edgeJump;
    const special = this.edgeSpecial;
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    return {
      seq,
      l: left, r: right, u: up, d: down, j: jump, jp: jumpPressed, s: shoot, sp: special,
      left, right, up, down, jump, jumpPressed, shoot, special,
    };
  }
}
