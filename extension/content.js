(async function () {
  'use strict';
  const C = globalThis.ElainaCore;
  const extensionID = chrome.runtime.id;
  const SLOT = '__ELAINA_PAGE_PET_V1__';
  if (globalThis[SLOT]?.extensionID === extensionID && (globalThis[SLOT].pending || globalThis[SLOT].alive())) return globalThis[SLOT].ready;
  const hostID = `elaina-page-pet-${extensionID}`;
  document.getElementById(hostID)?.remove();
  let controller;
  const slot = { ready: null, pending: true, extensionID, alive: () => !!controller && controller.alive() };
  globalThis[SLOT] = slot;

  class PagePet {
    constructor(metadata, life, dialogues, broom, settings, greeted, images) {
      Object.assign(this, { metadata, life, dialogues, broom, images });
      this.settings = C.normalizeSettings(settings);
      this.destroyed = false; this.frameID = 0; this.lastTime = null; this.activeTime = 0;
      this.clock = new C.LifeClock(Math.random()); this.sway = new C.HeldSway();
      this.activity = 'idle'; this.activityAt = 0; this.direction = -1; this.walking = false;
      this.switchAt = 3 + Math.random() * 3; this.press = null; this.flight = null;
      this.bubbleUntil = 0; this.clickTimer = 0; this.pendingManual = null;
      this.drop = null; this.fade = null;
      this.greetingPending = !greeted; this.listeners = [];
      this.foot = { x: Math.max(40, innerWidth - 100), y: Math.max(40, innerHeight - 20) };
      this.homeFoot = { ...this.foot };
      this.build(); this.bind(); this.applySettings(this.settings); this.resume();
    }
    alive() {
      try { return !this.destroyed && this.host?.isConnected && chrome.runtime.id === extensionID; } catch (_) { return false; }
    }
    viewport() { return { width: Math.max(1, innerWidth), height: Math.max(1, innerHeight) }; }
    get height() {
      // Limit all pose groups, including wider broom/grab frames, on tiny pages.
      return Math.max(1, Math.min(this.settings.height, innerWidth / 2.2, innerHeight / 1.8));
    }
    build() {
      this.host = document.createElement('div'); this.host.id = hostID;
      for (const [name, value] of Object.entries({ all: 'initial', position: 'fixed', left: '0', top: '0', width: '0', height: '0',
        overflow: 'visible', 'z-index': '2147483646', 'pointer-events': 'none', isolation: 'isolate' })) this.host.style.setProperty(name, value, 'important');
      this.shadow = this.host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `:host{all:initial}.viewport{position:fixed;inset:0;width:100vw;height:100vh;overflow:visible;pointer-events:none;user-select:none}.sprite{image-rendering:pixelated;pointer-events:none}.hit{fill:transparent;pointer-events:fill;cursor:grab;touch-action:none}.hit:active{cursor:grabbing}.bubble{all:initial;box-sizing:border-box;position:fixed;display:none;pointer-events:none;padding:6px 11px;border:1px solid;border-radius:8px;color:#40334d;font:12px/1.6 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;text-align:center;max-width:min(280px,calc(100vw - 12px));text-shadow:none;box-shadow:none}`;
      this.shadow.append(style);
      const svgNS = 'http://www.w3.org/2000/svg';
      this.svg = document.createElementNS(svgNS, 'svg'); this.svg.setAttribute('class', 'viewport');
      this.svg.setAttribute('aria-label', '伊蕾娜'); this.svg.setAttribute('role', 'img');
      this.ghostGroup = document.createElementNS(svgNS, 'g'); this.ghostImage = document.createElementNS(svgNS, 'image');
      this.ghostImage.setAttribute('class', 'sprite'); this.ghostGroup.append(this.ghostImage);
      this.ghostGroup.setAttribute('aria-hidden', 'true'); this.ghostGroup.setAttribute('opacity', '0');
      this.group = document.createElementNS(svgNS, 'g'); this.image = document.createElementNS(svgNS, 'image');
      this.image.setAttribute('class', 'sprite'); this.hit = document.createElementNS(svgNS, 'path');
      this.hit.setAttribute('class', 'hit'); this.group.append(this.image, this.hit); this.svg.append(this.ghostGroup, this.group);
      this.bubble = document.createElement('div'); this.bubble.className = 'bubble';
      this.bubble.setAttribute('role', 'status'); this.bubble.setAttribute('aria-live', 'polite');
      this.shadow.append(this.svg, this.bubble); document.documentElement.append(this.host);
      this.font = new FontFace(`ElainaCubic-${extensionID}`, `url("${chrome.runtime.getURL('assets/Fonts/Cubic_11.ttf')}")`);
      this.font.load().then(font => {
        if (!this.destroyed) { document.fonts.add(font); this.bubble.style.fontFamily = `"ElainaCubic-${extensionID}",system-ui,sans-serif`; this.positionBubble(); }
      }).catch(() => { this.fontFallback = true; });
      this.pathCache = new Map();
    }
    listen(target, type, listener, options) {
      target.addEventListener(type, listener, options); this.listeners.push(() => target.removeEventListener(type, listener, options));
    }
    bind() {
      this.listen(this.hit, 'pointerdown', event => this.down(event));
      this.listen(this.hit, 'pointermove', event => this.move(event));
      this.listen(this.hit, 'pointerup', event => this.up(event));
      this.listen(this.hit, 'pointercancel', () => this.cancelTransient(true));
      this.listen(this.hit, 'lostpointercapture', () => { if (this.press) this.cancelTransient(true); });
      this.listen(this.hit, 'click', event => this.click(event));
      this.listen(this.hit, 'dblclick', event => { event.preventDefault(); event.stopPropagation(); });
      this.listen(document, 'visibilitychange', () => this.visibility());
      this.listen(document, 'fullscreenchange', () => this.visibility());
      this.listen(window, 'blur', () => this.suspend(false));
      this.listen(window, 'focus', () => this.resume());
      this.listen(window, 'resize', () => { this.cancelTransient(false); this.constrain(); this.homeFoot = { ...this.foot }; this.render(); });
      this.listen(window, 'pagehide', event => { if (event.persisted) this.suspend(true); else this.destroy(); });
      this.listen(window, 'pageshow', () => this.resume());
      this.storageListener = (changes, area) => { if (area === 'local' && changes.settings) this.applySettings(changes.settings.newValue); };
      chrome.storage.onChanged.addListener(this.storageListener);
      this.messageListener = (message, sender, respond) => {
        if (message?.type !== 'ELAINA_PAGE' || sender.id !== extensionID) return false;
        if (message.command === 'show') this.applySettings({ ...this.settings, hidden: false });
        if (['bread', 'thought'].includes(message.command)) {
          const accepted = this.canDisplay() && !this.settings.paused;
          if (accepted) { this.pendingManual = { command: message.command, expires: performance.now() / 1000 + 2 }; this.resume(); }
          respond({ ...this.state(), accepted });
        } else if (['status', 'show'].includes(message.command)) respond(this.state());
        else respond({ accepted: false });
        return false;
      };
      chrome.runtime.onMessage.addListener(this.messageListener);
    }
    state() {
      return { ready: true, activity: this.flight ? 'flying' : this.activity, visible: this.canDisplay(), paused: this.settings.paused,
        hidden: this.settings.hidden, height: this.height, frame: this.frameName || 'idle.png',
        position: { ...this.foot }, fontFallback: !!this.fontFallback };
    }
    canDisplay() { return this.alive() && !this.settings.hidden && !document.hidden && !document.fullscreenElement; }
    canAnimate() { return this.canDisplay() && !this.settings.paused && document.hasFocus(); }
    clearBubble() { this.bubbleUntil = 0; this.bubble.textContent = ''; this.bubble.style.display = 'none'; }
    releaseCapture() {
      const id = this.press?.id;
      this.press = null;
      if (id !== undefined && this.hit.hasPointerCapture(id)) this.hit.releasePointerCapture(id);
    }
    cancelTransient(commitPosition) {
      this.releaseCapture(); this.clock.cancel(performance.now() / 1000); clearTimeout(this.clickTimer); this.clickTimer = 0;
      if (this.flight && !commitPosition) this.foot = { ...this.homeFoot };
      this.flight = null; this.pendingManual = null; this.activity = 'idle'; this.walking = false;
      this.drop = null; this.fade = null;
      this.sway.begin(this.activeTime, this.foot.x); this.clearBubble(); this.constrain();
      if (commitPosition) this.homeFoot = { ...this.foot };
    }
    suspend(hide) {
      if (this.destroyed) return;
      this.cancelTransient(false); cancelAnimationFrame(this.frameID); this.frameID = 0; this.lastTime = null;
      this.render(); if (hide) this.host.style.setProperty('display', 'none', 'important');
    }
    visibility() { if (!this.canDisplay()) this.suspend(true); else this.resume(); }
    applySettings(value) {
      this.settings = C.normalizeSettings(value);
      this.bubble.style.backgroundColor = `rgba(249,245,252,${this.settings.bubbleOpacity})`;
      this.bubble.style.borderColor = `rgba(128,106,148,${this.settings.bubbleOpacity})`;
      if (!this.canDisplay() || this.settings.paused) this.suspend(!this.canDisplay());
      else { this.cancelTransient(false); this.resume(); }
      this.constrain(); this.render();
    }
    resume() {
      if (this.destroyed) return;
      this.render();
      if (this.canAnimate() && !this.frameID) { this.lastTime = null; this.frameID = requestAnimationFrame(time => this.tick(time)); }
    }
    tick(milliseconds) {
      this.frameID = 0;
      if (!this.alive()) { this.destroy(); return; }
      if (!this.canAnimate()) { this.suspend(!this.canDisplay()); return; }
      const realTime = milliseconds / 1000;
      const dt = this.lastTime === null ? 0 : Math.max(0, Math.min(0.1, realTime - this.lastTime));
      this.lastTime = realTime; this.activeTime += dt;
      const now = this.activeTime;
      if (this.pendingManual) {
        const request = this.pendingManual; this.pendingManual = null;
        if (performance.now() / 1000 <= request.expires) {
          this.cancelTransient(true);
          if (request.command === 'bread') this.eat(true); else this.think(true);
        }
      }
      if (this.press && !this.press.grabbed && C.pressStartsGrab(this.press.started, this.press.point, now, this.press.cursor)) this.beginGrab();
      if (this.press?.grabbed) {
        // Consume the latest pointer sample once per paint. High-rate pointer events
        // must not repeatedly render against the previous animation-frame timestamp.
        this.updateDrag();
        if (this.press.appliedX !== this.press.cursor.x) {
          this.sway.move(this.press.cursor.x, now); this.press.appliedX = this.press.cursor.x;
        }
        this.sway.advance(now);
      }
      const elapsed = now - this.activityAt;
      if (this.activity === 'grab' && elapsed >= 0.2) { this.activity = 'held'; this.activityAt += 0.2; }
      else if (this.activity === 'lowering' && elapsed >= 0.2) {
        this.activity = 'release'; this.activityAt += 0.2;
        this.fade = { frame: C.droppedFrame(this.drop, 0.2), started: this.activityAt };
      } else if (this.activity === 'release' && elapsed >= 0.52) {
        this.fade = { frame: this.selectFrame(), started: now };
        this.activity = this.clock.annoyed ? 'annoyed' : 'idle'; this.activityAt = now; this.homeFoot = { ...this.foot };
        this.drop = null;
      } else if (this.activity === 'annoyed' && elapsed >= 0.88 || this.activity === 'eating' && elapsed >= 8) {
        this.activity = 'idle'; this.activityAt = now;
      }
      if (this.flight) {
        this.foot = C.flightPosition(this.flight, now - this.flight.started);
        if (now - this.flight.started >= this.flight.duration) { this.foot = { ...this.flight.destination }; this.flight = null; this.homeFoot = { ...this.foot }; }
      }
      const eligible = !this.press && !this.flight && !this.fade && this.activity === 'idle' && !this.bubbleUntil;
      this.clock.advance(dt, eligible, realTime);
      if (eligible && now >= this.switchAt) { this.walking = !this.walking; this.switchAt = now + (this.walking ? 3 + Math.random() * 4 : 3 + Math.random() * 3); }
      if (eligible && this.walking) {
        const old = this.foot.x; this.foot.x += this.direction * 18 * this.height / 105 * dt; this.constrain();
        if (Math.abs(this.foot.x - old) < dt * 2) this.direction *= -1;
        this.homeFoot = { ...this.foot };
      }
      if (eligible && !this.walking) {
        if (this.greetingPending) {
          this.greetingPending = false;
          chrome.storage.local.set({ greeted: true }).catch(() => {});
          this.say(this.dialogues.greetings?.[Math.floor(Math.random() * this.dialogues.greetings.length)]);
        } else if (this.clock.bread >= 300) this.eat(false);
        else if (this.clock.thought >= this.clock.thoughtTarget) this.think(false);
      }
      if (this.bubbleUntil && now >= this.bubbleUntil) this.clearBubble();
      this.render(); this.frameID = requestAnimationFrame(time => this.tick(time));
    }
    selectFrame() {
      const now = this.activeTime, elapsed = now - this.activityAt, height = this.height;
      if (this.activity === 'lowering' && this.drop) return C.droppedFrame(this.drop, elapsed);
      let name, placement;
      const mirror = this.direction < 0;
      if (this.flight) {
        name = this.metadata.animations.broom[Math.floor(now / 0.18) % 4];
        const meta = this.metadata.images[name]; placement = C.normalPlacement(meta, this.foot, height, this.flight.destination.x < this.flight.home.x);
      } else if (['grab', 'held', 'lowering', 'release', 'annoyed', 'eating'].includes(this.activity)) {
        const key = this.activity;
        const group = this.life[key];
        let index = key === 'held' ? [0, 2][Math.floor(elapsed / 0.32) % 2] : C.frameIndex(group.frames, elapsed, key === 'annoyed');
        index = Math.min(index, group.frames.length - 1); const frame = group.frames[index]; name = frame.file;
        placement = this.activity === 'release' && this.drop
          ? C.landingPlacement(group, frame, this.foot, height, this.drop, elapsed)
          : C.lifePlacement(group, frame, this.foot, height, false, ['grab', 'held'].includes(this.activity) ? this.sway.tilt : 0);
      } else {
        name = this.walking ? this.metadata.animations.walk[Math.floor(now * 7) % 4] : 'idle.png';
        placement = C.normalPlacement(this.metadata.images[name], this.foot, height, mirror);
      }
      return { name, placement, meta: this.metadata.images[name] };
    }
    constrain() {
      if (!this.metadata) return;
      // The destination was constrained once at release. Frame changes must not move it.
      if (this.drop || this.fade) return;
      if (this.press?.grabbed) {
        const envelope = this.press.envelope;
        this.foot = C.constrainFoot(this.foot, { ...envelope, x: this.foot.x + envelope.x, y: this.foot.y + envelope.y }, this.viewport());
        return;
      }
      const frame = this.selectFrame();
      this.foot = C.constrainFoot(this.foot, C.visibleRect(frame.meta, frame.placement), this.viewport());
    }
    render() {
      if (this.destroyed) return;
      this.host.style.setProperty('display', this.canDisplay() ? 'block' : 'none', 'important');
      this.constrain(); const frame = this.selectFrame(), p = frame.placement, meta = frame.meta;
      if (this.frameName !== frame.name) {
        this.frameName = frame.name; this.image.setAttribute('href', this.images.get(frame.name).src);
        this.image.setAttribute('width', meta.width); this.image.setAttribute('height', meta.height);
        if (!this.pathCache.has(frame.name)) this.pathCache.set(frame.name, meta.hitPolygons.map(poly => `M${poly.map(xy => xy.join(',')).join('L')}Z`).join(''));
        this.hit.setAttribute('d', this.pathCache.get(frame.name));
      }
      this.transform(this.group, frame);
      const fadeProgress = this.fade ? C.clamp((this.activeTime - this.fade.started) / 0.12, 0, 1) : 1;
      if (this.fade && fadeProgress < 1) {
        const old = this.fade.frame;
        this.ghostImage.setAttribute('href', this.images.get(old.name).src);
        this.ghostImage.setAttribute('width', old.meta.width); this.ghostImage.setAttribute('height', old.meta.height);
        this.transform(this.ghostGroup, old);
      } else this.fade = null;
      this.ghostGroup.setAttribute('opacity', 1 - fadeProgress);
      this.group.setAttribute('opacity', fadeProgress);
      this.hit.style.pointerEvents = this.canDisplay() && !this.settings.paused && document.hasFocus() ? 'fill' : 'none';
      this.svg.dataset.activity = this.flight ? 'flying' : this.activity; this.svg.dataset.frame = frame.name;
      this.positionBubble();
    }
    transform(group, frame) {
      const p = frame.placement, meta = frame.meta;
      const cos = Math.cos(p.tilt), sin = Math.sin(p.tilt), m = p.mirror ? -1 : 1, sx = p.width / meta.width, sy = p.height / meta.height;
      group.setAttribute('transform', `matrix(${cos * m * sx} ${sin * m * sx} ${-sin * sy} ${cos * sy} ${p.pivotX + cos * m * (p.x - p.pivotX) - sin * (p.y - p.pivotY)} ${p.pivotY + sin * m * (p.x - p.pivotX) + cos * (p.y - p.pivotY)})`);
    }
    down(event) {
      if (event.button !== 0 || !this.canAnimate()) return;
      event.preventDefault(); event.stopPropagation(); clearTimeout(this.clickTimer); this.clearBubble();
      if (this.flight) { this.flight = null; this.homeFoot = { ...this.foot }; }
      this.press = { id: event.pointerId, point: { x: event.clientX, y: event.clientY }, cursor: { x: event.clientX, y: event.clientY },
        foot: { ...this.foot }, started: this.activeTime, grabbed: false };
      this.hit.setPointerCapture(event.pointerId);
    }
    beginGrab() {
      if (!this.press || this.press.grabbed) return;
      this.press.grabbed = true; this.clock.grab(performance.now() / 1000); this.walking = false;
      this.drop = null; this.fade = null;
      this.press.envelope = C.heldEnvelope(this.life, this.metadata.images, this.height);
      this.press.appliedX = this.press.cursor.x;
      this.activity = 'grab'; this.activityAt = this.activeTime;
      this.sway.begin(this.activeTime, this.press.cursor.x); this.clearBubble();
    }
    move(event) {
      if (!this.press || event.pointerId !== this.press.id) return;
      event.preventDefault(); event.stopPropagation(); this.press.cursor = { x: event.clientX, y: event.clientY };
      if (!this.press.grabbed && C.pressStartsGrab(this.press.started, this.press.point, this.activeTime, this.press.cursor)) this.beginGrab();
    }
    updateDrag() {
      if (!this.press?.grabbed) return;
      this.foot = { x: this.press.foot.x + this.press.cursor.x - this.press.point.x,
        y: this.press.foot.y + this.press.cursor.y - this.press.point.y };
      this.constrain();
    }
    up(event) {
      if (!this.press || event.pointerId !== this.press.id) return;
      event.preventDefault(); event.stopPropagation();
      const grabbed = this.press.grabbed;
      if (grabbed) {
        this.press.cursor = { x: event.clientX, y: event.clientY }; this.updateDrag();
        this.drop = C.captureDrop(this.selectFrame(), this.foot, this.height);
        this.drop.landingStart = C.landingFoot({ x: this.drop.anchor.x, y: this.drop.anchor.y + this.drop.distance },
          this.life, this.metadata.images, this.height, this.viewport());
        this.foot = C.landingFoot(this.foot, this.life, this.metadata.images, this.height, this.viewport());
        this.clock.release(performance.now() / 1000); this.activity = 'lowering'; this.activityAt = this.activeTime;
      }
      this.suppressClick = grabbed; this.releaseCapture(); this.homeFoot = { ...this.foot }; this.render();
    }
    click(event) {
      event.preventDefault(); event.stopPropagation();
      if (this.suppressClick) { this.suppressClick = false; return; }
      if (!this.canAnimate()) return;
      clearTimeout(this.clickTimer);
      if (event.detail >= 2) { this.fly(); return; }
      this.clickTimer = setTimeout(() => {
        this.clickTimer = 0;
        if (this.canAnimate() && this.activity === 'idle' && !this.flight && !this.press) {
          this.walking = false; this.say(C.weightedChoice(this.dialogues.clickResponses || []));
        }
      }, 450);
    }
    fly() {
      this.cancelTransient(true); const meta = this.metadata.images[this.metadata.animations.broom[0]];
      const width = meta.alphaBounds.width / meta.alphaBounds.height * this.height;
      this.flight = { ...C.shortFlight(this.foot, { width, height: this.height }, this.viewport(), this.height, this.settings.flightSpeed), started: this.activeTime };
      this.foot = { ...this.flight.home }; this.homeFoot = { ...this.foot }; this.switchAt = this.activeTime + this.flight.duration + 3;
    }
    eat(manual) {
      if (!this.clock.takeBread(manual)) return;
      this.clearBubble(); this.walking = false; this.activity = 'eating'; this.activityAt = this.activeTime;
    }
    think(manual) {
      if (!this.clock.takeThought(Math.random(), manual)) return;
      const lines = this.dialogues.innerThoughts || []; this.walking = false;
      this.say(lines[Math.floor(Math.random() * lines.length)]);
    }
    say(text) {
      if (typeof text !== 'string' || !text) return;
      this.bubble.textContent = text; this.bubbleUntil = this.activeTime + 4; this.bubble.style.display = 'block'; this.positionBubble();
    }
    positionBubble() {
      if (!this.bubbleUntil || !this.metadata || this.destroyed) return;
      this.bubble.style.display = 'block';
      const frame = this.selectFrame(), rect = C.visibleRect(frame.meta, frame.placement), gap = 7;
      const width = this.bubble.offsetWidth, height = this.bubble.offsetHeight, viewport = this.viewport();
      const candidates = [[rect.x + (rect.width - width) / 2, rect.y - height - gap], [rect.x + rect.width + gap, rect.y + (rect.height - height) / 2],
        [rect.x - width - gap, rect.y + (rect.height - height) / 2], [rect.x + (rect.width - width) / 2, rect.y + rect.height + gap]];
      for (const point of candidates) {
        const x = C.clamp(point[0], 4, viewport.width - width - 4), y = C.clamp(point[1], 4, viewport.height - height - 4);
        if (x + width <= rect.x || x >= rect.x + rect.width || y + height <= rect.y || y >= rect.y + rect.height) {
          this.bubble.style.left = `${x}px`; this.bubble.style.top = `${y}px`; return;
        }
      }
      this.bubble.style.display = 'none';
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true; cancelAnimationFrame(this.frameID); clearTimeout(this.clickTimer); this.releaseCapture();
      this.listeners.forEach(remove => remove());
      try { chrome.storage.onChanged.removeListener(this.storageListener); chrome.runtime.onMessage.removeListener(this.messageListener); } catch (_) {}
      if (this.font) document.fonts.delete(this.font); this.host.remove();
      if (globalThis[SLOT] === slot) delete globalThis[SLOT];
    }
  }
  slot.ready = (async () => {
    const asset = name => chrome.runtime.getURL(`assets/${name}`);
    const readJSON = async name => { const response = await fetch(asset(name)); if (!response.ok) throw new Error(`Missing ${name}`); return response.json(); };
    const [metadata, life, dialogues, broom, stored] = await Promise.all([readJSON('assets.json'), readJSON('life-animation.json'),
      readJSON('dialogues.json'), readJSON('broom-animation.json'), chrome.storage.local.get(['settings', 'greeted'])]);
    const images = new Map();
    await Promise.all(Object.entries(metadata.images).map(([name, entry]) => new Promise((resolve, reject) => {
      const image = new Image(); image.crossOrigin = 'anonymous';
      image.onload = () => { images.set(name, image); resolve(); }; image.onerror = () => reject(new Error('角色素材載入失敗。'));
      image.src = chrome.runtime.getURL(entry.file);
    })));
    controller = new PagePet(metadata, life, dialogues, broom, stored.settings, stored.greeted, images);
    slot.pending = false;
    return { ready: true };
  })();
  try { return await slot.ready; }
  catch (error) { controller?.destroy(); if (globalThis[SLOT] === slot) delete globalThis[SLOT]; throw error; }
})();
