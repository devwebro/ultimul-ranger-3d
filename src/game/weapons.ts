export type AmmoType = '9mm' | '556' | '762' | '12g' | 'arrow' | 'rocket';
export type WeaponId = 'knife' | 'pistol_s' | 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'bow' | 'lmg' | 'rpg' | 'mounted';
export type Slot = 'melee' | 'side' | 'main';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  slot: Slot;
  ammo: AmmoType | null;
  mag: number;
  /** focuri pe secundă */
  rate: number;
  reload: number;
  dmg: number;
  pellets: number;
  spread: number;
  speed: number;
  range: number;
  /** raza în care se aude focul */
  noise: number;
  auto: boolean;
  recoil: number;
  proj: 'bullet' | 'arrow' | 'rocket' | 'melee';
  /** lungimea desenată */
  len: number;
  /** cât încetinește purtătorul */
  weight: number;
  /** distanța la care camera privește înainte */
  look: number;
}

const W = (d: Omit<WeaponDef, 'weight' | 'look'> & Partial<Pick<WeaponDef, 'weight' | 'look'>>): WeaponDef => ({ weight: 1, look: 0.28, ...d });

const RAW: Record<WeaponId, WeaponDef> = {
  knife: W({ id: 'knife', name: 'Cuțit', slot: 'melee', ammo: null, mag: 0, rate: 2.4, reload: 0, dmg: 60, pellets: 1, spread: 0, speed: 0, range: 40, noise: 40, auto: false, recoil: 0, proj: 'melee', len: 8 }),
  pistol_s: W({ id: 'pistol_s', name: 'Pistol cu amortizor', slot: 'side', ammo: '9mm', mag: 12, rate: 3.2, reload: 1.4, dmg: 34, pellets: 1, spread: 0.035, speed: 1400, range: 560, noise: 110, auto: false, recoil: 0.05, proj: 'bullet', len: 15 }),
  pistol: W({ id: 'pistol', name: 'Pistol', slot: 'side', ammo: '9mm', mag: 15, rate: 4, reload: 1.3, dmg: 30, pellets: 1, spread: 0.045, speed: 1400, range: 560, noise: 650, auto: false, recoil: 0.06, proj: 'bullet', len: 12 }),
  smg: W({ id: 'smg', name: 'Pistol-mitralieră', slot: 'main', ammo: '9mm', mag: 30, rate: 11, reload: 1.8, dmg: 20, pellets: 1, spread: 0.085, speed: 1300, range: 520, noise: 620, auto: true, recoil: 0.04, proj: 'bullet', len: 18 }),
  rifle: W({ id: 'rifle', name: 'Pușcă de asalt', slot: 'main', ammo: '556', mag: 30, rate: 8.5, reload: 2.1, dmg: 32, pellets: 1, spread: 0.045, speed: 1700, range: 820, noise: 760, auto: true, recoil: 0.05, proj: 'bullet', len: 24, look: 0.33 }),
  shotgun: W({ id: 'shotgun', name: 'Pușcă cu alice', slot: 'main', ammo: '12g', mag: 6, rate: 1.25, reload: 2.5, dmg: 17, pellets: 8, spread: 0.2, speed: 1200, range: 340, noise: 720, auto: false, recoil: 0.14, proj: 'bullet', len: 22 }),
  sniper: W({ id: 'sniper', name: 'Pușcă cu lunetă', slot: 'main', ammo: '762', mag: 5, rate: 0.75, reload: 2.6, dmg: 150, pellets: 1, spread: 0.004, speed: 2800, range: 1500, noise: 1050, auto: false, recoil: 0.2, proj: 'bullet', len: 30, look: 0.6 }),
  bow: W({ id: 'bow', name: 'Arc', slot: 'main', ammo: 'arrow', mag: 1, rate: 1.1, reload: 0.55, dmg: 110, pellets: 1, spread: 0.012, speed: 950, range: 760, noise: 30, auto: false, recoil: 0, proj: 'arrow', len: 14, look: 0.4 }),
  lmg: W({ id: 'lmg', name: 'Mitralieră ușoară', slot: 'main', ammo: '762', mag: 100, rate: 10, reload: 3.6, dmg: 34, pellets: 1, spread: 0.075, speed: 1700, range: 860, noise: 900, auto: true, recoil: 0.06, proj: 'bullet', len: 28, weight: 0.86 }),
  rpg: W({ id: 'rpg', name: 'Lansator de rachete', slot: 'main', ammo: 'rocket', mag: 1, rate: 0.6, reload: 2.8, dmg: 170, pellets: 1, spread: 0.02, speed: 700, range: 950, noise: 1000, auto: false, recoil: 0.25, proj: 'rocket', len: 30, weight: 0.9, look: 0.4 }),
  mounted: W({ id: 'mounted', name: 'Mitralieră montată', slot: 'main', ammo: null, mag: 999, rate: 9, reload: 0, dmg: 26, pellets: 1, spread: 0.07, speed: 1800, range: 820, noise: 950, auto: true, recoil: 0.02, proj: 'bullet', len: 26 }),
};

/**
 * În 3D gloanțele zboară mai repede (o dală = 2 m) și bat ceva mai departe.
 * Rachetele rămân lente ca să se vadă.
 */
export const WEAPONS: Record<WeaponId, WeaponDef> = Object.fromEntries(
  Object.entries(RAW).map(([k, d]) => [
    k,
    {
      ...d,
      speed: d.proj === 'rocket' ? d.speed * 1.6 : d.proj === 'arrow' ? d.speed * 2.2 : d.speed * 3,
      range: d.proj === 'melee' ? d.range : d.range * 1.5,
    },
  ]),
) as Record<WeaponId, WeaponDef>;

export const AMMO_NAME: Record<AmmoType, string> = {
  '9mm': 'gloanțe 9 mm',
  '556': 'gloanțe 5,56',
  '762': 'gloanțe 7,62',
  '12g': 'cartușe',
  arrow: 'săgeți',
  rocket: 'rachete',
};

export const AMMO_MAX: Record<AmmoType, number> = {
  '9mm': 180,
  '556': 240,
  '762': 200,
  '12g': 48,
  arrow: 20,
  rocket: 6,
};
