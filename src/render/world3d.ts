import * as THREE from 'three';
import { hash2 } from '../core/rng';
import type { Building, World } from '../world/gen';
import { DECK, M } from '../world/terrain';
import { MAP, T, TILE } from '../world/tiles';
import { addWind, aoUniform, box, crossCards, cyl, gableRoof, lumpy, merge, paintGeo, worldUV } from './geo';
import * as TX from './tex';

/** O dală are 2 m. */
const TM = TILE / M;
const CH = 20;
const NCH = MAP / CH;

export interface Quality {
  /** distanța (m) până la care se văd iarba și ferigile */
  grass: number;
  /** distanța pentru tufișuri */
  bush: number;
  /** densitatea vegetației mici (0..1) */
  density: number;
  shadows: number;
  pixel: number;
  /** distanța de la care copacii trec pe modelul simplu */
  lod: number;
  /** post-procesare (bloom, culori) și eșantioane MSAA */
  post: boolean;
  msaa: number;
}

export const QUALITY: Record<'low' | 'medium' | 'high', Quality> = {
  low: { grass: 38, bush: 80, density: 0.5, shadows: 1024, pixel: 0.8, lod: 25, post: false, msaa: 0 },
  medium: { grass: 55, bush: 110, density: 0.8, shadows: 2048, pixel: 1, lod: 50, post: true, msaa: 2 },
  high: { grass: 75, bush: 160, density: 1, shadows: 2048, pixel: 1.5, lod: 90, post: true, msaa: 4 },
};

interface Chunk {
  cx: number;
  cz: number;
  trees: THREE.Object3D[];
  /** copacii văzuți de aproape (detaliați) și de departe (simpli) */
  hi: THREE.Object3D[];
  lo: THREE.Object3D[];
  bushes: THREE.Object3D[];
  small: THREE.Object3D[];
}

/** Culoare sRGB -> liniar. */
const C = (hex: number) => new THREE.Color(hex);

export class World3D {
  group = new THREE.Group();
  terrainMat: THREE.MeshLambertMaterial;
  water: THREE.Mesh;
  /** umbra de sub coroane, folosită și de vegetație */
  ao!: THREE.Texture;
  waterMat: THREE.ShaderMaterial;
  private chunks: Chunk[] = [];
  q: Quality;
  /** lumini statice (felinare, focuri) pentru grupul de lumini */
  constructor(public w: World, q: Quality) {
    this.q = q;
    this.terrainMat = this.buildTerrain();
    const { mesh, mat } = this.buildWater();
    this.water = mesh;
    this.waterMat = mat;
    this.buildBuildings();
    this.buildFences();
    this.buildBridges();
    this.buildRuins();
    this.buildVegetation();
  }

  // ---------- teren ----------

