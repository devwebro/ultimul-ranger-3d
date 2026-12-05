import './style.css';
import { Sound } from './audio';
import { angDiff, dist } from './core/math';
import { DIFFICULTY, Game } from './game/game';
import { MISSIONS, grade } from './game/missions';
import { PITCH_MAX } from './game/player';
import { emptyInput, type GEvent, type Input } from './game/types';
import { WEAPONS } from './game/weapons';
import { Hud } from './render/hud';
import { Renderer3D, type CamState } from './render/scene3d';
import { loadSave, recordResult, writeSave } from './save';
import { generateWorld, type World } from './world/gen';

type Mode = 'menu' | 'brief' | 'play' | 'pause' | 'end';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const hudCanvas = $<HTMLCanvasElement>('hud');
const save = loadSave();
const sound = new Sound();
sound.enabled = save.sound;
sound.musicOn = save.music;

const TOD_NAME = { day: 'Zi', dusk: 'Amurg', night: 'Noapte', dawn: 'Zori' } as const;

let world: World;
let game: Game;
let renderer: Renderer3D;
let hud: Hud;
let mode: Mode = 'menu';
let missionIdx = 0;
let endT = -1;

// ---------- privirea ----------
const cs: CamState = { yaw: -Math.PI / 2, pitch: 0, chase: true };
/** privirea relativă la vehicul */
let lookOff = 0;
let inVehicle = false;
let recoilDebt = 0;

// ---------- intrare ----------
const held = new Set<string>();
const pressed = new Set<string>();
const mouse = { down: false, right: false, clicked: false, wheel: 0 };
let locked = false;
/** null = încă nu știm; false = browserul refuză să prindă mouse-ul (atunci nu mai înghițim clicuri) */
let lockWorks: boolean | null = null;

function lockFailed() {
  if (lockWorks !== true) {
    lockWorks = false;
    document.body.classList.add('nolock');
    $('lockhint').classList.add('hidden');
  }
}

function lock() {
  if (document.pointerLockElement === canvas) return;
  if (!canvas.requestPointerLock) {
    lockWorks = false;
    return;
  }
  try {
    const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (r && typeof r.catch === 'function') r.catch(lockFailed);
  } catch {
    // fără pointer lock: mouse-ul merge și așa, cât timp e peste joc
    lockFailed();
  }
}

document.addEventListener('pointerlockerror', lockFailed);

document.addEventListener('pointerlockchange', () => {
  const was = locked;
  locked = document.pointerLockElement === canvas;
  if (locked) lockWorks = true;
  $('lockhint').classList.toggle('hidden', locked || mode !== 'play' || lockWorks === false);
  if (was && !locked && mode === 'play' && !hud.mapOpen) setMode('pause');
});

window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight') e.preventDefault();
  if (!e.repeat) pressed.add(e.code);
  held.add(e.code);
  if (e.code === 'Escape') {
    if (hud.mapOpen) hud.mapOpen = false;
    else if (mode === 'play') setMode('pause');
    else if (mode === 'pause') resume();
  }
  if (e.code === 'KeyM' && (mode === 'play' || mode === 'pause')) hud.mapOpen = !hud.mapOpen;
  if (e.code === 'KeyV' && mode === 'play') cs.chase = !cs.chase;
  if (e.code === 'F3') {
    e.preventDefault();
    save.fps = !save.fps;
    hud.showFps = save.fps;
    writeSave(save);
  }
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => {
  held.clear();
  mouse.down = false;
  mouse.right = false;
  if (mode === 'play') setMode('pause');
});
/** poziția cursorului (pentru rotirea la margine când mouse-ul nu poate fi prins) */
const cursor = { x: -1, y: -1 };
document.addEventListener('mousemove', (e) => {
  cursor.x = e.clientX;
  cursor.y = e.clientY;
  if (mode !== 'play' || hud.mapOpen) return;
  if (!locked && document.pointerLockElement !== canvas && !(e.buttons & 1) && !(e.target === canvas)) return;
  const s = 0.0022 * save.sens * (game.player.ads > 0.5 ? (game.player.slot === 'main' && game.player.main === 'sniper' ? 0.3 : 0.65) : 1);
  const dx = e.movementX || 0, dy = (e.movementY || 0) * (save.invert ? -1 : 1);
  if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
  if (inVehicle) lookOff += dx * s;
  else cs.yaw += dx * s;
  cs.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, cs.pitch - dy * s));
  renderer.vm.look(dx, dy);
});
canvas.addEventListener('mousedown', (e) => {
  sound.init();
  if (mode === 'play' && !locked && document.pointerLockElement !== canvas) {
    lock();
    // primul clic doar prinde mouse-ul; dacă browserul nu-l poate prinde, clicul trage normal
    if (lockWorks !== false) return;
  }
  if (e.button === 0) {
    mouse.down = true;
    mouse.clicked = true;
  } else if (e.button === 2) mouse.right = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.down = false;
  else if (e.button === 2) mouse.right = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (mode === 'play') mouse.wheel += Math.sign(e.deltaY);
}, { passive: true });
window.addEventListener('resize', () => {
  renderer?.resize();
  hud?.resize();
});

