const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../extension/core.js');
const life = require('../extension/assets/life-animation.json');
const metadata = require('../extension/assets/assets.json');

test('invalid stored preferences recover without invalid CSS or motion values', () => {
  assert.deepEqual(C.normalizeSettings(null), C.DEFAULTS);
  assert.deepEqual(C.normalizeSettings({ height: -1, flightSpeed: '__proto__', bubbleOpacity: NaN, paused: 'true' }), C.DEFAULTS);
  assert.equal(C.normalizeSettings({ bubbleOpacity: 0 }).bubbleOpacity, 0.2);
  assert.equal(C.normalizeSettings({ bubbleOpacity: 2 }).bubbleOpacity, 1);
});
test('stationary hold and movement use their independent grab boundaries', () => {
  assert.equal(C.pressStartsGrab(10, { x: 0, y: 0 }, 10.249, { x: 4, y: 0 }), false);
  assert.equal(C.pressStartsGrab(10, { x: 0, y: 0 }, 10.25, { x: 0, y: 0 }), true);
  assert.equal(C.pressStartsGrab(10, { x: 0, y: 0 }, 10.001, { x: 4.01, y: 0 }), true);
});
test('weighted click lines retain the intended 2:2:1 boundary', () => {
  const entries = require('../extension/assets/dialogues.json').clickResponses;
  assert.equal(C.weightedChoice(entries, 0), entries[0].text);
  assert.equal(C.weightedChoice(entries, 0.4), entries[1].text);
  assert.equal(C.weightedChoice(entries, 0.8), entries[2].text);
  assert.equal(C.weightedChoice([], 1), null);
});
test('bread progresses through ten distinct frames over eight seconds', () => {
  const frames = life.eating.frames;
  assert.equal(frames.length, 10);
  for (let i = 0; i < 10; i++) assert.equal(C.frameIndex(frames, i * 0.8 + 0.001), i);
  assert.equal(C.frameIndex(frames, 100), 9);
  assert.equal(C.frameIndex(frames, 8.001, true), 0);
});
test('automatic clocks count eligible activity only and do not catch up hidden time', () => {
  const clock = new C.LifeClock(0);
  clock.advance(199, true, 199); clock.advance(36000, false, 36199);
  assert.equal(clock.bread, 199); assert.equal(clock.thought, 199);
  assert.equal(clock.takeThought(), false); assert.equal(clock.takeBread(), false);
  clock.advance(1, true, 36200); assert.equal(clock.takeThought(1), true);
  assert.equal(clock.thoughtTarget, 400);
  clock.advance(100, true, 36300); assert.equal(clock.takeBread(), true); assert.equal(clock.bread, 0);
});
test('quiet fifteen seconds resets three grabs, holding does not reset them', () => {
  const clock = new C.LifeClock();
  for (let i = 0; i < 3; i++) { clock.grab(i); clock.release(i + 0.2); }
  assert.equal(clock.annoyed, true); clock.advance(0, false, 17.199); assert.equal(clock.annoyed, true);
  clock.advance(0, false, 17.2); assert.equal(clock.annoyed, false);
  clock.grab(18); clock.advance(0, false, 100); assert.equal(clock.grabCount, 1);
  clock.cancel(100); clock.advance(0, false, 115); assert.equal(clock.grabCount, 0);
});
test('short flight lands at a new point and remains in bounds at every speed', () => {
  for (const height of [77, 105, 138]) for (const [speed, duration] of Object.entries(C.SPEEDS)) {
    const flight = C.shortFlight({ x: 300, y: 350 }, { width: height * 1.5, height }, { width: 1400, height: 800 }, height, speed);
    assert.equal(flight.duration, duration); assert.equal(flight.destination.x - flight.home.x, 4 * height);
    assert.deepEqual(C.flightPosition(flight, 0), flight.home);
    assert.ok(Math.abs(C.flightPosition(flight, duration).x - flight.destination.x) < 1e-9);
    for (let i = 0; i <= 20; i++) {
      const p = C.flightPosition(flight, duration * i / 20);
      assert.ok(p.x >= height * 0.75 && p.x <= 1400 - height * 0.75); assert.ok(p.y >= height && p.y <= 800);
    }
  }
});
test('tight viewport shortens flight without negative coordinates', () => {
  const flight = C.shortFlight({ x: 150, y: 180 }, { width: 120, height: 90 }, { width: 220, height: 200 }, 90);
  assert.ok(Math.abs(flight.destination.x - flight.home.x) < 360);
  assert.ok(flight.destination.x >= 60 && flight.destination.x <= 160);
});
test('life frame placement uses shared anchors and stays inside a viewport after constraint', () => {
  for (const height of [77, 105, 138]) for (const group of Object.values(life)) for (const frame of group.frames) {
    const image = metadata.images[frame.file];
    for (const mirror of [false, true]) for (const tilt of [-C.HeldSway.limit, 0, C.HeldSway.limit]) {
      const foot = { x: -100, y: -80 }, p = C.lifePlacement(group, frame, foot, height, mirror, tilt);
      const constrained = C.constrainFoot(foot, C.visibleRect(image, p), { width: 800, height: 600 });
      const r = C.visibleRect(image, C.lifePlacement(group, frame, constrained, height, mirror, tilt));
      assert.ok(r.x >= -1e-7 && r.y >= -1e-7 && r.x + r.width <= 800 + 1e-7 && r.y + r.height <= 600 + 1e-7);
    }
  }
});
test('normal placement sizes actual painted art and aligns feet across walking frames', () => {
  for (const name of ['idle.png', ...metadata.animations.walk]) {
    const meta = metadata.images[name], p = C.normalPlacement(meta, { x: 200, y: 400 }, 105);
    const r = C.visibleRect(meta, p); assert.ok(Math.abs(r.height - 105) < 1e-8); assert.ok(Math.abs(r.y + r.height - 400) < 1e-8);
  }
});
test('sway is bounded and settles without further pointer events', () => {
  const sway = new C.HeldSway(); sway.begin(0, 0);
  for (let i = 1; i <= 20; i++) { sway.move(i * 12, i / 120); assert.ok(Math.abs(sway.tilt) <= C.HeldSway.limit); }
  assert.ok(Math.abs(sway.tilt) > 0.001); sway.advance(2); assert.ok(Math.abs(sway.tilt) < 0.00001);
});
test('dragging against an edge uses one boundary across every held pose and sway angle', () => {
  for (const height of [77, 105, 138]) {
    const envelope = C.heldEnvelope(life, metadata.images, height);
    for (const raw of [{ x: -100, y: -100 }, { x: 900, y: 700 }, { x: 400, y: 300 }]) {
      const foot = C.constrainFoot(raw, { ...envelope, x: raw.x + envelope.x, y: raw.y + envelope.y }, { width: 800, height: 600 });
      for (const key of ['grab', 'held']) for (const frame of life[key].frames) for (let i = -10; i <= 10; i++) {
        const rect = C.visibleRect(metadata.images[frame.file], C.lifePlacement(life[key], frame, foot, height, false, C.HeldSway.limit * i / 10));
        const corrected = C.constrainFoot(foot, rect, { width: 800, height: 600 });
        assert.ok(Math.abs(corrected.x - foot.x) < 0.01 && Math.abs(corrected.y - foot.y) < 0.01,
          `${frame.file} must not shift the held origin at an edge`);
      }
    }
  }
});

