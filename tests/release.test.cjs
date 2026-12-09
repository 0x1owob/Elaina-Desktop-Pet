const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../extension/core.js');
const life = require('../extension/assets/life-animation.json');
const metadata = require('../extension/assets/assets.json');

function controller() {
  // Exercise the real controller methods without browser timing or transparent hit testing.
  const source = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const body = source.slice(source.indexOf('  class PagePet {'), source.indexOf('  slot.ready ='));
  const context = vm.createContext({ C, innerWidth: 800, innerHeight: 600, performance: { now: () => 1000 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, clearTimeout() {} });
  vm.runInContext(`${body}\nglobalThis.Controller = PagePet;`, context);
  const pet = Object.create(context.Controller.prototype);
  Object.assign(pet, { metadata, life, settings: C.DEFAULTS, activeTime: 0, activity: 'held', activityAt: 0,
    lastTime: 0, foot: { x: 350, y: 300 }, homeFoot: { x: 350, y: 300 }, sway: new C.HeldSway(),
    clock: new C.LifeClock(), drop: null, fade: null, walking: false, switchAt: 100, bubbleUntil: 0,
    press: { id: 1, grabbed: true, foot: { x: 350, y: 300 }, point: { x: 350, y: 300 },
      cursor: { x: 350, y: 300 }, envelope: C.heldEnvelope(life, metadata.images, 105) },
    hit: { hasPointerCapture: () => true, releasePointerCapture() {} },
    alive: () => true, canAnimate: () => true, clearBubble() {}, render() {
      this.constrain(); this.drawn = this.selectFrame();
      if (this.fade && this.activeTime - this.fade.started >= 0.12) this.fade = null;
    } });
  pet.sway.begin(0, 350); pet.sway.angle = 0.05;
  return pet;
}
function release(pet) {
  pet.up({ pointerId: 1, clientX: 350, clientY: 300, preventDefault() {}, stopPropagation() {} });
}
function advance(pet, seconds) {
  for (let i = 1; i <= Math.round(seconds * 100); i++) pet.tick(i * 10);
}

test('real release controller keeps one destination through lowering, all release frames and idle', () => {
  const pet = controller(), shown = pet.selectFrame(); release(pet);
  const destination = JSON.stringify(pet.foot);
  assert.equal(pet.activity, 'lowering'); assert.equal(pet.drawn.name, shown.name);
  assert.equal(pet.drawn.placement.tilt, shown.placement.tilt);
  const frames = new Set();
  for (let i = 1; i <= 90; i++) {
    pet.tick(i * 10); frames.add(pet.drawn.name);
    assert.equal(JSON.stringify(pet.foot), destination, 'frame switches cannot push the destination');
  }
  assert.equal(pet.activity, 'idle'); assert.equal(pet.drop, null); assert.equal(pet.fade, null);
  for (const frame of life.release.frames) assert.ok(frames.has(frame.file));
  assert.ok(frames.has('idle.png'));
});
test('grabbing again during landing discards the prior fall and fade', () => {
  const pet = controller(); release(pet); advance(pet, 0.25);
  assert.equal(pet.activity, 'release'); assert.ok(pet.drop); assert.ok(pet.fade);
  pet.press = { id: 2, grabbed: false, cursor: { x: 370, y: 300 } };
  pet.beginGrab();
  assert.equal(pet.activity, 'grab'); assert.equal(pet.drop, null); assert.equal(pet.fade, null);
});
test('visibility or pause cancellation cannot leave a landing overlay behind', () => {
  const pet = controller(); release(pet); advance(pet, 0.25); pet.cancelTransient(false);
  assert.equal(pet.activity, 'idle'); assert.equal(pet.drop, null); assert.equal(pet.fade, null);
  assert.equal(pet.press, null);
});