function buildInput(): Input {
  const inp = emptyInput();
  const k = (c: string) => held.has(c);
  inp.mx = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  inp.my = (k('KeyS') || k('ArrowDown') ? 1 : 0) - (k('KeyW') || k('ArrowUp') ? 1 : 0);
  const v = game.player.vehicle;
  inp.yaw = v ? v.angle + lookOff : cs.yaw;
  inp.pitch = cs.pitch;
  inp.aim = mouse.right && !hud.mapOpen;
  inp.fire = mouse.down && !hud.mapOpen;
  inp.firePressed = mouse.clicked && !hud.mapOpen;
  inp.reload = pressed.has('KeyR');
  inp.interact = pressed.has('KeyE');
  inp.knife = pressed.has('KeyF');
  inp.grenade = pressed.has('KeyG');
  inp.crouch = pressed.has('KeyC') || pressed.has('ControlLeft');
  inp.sprint = k('ShiftLeft') || k('ShiftRight');
  inp.heal = pressed.has('KeyH');
  inp.brake = k('Space');
  inp.jump = pressed.has('Space') && !v;
  if (pressed.has('Digit1')) inp.slot = 'melee';
  if (pressed.has('Digit2')) inp.slot = 'side';
  if (pressed.has('Digit3')) inp.slot = 'main';
  inp.cycle = mouse.wheel;
  return inp;
}

function consumePressed() {
  pressed.clear();
  mouse.clicked = false;
  mouse.wheel = 0;
}

// ---------- ecrane ----------

