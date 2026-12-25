// Unified keyboard + touch input. Touch controls live in dedicated docks
// outside the gameplay canvas; the joystick maps to 8-way directions.

const CONTROL_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
  'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyZ', 'KeyX', 'KeyB',
]);

export class InputManager {
  constructor(opts = {}) {
    this.enabled = false;
    this.keys = new Set();
    this.touch = { left: false, right: false, up: false, down: false, jump: false, shoot: false, special: false, crouch: false };
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    this.stickActive = false;
    this.stickPointer = null;
    this.onAnyInput = opts.onAnyInput || null;
    this.onSystemKey = opts.onSystemKey || null;
    this.stickEl = null;
    this.knobEl = null;
    this.stickDirEls = {};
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
    this.edgeJump = false;
    this.edgeShoot = false;
    this.edgeSpecial = false;
    this.stickActive = false;
    this.stickPointer = null;
    this.resetStickVisual();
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
      // Let the app decide what Escape does (pause / close modal).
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

  // --------------------------------------------------------------- touch UI
  bindTouch(root = document) {
    this.stickEl = root.querySelector('#joystick');
    this.knobEl = root.querySelector('#joystick-knob');
    if (this.stickEl) {
      const dirEls = this.stickEl.querySelectorAll('[data-dir]');
      for (const el of dirEls) this.stickDirEls[el.dataset.dir] = el;
      this.stickEl.addEventListener('pointerdown', (e) => this._stickDown(e));
      this.stickEl.addEventListener('pointermove', (e) => this._stickMove(e));
      this.stickEl.addEventListener('pointerup', (e) => this._stickUp(e));
      this.stickEl.addEventListener('pointercancel', (e) => this._stickUp(e));
      this.stickEl.addEventListener('lostpointercapture', (e) => this._stickUp(e));
      this.stickEl.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // Hold buttons
    for (const btn of root.querySelectorAll('[data-touch]')) {
      const action = btn.dataset.touch;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.onAnyInput) this.onAnyInput(e);
        if (!this.enabled) return;
        try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        btn.classList.add('active');
        if (action === 'jump') { this.touch.jump = true; this.edgeJump = true; }
        else if (action === 'special') { this.touch.special = true; this.edgeSpecial = true; }
        else if (action === 'shoot') { this.touch.shoot = true; this.edgeShoot = true; }
        else if (action === 'crouch') this.touch.crouch = true;
      }, { passive: false });
      const release = (e) => {
        e.preventDefault();
        btn.classList.remove('active');
        if (action === 'jump') this.touch.jump = false;
        else if (action === 'special') this.touch.special = false;
        else if (action === 'shoot') this.touch.shoot = false;
        else if (action === 'crouch') this.touch.crouch = false;
      };
      btn.addEventListener('pointerup', release, { passive: false });
      btn.addEventListener('pointercancel', release, { passive: false });
      btn.addEventListener('lostpointercapture', release, { passive: false });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  _stickDown(e) {
    e.preventDefault();
    if (this.onAnyInput) this.onAnyInput(e);
    if (!this.enabled || !this.stickEl) return;
    this.stickActive = true;
    this.stickPointer = e.pointerId;
    try { this.stickEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.stickEl.classList.add('active');
    this._updateStick(e);
  }

  _stickMove(e) {
    if (!this.stickActive || e.pointerId !== this.stickPointer) return;
    e.preventDefault();
    this._updateStick(e);
  }

  _stickUp(e) {
    if (e.pointerId !== undefined && this.stickPointer !== null && e.pointerId !== this.stickPointer) return;
    this.stickActive = false;
    this.stickPointer = null;
    this.touch.left = false; this.touch.right = false; this.touch.up = false; this.touch.down = false;
    if (this.stickEl) this.stickEl.classList.remove('active');
    this.resetStickVisual();
  }

  resetStickVisual() {
    if (this.knobEl) this.knobEl.style.transform = 'translate(-50%, -50%)';
    for (const k of Object.keys(this.stickDirEls)) this.stickDirEls[k].classList.remove('on');
  }

  refreshButtons() {
    for (const btn of document.querySelectorAll('[data-touch]')) btn.classList.remove('active');
  }

  _updateStick(e) {
    const rect = this.stickEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.32;
    let dx = (e.clientX - cx) / maxR;
    let dy = (e.clientY - cy) / maxR;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    // dead zone (kept low so touch feels responsive)
    const dz = 0.15;
    const ax = Math.abs(dx) < dz ? 0 : dx;
    const ay = Math.abs(dy) < dz ? 0 : dy;
    const T = 0.3;
    this.touch.left = ax < -T;
    this.touch.right = ax > T;
    this.touch.up = ay < -T;
    this.touch.down = ay > T;
    if (this.knobEl) {
      const px = dx * maxR * 0.9;
      const py = dy * maxR * 0.9;
      this.knobEl.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))`;
    }
    for (const k of Object.keys(this.stickDirEls)) {
      this.stickDirEls[k].classList.toggle('on', !!this.touch[k]);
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
    const shoot = k.has('KeyJ') || k.has('KeyX') || t.shoot || this.edgeShoot;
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