test('release freezes the displayed pose, falls once, and eases its angle without snapping upright', () => {
  for (const height of [77, 105, 138]) for (const tilt of [-C.HeldSway.limit, C.HeldSway.limit]) {
    const foot = { x: 350, y: 300 }, frame = life.held.frames[2];
    const shown = { name: frame.file, meta: metadata.images[frame.file],
      placement: C.lifePlacement(life.held, frame, foot, height, false, tilt) };
    const drop = C.captureDrop(shown, foot, height);
    assert.deepEqual(C.droppedFrame(drop, 0), shown);
    const fallen = C.droppedFrame(drop, 0.2);
    assert.equal(fallen.name, shown.name);
    assert.equal(fallen.placement.tilt, tilt);
    assert.ok(Math.abs(fallen.placement.y - shown.placement.y - 12 * height / 105) < 1e-9);
    const start = C.landingPlacement(life.release, life.release.frames[0], foot, height, drop, 0);
    assert.equal(start.tilt, tilt);
    assert.ok(Math.abs(start.pivotX - drop.anchor.x) < 1e-9);
    assert.ok(Math.abs(start.pivotY - drop.anchor.y - drop.distance) < 1e-9);
    const halfway = C.landingPlacement(life.release, life.release.frames[2], foot, height, drop, 0.26);
    assert.ok(Math.abs(halfway.tilt - tilt / 2) < 1e-9);
    const end = C.landingPlacement(life.release, life.release.frames[3], foot, height, drop, 0.52);
    const expected = C.lifePlacement(life.release, life.release.frames[3], foot, height);
    for (const key of ['x', 'y', 'pivotX', 'pivotY', 'width', 'height', 'tilt']) assert.ok(Math.abs(end[key] - expected[key]) < 1e-9);
    assert.deepEqual(foot, { x: 350, y: 300 });
  }
});

