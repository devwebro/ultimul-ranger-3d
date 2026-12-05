import type { Vec } from '../core/math';
import type { PropKind } from '../world/gen';
import type { AmmoType, Slot, WeaponId } from './weapons';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Input {
  /** mișcare relativă la privire (-1..1): mx = dreapta, my = -1 înainte */
  mx: number;
  my: number;
  /** direcția privirii: yaw în planul hărții (0 = est), pitch în sus pozitiv */
  yaw: number;
  pitch: number;
  /** ochire (clic dreapta) */
  aim: boolean;
  jump: boolean;
  fire: boolean;
  firePressed: boolean;
  reload: boolean;
  interact: boolean;
  knife: boolean;
  grenade: boolean;
  crouch: boolean;
  sprint: boolean;
  heal: boolean;
  brake: boolean;
  slot: Slot | null;
  cycle: number;
}

export const emptyInput = (): Input => ({
  mx: 0, my: 0, yaw: 0, pitch: 0, aim: false, jump: false, fire: false, firePressed: false, reload: false, interact: false,
  knife: false, grenade: false, crouch: false, sprint: false, heal: false, brake: false, slot: null, cycle: 0,
});

export interface Player {
  x: number;
  y: number;
  /** înălțimea tălpilor, în px */
  z: number;
  vz: number;
  onGround: boolean;
  pitch: number;
  /** cât de ochit e (0..1) */
  ads: number;
  /** recul de aplicat privirii (îl consumă interfața) */
  kick: number;
  r: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  armor: number;
  crouch: boolean;
  sprinting: boolean;
  moving: number;
  slot: Slot;
  side: WeaponId | null;
  main: WeaponId | null;
  mags: Partial<Record<WeaponId, number>>;
  ammo: Record<AmmoType, number>;
  grenades: number;
  charges: number;
  medkits: number;
  cooldown: number;
  reloadT: number;
  vehicle: Vehicle | null;
  lastLoudShot: number;
  cover: number;
  building: number;
  meleeT: number;
  stepT: number;
  walk: number;
  recoil: number;
  dead: boolean;
  hurtT: number;
  healT: number;
  items: string[];
}

export type AIState = 'idle' | 'patrol' | 'suspicious' | 'search' | 'combat' | 'flee' | 'alarm' | 'board';
export type EnemyKind = 'soldier' | 'gunner' | 'sniper' | 'officer' | 'dog' | 'boss';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  z: number;
  /** înălțimea peste teren (turnurile de pază) */
  zOff: number;
  r: number;
  angle: number;
  hp: number;
  maxHp: number;
  armor: number;
  weapon: WeaponId;
  mag: number;
  state: AIState;
  prevState: AIState;
  aware: number;
  lastKnown: Vec | null;
  lastSeenT: number;
  investigate: Vec | null;
  home: Vec;
  homeAngle: number;
  patrol: Vec[] | null;
  patrolIdx: number;
  path: Vec[] | null;
  pathIdx: number;
  pathT: number;
  pathGoal: Vec | null;
  cooldown: number;
  reloadT: number;
  burst: number;
  reactT: number;
  stateT: number;
  waitT: number;
  dead: boolean;
  deadT: number;
  bodyFound: boolean;
  vehicle: Vehicle | null;
  seat: 'driver' | 'gunner' | null;
  alarmT: number;
  tag: string | null;
  walk: number;
  moving: number;
  hitT: number;
  strafe: number;
  grenades: number;
  base: string | null;
  canSee: boolean;
  target: Vec3 | null;
  muzzleT: number;
  stuckT: number;
  lastPos: Vec;
  seesBodyCheckT: number;
}

export type AllyState = 'captive' | 'follow' | 'safe' | 'dead';

export interface Ally {
  id: number;
  x: number;
  y: number;
  z: number;
  r: number;
  angle: number;
  hp: number;
  maxHp: number;
  state: AllyState;
  path: Vec[] | null;
  pathIdx: number;
  pathT: number;
  walk: number;
  moving: number;
  cage: number;
  riding: Vehicle | null;
}

export type VehicleKind = 'jeep' | 'atv' | 'truck' | 'boat';

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  angle: number;
  vx: number;
  vy: number;
  speed: number;
  steer: number;
  throttle: number;
  hp: number;
  maxHp: number;
  driver: 'player' | Enemy | null;
  gunner: Enemy | null;
  route: Vec[] | null;
  routeIdx: number;
  loop: boolean;
  burnT: number;
  dead: boolean;
  tag: string | null;
  stuckT: number;
  reverseT: number;
  cargo: number;
  stopped: boolean;
  turretAngle: number;
  turretPitch: number;
  mountedCd: number;
  wheel: number;
  enemyOwned: boolean;
  hitT: number;
  skid: number;
  waitT: number;
}

export interface Prop {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  /** înălțimea obiectului (px), pentru gloanțe */
  h: number;
  r: number;
  hp: number;
  maxHp: number;
  solid: boolean;
  destructible: boolean;
  bulletProof: boolean;
  alive: boolean;
  tag: string | null;
  base: string | null;
  angle: number;
  planted: boolean;
  powered: boolean;
  hitT: number;
}

export type PickupKind = 'weapon' | 'ammo' | 'medkit' | 'armor' | 'grenade' | 'charge' | 'item' | 'arrow';

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  weapon?: WeaponId;
  ammoType?: AmmoType;
  amount: number;
  item?: string;
  label: string;
  t: number;
  dropped: boolean;
}

export interface Projectile {
  x: number;
  y: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  dmg: number;
  team: 'player' | 'enemy';
  life: number;
  kind: 'bullet' | 'arrow' | 'rocket' | 'grenade';
  weapon: WeaponId | 'grenade';
  traveled: number;
  range: number;
  owner: number;
  z: number;
  vz: number;
  fuse: number;
  silent: boolean;
}

export interface Charge {
  x: number;
  y: number;
  z: number;
  prop: number;
  t: number;
  armed: boolean;
}

export type GEvent =
  | { type: 'shot'; x: number; y: number; z: number; weapon: WeaponId; angle: number; pitch: number; team: 'player' | 'enemy'; owner: number }
  | { type: 'explosion'; x: number; y: number; z: number; r: number }
  | { type: 'hit'; x: number; y: number; z: number; angle: number; blood: boolean; player?: boolean; head?: boolean; fromPlayer?: boolean; kill?: boolean }
  | { type: 'impact'; x: number; y: number; z: number; angle: number; metal: boolean; water: boolean }
  | { type: 'death'; x: number; y: number; angle: number; dog: boolean; vehicle?: boolean }
  | { type: 'pickup'; label: string }
  | { type: 'msg'; text: string; tone: 'info' | 'radio' | 'warn' | 'good' }
  | { type: 'alarm'; on: boolean }
  | { type: 'objective'; text: string; done: boolean }
  | { type: 'enter'; kind: VehicleKind }
  | { type: 'exit' }
  | { type: 'reload'; weapon: WeaponId }
  | { type: 'empty' }
  | { type: 'melee'; x: number; y: number; kill: boolean }
  | { type: 'spotted'; x: number; y: number }
  | { type: 'step'; x: number; y: number; water: boolean }
  | { type: 'throw'; x: number; y: number }
  | { type: 'plant'; x: number; y: number }
  | { type: 'free'; x: number; y: number }
  | { type: 'vhit'; x: number; y: number }
  | { type: 'crash'; x: number; y: number; power: number }
  | { type: 'bark'; x: number; y: number }
  | { type: 'won' }
  | { type: 'lost'; reason: string };
