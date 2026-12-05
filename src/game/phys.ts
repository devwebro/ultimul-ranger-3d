import { M } from '../world/terrain';
import type { Enemy, Player, Vec3 } from './types';

/** Gravitația, în px/s². */
export const GRAV = 9.8 * M;
export const EYE_STAND = 1.62 * M;
export const EYE_CROUCH = 1.0 * M;
export const BODY_STAND = 1.8 * M;
export const BODY_CROUCH = 1.15 * M;

/** Înălțimea corpului unui inamic. */
export function enemyHeight(e: Enemy): number {
  if (e.kind === 'dog') return 0.75 * M;
  if (e.dead) return 0.45 * M;
  return (e.kind === 'boss' ? 1.9 : 1.8) * M;
}

/** Înălțimea ochilor eroului deasupra tălpilor. */
export function eyeHeight(p: Player): number {
  return p.crouch ? EYE_CROUCH : EYE_STAND;
}

/** Vectorul unitate al privirii (yaw, pitch). */
export function dir3(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: Math.cos(yaw) * c, y: Math.sin(yaw) * c, z: Math.sin(pitch) };
}
