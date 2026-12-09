import test from "node:test";
import assert from "node:assert/strict";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { powerUp } from "../dist/js/rooms/powerUp.js";
import { withEdgeDoors } from "../dist/js/doorways.js";
import { createSession } from "../dist/js/session.js";
import { KeyboardInput } from "../dist/js/input.js";
import { installHost } from "../dist/js/host.js";
import { buildScene } from "../dist/js/presentation.js";
import { browserHarness } from "../scripts/browser-harness.mjs";
import { runCurrentRoute, finishAnimation } from "../scripts/current-campaign-routes.mjs";
const pack=loadLevelPack({
  order: [powerUp.id, ...levelAsset.order],
  rooms: { ...levelAsset.rooms, [powerUp.id]: withEdgeDoors(powerUp) },
}).value;
const room=pack.rooms.find(room=>room.id==="power-up");
const setup=()=>{
  const browser=browserHarness(),session=createSession(pack,room).value,input=new KeyboardInput();
  const changes=[];
  const dispose=installHost(browser.canvas,browser.hud,session,input,browser.clock,undefined,id=>changes.push(id));
  return {browser,session,input,changes,close(){dispose();browser.restore();}};
};

test("I18 I20 host keeps tick zero through entry and rebases before held WASD movement",()=>{
  const h=setup();
  try {
    h.browser.frame();h.browser.key("KeyD");
    h.browser.frame(299);assert.equal(h.session.readView().tick,0);
    h.browser.frame(1);assert.equal(h.session.readView().mode,"playing");
    h.browser.frame(17);
    assert.equal(h.session.readView().tick,1);
    assert.equal(h.session.readView().avatars[0].position.x,86*1024);
    h.browser.key("KeyW");h.browser.frame(17);
    const motion=h.session.attempt.builder.motions.at(-1);
    assert.equal(motion.to.x-motion.from.x,13033);
    assert.equal(motion.to.y-motion.from.y,-13033);
  }finally{h.close();}
});

test("I19 joystick and action pointers work together, cancel cleanly and release capture",()=>{
  const h=setup();
  try {
    h.browser.frame();h.browser.frame(300);
    h.browser.pointer("joystick","pointerdown",1,110,56);
    h.browser.pointer("touch-interact","pointerdown",2);
    h.browser.frame(17);
    assert.equal(h.session.readView().avatars[0].position.x,86*1024);
    h.browser.pointerDocument("pointercancel",1);
    h.browser.pointerDocument("pointerup",2);
    h.browser.frame(17);
    const stopped=h.session.readView().avatars[0].position;
    h.browser.frame(17);assert.deepEqual(h.session.readView().avatars[0].position,stopped);
    h.browser.pointer("joystick","pointerdown",3,100,10);
    h.browser.window.dispatch("blur");
    h.browser.window.dispatch("focus");
    h.browser.frame(10000);h.browser.frame(17);
    assert.deepEqual(h.session.readView().avatars[0].position,stopped);
    assert.equal(h.browser.element("joystick").hasPointerCapture(3),false);
  }finally{h.close();}
});

test("I20 hidden time cannot finish entry and Restart invalidates the old animation",()=>{
  const h=setup();
  try{
    h.browser.frame();h.browser.frame(100);
    const old=h.session.readView().presentation;
    h.browser.window.dispatch("blur");h.browser.frame(10000);
    h.browser.window.dispatch("focus");h.browser.frame();
    assert.equal(h.session.readView().mode,"entering");
    h.browser.key("KeyR");h.browser.frame();
    h.session.finishPresentation(old.phase,old.generation);
    assert.equal(h.session.readView().mode,"entering");
    h.browser.frame();h.browser.frame(300);
    assert.equal(h.session.readView().mode,"playing");
    assert.equal(h.session.readView().tick,0);
  }finally{h.close();}
});

test("I20 successful exit freezes later obligations and advances exactly once after walk-off",()=>{
  const session=createSession(pack,room).value;
  const commands=runCurrentRoute(createSession({rooms:[room]},room).value);
  finishAnimation(session);
  for(const command of commands)session.step(command);
  const won=session.readView();
  assert.equal(won.mode,"exiting");
  const tick=won.tick,animation=won.presentation;
  assert.equal(session.step({direction:"west",actionPressed:true}),"none");
  assert.equal(session.readView().tick,tick);
  const next = pack.rooms[pack.rooms.findIndex(candidate => candidate.id === room.id) + 1];
  session.finishPresentation(animation.phase,animation.generation);
  assert.equal(session.readView().room.id,next.id);
  session.finishPresentation(animation.phase,animation.generation);
  assert.equal(session.readView().room.id,next.id);
});

test("I21 paint is projected after movement and discarded on rewind branch and restart",()=>{
  const session=createSession(pack,room).value;
  finishAnimation(session);
  for(let i=0;i<35;i++)session.step({direction:"east",actionPressed:false});
  assert.ok(session.readView().snapshot.paintMarks);
  const scene=buildScene(session.readView(),{width:360,height:240});
  assert.equal(scene.paintScale,1024);
  assert.ok(scene.snapshot.paintMarks.marks.length);
  const first=session.readView().snapshot.paintMarks;
  for(let i=0;i<10;i++)session.step({direction:"west",actionPressed:false});
  for(let i=0;i<43;i++)session.step({direction:"south",actionPressed:false});
  assert.equal(session.step({direction:"idle",actionPressed:true}),"rewound");
  assert.equal(session.readView().snapshot.paintMarks,undefined);
  assert.equal(session.readView().snapshot.paint[2].percent,0);
  assert.ok(first.marks.length);
  session.restart();
  assert.equal(session.readView().snapshot.paintMarks,undefined);
});

test("I22 all current campaign solutions preserve item and replay contracts",()=>{
  for(const definition of pack.rooms) {
    const session=createSession({rooms:[definition]},definition).value;
    runCurrentRoute(session);
    assert.equal(session.readView().mode,"game-complete",definition.id);
    const view = session.readView();
    const holders = new Set();
    const sockets = new Set();
    for (const location of Object.values(view.snapshot.cells)) {
      if (location.kind === "carried") {
        assert.ok(view.avatars.some(avatar => avatar.id === location.avatarId), definition.id);
        assert.ok(!holders.has(location.avatarId), definition.id);
        holders.add(location.avatarId);
      } else if (location.kind === "installed") {
        assert.ok(definition.sockets.some(socket => socket.id === location.socketId), definition.id);
        assert.ok(!sockets.has(location.socketId), definition.id);
        sockets.add(location.socketId);
      } else {
        assert.equal(location.kind, "ground", definition.id);
        assert.ok(Number.isSafeInteger(location.position.x) && Number.isSafeInteger(location.position.y), definition.id);
      }
    }
  }
});

test("I20 final completion HUD updates on the walk-off finishing frame",()=>{
  const browser=browserHarness(),session=createSession({rooms:[room]},room).value;
  const dispose=installHost(browser.canvas,browser.hud,session,new KeyboardInput(),browser.clock);
  try {
    browser.frame();browser.frame(300);
    const commands=runCurrentRoute(createSession({rooms:[room]},room).value);
    for(const command of commands)session.step(command);
    browser.frame();browser.frame(300);
    assert.equal(session.readView().mode,"game-complete");
    assert.equal(browser.element("game-status").textContent,"Escaped");
  }finally{dispose();browser.restore();}
});
