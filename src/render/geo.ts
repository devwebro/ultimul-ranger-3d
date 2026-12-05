import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '../core/rng';

/** Utilitare de geometrie low-poly. */

export function box(cx: number, cy: number, cz: number, w: number, h: number, d: number, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(cx, cy, cz);
  return g;
}

export function cyl(cx: number, cy: number, cz: number, rTop: number, rBot: number, h: number, seg = 8, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.translate(cx, cy, cz);
  return g;
}

/** Coordonate de textură după poziția din lume (scale = metri pe repetiție). */
export function worldUV(g: THREE.BufferGeometry, scale = 2): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ny >= nx && ny >= nz) {
      u = x;
      v = z;
    } else if (nx >= nz) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u / scale;
    uv[i * 2 + 1] = v / scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Colorează toate vârfurile (pentru materiale cu vertexColors). */
export function paintGeo(g: THREE.BufferGeometry, c: THREE.Color | number, jitter = 0, seed = 0): THREE.BufferGeometry {
  const col = c instanceof THREE.Color ? c : new THREE.Color(c);
  const pos = g.getAttribute('position');
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = jitter ? 1 + (hash2(Math.floor(pos.getX(i) * 7), Math.floor(pos.getY(i) * 7 + pos.getZ(i) * 5), seed) - 0.5) * jitter : 1;
    arr[i * 3] = col.r * k;
    arr[i * 3 + 1] = col.g * k;
    arr[i * 3 + 2] = col.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Unește geometrii (le aduce la aceleași atribute). */
export function merge(list: THREE.BufferGeometry[], attrs: ('uv' | 'color')[] = ['uv']): THREE.BufferGeometry {
  const prepared = list.map((g0) => {
    let g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && !attrs.includes(name as 'uv' | 'color')) g.deleteAttribute(name);
    }
    if (attrs.includes('uv') && !g.getAttribute('uv')) g = worldUV(g);
    if (attrs.includes('color') && !g.getAttribute('color')) paintGeo(g, 0xffffff);
    return g;
  });
  const m = mergeGeometries(prepared, false);
  if (!m) throw new Error('merge a eșuat');
  return m;
}

/** Deformează vârfurile cu zgomot (pietre, tufișuri). */
export function lumpy(g: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  const off = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = key(x, y, z);
    let o = off.get(k);
    if (o === undefined) {
      o = 1 + (hash2(Math.round(x * 97), Math.round(y * 89 + z * 83), seed) - 0.5) * amount;
      off.set(k, o);
    }
    pos.setXYZ(i, x * o, y * o, z * o);
  }
  g.computeVertexNormals();
  return g;
}

/** Acoperiș în două ape peste un dreptunghi (creasta pe axa lungă). */
export function gableRoof(x0: number, z0: number, x1: number, z1: number, y: number, rise: number): { roof: THREE.BufferGeometry; ends: THREE.BufferGeometry } {
  const alongX = x1 - x0 >= z1 - z0;
  const P: number[] = [];
  const E: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], out: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  if (alongX) {
    const zm = (z0 + z1) / 2;
    // fețele înclinate
    quad([x0, y, z1], [x1, y, z1], [x1, y + rise, zm], [x0, y + rise, zm], P);
    quad([x1, y, z0], [x0, y, z0], [x0, y + rise, zm], [x1, y + rise, zm], P);
    E.push(x0, y, z0, x0, y, z1, x0, y + rise, zm);
    E.push(x1, y, z1, x1, y, z0, x1, y + rise, zm);
  } else {
    const xm = (x0 + x1) / 2;
    quad([x0, y, z0], [x0, y, z1], [xm, y + rise, z1], [xm, y + rise, z0], P);
    quad([x1, y, z1], [x1, y, z0], [xm, y + rise, z0], [xm, y + rise, z1], P);
    E.push(x1, y, z0, x0, y, z0, xm, y + rise, z0);
    E.push(x0, y, z1, x1, y, z1, xm, y + rise, z1);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  roof.computeVertexNormals();
  // UV pe pantă: u de-a lungul crestei, v în sus pe pantă
  const uv: number[] = [];
  for (let i = 0; i < P.length; i += 3) {
    const along = alongX ? P[i] : P[i + 2];
    const across = alongX ? Math.abs(P[i + 2] - (z0 + z1) / 2) : Math.abs(P[i] - (x0 + x1) / 2);
    uv.push(along / 2, -Math.hypot(across, P[i + 1] - y) / 2);
  }
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const ends = new THREE.BufferGeometry();
  ends.setAttribute('position', new THREE.Float32BufferAttribute(E, 3));
  ends.computeVertexNormals();
  worldUV(ends);
  return { roof, ends };
}

/** Planuri verticale încrucișate (iarbă, ferigi). Normalele în sus pentru lumină moale. */
export function crossCards(w: number, h: number, n = 3): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2, 0);
    g.rotateY((i / n) * Math.PI);
    parts.push(g);
  }
  const m = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  const nor = m.getAttribute('normal');
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
  return m;
}

/** Adaugă vântul în shader (vârfurile urcă proporțional cu înălțimea). */
export const windUniform = { value: 0 };
/** Umbra coaptă de sub coroane (o setează lumea 3D), folosită de plantele mici. */
export const aoUniform: { value: THREE.Texture | null } = { value: null };
export const AO_SIZE = 400;

export function addWind(mat: THREE.Material, strength: number, upNormals = false, shade = false) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniform;
    if (shade) {
      sh.uniforms.uAO = aoUniform;
      sh.vertexShader = 'uniform sampler2D uAO;\nvarying float vAO;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vAO = texture2D(uAO, vec2(instanceMatrix[3].x / ${AO_SIZE.toFixed(1)}, 1.0 - instanceMatrix[3].z / ${AO_SIZE.toFixed(1)})).r;
        #else
          vAO = 1.0;
        #endif`,
      );
      sh.fragmentShader = 'varying float vAO;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.4 + 0.6 * vAO;');
    }
    // plantele din planuri: normala rămâne în sus pe ambele fețe
    if (upNormals) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '').replace('normal = normal * faceDirection;', ''));
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 ip = instanceMatrix[3];
        float wh = max(position.y, 0.0) * ${strength.toFixed(4)};
        transformed.x += sin(uTime * 1.6 + ip.x * 0.37 + ip.z * 0.21) * wh;
        transformed.z += cos(uTime * 1.3 + ip.x * 0.23 + ip.z * 0.31) * wh * 0.7;
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => 'wind' + strength + (upNormals ? 'u' : '') + (shade ? 's' : '');
}
