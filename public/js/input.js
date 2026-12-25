// Unified keyboard + multi-touch input. All mobile touch buttons live INSIDE
// the visible game viewport with per-pointer tracking so movement, jumping,
// crouching, aiming, and shooting all work simultaneously.

const CONTROL_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
  'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyZ', 'KeyX', 'KeyB',
]);

export class InputManager {
  constructor(opts = {}) {
    this.enabled = false;
    this.keys = new Set();
    this.touch = {
      left: false, right: false, up: false, down: false,
      jump: false, shoot: false, special: false, crouch: false,
    };
    this.autoFire = false;
    this.touchPointers = new Map(); // action -> Set<pointerId>
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    this.onAnyInput = opts.onAnyInput || null;
    this.onSystemKey = opts.onSystemKey || null;
    this.autoBtnEl = null;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp, { passive: false });
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clearAll(); });
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (!this.enabled) this.clearAll();
  }

  clearAll() {
    this.keys.clear();
    for (const k of Object.keys(this.touch)) this.touch[k] = false;
    for (const set of this.touchPointers.values()) set.clear();
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    this.refreshButtons();
  }

  _onKeyDown(e) {
    if (this.onAnyInput) this.onAnyInput(e);
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (typing) {
      // Never steal keystrokes (e.g. the letter P inside a room code) from inputs.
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
    if (action in this.touch) this.touch[action] = on;
    if (btn) btn.classList.toggle('active', on);
  }

  // --------------------------------------------------------------- touch UI
  bindTouch(root = document) {
    this.autoBtnEl = root.querySelector('[data-touch="auto"]');
    for (const btn of root.querySelectorAll('[data-touch]')) {
      const action = btn.dataset.touch;
      if (action === 'auto') {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.onAnyInput) this.onAnyInput(e);
          if (!this.enabled) return;
          this.autoFire = !this.autoFire;
          btn.classList.toggle('toggled', this.autoFire);
          btn.classList.toggle('active', this.autoFire);
        }, { passive: false });
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
        continue;
      }

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onAnyInput) this.onAnyInput(e);
        if (!this.enabled) return;
        try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        this._pointersFor(action).add(pid);
        this._syncTouchFlag(action, btn);
        if (action === 'jump') this.edgeJump = true;
        else if (action === 'shoot') this.edgeShoot = true;
        else if (action === 'special') this.edgeSpecial = true;
      }, { passive: false });

      const release = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pid = e.pointerId !== undefined ? e.pointerId : 'mouse';
        const set = this._pointersFor(action);
        if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'lostpointercapture') {
          set.delete(pid);
        }
        this._syncTouchFlag(action, btn);
      };
      btn.addEventListener('pointerup', release, { passive: false });
      btn.addEventListener('pointercancel', release, { passive: false });
      btn.addEventListener('lostpointercapture', release, { passive: false });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  refreshButtons() {
    for (const btn of document.querySelectorAll('[data-touch]')) {
      if (btn.dataset.touch === 'auto') {
        btn.classList.toggle('toggled', this.autoFire);
        btn.classList.toggle('active', this.autoFire);
      } else {
        btn.classList.remove('active');
      }
    }
  }

  // --------------------------------------------------------------- sampling
  sample(seq) {
    const k = this.keys;
    const t = this.touch;
    const left = k.has('ArrowLeft') || k.has('KeyA') || t.left;
    const right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    const up = k.has('ArrowUp') || k.has('KeyW') || t.up;
    const down = k.has('ArrowDown') || k.has('KeyS') || t.down || t.crouch;
    const jump = k.has('Space') || k.has('KeyZ') || t.jump;
    const shoot = k.has('KeyJ') || k.has('KeyX') || t.shoot || this.edgeShoot || this.autoFire;
    const jumpPressed = this.edgeJump;
    const special = this.edgeSpecial;
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    return {
      seq,
      l: left, r: right, u: up, d: down, j: jump, jp: jumpPressed, s: shoot, sp: special,
      // local convenience copies (not sent)
      left, right, up, down, jump, jumpPressed, shoot, special,
    };
  }
}
