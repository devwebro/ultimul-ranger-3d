export const TILE = 32;
export const MAP = 200;
export const WORLD_PX = TILE * MAP;

export const T = {
  DEEP: 0,
  SHALLOW: 1,
  SAND: 2,
  GRASS: 3,
  TALLGRASS: 4,
  BUSH: 5,
  JUNGLE: 6,
  MUD: 7,
  ROAD: 8,
  FLOOR: 9,
  WALL: 10,
  ROCK: 11,
  CONCRETE: 12,
  FENCE: 13,
  BRIDGE: 14,
  FIELD: 15,
  RUIN: 16,
  STONE: 17,
} as const;

export interface TileProps {
  name: string;
  /** se poate merge pe jos */
  walk: boolean;
  /** vehicule de uscat */
  drive: boolean;
  /** barca */
  boat: boolean;
  /** multiplicator de viteză la mers */
  speed: number;
  /** opacitatea pentru linia de vedere (1 = blochează) */
  opacity: number;
  /** cât ascunde pe cine stă în ea (ghemuit) */
  cover: number;
  /** cât ascunde în picioare */
  coverStand: number;
  /** oprește gloanțele */
  solid: boolean;
  color: [number, number, number];
}

const P = (
  name: string,
  walk: boolean,
  drive: boolean,
  boat: boolean,
  speed: number,
  opacity: number,
  cover: number,
  coverStand: number,
  solid: boolean,
  color: [number, number, number],
): TileProps => ({ name, walk, drive, boat, speed, opacity, cover, coverStand, solid, color });

export const TP: TileProps[] = [
  P('apă adâncă', false, false, true, 0, 0, 0, 0, false, [22, 74, 92]),
  P('apă mică', true, true, true, 0.5, 0, 0.1, 0, false, [52, 118, 118]),
  P('nisip', true, true, false, 0.92, 0, 0, 0, false, [196, 178, 128]),
  P('iarbă', true, true, false, 1, 0, 0.12, 0, false, [86, 116, 52]),
  P('iarbă înaltă', true, true, false, 0.9, 0.06, 0.62, 0.3, false, [104, 124, 52]),
  P('tufiș', true, true, false, 0.72, 0.22, 0.88, 0.62, false, [52, 88, 38]),
  P('junglă deasă', true, false, false, 0.62, 0.3, 0.72, 0.5, false, [34, 66, 34]),
  P('noroi', true, true, false, 0.62, 0, 0.05, 0, false, [92, 76, 50]),
  P('drum', true, true, false, 1.06, 0, 0, 0, false, [146, 118, 82]),
  P('podea', true, false, false, 1, 0, 0.1, 0, false, [120, 92, 62]),
  P('zid', false, false, false, 0, 1, 0, 0, true, [70, 64, 58]),
  P('stâncă', false, false, false, 0, 1, 0, 0, true, [96, 96, 90]),
  P('beton', true, true, false, 1.04, 0, 0, 0, false, [128, 128, 120]),
  P('gard', false, false, false, 0, 0.05, 0, 0, false, [110, 110, 100]),
  P('pod', true, true, true, 1, 0, 0, 0, false, [124, 94, 60]),
  P('plantație', true, true, false, 0.85, 0.12, 0.55, 0.25, false, [90, 110, 44]),
  P('ruine', false, false, false, 0, 1, 0, 0, true, [118, 112, 92]),
  P('dale de piatră', true, false, false, 1, 0, 0.05, 0, false, [124, 118, 98]),
];

export const tileIndex = (tx: number, ty: number): number => ty * MAP + tx;
export const inMap = (tx: number, ty: number): boolean => tx >= 0 && ty >= 0 && tx < MAP && ty < MAP;