function setMode(m: Mode) {
  mode = m;
  for (const id of ['menu', 'brief', 'pause', 'end', 'help', 'opts']) $(id).classList.add('hidden');
  if (m === 'menu') {
    renderMenu();
    $('menu').classList.remove('hidden');
  }
  if (m === 'brief') $('brief').classList.remove('hidden');
  if (m === 'pause') {
    $<HTMLInputElement>('opt-sound2').checked = save.sound;
    $<HTMLInputElement>('opt-music2').checked = save.music;
    $('pause').classList.remove('hidden');
  }
  if (m === 'end') $('end').classList.remove('hidden');
  document.body.classList.toggle('playing', m === 'play');
  document.body.classList.toggle('hud-on', m === 'play' || m === 'pause' || m === 'end');
  $('lockhint').classList.toggle('hidden', m !== 'play' || locked || lockWorks === false);
  held.clear();
  mouse.down = false;
  mouse.right = false;
  if (m !== 'play') {
    sound.setEngine(null, 0, 0);
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

function resume() {
  setMode('play');
  lock();
}

function renderDiff() {
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#diff button'))) b.classList.toggle('on', b.dataset.v === save.difficulty);
  $('diff-desc').textContent = DIFFICULTY[save.difficulty].desc;
}

function renderMenu() {
  renderDiff();
  const box = $('missions');
  box.innerHTML = '';
  MISSIONS.forEach((m, i) => {
    const locked2 = i + 1 > save.unlocked;
    const best = save.best[i];
    const el = document.createElement('button');
    el.className = 'mcard' + (locked2 ? ' locked' : '');
    el.innerHTML = `<div class="num">${i + 1}</div>
      <div><div class="name">${m.name}</div><div class="place">${m.place}</div><div class="tod">${TOD_NAME[m.tod]}${m.rain ? ' · ploaie' : ''}</div></div>
      <div class="grade">${locked2 ? '🔒' : best ? best.grade : ''}${best && !locked2 && best.diff ? `<span class="gdiff">${best.diff}</span>` : ''}</div>`;
    if (!locked2) el.addEventListener('click', () => openBrief(i));
    box.appendChild(el);
  });
}

function openBrief(i: number) {
  sound.init();
  missionIdx = i;
  const m = MISSIONS[i];
  const lo = m.loadout;
  const gear: string[] = [];
  if (lo.side) gear.push(WEAPONS[lo.side].name);
  if (lo.main) gear.push(WEAPONS[lo.main].name);
  if (lo.grenades) gear.push(`${lo.grenades} grenade`);
  if (lo.charges) gear.push(`${lo.charges} încărcături explozive`);
  if (lo.medkits) gear.push(lo.medkits === 1 ? 'o trusă medicală' : `${lo.medkits} truse medicale`);
  if (lo.armor) gear.push('vestă antiglonț');
  $('brief-card').innerHTML = `
    <div class="brief-head"><span class="tag">Misiunea ${i + 1}</span><span class="tod">${TOD_NAME[m.tod]}${m.rain ? ' · ploaie' : ''} · ${DIFFICULTY[save.difficulty].name}</span></div>
    <h2>${m.name}</h2>
    <div class="cols">
      <div>${m.brief.map((p) => `<p>${p}</p>`).join('')}</div>
      <div>
        <h3>Obiective</h3><ol class="obj">${m.objectives.map((o) => `<li>${o.text}</li>`).join('')}</ol>
        <h3>Bonus</h3><ul class="opt">${m.optional.map((o) => `<li>${o.text}</li>`).join('')}</ul>
        <h3>Echipament</h3><p>Cuțit, ${gear.join(', ')}.</p>
      </div>
    </div>
    <div class="row-end">
      <button class="btn ghost" id="b-back">Înapoi</button>
      <button class="btn" id="b-go">Începe misiunea</button>
    </div>`;
  $('b-back').onclick = () => setMode('menu');
  $('b-go').onclick = () => startMission(i);
  setMode('brief');
}

function startMission(i: number) {
  missionIdx = i;
  game = new Game(world, i, (Date.now() & 0xffff) + 1, save.difficulty);
  renderer.setGame(game);
  hud.reset();
  hud.mapOpen = false;
  endT = -1;
  cs.yaw = game.player.angle;
  cs.pitch = 0;
  lookOff = 0;
  inVehicle = !!game.player.vehicle;
  recoilDebt = 0;
  sound.init();
  sound.setAmbience(game.tod, game.rain);
  sound.setAlarm(false);
  setMode('play');
  lock();
}

function showEnd() {
  const won = game.state === 'won';
  const gr = grade(game);
  if (won) recordResult(save, missionIdx, { grade: gr.letter, score: gr.score, time: Math.round(game.time), diff: game.diff.name });
  const mm = Math.floor(game.time / 60), ss = Math.floor(game.time % 60);
  const acc = game.stats.shots ? Math.round((game.stats.hits / game.stats.shots) * 100) : 0;
  const next = missionIdx + 1 < MISSIONS.length;
  $('end-card').innerHTML = `
    <h2>${won ? 'Misiune îndeplinită' : 'Misiune eșuată'}</h2>
    <div class="grade-big ${won ? '' : 'fail'}">${won ? gr.letter : game.failReason}</div>
    <div class="stats">
      <span>Timp</span><span>${mm}:${ss.toString().padStart(2, '0')}</span>
      <span>Inamici doborâți</span><span>${game.stats.kills}</span>
      <span>Lovituri în cap</span><span>${game.stats.headshots}</span>
      <span>Eliminări pe furiș</span><span>${game.stats.stealthKills}</span>
      <span>Precizie</span><span>${acc}%</span>
      <span>Alarme</span><span>${game.stats.alarms}</span>
      <span>Dificultate</span><span>${game.diff.name}</span>
      ${won ? game.optional.map((o) => `<span>${o.text}</span><span class="${o.ok ? 'ok' : 'no'}">${o.ok ? 'reușit' : 'ratat'}</span>`).join('') : ''}
    </div>
    <div class="row-end">
      <button class="btn ghost" id="b-menu">Meniu</button>
      <button class="btn ghost" id="b-retry">Reia</button>
      ${won && next ? '<button class="btn" id="b-next">Misiunea următoare</button>' : ''}
    </div>`;
  $('b-menu').onclick = () => toMenu();
  $('b-retry').onclick = () => startMission(missionIdx);
  if (won && next) $('b-next').onclick = () => openBrief(missionIdx + 1);
  setMode('end');
}

function toMenu() {
  sound.setAlarm(false);
  makeDemo();
  setMode('menu');
}

// ---------- fundalul meniului: zbor peste insulă ----------

const demoPath = ['beach', 'village_center', 'camp_center', 'ruins', 'lake_shore', 'hill_west', 'helipad', 'depot_center', 'plantation'];
let demoT = 0;

function makeDemo() {
  game = new Game(world, 1, 7);
  game.godMode = true;
  game.player.x = 40;
  game.player.y = 40;
  renderer?.setGame(game);
  renderer?.setTod('dusk', false);
  demoT = 0;
  sound.setAmbience('dusk', false);
}

function demoTarget(dt: number) {
  demoT += dt * 0.03;
  const n = demoPath.length;
  const i = Math.floor(demoT) % n;
  const f = demoT % 1;
  const a = world.anchors[demoPath[i]], b = world.anchors[demoPath[(i + 1) % n]];
  const s = f * f * (3 - 2 * f);
  const p = { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s };
  const want = Math.atan2(b.y - a.y, b.x - a.x);
  cs.yaw += angDiff(cs.yaw, want) * Math.min(1, dt * 0.6);
  return p;
}

// ---------- evenimente -> sunet, efecte, HUD ----------

let spottedCd = 0;
function handleEvents(events: GEvent[]) {
  const cx = renderer.camera.position.x * 16, cy = renderer.camera.position.z * 16;
  const yaw = inVehicle && game.player.vehicle ? game.player.vehicle.angle + lookOff : cs.yaw;
  const pan = (x: number, y: number) => {
    if (Math.hypot(x - cx, y - cy) < 20) return 0;
    return Math.max(-1, Math.min(1, Math.sin(angDiff(yaw, Math.atan2(y - cy, x - cx)))));
  };
  const vol = (x: number, y: number, r: number) => Math.max(0, 1 - dist(x, y, cx, cy) / r);
  for (const e of events) {
    renderer.onEvent(e);
    hud.onEvent(e, game);
    if (mode !== 'play') continue;
    switch (e.type) {
      case 'shot':
        sound.shot(e.weapon, e.team === 'player' ? 0.9 : vol(e.x, e.y, 1800) * 0.85, e.team === 'player' ? 0 : pan(e.x, e.y));
        break;
      case 'explosion':
        sound.explosion(vol(e.x, e.y, 2800), pan(e.x, e.y));
        break;
      case 'hit':
        if (e.player) sound.hit(0.8, true);
        else sound.hit(vol(e.x, e.y, 500) * 0.4, false);
        break;
      case 'impact':
        sound.impact(vol(e.x, e.y, 600), pan(e.x, e.y), e.metal);
        break;
      case 'reload':
        sound.reload();
        break;
      case 'empty':
        sound.click();
        break;
      case 'step':
        sound.step(e.water, game.player.crouch);
        break;
      case 'melee':
        sound.swish();
        break;
      case 'pickup':
        sound.pickup();
        break;
      case 'objective':
        sound.objective(e.done);
        break;
      case 'spotted':
        if (spottedCd <= 0) {
          sound.spotted();
          spottedCd = 1.5;
        }
        break;
      case 'bark':
        sound.bark(vol(e.x, e.y, 900), pan(e.x, e.y));
        break;
      case 'plant':
        sound.beep();
        break;
      case 'crash':
        sound.crash(vol(e.x, e.y, 900) * e.power);
        break;
      case 'alarm':
        sound.setAlarm(e.on);
        break;
      case 'throw':
        sound.swish();
        break;
    }
  }
}

// ---------- bucla ----------

let last = performance.now();
let acc = 0;
const STEP = 1 / 60;
let errors = 0;

function frame(now: number) {
  try {
    step(now);
  } catch (err) {
    if (errors++ < 5) console.error(err);
  }
  requestAnimationFrame(frame);
}

function step(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  spottedCd -= dt;
  const playing = mode === 'play' && !hud.mapOpen;
  if (mode === 'play' || mode === 'menu' || mode === 'brief' || (mode === 'end' && endT >= 0)) {
    acc += dt;
    let first = true;
    while (acc >= STEP) {
      acc -= STEP;
      if (mode === 'play') {
        const inp = playing ? buildInput() : { ...emptyInput(), yaw: cs.yaw, pitch: cs.pitch };
        if (!first) {
          inp.firePressed = false;
          inp.reload = inp.interact = inp.knife = inp.grenade = inp.crouch = inp.heal = inp.jump = false;
          inp.slot = null;
          inp.cycle = 0;
        }
        game.update(STEP, inp);
        first = false;
        // reculul ridică privirea, apoi revine parțial
        const p = game.player;
        if (p.kick > 0) {
          cs.pitch = Math.min(PITCH_MAX, cs.pitch + p.kick);
          cs.yaw += (Math.random() - 0.5) * p.kick * 0.5;
          recoilDebt += p.kick;
          p.kick = 0;
        }
        const back = Math.min(recoilDebt, recoilDebt * 7 * STEP);
        cs.pitch -= back * 0.55;
        recoilDebt -= back;
        // intrare și ieșire din vehicul
        const nowIn = !!p.vehicle;
        if (nowIn && !inVehicle) lookOff = 0;
        if (!nowIn && inVehicle) cs.yaw = p.angle;
        inVehicle = nowIn;
      } else game.update(STEP, emptyInput());
      handleEvents(game.drainEvents());
    }
    if (!first) consumePressed();
  }
  if (mode === 'play') {
    if (game.state !== 'playing') {
      if (endT < 0) endT = t;
      if (t - endT > (game.state === 'won' ? 2.2 : 2.6)) showEnd();
    }
    const p = game.player;
    sound.setEngine(p.vehicle ? p.vehicle.kind : null, p.vehicle ? p.vehicle.speed : 0, p.vehicle ? p.vehicle.throttle : 0);
    sound.tick(dt, game.heat);
  } else sound.tick(dt, 0);
  // fără mouse prins: cursorul la marginea ecranului rotește privirea
  if (mode === 'play' && !hud.mapOpen && lockWorks === false && cursor.x >= 0) {
    const W = window.innerWidth, H = window.innerHeight, m = 0.1;
    const ex = cursor.x < W * m ? -(1 - cursor.x / (W * m)) : cursor.x > W * (1 - m) ? (cursor.x - W * (1 - m)) / (W * m) : 0;
    const ey = cursor.y < H * m ? -(1 - cursor.y / (H * m)) : cursor.y > H * (1 - m) ? (cursor.y - H * (1 - m)) / (H * m) : 0;
    const k = 2.2 * save.sens * dt;
    if (inVehicle) lookOff += ex * k;
    else cs.yaw += ex * k;
    cs.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, cs.pitch - ey * k * 0.6));
  }
  const demo = mode === 'menu' || mode === 'brief' ? demoTarget(dt) : undefined;
  const camState: CamState = inVehicle && game.player.vehicle ? { yaw: game.player.vehicle.angle + lookOff, pitch: cs.pitch, chase: cs.chase } : cs;
  renderer.updateCamera(game, camState, dt, t, demo);
  renderer.draw(dt, t, !demo);
  if (mode === 'play' || mode === 'pause' || mode === 'end') hud.draw(game, renderer, camState.yaw, t, dt);
  else hud.clear();
}