test('one landing destination fits every release frame and idle at page edges', () => {
  for (const height of [77, 105, 138]) for (const raw of [{ x: -40, y: -40 }, { x: 850, y: 650 }, { x: 350, y: 300 }]) {
    const viewport = { width: 800, height: 600 };
    const foot = C.landingFoot(raw, life, metadata.images, height, viewport);
    for (const frame of life.release.frames) for (const tilt of [-C.HeldSway.limit, 0, C.HeldSway.limit]) {
      const r = C.visibleRect(metadata.images[frame.file], C.lifePlacement(life.release, frame, foot, height, false, tilt));
      assert.ok(r.x >= -1e-7 && r.y >= -1e-7 && r.x + r.width <= 800 + 1e-7 && r.y + r.height <= 600 + 1e-7);
    }
    const repeated = C.landingFoot(foot, life, metadata.images, height, viewport);
    assert.ok(Math.abs(repeated.x - foot.x) < 1e-9 && Math.abs(repeated.y - foot.y) < 1e-9);
  }
});

test('the whole tilted landing trajectory stays within page edges without frame-by-frame clamping', () => {
  const viewport = { width: 800, height: 600 };
  for (const height of [77, 105, 138]) for (const tilt of [-C.HeldSway.limit, 0, C.HeldSway.limit])
    for (const raw of [{ x: 0, y: 0 }, { x: 800, y: 600 }]) for (const frame of [life.held.frames[0], life.held.frames[2]]) {
      const envelope = C.heldEnvelope(life, metadata.images, height);
      const heldFoot = C.constrainFoot(raw, { ...envelope, x: raw.x + envelope.x, y: raw.y + envelope.y }, viewport);
      const drop = C.captureDrop({ name: frame.file, meta: metadata.images[frame.file],
        placement: C.lifePlacement(life.held, frame, heldFoot, height, false, tilt) }, heldFoot, height);
      drop.landingStart = C.landingFoot({ x: drop.anchor.x, y: drop.anchor.y + drop.distance }, life, metadata.images, height, viewport);
      const destination = C.landingFoot(heldFoot, life, metadata.images, height, viewport);
      for (let i = 0; i <= 52; i++) {
        const elapsed = i / 100, next = life.release.frames[C.frameIndex(life.release.frames, elapsed)];
        const rect = C.visibleRect(metadata.images[next.file], C.landingPlacement(life.release, next, destination, height, drop, elapsed));
        assert.ok(rect.x >= -1e-7 && rect.y >= -1e-7 && rect.x + rect.width <= 800 + 1e-7 && rect.y + rect.height <= 600 + 1e-7);
      }
    }
});
