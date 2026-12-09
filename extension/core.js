/* Pure geometry, timing and input rules shared by the isolated runtime and Node checks. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ElainaCore = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DEFAULTS = Object.freeze({ height: 105, flightSpeed: 'normal', bubbleOpacity: 0.6, paused: false, hidden: false });
  const SPEEDS = Object.freeze({ slow: 1.6, normal: 1.2, fast: 0.8 });
  const clamp = (value, low, high) => Math.min(Math.max(low, high), Math.max(low, value));
  const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
  function normalizeSettings(value = {}) {
    if (!value || typeof value !== 'object') value = {};
    return {
      height: [77, 105, 138].includes(value.height) ? value.height : 105,
      flightSpeed: Object.hasOwn(SPEEDS, value.flightSpeed) ? value.flightSpeed : 'normal',
      bubbleOpacity: clamp(finite(value.bubbleOpacity, 0.6), 0.2, 1),
      paused: value.paused === true,
      hidden: value.hidden === true
    };
  }
  function pressStartsGrab(started, point, now, current) {
    return now - started >= 0.25 || Math.hypot(current.x - point.x, current.y - point.y) > 4;
  }
  function weightedChoice(entries, random = Math.random()) {
    const choices = entries.filter(item => typeof item.text === 'string' && Number.isFinite(item.weight) && item.weight > 0);
    const total = choices.reduce((sum, item) => sum + item.weight, 0);
    if (!total) return null;
    let draw = clamp(random, 0, 1 - Number.EPSILON) * total;
    for (const item of choices) { draw -= item.weight; if (draw < 0) return item.text; }
    return choices[choices.length - 1].text;
  }
  function frameIndex(frames, elapsed, loop = false) {
    if (!frames.length) return 0;
    const total = frames.reduce((sum, item) => sum + item.durationMS / 1000, 0);
    let time = Math.max(0, elapsed);
    if (loop && total > 0) time %= total;
    for (let i = 0; i < frames.length; i++) { time -= frames[i].durationMS / 1000; if (time < 0) return i; }
    return frames.length - 1;
  }
  function normalPlacement(image, foot, height, mirror = false, bob = 0) {
    const bounds = image.alphaBounds;
    const scale = height / bounds.height;
    return { x: foot.x - (bounds.x + bounds.width / 2) * scale,
      y: foot.y - (bounds.y + bounds.height) * scale + bob,
      width: image.width * scale, height: image.height * scale,
      pivotX: foot.x, pivotY: foot.y + bob, mirror, tilt: 0 };
  }
  function lifePlacement(group, frame, foot, height, mirror = false, tilt = 0) {
    const ratio = height / 105;
    const scale = group.displayScale * ratio;
    const baseline = foot.y - (group.hanging ? 12 * ratio : 0);
    return { x: foot.x - frame.anchor[0] * scale, y: baseline - frame.anchor[1] * scale,
      width: group.frameWidth * scale, height: group.frameHeight * scale,
      pivotX: foot.x, pivotY: baseline - (group.hanging ? 70 * ratio : 0), mirror, tilt };
  }
  function transformPoint(point, placement) {
    let x = point.x - placement.pivotX;
    const y = point.y - placement.pivotY;
    if (placement.mirror) x = -x;
    const cos = Math.cos(placement.tilt), sin = Math.sin(placement.tilt);
    return { x: placement.pivotX + x * cos - y * sin, y: placement.pivotY + x * sin + y * cos };
  }
  function visibleRect(image, placement) {
    const bounds = image.alphaBounds;
    const points = [[bounds.x, bounds.y], [bounds.x + bounds.width, bounds.y],
      [bounds.x, bounds.y + bounds.height], [bounds.x + bounds.width, bounds.y + bounds.height]]
      .map(([x, y]) => transformPoint({ x: placement.x + x / image.width * placement.width,
        y: placement.y + y / image.height * placement.height }, placement));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }
  function constrainFoot(foot, bounds, viewport) {
    // An oversized frame centers in the available axis; callers also reduce effective pet size.
    const dx = bounds.width > viewport.width ? viewport.width / 2 - bounds.x - bounds.width / 2
      : clamp(bounds.x, 0, viewport.width - bounds.width) - bounds.x;
    const dy = bounds.height > viewport.height ? viewport.height / 2 - bounds.y - bounds.height / 2
      : clamp(bounds.y, 0, viewport.height - bounds.height) - bounds.y;
    return { x: foot.x + dx, y: foot.y + dy };
  }
  function heldEnvelope(life, images, height) {
    // One fixed drag boundary, independent of the current frame and sway angle.
    const rectangles = ['grab', 'held'].flatMap(key => life[key].frames.flatMap(frame =>
      [-HeldSway.limit, 0, HeldSway.limit].map(tilt =>
        visibleRect(images[frame.file], lifePlacement(life[key], frame, { x: 0, y: 0 }, height, false, tilt)))));
    const x = Math.min(...rectangles.map(r => r.x)), y = Math.min(...rectangles.map(r => r.y));
    return { x, y, width: Math.max(...rectangles.map(r => r.x + r.width)) - x,
      height: Math.max(...rectangles.map(r => r.y + r.height)) - y };
  }
  function offsetPlacement(placement, dx, dy) {
    return { ...placement, x: placement.x + dx, y: placement.y + dy,
      pivotX: placement.pivotX + dx, pivotY: placement.pivotY + dy };
  }
  function captureDrop(frame, foot, height) {
    return { frame: { ...frame, placement: { ...frame.placement } }, distance: 12 * height / 105,
      anchor: transformPoint({ x: foot.x, y: foot.y - 12 * height / 105 }, frame.placement) };
  }
  function droppedFrame(drop, elapsed) {
    const progress = clamp(elapsed / 0.2, 0, 1);
    return { ...drop.frame, placement: offsetPlacement(drop.frame.placement, 0, drop.distance * progress * progress) };
  }
  function landingPlacement(group, frame, foot, height, drop, elapsed) {
    const progress = clamp(elapsed / 0.52, 0, 1), remaining = 1 - progress * progress * (3 - 2 * progress);
    const placement = lifePlacement(group, frame, foot, height, false, drop.frame.placement.tilt * remaining);
    const start = drop.landingStart || { x: drop.anchor.x, y: drop.anchor.y + drop.distance };
    return offsetPlacement(placement, (start.x - foot.x) * remaining, (start.y - foot.y) * remaining);
  }
  function landingFoot(foot, life, images, height, viewport) {
    const rectangles = life.release.frames.flatMap(frame => [-HeldSway.limit, 0, HeldSway.limit].map(tilt =>
      visibleRect(images[frame.file], lifePlacement(life.release, frame, foot, height, false, tilt))));
    rectangles.push(visibleRect(images['idle.png'], normalPlacement(images['idle.png'], foot, height)));
    const x = Math.min(...rectangles.map(r => r.x)), y = Math.min(...rectangles.map(r => r.y));
    return constrainFoot(foot, { x, y, width: Math.max(...rectangles.map(r => r.x + r.width)) - x,
      height: Math.max(...rectangles.map(r => r.y + r.height)) - y }, viewport);
  }
  function shortFlight(home, visibleSize, viewport, height, speed = 'normal') {
    const half = visibleSize.width / 2;
    const start = { x: clamp(home.x, half, viewport.width - half),
      y: clamp(home.y, visibleSize.height, viewport.height) };
    const left = Math.max(0, start.x - half), right = Math.max(0, viewport.width - half - start.x);
    const distance = Math.min(4 * height, Math.max(left, right));
    return { home: start, destination: { x: start.x + (right >= left ? distance : -distance), y: start.y },
      duration: SPEEDS[speed] || SPEEDS.normal, amplitude: Math.min(height * 0.45, Math.max(0, start.y - visibleSize.height)) };
  }
  function flightPosition(flight, elapsed) {
    const p = clamp(elapsed / flight.duration, 0, 1), eased = p * p * (3 - 2 * p);
    return { x: flight.home.x + (flight.destination.x - flight.home.x) * eased,
      y: flight.home.y + (flight.destination.y - flight.home.y) * eased - flight.amplitude * Math.sin(Math.PI * p) };
  }
  class HeldSway {
    constructor() { this.angle = 0; this.velocity = 0; this.target = 0; this.filteredSpeed = 0; this.time = null; this.lastMovement = -Infinity; }
    begin(now, x) { this.angle = 0; this.velocity = 0; this.target = 0; this.filteredSpeed = 0;
      this.time = now; this.cursorTime = now; this.cursorX = x; this.lastMovement = -Infinity; }
    move(x, now) {
      this.advance(now);
      if (now > this.cursorTime) {
        const dt = now - this.cursorTime;
        const speed = clamp((x - this.cursorX) / Math.max(1 / 240, dt), -600, 600);
        this.filteredSpeed += (1 - Math.exp(-Math.min(0.08, dt) / 0.04)) * (speed - this.filteredSpeed);
        this.target = this.filteredSpeed / 600 * 2 * HeldSway.limit;
        this.lastMovement = now;
      }
      this.cursorX = x; this.cursorTime = now;
    }
    integrate(dt, target) {
      if (!(dt > 0)) return;
      const damping = 24, frequency = Math.sqrt(26 * 26 - damping * damping);
      const displacement = this.angle - target, b = (this.velocity + damping * displacement) / frequency;
      const phase = frequency * dt, decay = Math.exp(-damping * dt);
      const wave = displacement * Math.cos(phase) + b * Math.sin(phase);
      this.angle = target + decay * wave;
      this.velocity = decay * (-damping * wave + frequency * (-displacement * Math.sin(phase) + b * Math.cos(phase)));
    }
    advance(now) {
      if (this.time === null) { this.time = now; return; }
      if (now <= this.time) return;
      const expiry = this.lastMovement + 0.04;
      if (this.target !== 0 && expiry < now) {
        this.integrate(Math.max(0, expiry - this.time), this.target); this.target = 0;
        this.integrate(now - Math.max(this.time, expiry), 0);
      } else this.integrate(now - this.time, this.target);
      this.time = now;
    }
    get tilt() { return HeldSway.limit * Math.tanh(this.angle / HeldSway.limit); }
  }
  HeldSway.limit = Math.PI * 4 / 180;
  class LifeClock {
    constructor(random = 0.5) { this.bread = 0; this.thought = 0; this.thoughtTarget = 200 + 200 * clamp(random, 0, 1);
      this.grabCount = 0; this.lastRelease = null; this.holding = false; }
    advance(dt, eligible, now) {
      if (eligible) { this.bread = Math.min(300, this.bread + Math.max(0, dt));
        this.thought = Math.min(this.thoughtTarget, this.thought + Math.max(0, dt)); }
      if (!this.holding && this.lastRelease !== null && now - this.lastRelease >= 15) {
        this.grabCount = 0; this.lastRelease = null;
      }
    }
    grab(now) { this.advance(0, false, now); this.grabCount++; this.holding = true; }
    release(now) { this.holding = false; this.lastRelease = now; }
    cancel(now) { if (this.holding) this.release(now); }
    get annoyed() { return this.grabCount >= 3; }
    takeBread(manual = false) { if (!manual && (this.bread < 300 || this.annoyed)) return false; this.bread = 0; return true; }
    takeThought(random = 0.5, manual = false) {
      if (!manual && this.thought < this.thoughtTarget) return false;
      this.thought = 0; this.thoughtTarget = 200 + 200 * clamp(random, 0, 1); return true;
    }
  }
  return Object.freeze({ DEFAULTS, SPEEDS, clamp, normalizeSettings, pressStartsGrab, weightedChoice, frameIndex,
    normalPlacement, lifePlacement, visibleRect, constrainFoot, heldEnvelope, captureDrop, droppedFrame,
    landingPlacement, landingFoot, shortFlight, flightPosition, HeldSway, LifeClock });
});