// ---------- pornire ----------

function bindUi() {
  const sync = () => {
    sound.setEnabled(save.sound);
    sound.setMusic(save.music);
    hud.showFps = save.fps;
    renderer.fov = save.fov;
    writeSave(save);
  };
  const s1 = $<HTMLInputElement>('opt-sound'), m1 = $<HTMLInputElement>('opt-music');
  s1.checked = save.sound;
  m1.checked = save.music;
  s1.onchange = () => {
    save.sound = s1.checked;
    sync();
  };
  m1.onchange = () => {
    save.music = m1.checked;
    sync();
  };
  const s2 = $<HTMLInputElement>('opt-sound2'), m2 = $<HTMLInputElement>('opt-music2');
  s2.onchange = () => {
    save.sound = s2.checked;
    s1.checked = s2.checked;
    sync();
  };
  m2.onchange = () => {
    save.music = m2.checked;
    m1.checked = m2.checked;
    sync();
  };
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#diff button'))) {
    b.onclick = () => {
      save.difficulty = b.dataset.v as typeof save.difficulty;
      writeSave(save);
      renderDiff();
    };
  }
  // setări
  const renderQ = () => {
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#quality button'))) b.classList.toggle('on', b.dataset.v === save.quality);
  };
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#quality button'))) {
    b.onclick = () => {
      save.quality = b.dataset.v as typeof save.quality;
      renderer.setQuality(save.quality);
      renderQ();
      sync();
    };
  }
  const sens = $<HTMLInputElement>('opt-sens'), fov = $<HTMLInputElement>('opt-fov'), inv = $<HTMLInputElement>('opt-invert'), fps = $<HTMLInputElement>('opt-fps');
  sens.value = String(save.sens);
  fov.value = String(save.fov);
  inv.checked = save.invert;
  fps.checked = save.fps;
  sens.oninput = () => {
    save.sens = Number(sens.value);
    sync();
  };
  fov.oninput = () => {
    save.fov = Number(fov.value);
    sync();
  };
  inv.onchange = () => {
    save.invert = inv.checked;
    sync();
  };
  fps.onchange = () => {
    save.fps = fps.checked;
    sync();
  };
  renderQ();
  const openOpts = () => $('opts').classList.remove('hidden');
  $('b-opts').onclick = openOpts;
  $('b-opts2').onclick = openOpts;
  $('b-opts-close').onclick = () => $('opts').classList.add('hidden');
  $('b-full').onclick = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  $('b-help').onclick = () => $('help').classList.remove('hidden');
  $('b-help2').onclick = () => $('help').classList.remove('hidden');
  $('b-help-close').onclick = () => $('help').classList.add('hidden');
  $('b-resume').onclick = () => resume();
  $('b-restart').onclick = () => startMission(missionIdx);
  $('b-quit').onclick = () => toMenu();
  sync();
}

function progress(text: string, f: number) {
  $('load-text').textContent = text;
  $<HTMLDivElement>('load-fill').style.width = `${Math.round(f * 100)}%`;
}

function boot() {
  progress('Se generează insula...', 0.15);
  setTimeout(() => {
    world = generateWorld();
    progress('Se construiesc jungla și clădirile...', 0.45);
    setTimeout(() => {
      try {
        game = new Game(world, 1, 7);
        renderer = new Renderer3D(canvas, world, save.quality);
        renderer.fov = save.fov;
        hud = new Hud(hudCanvas, world);
        progress('Gata.', 1);
        makeDemo();
        bindUi();
        $('loading').classList.add('hidden');
        setMode('menu');
        (window as unknown as { __ur: unknown }).__ur = {
          get game() { return game; },
          renderer, startMission, world, cs,
          get mode() { return mode; },
        };
        requestAnimationFrame(frame);
      } catch (err) {
        console.error(err);
        progress('Browserul nu poate porni grafica 3D (WebGL). Încearcă alt browser.', 1);
      }
    }, 30);
  }, 30);
}

setTimeout(boot, 30);