  private buildTerrain(): THREE.MeshLambertMaterial {
    const hf = this.w.hf;
    const detail = TX.detailTexture();
    const ground = TX.groundArray();
    const layers = TX.layerIdTexture(this.w);
    const marks = TX.markingsTexture(this.w);
    this.ao = TX.aoTexture(this.w);
    aoUniform.value = this.ao;
    const ao = this.ao;
    const rockL = TX.GROUND_LAYERS.indexOf('rock').toFixed(1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDetail = { value: detail };
      sh.uniforms.uGround = { value: ground };
      sh.uniforms.uLayer = { value: layers };
      sh.uniforms.uMarks = { value: marks };
      sh.uniforms.uAO = { value: ao };
      sh.vertexShader = 'varying vec3 vWP;\nvarying vec3 vWN;\n' + sh.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);',
      );
      sh.fragmentShader = `uniform sampler2D uDetail;
        uniform highp sampler2DArray uGround;
        uniform sampler2D uLayer;
        uniform sampler2D uMarks;
        uniform sampler2D uAO;
        varying vec3 vWP;
        varying vec3 vWN;
        float layerAt(vec2 t) { return floor(texture2D(uLayer, (t + 0.5) / ${MAP.toFixed(1)}).r * 255.0 + 0.5); }
        ` + sh.fragmentShader.replace(
        '#include <map_fragment>',
        `vec2 dn = texture2D(uDetail, vWP.xz * 0.093).rg - 0.5;
        vec2 tc = vWP.xz / ${TM.toFixed(1)} - 0.5 + dn * 0.85;
        vec2 i0 = floor(tc);
        vec2 f = smoothstep(0.18, 0.82, tc - i0);
        vec2 guv = vWP.xz * 0.31;
        vec3 c00 = texture(uGround, vec3(guv, layerAt(i0))).rgb;
        vec3 c10 = texture(uGround, vec3(guv, layerAt(i0 + vec2(1.0, 0.0)))).rgb;
        vec3 c01 = texture(uGround, vec3(guv, layerAt(i0 + vec2(0.0, 1.0)))).rgb;
        vec3 c11 = texture(uGround, vec3(guv, layerAt(i0 + vec2(1.0, 1.0)))).rgb;
        vec3 gcol = mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
        float macro = texture2D(uDetail, vWP.xz * 0.017).r;
        gcol *= 0.78 + macro * 0.5;
        float steep = 1.0 - smoothstep(0.6, 0.85, vWN.y);
        gcol = mix(gcol, texture(uGround, vec3(vec2(vWP.x + vWP.z, vWP.y) * 0.25, ${rockL})).rgb, steep);
        vec2 muv = vec2(vWP.x / ${(MAP * TM).toFixed(1)}, 1.0 - vWP.z / ${(MAP * TM).toFixed(1)});
        vec4 mk = texture2D(uMarks, muv);
        gcol = mix(gcol, mk.rgb, mk.a);
        float occ = texture2D(uAO, muv).r;
        gcol *= 0.3 + 0.7 * occ;
        float wet = 1.0 - smoothstep(-0.2, 0.45, vWP.y);
        gcol *= 1.0 - wet * 0.4;
        diffuseColor.rgb *= gcol;`,
      );
    };
    const V = MAP + 1;
    const hM = (vx: number, vy: number) => hf.v[Math.max(0, Math.min(MAP, vy)) * V + Math.max(0, Math.min(MAP, vx))] / M;
    const CS = 40;
    for (let cy = 0; cy < MAP / CS; cy++) for (let cx = 0; cx < MAP / CS; cx++) {
      const n = CS + 1;
      const pos = new Float32Array(n * n * 3);
      const nor = new Float32Array(n * n * 3);
      const uv = new Float32Array(n * n * 2);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const vx = cx * CS + i, vy = cy * CS + j;
        const k = j * n + i;
        pos[k * 3] = vx * TM;
        pos[k * 3 + 1] = hM(vx, vy);
        pos[k * 3 + 2] = vy * TM;
        const nx = -(hM(vx + 1, vy) - hM(vx - 1, vy)) / (2 * TM);
        const nz = -(hM(vx, vy + 1) - hM(vx, vy - 1)) / (2 * TM);
        const l = Math.hypot(nx, 1, nz);
        nor[k * 3] = nx / l;
        nor[k * 3 + 1] = 1 / l;
        nor[k * 3 + 2] = nz / l;
        uv[k * 2] = vx / MAP;
        uv[k * 2 + 1] = 1 - vy / MAP;
      }
      const idx: number[] = [];
      for (let j = 0; j < CS; j++) for (let i = 0; i < CS; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      this.group.add(m);
    }
    // fustă de jur împrejur (fundul mării)
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: C(0x2a4a48) }));
    skirt.position.set(MAP, -3.4, MAP);
    this.group.add(skirt);
    return mat;
  }

  // ---------- apa ----------

  private buildWater() {
    const hf = this.w.hf;
    // adâncimea apei într-o textură mică: culoarea și spuma depind de ea
    const V = MAP + 1;
    const data = new Uint8Array(V * V * 4);
    for (let i = 0; i < V * V; i++) {
      const d = Math.max(0, Math.min(1, -hf.v[i] / M / 2.4));
      data[i * 4] = Math.round(d * 255);
      data[i * 4 + 3] = 255;
    }
    const depthTex = new THREE.DataTexture(data, V, V, THREE.RGBAFormat);
    depthTex.magFilter = THREE.LinearFilter;
    depthTex.minFilter = THREE.LinearFilter;
    depthTex.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uDepth: { value: null },
          uNormal: { value: null },
          uDeep: { value: new THREE.Color(0x0d3c44) },
          uShallow: { value: new THREE.Color(0x3c8f86) },
          uSky: { value: new THREE.Color(0x9cc4cf) },
          uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
          uSunCol: { value: new THREE.Color(0xfff2d0) },
          uMap: { value: MAP * TM },
        },
      ]),
      vertexShader: `
        varying vec3 vW;
        #include <fog_pars_vertex>
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uDepth;
        uniform sampler2D uNormal;
        uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunCol;
        uniform float uMap;
        varying vec3 vW;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vW.xz;
          float t = uTime;
          vec2 uv = p / uMap;
          float depth = 1.0;
          if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) depth = texture2D(uDepth, vec2(uv.x, uv.y)).r;
          vec3 n1 = texture2D(uNormal, p * 0.045 + vec2(t * 0.011, t * 0.007)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormal, p * 0.11 - vec2(t * 0.009, -t * 0.014)).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(uNormal, p * 0.012 + vec2(t * 0.003, 0.0)).xyz * 2.0 - 1.0;
          vec3 n = normalize(vec3(n1.x + n2.x * 0.7 + n3.x * 1.2, 2.6, n1.y + n2.y * 0.7 + n3.y * 1.2));
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
          vec3 base = mix(uShallow, uDeep, smoothstep(0.05, 0.85, depth));
          vec3 col = mix(base, uSky, clamp(fres * 0.85 + 0.05, 0.0, 1.0));
          vec3 H = normalize(uSunDir + V);
          col += uSunCol * pow(max(dot(n, H), 0.0), 220.0) * 2.2;
          float foamBand = 1.0 - smoothstep(0.0, 0.09, depth);
          float wave = 0.5 + 0.5 * sin(depth * 70.0 - t * 2.2 + p.x * 0.3);
          col = mix(col, vec3(0.85, 0.9, 0.88), foamBand * wave * 0.55);
          float a = mix(0.55, 0.93, smoothstep(0.0, 0.6, depth));
          a = max(a, fres);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    mat.uniforms.uDepth.value = depthTex;
    mat.uniforms.uNormal.value = TX.waterNormalTexture();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), mat);
    mesh.position.set(MAP, 0, MAP);
    mesh.renderOrder = 2;
    this.group.add(mesh);
    return { mesh, mat };
  }

  // ---------- clădiri ----------

  private buildBuildings() {
    const w = this.w;
    const hf = w.hf;
    const wallGeos: Record<string, THREE.BufferGeometry[]> = { concrete: [], plaster: [], metal: [], wood: [] };
    const roofGeos: Record<string, THREE.BufferGeometry[]> = { thatch: [], metal: [], concrete: [], tile: [] };
    const floorGeos: THREE.BufferGeometry[] = [];
    const glass: THREE.BufferGeometry[] = [];
    const wallKind = (b: Building) => (b.roof === 'thatch' ? (b.name === 'Ascunzătoare' ? 'wood' : 'plaster') : b.roof === 'tile' ? 'plaster' : b.roof);
    const wallH = (b: Building) => {
      if (b.name === 'Hangar') return 7.5;
      if (b.name === 'Turnul de control') return 8;
      if (b.name === 'Cartierul general') return 4.4;
      if (b.name === 'Buncăr') return 2.9;
      if (b.roof === 'thatch') return 2.7;
      if (b.name === 'Barăci') return 3.2;
      return 3.4;
    };
    for (const b of w.buildings) {
      // podeaua la înălțimea medie a terenului
      let s = 0, n = 0;
      for (let ty = b.y; ty < b.y + b.h; ty++) for (let tx = b.x; tx < b.x + b.w; tx++) {
        s += hf.terrain((tx + 0.5) * TILE, (ty + 0.5) * TILE);
        n++;
      }
      const y0 = s / n / M;
      const H = wallH(b);
      const kind = wallKind(b);
      const list = wallGeos[kind];
      for (let ty = b.y; ty < b.y + b.h; ty++) for (let tx = b.x; tx < b.x + b.w; tx++) {
        const t = w.tiles[ty * MAP + tx];
        const cx = (tx + 0.5) * TM, cz = (ty + 0.5) * TM;
        const edge = tx === b.x || ty === b.y || tx === b.x + b.w - 1 || ty === b.y + b.h - 1;
        if (t === T.WALL) {
          list.push(box(cx, y0 - 0.6 + (H + 0.6) / 2, cz, TM, H + 0.6, TM));
          // ferestre pe fețele exterioare, din două în două dale
          const corner = (tx === b.x || tx === b.x + b.w - 1) && (ty === b.y || ty === b.y + b.h - 1);
          if (edge && !corner && (tx + ty) % 2 === 0 && b.name !== 'Buncăr' && b.name !== 'Hangar') {
            const wy = y0 + Math.min(1.5, H * 0.5);
            const wh = b.roof === 'thatch' ? 0.6 : 0.9;
            if (ty === b.y) glass.push(box(cx, wy, cz - TM / 2 - 0.02, 1.0, wh, 0.06));
            if (ty === b.y + b.h - 1) glass.push(box(cx, wy, cz + TM / 2 + 0.02, 1.0, wh, 0.06));
            if (tx === b.x) glass.push(box(cx - TM / 2 - 0.02, wy, cz, 0.06, wh, 1.0));
            if (tx === b.x + b.w - 1) glass.push(box(cx + TM / 2 + 0.02, wy, cz, 0.06, wh, 1.0));
          }
          if (b.name === 'Turnul de control' && edge) glass.push(box(cx, y0 + H - 1.6, cz, TM + 0.08, 1.2, TM + 0.08));
        } else if (edge && t === T.FLOOR) {
          // ușă: buiandrug deasupra golului
          const dh = b.name === 'Hangar' ? 5.5 : 2.3;
          list.push(box(cx, y0 + dh + (H - dh) / 2, cz, TM, H - dh, TM));
        }
      }
      // podea
      floorGeos.push(box((b.x + b.w / 2) * TM, y0 - 0.25, (b.y + b.h / 2) * TM, b.w * TM - 0.02, 0.6, b.h * TM - 0.02));
      // acoperiș
      const x0 = b.x * TM - 0.35, z0 = b.y * TM - 0.35, x1 = (b.x + b.w) * TM + 0.35, z1 = (b.y + b.h) * TM + 0.35;
      const top = y0 + H;
      if (b.roof === 'concrete') {
        roofGeos.concrete.push(box((x0 + x1) / 2, top + 0.15, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0));
        // parapet
        const pw = 0.25;
        roofGeos.concrete.push(box((x0 + x1) / 2, top + 0.55, z0 + pw / 2, x1 - x0, 0.5, pw));
        roofGeos.concrete.push(box((x0 + x1) / 2, top + 0.55, z1 - pw / 2, x1 - x0, 0.5, pw));
        roofGeos.concrete.push(box(x0 + pw / 2, top + 0.55, (z0 + z1) / 2, pw, 0.5, z1 - z0));
        roofGeos.concrete.push(box(x1 - pw / 2, top + 0.55, (z0 + z1) / 2, pw, 0.5, z1 - z0));
      } else {
        const span = Math.min(x1 - x0, z1 - z0);
        const rise = b.roof === 'thatch' ? span * 0.55 : b.roof === 'tile' ? span * 0.4 : span * 0.18;
        const { roof, ends } = gableRoof(x0, z0, x1, z1, top, rise);
        roofGeos[b.roof].push(roof);
        list.push(ends);
      }
    }
    const tex = {
      concrete: TX.wallTexture('concrete'),
      plaster: TX.wallTexture('plaster'),
      metal: TX.wallTexture('metal'),
      wood: TX.wallTexture('wood'),
    };
    for (const [k, list] of Object.entries(wallGeos)) {
      if (!list.length) continue;
      const g = merge(list.map((x) => (x.getAttribute('uv') && x.index === null ? x : worldUV(x.index ? x.toNonIndexed() : x, k === 'metal' ? 3 : 2.5))));
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex[k as keyof typeof tex], side: THREE.DoubleSide }));
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    const rtex = { thatch: TX.roofTexture('thatch'), metal: TX.roofTexture('metal'), concrete: TX.roofTexture('concrete'), tile: TX.roofTexture('tile') };
    for (const [k, list] of Object.entries(roofGeos)) {
      if (!list.length) continue;
      const g = merge(list.map((x) => (x.index ? worldUV(x.toNonIndexed(), 3) : x)));
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: rtex[k as keyof typeof rtex], side: THREE.DoubleSide }));
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    const floor = new THREE.Mesh(merge(floorGeos.map((x) => worldUV(x.toNonIndexed(), 2))), new THREE.MeshLambertMaterial({ map: TX.wallTexture('wood') }));
    floor.receiveShadow = true;
    this.group.add(floor);
    if (glass.length) {
      const gm = new THREE.Mesh(merge(glass), new THREE.MeshPhongMaterial({ color: C(0x1d2a2c), specular: C(0x99aaaa), shininess: 80 }));
      this.group.add(gm);
    }
  }

  // ---------- garduri ----------

  private buildFences() {
    const w = this.w;
    const hf = w.hf;
    const panels: THREE.BufferGeometry[] = [];
    const posts: THREE.BufferGeometry[] = [];
    const isF = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP && y < MAP && w.tiles[y * MAP + x] === T.FENCE;
    for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
      if (!isF(tx, ty)) continue;
      const cx = (tx + 0.5) * TM, cz = (ty + 0.5) * TM;
      const y = hf.terrain((tx + 0.5) * TILE, (ty + 0.5) * TILE) / M;
      posts.push(cyl(cx, y + 1.2, cz, 0.06, 0.07, 2.6, 5));
      for (const [ox, oy] of [[1, 0], [0, 1]]) {
        if (!isF(tx + ox, ty + oy)) continue;
        const y2 = hf.terrain((tx + ox + 0.5) * TILE, (ty + oy + 0.5) * TILE) / M;
        const g = new THREE.PlaneGeometry(TM, 2.2);
        g.translate(0, 1.15, 0);
        if (oy) g.rotateY(Math.PI / 2);
        g.translate(cx + (ox * TM) / 2, (y + y2) / 2, cz + (oy * TM) / 2);
        panels.push(g);
        // sârmă ghimpată sus
        posts.push(box(cx + (ox * TM) / 2, (y + y2) / 2 + 2.3, cz + (oy * TM) / 2, ox ? TM : 0.03, 0.03, oy ? TM : 0.03));
      }
    }
    if (panels.length) {
      const m = new THREE.Mesh(merge(panels), new THREE.MeshLambertMaterial({ map: TX.chainTexture(), alphaTest: 0.4, side: THREE.DoubleSide, transparent: false }));
      (m.material as THREE.MeshLambertMaterial).map!.repeat.set(2, 2);
      this.group.add(m);
    }
    if (posts.length) {
      const m = new THREE.Mesh(merge(posts), new THREE.MeshLambertMaterial({ color: C(0x6e6e66) }));
      m.castShadow = true;
      this.group.add(m);
    }
  }

  // ---------- poduri și debarcader ----------

  private buildBridges() {
    const w = this.w;
    const deck: THREE.BufferGeometry[] = [];
    const wood: THREE.BufferGeometry[] = [];
    const isB = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP && y < MAP && w.tiles[y * MAP + x] === T.BRIDGE;
    const isLand = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
      const t = w.tiles[y * MAP + x];
      return t !== T.DEEP && t !== T.SHALLOW && t !== T.BRIDGE;
    };
    const top = DECK / M;
    for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
      if (!isB(tx, ty)) continue;
      const cx = (tx + 0.5) * TM, cz = (ty + 0.5) * TM;
      deck.push(box(cx, top - 0.15, cz, TM, 0.3, TM));
      if ((tx + ty) % 2 === 0) wood.push(box(cx, top - 1.8, cz, 0.3, 3.4, 0.3));
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = tx + ox, ny = ty + oy;
        if (isB(nx, ny) || isLand(nx, ny)) continue;
        // balustradă pe marginea dinspre apă
        wood.push(box(cx + (ox * TM) / 2 * 0.92, top + 0.5, cz + (oy * TM) / 2 * 0.92, ox ? 0.12 : TM, 0.1, oy ? 0.12 : TM));
        wood.push(box(cx + (ox * TM) / 2 * 0.92, top + 0.25, cz + (oy * TM) / 2 * 0.92, 0.12, 0.5, 0.12));
      }
    }
    if (!deck.length) return;
    const wt = TX.wallTexture('wood');
    const m = new THREE.Mesh(merge(deck.map((g) => worldUV(g.toNonIndexed(), 2))), new THREE.MeshLambertMaterial({ map: wt }));
    m.receiveShadow = m.castShadow = true;
    this.group.add(m);
    const m2 = new THREE.Mesh(merge(wood.map((g) => worldUV(g.toNonIndexed(), 2))), new THREE.MeshLambertMaterial({ map: wt, color: C(0xa08870) }));
    m2.castShadow = true;
    this.group.add(m2);
  }

  // ---------- ruine ----------

  private buildRuins() {
    const w = this.w;
    const hf = w.hf;
    const blocks: THREE.BufferGeometry[] = [];
    for (let ty = 0; ty < MAP; ty++) for (let tx = 0; tx < MAP; tx++) {
      if (w.tiles[ty * MAP + tx] !== T.RUIN) continue;
      const cx = (tx + 0.5) * TM, cz = (ty + 0.5) * TM;
      const y = hf.terrain((tx + 0.5) * TILE, (ty + 0.5) * TILE) / M;
      const h = 1.6 + hash2(tx, ty, 91) * 2.4;
      blocks.push(box(cx, y + h / 2 - 0.3, cz, TM * 0.95, h, TM * 0.95, (hash2(tx, ty, 92) - 0.5) * 0.15));
      if (hash2(tx, ty, 93) < 0.5) blocks.push(box(cx + 0.2, y + h + 0.2, cz - 0.1, TM * 0.7, 0.5, TM * 0.7, hash2(tx, ty, 94)));
      // bucăți căzute
      if (hash2(tx, ty, 95) < 0.6) blocks.push(box(cx + (hash2(tx, ty, 96) - 0.5) * 3, y + 0.25, cz + 1.2, 0.8, 0.5, 0.6, hash2(tx, ty, 97) * 3));
    }
    if (!blocks.length) return;
    const m = new THREE.Mesh(merge(blocks.map((g) => worldUV(g.toNonIndexed(), 2))), new THREE.MeshLambertMaterial({ map: TX.wallTexture('stone'), color: C(0xc8c2a6) }));
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
  }

  // ---------- vegetație ----------

  private buildVegetation() {
    const w = this.w;
    const hf = w.hf;
    const q = this.q;
    // geometrii
    const broad = [this.broadTree(0, 'core'), this.broadTree(1, 'core')];
    const broadLo = [this.broadTree(0, 'lo'), this.broadTree(1, 'lo')];
    const cards = [this.broadCards(0), this.broadCards(1)];
    const palm = this.palmTree();
    const fronds = this.palmFronds();
    const cardMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: TX.leafCardTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
    addWind(cardMat, 0.014, true);
    const frondMat = new THREE.MeshLambertMaterial({ map: TX.frondTexture(), alphaTest: 0.4, side: THREE.DoubleSide });
    addWind(frondMat, 0.03);
    const bush = this.bushGeo();
    const rock = this.rockGeo();
    const grass = crossCards(1.3, 1.05, 3);
    const tuft = crossCards(0.7, 0.42, 2);
    const fern = crossCards(1.6, 1.2, 3);
    const crop = crossCards(0.9, 1.7, 2);
    const leafTex = TX.leafTexture();
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex });
    addWind(treeMat, 0.012);
    const palmMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    addWind(palmMat, 0.02);
    const bushMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex, flatShading: true });
    addWind(bushMat, 0.03, false, true);
    const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, map: TX.detailTexture() });
    rockMat.color.setScalar(2.1);
    const grassMat = new THREE.MeshLambertMaterial({ map: TX.grassTexture([112, 138, 58], true), alphaTest: 0.45, side: THREE.DoubleSide });
    addWind(grassMat, 0.09, true, true);
    const tuftMat = new THREE.MeshLambertMaterial({ map: TX.grassTexture([104, 132, 56]), alphaTest: 0.45, side: THREE.DoubleSide });
    addWind(tuftMat, 0.1, true, true);
    const fernMat = new THREE.MeshLambertMaterial({ map: TX.fernTexture(), alphaTest: 0.4, side: THREE.DoubleSide });
    addWind(fernMat, 0.06, true, true);
    const cropMat = new THREE.MeshLambertMaterial({ map: TX.grassTexture([150, 150, 60], true), alphaTest: 0.45, side: THREE.DoubleSide });
    addWind(cropMat, 0.07, true, true);

    type Inst = { x: number; y: number; z: number; s: number; sy: number; r: number; c: number };
    const lists = () => ({
      broad0: [] as Inst[], broad1: [] as Inst[], palm: [] as Inst[], bush: [] as Inst[], rock: [] as Inst[],
      grass: [] as Inst[], tuft: [] as Inst[], fern: [] as Inst[], crop: [] as Inst[],
    });
    const per: ReturnType<typeof lists>[] = [];
    for (let i = 0; i < NCH * NCH; i++) per.push(lists());
    const chunkOf = (xm: number, zm: number) => {
      const cx = Math.min(NCH - 1, Math.max(0, Math.floor(xm / TM / CH)));
      const cz = Math.min(NCH - 1, Math.max(0, Math.floor(zm / TM / CH)));
      return per[cz * NCH + cx];
    };
    const add = (key: keyof ReturnType<typeof lists>, xp: number, yp: number, s: number, sy: number, r: number, c: number, sink = 0) => {
      const xm = xp / M, zm = yp / M;
      const y = hf.terrain(xp, yp) / M - sink;
      chunkOf(xm, zm)[key].push({ x: xm, y, z: zm, s, sy, r, c });
    };
    for (const t of w.trees) {
      if (t.kind === 'palm') add('palm', t.x, t.y, t.r / 46, t.r / 46 * (0.9 + (t.variant % 3) * 0.1), t.rot, hash2(t.variant, 3, 7), 0.1);
      else add(t.variant % 2 ? 'broad1' : 'broad0', t.x, t.y, t.r / 62, (t.r / 62) * (0.85 + (t.variant % 3) * 0.12), t.rot, hash2(t.variant, 4, 7), 0.1);
    }
    const dens = q.density;
    for (let ty = 1; ty < MAP - 1; ty++) for (let tx = 1; tx < MAP - 1; tx++) {
      const t = w.tiles[ty * MAP + tx];
      const h = (k: number) => hash2(tx, ty, 500 + k);
      const P = (k: number) => ({ x: (tx + 0.12 + h(k) * 0.76) * TILE, y: (ty + 0.12 + h(k + 50) * 0.76) * TILE });
      if (w.buildingAt[ty * MAP + tx]) continue;
      switch (t) {
        case T.BUSH: {
          const n = h(1) < 0.5 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const p = P(10 + i);
            add('bush', p.x, p.y, 0.85 + h(20 + i) * 0.55, 0.8 + h(30 + i) * 0.5, h(40 + i) * 6.28, h(45 + i), 0.15);
          }
          if (h(2) < 0.5 * dens) {
            const p = P(60);
            add('fern', p.x, p.y, 0.8 + h(61) * 0.4, 0.8 + h(62) * 0.4, h(63) * 6.28, h(64));
          }
          break;
        }
        case T.JUNGLE: {
          if (h(1) < 0.75) {
            const p = P(10);
            add('bush', p.x, p.y, 1.0 + h(20) * 0.7, 0.9 + h(30) * 0.6, h(40) * 6.28, h(45) * 0.6, 0.2);
          }
          const nf = Math.round(2 * dens + h(3));
          for (let i = 0; i < nf; i++) {
            const p = P(70 + i);
            add('fern', p.x, p.y, 0.9 + h(71 + i) * 0.6, 0.9 + h(72 + i) * 0.5, h(73 + i) * 6.28, h(74 + i));
          }
          break;
        }
        case T.TALLGRASS: {
          const n = Math.round(3 * dens);
          for (let i = 0; i < n; i++) {
            const p = P(80 + i);
            add('grass', p.x, p.y, 0.9 + h(81 + i) * 0.4, 0.8 + h(82 + i) * 0.45, h(83 + i) * 6.28, h(84 + i));
          }
          break;
        }
        case T.FIELD: {
          for (let i = 0; i < 4; i++) {
            const p = { x: (tx + 0.25 + (i % 2) * 0.5) * TILE, y: (ty + 0.25 + Math.floor(i / 2) * 0.5) * TILE };
            add('crop', p.x, p.y, 0.9 + h(90 + i) * 0.3, 0.85 + h(91 + i) * 0.3, h(92 + i) * 6.28, h(93 + i));
          }
          break;
        }
        case T.GRASS: {
          if (h(1) < 0.45 * dens) {
            const p = P(100);
            add('tuft', p.x, p.y, 0.8 + h(101) * 0.6, 0.8 + h(102) * 0.6, h(103) * 6.28, h(104));
          }
          break;
        }
        case T.MUD: {
          if (h(1) < 0.4) {
            const p = P(110);
            add('grass', p.x, p.y, 0.8, 1.1 + h(111) * 0.4, h(112) * 6.28, 0.2);
          }
          break;
        }
        case T.ROCK: {
          const p = P(120);
          add('rock', p.x, p.y, 1.25 + h(121) * 0.5, 1.3 + h(122) * 1.4, h(123) * 6.28, h(124), 0.3);
          if (h(125) < 0.5) {
            const p2 = P(126);
            add('rock', p2.x, p2.y, 0.6 + h(127) * 0.4, 0.6 + h(128) * 0.5, h(129) * 6.28, h(130), 0.1);
          }
          break;
        }
      }
    }
    const mats: Record<string, THREE.Material> = { broad0: treeMat, broad1: treeMat, palm: palmMat, bush: bushMat, rock: rockMat, grass: grassMat, tuft: tuftMat, fern: fernMat, crop: cropMat };
    const geos: Record<string, THREE.BufferGeometry> = { broad0: broad[0], broad1: broad[1], palm, bush, rock, grass, tuft, fern, crop };
    const tint: Record<string, [number, number]> = { broad0: [0.85, 1.15], broad1: [0.85, 1.15], palm: [0.85, 1.12], bush: [0.75, 1.2], rock: [0.8, 1.15], grass: [0.75, 1.2], tuft: [0.75, 1.2], fern: [0.7, 1.25], crop: [0.85, 1.1] };
    const m4 = new THREE.Matrix4(), qu = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
      const L = per[cz * NCH + cx];
      const ch: Chunk = { cx: (cx + 0.5) * CH * TM, cz: (cz + 0.5) * CH * TM, trees: [], hi: [], lo: [], bushes: [], small: [] };
      for (const key of Object.keys(L) as (keyof typeof L)[]) {
        const arr = L[key];
        if (!arr.length) continue;
        const im = new THREE.InstancedMesh(geos[key], mats[key], arr.length);
        arr.forEach((it, i) => {
          qu.setFromAxisAngle(up, it.r);
          sc.set(it.s, it.sy, it.s);
          ps.set(it.x, it.y, it.z);
          m4.compose(ps, qu, sc);
          im.setMatrixAt(i, m4);
          const [a, b] = tint[key];
          const k = a + (b - a) * it.c;
          col.setRGB(k, k * (0.96 + it.c * 0.08), k * 0.92);
          im.setColorAt(i, col);
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        const big = key === 'broad0' || key === 'broad1' || key === 'palm' || key === 'rock';
        im.castShadow = big || key === 'bush';
        im.receiveShadow = true;
        const twin = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean) => {
          const o = new THREE.InstancedMesh(geo, mat, arr.length);
          o.instanceMatrix.copy(im.instanceMatrix);
          if (im.instanceColor) o.instanceColor = new THREE.InstancedBufferAttribute(im.instanceColor.array.slice() as Float32Array, 3);
          o.computeBoundingSphere();
          o.castShadow = shadow;
          o.receiveShadow = true;
          this.group.add(o);
          return o;
        };
        if (key === 'palm') ch.trees.push(twin(fronds, frondMat, true));
        if (key === 'broad0' || key === 'broad1') {
          ch.hi.push(im);
          ch.hi.push(twin(cards[key === 'broad0' ? 0 : 1], cardMat, false));
          const lo = new THREE.InstancedMesh(broadLo[key === 'broad0' ? 0 : 1], treeMat, arr.length);
          lo.instanceMatrix.copy(im.instanceMatrix);
          if (im.instanceColor) lo.instanceColor = new THREE.InstancedBufferAttribute(im.instanceColor.array.slice() as Float32Array, 3);
          lo.computeBoundingSphere();
          lo.castShadow = true;
          lo.receiveShadow = true;
          ch.lo.push(lo);
          this.group.add(lo);
        } else if (big) ch.trees.push(im);
        else if (key === 'bush') ch.bushes.push(im);
        else ch.small.push(im);
        this.group.add(im);
      }
      this.chunks.push(ch);
    }
  }

  private blobs(v: number, trunkH: number): number[][] {
    return v
      ? [[0, trunkH + 1.2, 0, 3.2], [2.2, trunkH + 0.2, 0.6, 2.4], [-1.8, trunkH + 0.4, -1.2, 2.5], [0.4, trunkH + 0.3, 2.2, 2.2], [-0.6, trunkH + 2.6, -0.4, 2.1]]
      : [[0, trunkH + 0.9, 0, 2.6], [1.7, trunkH + 0.1, 0.4, 2.0], [-1.4, trunkH + 0.3, -0.9, 2.1], [0.2, trunkH + 2.0, 0.3, 1.8]];
  }

  /** Copac lat: lemnul și miezul coroanei (core) sau varianta simplă pentru departe (lo). */
  private broadTree(v: number, mode: 'core' | 'lo'): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const trunkH = v ? 9 : 6.5;
    const trunk = cyl(0, trunkH / 2, 0, 0.26, 0.42, trunkH, mode === 'lo' ? 5 : 8);
    paintGeo(trunk, C(0x5a4a38), 0.2, 3);
    parts.push(trunk);
    if (mode === 'core') {
      for (let i = 0; i < 4; i++) {
        const r = box(0, 0.3, 0, 0.18, 0.7, 1.3, (i / 4) * Math.PI * 2 + 0.4);
        r.translate(Math.cos((i / 4) * Math.PI * 2 + 0.4) * 0.4, 0, -Math.sin((i / 4) * Math.PI * 2 + 0.4) * 0.4);
        paintGeo(r, C(0x4d3f30), 0.2, 4);
        parts.push(r);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + v;
        const br = cyl(0, 1.3, 0, 0.07, 0.14, 2.8, 5);
        br.rotateZ(0.85);
        br.rotateY(a);
        br.translate(0, trunkH - 1.8 + (i % 2) * 0.6, 0);
        paintGeo(br, C(0x584634), 0.2, 5);
        parts.push(br);
      }
    }
    const blobs = this.blobs(v, trunkH);
    const greens = mode === 'core' ? [0x3a5e2a, 0x41682e, 0x355626, 0x47702f] : [0x2f5a26, 0x3a6a2a, 0x2a4f22, 0x45752e];
    blobs.forEach(([x, y, z, r], i) => {
      const g = new THREE.IcosahedronGeometry(r * (mode === 'core' ? 0.6 : 1), mode === 'core' ? 1 : 0);
      lumpy(g, 0.35, 10 + i + v * 7);
      g.scale(1, 0.72, 1);
      g.translate(x, y, z);
      paintGeo(g, C(greens[(i + v) % greens.length]), 0.25, 20 + i);
      parts.push(g);
      // liane atârnate de la coroană
      if (mode === 'core' && (v === 1 || i % 2 === 0)) {
        for (let k = 0; k < 2; k++) {
          const ang = hash2(i, k, 77 + v) * Math.PI * 2;
          const L = 2.5 + hash2(i, k, 78 + v) * 4;
          const vx = x + Math.cos(ang) * r * 0.6, vz = z + Math.sin(ang) * r * 0.6;
          const vine = box(vx, y - r * 0.4 - L / 2, vz, 0.05, L, 0.05, ang);
          paintGeo(vine, C(0x3a5a26), 0.2, 80 + k);
          parts.push(vine);
        }
      }
    });
    return merge(parts, ['uv', 'color']);
  }

  /** Frunzișul: planuri texturate cu frunze, așezate pe suprafața coroanei, cu normale rotunjite. */
  private broadCards(v: number): THREE.BufferGeometry {
    const trunkH = v ? 9 : 6.5;
    const P: number[] = [], N: number[] = [], U: number[] = [], Cc: number[] = [];
    const corner = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, -0.5, 0, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), tmp = new THREE.Vector3(), nrm = new THREE.Vector3();
    let seed = 0;
    for (const [bx, by, bz, r] of this.blobs(v, trunkH)) {
      const n = Math.round(r * 7);
      for (let i = 0; i < n; i++) {
        seed++;
        const h = (k: number) => hash2(seed, k, 300 + v * 17);
        const u = h(1) * 2 - 1, th = h(2) * Math.PI * 2;
        const rr = Math.sqrt(1 - u * u);
        const d = 0.55 + h(3) * 0.45;
        p.set(bx + Math.cos(th) * rr * r * d, by + u * r * 0.72 * d, bz + Math.sin(th) * rr * r * d);
        e.set(h(4) * Math.PI, h(5) * Math.PI * 2, h(6) * Math.PI);
        q.setFromEuler(e);
        const size = r * (0.75 + h(7) * 0.45);
        m.compose(p, q, new THREE.Vector3(size, size, size));
        const lift = 0.55 + 0.45 * ((p.y - (by - r)) / (2 * r));
        for (const [cx, cy, uu, vv] of corner) {
          tmp.set(cx, cy, 0).applyMatrix4(m);
          P.push(tmp.x, tmp.y, tmp.z);
          nrm.set(tmp.x - bx, (tmp.y - by) * 1.3 + r * 0.4, tmp.z - bz).normalize();
          N.push(nrm.x, nrm.y, nrm.z);
          U.push(uu, vv);
          const k = (0.62 + lift * 0.5) * (0.85 + h(8) * 0.3);
          Cc.push(0.32 * k, 0.5 * k, 0.2 * k);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
    return g;
  }

  private palmTop(): { x: number; y: number } {
    return { x: 1.6, y: 8.5 };
  }

  private palmTree(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const segs = 8;
    let x = 0, y = 0;
    const H = 8.5;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const x1 = Math.pow(t1, 2) * 1.6, y1 = t1 * H;
      const len = Math.hypot(x1 - x, y1 - y);
      const g = cyl(0, len / 2, 0, 0.19 - t1 * 0.05, 0.24 - t0 * 0.05, len, 7);
      g.rotateZ(-Math.atan2(x1 - x, y1 - y));
      g.translate(x, y, 0);
      paintGeo(g, C(i % 2 ? 0x7a6650 : 0x6c5a46), 0.12, 30 + i);
      parts.push(g);
      // inelele trunchiului
      const ring = cyl(0, 0, 0, 0.25 - t1 * 0.05, 0.25 - t1 * 0.05, 0.08, 7);
      ring.translate(x1, y1, 0);
      paintGeo(ring, C(0x5a4a3a), 0.1, 50 + i);
      parts.push(ring);
      x = x1;
      y = y1;
    }
    for (let i = 0; i < 4; i++) {
      const c = new THREE.IcosahedronGeometry(0.17, 1);
      c.translate(x + Math.cos(i * 1.6) * 0.25, y - 0.3, Math.sin(i * 1.6) * 0.25);
      paintGeo(c, C(0x5a4422));
      parts.push(c);
    }
    return merge(parts, ['color']);
  }

  /** Frunzele palmierului, cu textura de foliole. */
  private palmFronds(): THREE.BufferGeometry {
    const top = this.palmTop();
    const P: number[] = [], U: number[] = [];
    const N = 11;
    for (let f = 0; f < N; f++) {
      const a = (f / N) * Math.PI * 2 + 0.3;
      const L = 4.0 + hash2(f, 1, 610) * 1.2, S = 7;
      const droop = 2.2 + hash2(f, 2, 610) * 1.4;
      const tilt = hash2(f, 3, 610) * 0.6;
      const pt = (t: number) => ({ x: t * L, y: Math.sin(t * 1.7) * (1.0 + tilt) - t * t * droop });
      const ca = Math.cos(a), sa = Math.sin(a);
      const put = (lx: number, ly: number, lz: number, u: number, v: number) => {
        P.push(top.x + lx * ca - lz * sa, top.y + ly, lx * sa + lz * ca);
        U.push(u, v);
      };
      for (let s = 0; s < S; s++) {
        const t0 = s / S, t1 = (s + 1) / S;
        const p0 = pt(t0), p1 = pt(t1);
        const w0 = Math.sin(Math.max(0.12, t0) * Math.PI) * 0.75, w1 = Math.sin(Math.min(0.96, t1) * Math.PI) * 0.75;
        // frunza se pleacă puțin pe lateral ca un V
        const fold = 0.18;
        put(p0.x, p0.y + fold * w0, -w0, t0, 0);
        put(p1.x, p1.y + fold * w1, -w1, t1, 0);
        put(p1.x, p1.y + fold * w1, w1, t1, 1);
        put(p0.x, p0.y + fold * w0, -w0, t0, 0);
        put(p1.x, p1.y + fold * w1, w1, t1, 1);
        put(p0.x, p0.y + fold * w0, w0, t0, 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.computeVertexNormals();
    return g;
  }

  private bushGeo(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const blobs = [[0, 0.65, 0, 0.85], [0.55, 0.5, 0.2, 0.6], [-0.45, 0.55, -0.25, 0.65], [0.1, 0.45, -0.55, 0.55], [-0.1, 0.95, 0.15, 0.55]];
    blobs.forEach(([x, y, z, r], i) => {
      const g = new THREE.IcosahedronGeometry(r, 0);
      lumpy(g, 0.4, 60 + i);
      g.scale(1.1, 0.85, 1.1);
      g.translate(x, y, z);
      paintGeo(g, C([0x3a6428, 0x2f5622, 0x47702e][i % 3]), 0.3, 70 + i);
      parts.push(g);
    });
    return merge(parts, ['uv', 'color']);
  }

  private rockGeo(): THREE.BufferGeometry {
    const g = new THREE.DodecahedronGeometry(1, 1);
    lumpy(g, 0.45, 77);
    g.scale(1.1, 0.95, 1.1);
    g.translate(0, 0.55, 0);
    paintGeo(g, C(0x7d7a70), 0.25, 78);
    return merge([g], ['uv', 'color']);
  }

  /** Arată vegetația doar până la distanța potrivită. */
  update(camX: number, camZ: number, far: number) {
    const q = this.q;
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - camX, c.cz - camZ) - CH * TM * 0.7;
      for (const o of c.trees) o.visible = d < far + 30;
      for (const o of c.hi) o.visible = d < q.lod;
      for (const o of c.lo) o.visible = d >= q.lod && d < far + 30;
      for (const o of c.bushes) o.visible = d < Math.min(far, q.bush);
      for (const o of c.small) o.visible = d < Math.min(far, q.grass);
    }
  }
}
