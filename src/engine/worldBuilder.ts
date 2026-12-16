import * as THREE from 'three';
import {
  parseBracketedPropKind,
  type AtmosphereType,
  type Custom3DPart,
  type GroundStyle,
  type ShotObject,
} from '../../shared/schemas.ts';
import {
  buildSemanticUniversalProp,
  createPhysicalGlassMaterial,
  makeAutoFittedBadgeTexture,
} from './universalPropBuilder.ts';

function createToonGradientTexture(): THREE.DataTexture {
  const data = new Uint8Array([95, 185, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

const SHARED_GRADIENT = createToonGradientTexture();

function createPropContactShadow(radius = 1.25): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
    grad.addColorStop(0, 'rgba(18, 12, 26, 0.44)');
    grad.addColorStop(0.65, 'rgba(18, 12, 26, 0.16)');
    grad.addColorStop(1, 'rgba(18, 12, 26, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 24),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.014;
  return mesh;
}

function createInkOutlinedMesh(
  geometry: THREE.BufferGeometry,
  colorHex: string,
  inkHex = '#241726',
  castShadow = true,
  roughness = 0.56,
  metalness = 0.06,
): THREE.Group {
  const container = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness,
    metalness,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  container.add(mesh);

  const edges = new THREE.EdgesGeometry(geometry, 26);
  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(inkHex) });
  const outline = new THREE.LineSegments(edges, lineMat);
  container.add(outline);

  return container;
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  maxAnisotropy = 8,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, maxAnisotropy || 8);
  tex.needsUpdate = true;
  return tex;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  startY: number,
  maxW: number,
  lineH: number,
  maxLines = 3,
): void {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = word;
      if (lines.length >= maxLines - 1) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);

  const totalH = (lines.length - 1) * lineH;
  const y0 = startY - totalH * 0.5;
  lines.forEach((line, i) => {
    ctx.fillText(line, cx, y0 + i * lineH, maxW);
  });
}

/**
 * Compact, auto-fitted 3D angled cartoon plaque placed at front-base of a prop (strictly inside 9:16 safe zone).
 */
function createPropLabelPlaque(label: string, inkHex = '#241726', accentHex = '#FFE066'): THREE.Group {
  const g = new THREE.Group();
  const text = label.trim().toUpperCase().slice(0, 32);
  const tex = makeAutoFittedBadgeTexture(text, {
    width: 512,
    height: 152,
    bgHex: '#FFFDF4',
    borderHex: inkHex,
    accentHex,
    textHex: inkHex,
    maxLines: 2,
  });

  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(1.36, 0.4),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  panel.position.set(0, 0.26, 0);
  panel.rotation.x = -0.24;
  g.add(panel);
  return g;
}

/**
 * Full-coverage 80x80 procedural ground with 1024x1024 CanvasTexture (zero empty void!)
 */
export function createProceduralGround(
  style: GroundStyle,
  maxAnisotropy: number,
): THREE.Group {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  if (style === 'airport_tile') {
    // Bright polished airport terminal terrazzo tiles with subtle directional walkway guide line
    ctx.fillStyle = '#DCE4EC';
    ctx.fillRect(0, 0, 1024, 1024);
    const tile = 128;
    for (let x = 0; x < 1024; x += tile) {
      for (let y = 0; y < 1024; y += tile) {
        const alt = ((x / tile) + (y / tile)) % 2 === 0;
        ctx.fillStyle = alt ? '#E8EEF4' : '#D5DFE9';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
        ctx.strokeStyle = '#B7C6D6';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    // Subtle airport floor tactile yellow strip
    ctx.fillStyle = '#F2C94C';
    ctx.fillRect(496, 0, 32, 1024);
  } else if (style === 'studio_minimal') {
    // Clean modern explainer grid floor (great for finance/science/mind metaphors)
    ctx.fillStyle = '#EFE9DD';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.strokeStyle = '#DDD3C2';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 1024; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 1024);
      ctx.moveTo(0, i);
      ctx.lineTo(1024, i);
      ctx.stroke();
    }
  } else if (style === 'cobblestone_village' || style === 'night_street') {
    const base = style === 'night_street' ? '#585E70' : '#D9CCB5';
    const stoneA = style === 'night_street' ? '#6D7488' : '#E7DEC8';
    const stoneB = style === 'night_street' ? '#4B5060' : '#C9BCA3';
    const grout = style === 'night_street' ? '#252936' : '#7D6E59';

    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 1024, 1024);

    const rows = 16;
    const cols = 10;
    const cellH = 1024 / rows;
    const cellW = 1024 / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cellW + offset;
        const y = r * cellH;
        const hash = Math.abs(Math.sin(r * 12.9898 + c * 78.233)) % 1;
        ctx.fillStyle = hash > 0.5 ? stoneA : stoneB;
        ctx.strokeStyle = grout;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(x + 4, y + 4, cellW - 8, cellH - 8, 10);
        ctx.fill();
        ctx.stroke();
      }
    }
  } else if (style === 'grass_meadow') {
    ctx.fillStyle = '#6DB454';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 420; i++) {
      const x = (Math.sin(i * 45.1) * 0.5 + 0.5) * 1024;
      const y = (Math.cos(i * 91.7) * 0.5 + 0.5) * 1024;
      ctx.fillStyle = i % 2 === 0 ? '#5FA148' : '#7CC462';
      ctx.beginPath();
      ctx.ellipse(x, y, 24, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'desert_plaza') {
    ctx.fillStyle = '#DFC38D';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.strokeStyle = '#B89A63';
    ctx.lineWidth = 6;
    for (let x = 0; x < 1024; x += 128) {
      for (let y = 0; y < 1024; y += 128) {
        ctx.strokeRect(x + 4, y + 4, 120, 120);
      }
    }
  } else {
    // workshop_floor
    ctx.fillStyle = '#8C6239';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.strokeStyle = '#53381E';
    ctx.lineWidth = 6;
    for (let y = 0; y < 1024; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(1024, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = Math.min(16, maxAnisotropy || 16);

  const groundGeom = new THREE.PlaneGeometry(80, 80);
  const groundMat = new THREE.MeshToonMaterial({
    map: tex,
    gradientMap: SHARED_GRADIENT,
  });
  const groundMesh = new THREE.Mesh(groundGeom, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = 0;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  if (style === 'cobblestone_village' || style === 'night_street') {
    const lawnColor = style === 'night_street' ? '#2A4038' : '#73BA52';
    const curbColor = style === 'night_street' ? '#6D7384' : '#B9AD98';
    for (const side of [-1, 1]) {
      const curb = createInkOutlinedMesh(new THREE.BoxGeometry(0.45, 0.16, 80), curbColor, '#241726', false);
      curb.position.set(side * 4.2, 0.08, 0);
      group.add(curb);

      const grassStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(34, 80),
        new THREE.MeshToonMaterial({ color: new THREE.Color(lawnColor), gradientMap: SHARED_GRADIENT }),
      );
      grassStrip.rotation.x = -Math.PI / 2;
      grassStrip.position.set(side * 21.4, 0.025, 0);
      grassStrip.receiveShadow = true;
      group.add(grassStrip);
    }
  }

  return group;
}

export function applyAtmosphere(
  scene: THREE.Scene,
  atmosphere: AtmosphereType,
  palette: { skyTop: string; skyHorizon: string },
  lights: {
    hemi: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    rim: THREE.DirectionalLight;
  },
): void {
  let bgHex = palette.skyHorizon || '#8FC7FA';
  let fogNear = 22;
  let fogFar = 68;

  if (atmosphere === 'night_lantern') {
    bgHex = '#141B36';
    lights.hemi.color.set('#3A539B');
    lights.hemi.groundColor.set('#161424');
    lights.hemi.intensity = 0.78;
    lights.key.color.set('#FFD48A');
    lights.key.intensity = 1.25;
    lights.rim.color.set('#6BA8FF');
    lights.rim.intensity = 0.65;
    fogNear = 16;
    fogFar = 54;
  } else if (atmosphere === 'golden_evening') {
    bgHex = '#F2B880';
    lights.hemi.color.set('#FFE0B5');
    lights.hemi.groundColor.set('#7D5A47');
    lights.hemi.intensity = 0.95;
    lights.key.color.set('#FFAE5E');
    lights.key.intensity = 1.65;
    lights.rim.color.set('#FF8B6A');
    lights.rim.intensity = 0.55;
  } else if (atmosphere === 'monsoon_overcast') {
    bgHex = '#8EA3B5';
    lights.hemi.color.set('#C6D4E1');
    lights.hemi.groundColor.set('#535D66');
    lights.hemi.intensity = 1.05;
    lights.key.color.set('#E2ECF5');
    lights.key.intensity = 1.15;
    lights.rim.color.set('#96B4CE');
    lights.rim.intensity = 0.45;
  } else if (atmosphere === 'dramatic_spotlight') {
    bgHex = '#181422';
    lights.hemi.color.set('#5A5076');
    lights.hemi.groundColor.set('#141220');
    lights.hemi.intensity = 0.7;
    lights.key.color.set('#FFF2D6');
    lights.key.intensity = 2.0;
    lights.rim.color.set('#F5A623');
    lights.rim.intensity = 0.85;
    fogNear = 15;
    fogFar = 45;
  } else {
    bgHex = palette.skyTop || '#66B0F7';
    lights.hemi.color.set('#BFE2FF');
    lights.hemi.groundColor.set('#9E8B6E');
    lights.hemi.intensity = 0.98;
    lights.key.color.set('#FFF6E0');
    lights.key.intensity = 1.65;
    lights.rim.color.set('#9DD2FF');
    lights.rim.intensity = 0.55;
  }

  scene.background = new THREE.Color(bgHex);
  scene.fog = new THREE.Fog(bgHex, fogNear, fogFar);
}

export function createCloudLayer(atmosphere: AtmosphereType): THREE.Group {
  const clouds = new THREE.Group();
  const cloudColor = atmosphere === 'night_lantern' ? '#36446E' : '#FFFFFF';
  const positions: Array<[number, number, number, number]> = [
    [-11, 13, -24, 1.4],
    [9, 15, -28, 1.7],
    [-2, 17, -34, 2.0],
    [15, 12, -22, 1.1],
    [-16, 14, -29, 1.3],
  ];
  for (const [x, y, z, s] of positions) {
    const cluster = new THREE.Group();
    const parts: Array<[number, number, number, number]> = [
      [0, 0, 0, 1.6],
      [-1.4, -0.25, 0.1, 1.15],
      [1.4, -0.2, 0.05, 1.2],
      [0.45, 0.55, -0.1, 1.05],
    ];
    for (const [px, py, pz, r] of parts) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(r, 12, 10),
        new THREE.MeshToonMaterial({ color: new THREE.Color(cloudColor), gradientMap: SHARED_GRADIENT }),
      );
      puff.position.set(px, py, pz);
      cluster.add(puff);
    }
    cluster.position.set(x, y, z);
    cluster.scale.setScalar(s);
    clouds.add(cluster);
  }
  return clouds;
}

export interface AmbientParticlesHandle {
  mesh: THREE.InstancedMesh;
  update: (t: number) => void;
}

const _pDummy = new THREE.Object3D();

/**
 * Lightweight instanced floating atmospheric dust motes / subtle golden sparkles
 * so even calm establishing shots have subtle cinematic depth motion.
 */
export function createAmbientParticles(atmosphere: AtmosphereType): AmbientParticlesHandle {
  const count = 24;
  const geom = new THREE.OctahedronGeometry(0.085, 0);
  const color =
    atmosphere === 'night_lantern' || atmosphere === 'dramatic_spotlight'
      ? '#FFE88A'
      : atmosphere === 'golden_evening'
        ? '#FFF1B8'
        : '#FFFFFF';
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity: atmosphere === 'night_lantern' || atmosphere === 'dramatic_spotlight' ? 0.72 : 0.45,
    depthWrite: false,
  });

  const mesh = new THREE.InstancedMesh(geom, mat, count);
  mesh.frustumCulled = false;

  const seeds: Array<{ x: number; y: number; z: number; speed: number; phase: number; s: number }> = [];
  for (let i = 0; i < count; i++) {
    const h1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
    const h2 = Math.sin(i * 78.233 + 1.2345) * 24634.6345;
    const h3 = Math.sin(i * 39.425 + 7.8912) * 19384.1234;
    const fx = h1 - Math.floor(h1);
    const fy = h2 - Math.floor(h2);
    const fz = h3 - Math.floor(h3);
    seeds.push({
      x: (fx - 0.5) * 16,
      y: 0.7 + fy * 6.5,
      z: -10 + fz * 13,
      speed: 0.6 + (i % 5) * 0.22,
      phase: i * 1.37,
      s: 0.55 + (i % 4) * 0.28,
    });
  }

  const update = (t: number) => {
    for (let i = 0; i < count; i++) {
      const p = seeds[i];
      _pDummy.position.set(
        p.x + Math.sin(t * p.speed + p.phase) * 0.45,
        p.y + Math.cos(t * (p.speed * 0.8) + p.phase) * 0.35,
        p.z,
      );
      _pDummy.rotation.set(t * p.speed, t * 0.7 + p.phase, 0);
      const twinkle = p.s * (0.78 + Math.sin(t * 2.8 + p.phase) * 0.25);
      _pDummy.scale.setScalar(twinkle);
      _pDummy.updateMatrix();
      mesh.setMatrixAt(i, _pDummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  update(0);
  return { mesh, update };
}

/**
 * Painterly Procedural Sky Dome + Contextual Horizon Backdrop (replaces flat single-color sky void).
 */
export function createSkyDomeAndBackdrop(
  atmosphere: AtmosphereType,
  groundStyle: GroundStyle,
  palette: { skyTop: string; skyHorizon: string },
): THREE.Group {
  const group = new THREE.Group();

  let topCol = palette.skyTop || '#4A96EB';
  let midCol = '#7EC1FC';
  let botCol = palette.skyHorizon || '#D8EEFF';
  let sunCol = '#FFF5C2';
  let hasStars = false;

  if (atmosphere === 'night_lantern') {
    topCol = '#0A1024';
    midCol = '#162347';
    botCol = '#283B6B';
    sunCol = '#E2ECFF';
    hasStars = true;
  } else if (atmosphere === 'golden_evening') {
    topCol = '#475792';
    midCol = '#DC8764';
    botCol = '#FFD494';
    sunCol = '#FFE38A';
  } else if (atmosphere === 'monsoon_overcast') {
    topCol = '#667B8E';
    midCol = '#8FA4B7';
    botCol = '#C6D4E0';
    sunCol = '#E2EBF2';
  } else if (atmosphere === 'dramatic_spotlight') {
    topCol = '#100E1B';
    midCol = '#201B36';
    botCol = '#352C52';
    sunCol = '#F5C542';
  }

  const skyTex = makeCanvasTexture(512, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, topCol);
    grad.addColorStop(0.45, midCol);
    grad.addColorStop(0.74, botCol);
    grad.addColorStop(1.0, botCol);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (hasStars) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      for (let i = 0; i < 90; i++) {
        const sx = ((Math.sin(i * 78.233) * 0.5 + 0.5) * w);
        const sy = ((Math.cos(i * 45.164) * 0.5 + 0.5) * (h * 0.48));
        const r = i % 4 === 0 ? 2.6 : 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Soft glowing sun / moon halo in upper sky
    const sunGrad = ctx.createRadialGradient(w * 0.72, h * 0.28, 6, w * 0.72, h * 0.28, 95);
    sunGrad.addColorStop(0, sunCol);
    sunGrad.addColorStop(0.32, `${sunCol}66`);
    sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);
  });

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(58, 24, 18),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  group.add(dome);

  // Subtle distant horizon silhouettes for rich depth perception
  const hillColor =
    atmosphere === 'night_lantern' || atmosphere === 'dramatic_spotlight'
      ? '#1B2542'
      : groundStyle === 'airport_tile' || groundStyle === 'studio_minimal'
        ? '#B7C9DA'
        : '#7BB86F';

  if (groundStyle === 'airport_tile' || groundStyle === 'night_street') {
    // Distant stylized city/terminal skyline blocks on horizon
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 1.4 - Math.PI * 1.2;
      const dist = 34;
      const h = 4 + ((i * 7) % 8);
      const w = 3.2 + (i % 3) * 1.4;
      const bldg = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 2.5),
        new THREE.MeshBasicMaterial({ color: hillColor }),
      );
      bldg.position.set(Math.cos(a) * dist, h * 0.5 - 0.1, Math.sin(a) * dist);
      bldg.lookAt(0, h * 0.5, 0);
      group.add(bldg);
    }
  } else if (groundStyle !== 'studio_minimal') {
    // Soft rolling storybook horizon hills
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 1.5 - Math.PI * 1.25;
      const dist = 36;
      const r = 7 + (i % 3) * 3.5;
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(r, 14, 10),
        new THREE.MeshBasicMaterial({ color: hillColor }),
      );
      hill.scale.set(1.8, 0.55, 1.0);
      hill.position.set(Math.cos(a) * dist, -0.8, Math.sin(a) * dist);
      group.add(hill);
    }
  }

  return group;
}

/**
 * Universal Parametric 3D Sculpture Builder:
 * Turns an LLM-authored customParts[] array into a real multi-part ink-outlined animated 3D prop
 * so ANY object in ANY future story topic looks authentic instead of a wrong preset stand-in!
 */
function buildCustom3DAssembly(parts: Custom3DPart[], inkHex: string): THREE.Group {
  const assembly = new THREE.Group();
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const [sx, sy, sz] = [
      Math.max(0.05, Math.min(6, p.size?.[0] ?? 1)),
      Math.max(0.05, Math.min(6, p.size?.[1] ?? 1)),
      Math.max(0.05, Math.min(6, p.size?.[2] ?? 1)),
    ];
    let node: THREE.Object3D;
    if (p.shape === 'plane_sign') {
      const tex = makeCanvasTexture(384, 192, (ctx, w, h) => {
        ctx.fillStyle = p.colorHex || '#FFFDF4';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = inkHex;
        ctx.lineWidth = 12;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.fillStyle = inkHex;
        ctx.font = '900 48px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        drawWrappedText(ctx, (p.text || 'DETAIL').toUpperCase(), w * 0.5, h * 0.52, w - 40, 52, 2);
      });
      node = new THREE.Mesh(
        new THREE.PlaneGeometry(sx, sy),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
      );
    } else {
      let geom: THREE.BufferGeometry;
      if (p.shape === 'sphere') {
        geom = new THREE.SphereGeometry(sx * 0.5, 16, 12);
      } else if (p.shape === 'cylinder') {
        geom = new THREE.CylinderGeometry(sx * 0.5, sz * 0.5, sy, 16);
      } else if (p.shape === 'cone') {
        geom = new THREE.ConeGeometry(sx * 0.5, sy, 14);
      } else if (p.shape === 'torus' || p.shape === 'ring') {
        geom = new THREE.TorusGeometry(sx * 0.5, Math.max(0.04, sy * 0.16), 10, 22);
      } else if (p.shape === 'capsule') {
        geom = new THREE.CapsuleGeometry(sx * 0.35, Math.max(0.1, sy - sx * 0.7), 6, 12);
      } else {
        geom = new THREE.BoxGeometry(sx, sy, sz);
      }
      node = createInkOutlinedMesh(geom, p.colorHex || '#F5C542', inkHex);
    }

    const px = Math.max(-4, Math.min(4, p.pos?.[0] ?? 0));
    const py = Math.max(0, Math.min(6, p.pos?.[1] ?? 0.5));
    const pz = Math.max(-4, Math.min(4, p.pos?.[2] ?? 0));
    node.position.set(px, py, pz);
    node.rotation.set(p.rot?.[0] ?? 0, p.rot?.[1] ?? 0, p.rot?.[2] ?? 0);

    if (p.anim && p.anim !== 'none') {
      if (p.anim === 'spin_x') node.userData.subAnim = { type: 'spin_x', speed: 2.2 };
      else if (p.anim === 'spin_y') node.userData.subAnim = { type: 'spin_y', speed: 2.0 };
      else if (p.anim === 'spin_z') node.userData.subAnim = { type: 'spin_z', speed: -2.8 };
      else if (p.anim === 'bob_y') node.userData.subAnim = { type: 'bob_y', baseY: py, ampY: 0.16, freq: 4.2, phaseOffset: i * 0.6 };
      else if (p.anim === 'pulse') node.userData.subAnim = { type: 'pulse', amp: 0.1, freq: 5.5, phaseOffset: i * 0.5 };
      else if (p.anim === 'tilt_z') node.userData.subAnim = { type: 'tilt_z', baseRotZ: p.rot?.[2] ?? 0, ampZ: 0.18, freq: 3.0 };
    }
    assembly.add(node);
  }
  return assembly;
}

/**
 * Helper to build a single authentic hollow 3D hamster wheel (open drum + 16 running slats + A-frame stand)
 * so a hamster can run right inside the wheel without looking anything like a solid gear!
 */
function buildSingleHamsterWheel(
  primary: string,
  secondary: string,
  inkHex: string,
  spinSpeed = -3.8,
  showElectricGlow = true,
): THREE.Group {
  const wheelRoot = new THREE.Group();

  // Heavy non-slip base plate
  const basePlate = createInkOutlinedMesh(new THREE.BoxGeometry(2.75, 0.18, 1.55), '#334155', inkHex);
  basePlate.position.set(0, 0.09, 0);
  wheelRoot.add(basePlate);

  // Sturdy rear A-frame metal stand legs (positioned behind the hollow drum so front view is 100% open!)
  for (const side of [-1, 1]) {
    const leg = createInkOutlinedMesh(new THREE.CylinderGeometry(0.075, 0.09, 2.05, 10), '#64748B', inkHex);
    leg.position.set(side * 0.55, 1.05, -0.58);
    leg.rotation.z = side * 0.28;
    wheelRoot.add(leg);
  }
  // Axle hub housing on back stand
  const axlePost = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.72, 12), '#475569', inkHex);
  axlePost.rotation.x = Math.PI / 2;
  axlePost.position.set(0, 1.88, -0.45);
  wheelRoot.add(axlePost);

  // Spinning hollow running drum centered at y = 1.88 (inner bottom rung sits cleanly at y = 0.45!)
  const drum = new THREE.Group();
  drum.position.set(0, 1.88, 0.06);
  const drumRadius = 1.44;
  const drumDepth = 0.96;

  // Front & back open circular rim rings (hollow center!)
  for (const rz of [-drumDepth * 0.5, drumDepth * 0.5]) {
    const rim = createInkOutlinedMesh(
      new THREE.TorusGeometry(drumRadius, 0.075, 10, 30),
      primary || '#38BDF8',
      inkHex,
    );
    rim.position.z = rz;
    drum.add(rim);
  }

  // 16 horizontal running rungs around the circumference (unmistakable hamster wheel silhouette!)
  const rungCount = 16;
  for (let i = 0; i < rungCount; i++) {
    const a = (i / rungCount) * Math.PI * 2;
    const rungColor = i % 2 === 0 ? '#F8FAFC' : (secondary || '#F5C542');
    const rung = createInkOutlinedMesh(
      new THREE.BoxGeometry(0.11, 0.065, drumDepth),
      rungColor,
      inkHex,
    );
    rung.position.set(Math.cos(a) * drumRadius, Math.sin(a) * drumRadius, 0);
    rung.rotation.z = a + Math.PI / 2;
    drum.add(rung);
  }

  // Back-wall radial spokes ONLY on the rear plane (z = -drumDepth/2) so front stays 100% open & unobstructed
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    const spoke = createInkOutlinedMesh(
      new THREE.BoxGeometry(drumRadius * 1.94, 0.055, 0.045),
      '#CBD5E1',
      inkHex,
      false,
    );
    spoke.position.z = -drumDepth * 0.5;
    spoke.rotation.z = a;
    drum.add(spoke);
  }
  const hubCap = createInkOutlinedMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 14), '#F5C542', inkHex);
  hubCap.rotation.x = Math.PI / 2;
  hubCap.position.z = -drumDepth * 0.48;
  drum.add(hubCap);

  drum.userData.subAnim = { type: 'spin_z', speed: spinSpeed };
  wheelRoot.add(drum);

  // Optional glowing copper mini-dynamo + wire clipped to the back axle
  if (showElectricGlow) {
    const dynamo = createInkOutlinedMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.44, 14), '#D97706', inkHex);
    dynamo.rotation.x = Math.PI / 2;
    dynamo.position.set(0, 1.88, -0.78);
    wheelRoot.add(dynamo);
    const spark = createInkOutlinedMesh(new THREE.OctahedronGeometry(0.18, 0), '#FACC15', inkHex, false);
    spark.position.set(0.38, 2.22, -0.72);
    spark.userData.subAnim = { type: 'pulse', amp: 0.25, freq: 9 };
    wheelRoot.add(spark);
  }

  return wheelRoot;
}

/**
 * Composite 3–16 Part Ink-Outlined 3D Procedural Props (bottom-center grounded at y = 0).
 * Every single story noun has an unmistakable visual silhouette + crisp in-world typography when labeled.
 */
export function buildCompositeProp(
  obj: ShotObject,
  inkHex = '#241726',
  chalkboardContent?: { title?: string; lines?: string[]; fallbackText?: string },
  isSoftwareGl = false,
): THREE.Group {
  const root = new THREE.Group();
  const primary = obj.colorHex || '#F5C542';
  const secondary = obj.secondaryHex || '#B83B3B';
  const parsed = parseBracketedPropKind(obj.kind || 'custom_3d_assembly', obj.label);
  const kind = parsed.baseKind;
  const resolvedLabel = parsed.resolvedLabel;
  let hasBuiltInLabel = false;
  let plaqueZ = 1.05;

  const SCULPTED_UNIVERSAL_PROPS = new Set([
    'vending_coin_xray',
    'xray_mechanism_cutaway',
    'flip_counter_sign',
    'magnifying_macro_lens',
    'cockpit_pov_wheel',
    'car_hatchback',
    'car_sedan',
    'sports_coupe',
    'airplane_fuselage',
    'engine_piston_cutaway',
    'airplane_window_cutaway',
    'fuel_pump_nozzle',
    'burning_wallet',
    'titanium_shield',
    'interlocking_gears',
    'mechanism_gears',
    'pressure_gauge',
    'photon_lattice',
    'ocean_wave_wall',
    'skyscraper_cluster',
    'volumetric_fog',
    'display_sign',
  ]);

  // Universal LLM-authored custom 3D sculpture takes priority when rich customParts (>= 3) are provided;
  // otherwise dedicated sculpted PBR hero props and custom_3d_assembly[LABEL] route cleanly through universalPropBuilder!
  if ((kind === 'custom_3d_assembly' || (obj.customParts && obj.customParts.length >= 3)) && obj.customParts && obj.customParts.length >= 3) {
    plaqueZ = 1.15;
    const customGroup = buildCustom3DAssembly(obj.customParts, inkHex);
    root.add(customGroup);
  } else if (kind === 'custom_3d_assembly' || SCULPTED_UNIVERSAL_PROPS.has(kind)) {
    hasBuiltInLabel = true;
    const semanticGroup = buildSemanticUniversalProp({
      baseKind: kind,
      resolvedLabel: resolvedLabel || chalkboardContent?.title || '',
      primary,
      secondary,
      inkHex,
      isSoftwareGl,
    });
    root.add(semanticGroup);
  } else if (kind === 'hamster_wheel') {
    plaqueZ = 1.15;
    const wheel = buildSingleHamsterWheel(primary || '#38BDF8', secondary || '#F5C542', inkHex, -3.9, true);
    root.add(wheel);
  } else if (kind === 'hamster_wheel_farm') {
    hasBuiltInLabel = true;
    // Ricko Clips style mass-escalation power plant: 6 spinning mini hamster wheels wired to a 15W power box!
    const deck = createInkOutlinedMesh(new THREE.BoxGeometry(5.6, 0.24, 3.8), '#334155', inkHex);
    deck.position.y = 0.12;
    root.add(deck);

    const colors = ['#38BDF8', '#F59E0B', '#22C55E', '#EC4899', '#A855F7', '#EF4444'];
    const coords: Array<[number, number]> = [
      [-1.75, -0.95],
      [0, -0.95],
      [1.75, -0.95],
      [-1.75, 0.85],
      [0, 0.85],
      [1.75, 0.85],
    ];
    coords.forEach(([wx, wz], idx) => {
      const miniWheel = buildSingleHamsterWheel(colors[idx], '#FACC15', inkHex, -(3.4 + (idx % 3) * 0.9), false);
      miniWheel.scale.setScalar(0.5);
      miniWheel.position.set(wx, 0.24, wz);
      root.add(miniWheel);

      // Cute plump mini golden-tan 3D hamster silhouette sprinting inside each mini wheel!
      const hBody = createInkOutlinedMesh(new THREE.SphereGeometry(0.22, 12, 10), '#E09F5A', inkHex);
      hBody.scale.set(1.15, 0.95, 0.85);
      hBody.position.set(wx, 0.68, wz + 0.04);
      hBody.userData.subAnim = { type: 'bob_y', baseY: 0.68, ampY: 0.08, freq: 14, phaseOffset: idx * 0.8 };
      root.add(hBody);
      for (const ex of [-0.1, 0.1]) {
        const ear = createInkOutlinedMesh(new THREE.SphereGeometry(0.065, 8, 8), '#E09F5A', inkHex, false);
        ear.position.set(wx + ex, 0.9, wz + 0.05);
        root.add(ear);
      }
    });

    // Overhead power collector gantry sign
    const bannerTex = makeCanvasTexture(512, 140, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 10;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = '#FACC15';
      ctx.font = '900 50px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || '15 HAMSTERS = 15W').toUpperCase().slice(0, 20), w * 0.5, h * 0.53);
    });
    const signBox = createInkOutlinedMesh(new THREE.BoxGeometry(3.8, 0.9, 0.22), '#0F172A', inkHex);
    signBox.position.set(0, 2.75, -1.65);
    root.add(signBox);
    const signFace = new THREE.Mesh(
      new THREE.PlaneGeometry(3.65, 0.8),
      new THREE.MeshBasicMaterial({ map: bannerTex }),
    );
    signFace.position.set(0, 2.75, -1.53);
    root.add(signFace);
  } else if (kind === 'copper_coil_generator') {
    hasBuiltInLabel = true;
    // Authentic electromagnetic induction cutaway: spinning Red/Blue magnet rotor inside bright copper coil rings!
    const base = createInkOutlinedMesh(new THREE.BoxGeometry(3.2, 0.36, 1.8), '#1E293B', inkHex);
    base.position.y = 0.18;
    root.add(base);

    // Left & Right wound copper coils (glowing metallic copper torus stacks!)
    for (const side of [-1, 1]) {
      const ironCore = createInkOutlinedMesh(new THREE.CylinderGeometry(0.32, 0.32, 1.5, 14), '#64748B', inkHex);
      ironCore.rotation.z = Math.PI / 2;
      ironCore.position.set(side * 1.05, 1.65, 0);
      root.add(ironCore);

      for (let c = 0; c < 5; c++) {
        const coilRing = createInkOutlinedMesh(new THREE.TorusGeometry(0.42, 0.09, 10, 20), '#D97706', inkHex);
        coilRing.rotation.y = Math.PI / 2;
        coilRing.position.set(side * (0.62 + c * 0.2), 1.65, 0);
        root.add(coilRing);
      }
    }

    // Center spinning N/S bar magnet rotor whizzing past the copper coils!
    const rotor = new THREE.Group();
    rotor.position.set(0, 1.65, 0);
    const northPole = createInkOutlinedMesh(new THREE.BoxGeometry(0.46, 0.88, 0.42), '#EF4444', inkHex);
    northPole.position.y = 0.44;
    rotor.add(northPole);
    const southPole = createInkOutlinedMesh(new THREE.BoxGeometry(0.46, 0.88, 0.42), '#2563EB', inkHex);
    southPole.position.y = -0.44;
    rotor.add(southPole);
    const shaft = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.65, 12), '#CBD5E1', inkHex);
    shaft.rotation.x = Math.PI / 2;
    rotor.add(shaft);
    rotor.userData.subAnim = { type: 'spin_z', speed: -5.2 };
    root.add(rotor);

    // Floating crackling yellow lightning sparks above coils
    for (const sx of [-0.7, 0, 0.7]) {
      const bolt = createInkOutlinedMesh(new THREE.OctahedronGeometry(0.22, 0), '#FACC15', inkHex, false);
      bolt.position.set(sx, 2.75, 0.15);
      bolt.userData.subAnim = { type: 'bob_y', baseY: 2.75, ampY: 0.2, freq: 8.5, phaseOffset: sx * 2 };
      root.add(bolt);
    }

    const lblPlaque = createPropLabelPlaque(obj.label || 'MAGNET + COILS = 1W', inkHex, '#F59E0B');
    lblPlaque.position.set(0, 0, 1.15);
    root.add(lblPlaque);
  } else if (kind === 'battery_meter') {
    hasBuiltInLabel = true;
    const base = createInkOutlinedMesh(new THREE.BoxGeometry(1.7, 0.24, 1.1), '#1E293B', inkHex);
    base.position.y = 0.12;
    root.add(base);
    const shell = createInkOutlinedMesh(new THREE.BoxGeometry(1.65, 2.75, 0.65), '#334155', inkHex);
    shell.position.y = 1.62;
    root.add(shell);
    const cap = createInkOutlinedMesh(new THREE.BoxGeometry(0.75, 0.26, 0.45), '#94A3B8', inkHex);
    cap.position.y = 3.12;
    root.add(cap);

    const battTex = makeCanvasTexture(384, 620, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 10;
      ctx.strokeRect(10, 10, w - 20, h - 20);

      const labelTxt = (obj.label || '1% CHARGING').toUpperCase();
      const isLow = /1%|2%|LOW|1W/i.test(labelTxt);
      const bars = isLow ? 1 : 4;
      for (let b = 0; b < 5; b++) {
        const y = h - 110 - b * 88;
        ctx.fillStyle = b < bars ? (isLow ? '#EF4444' : '#22C55E') : '#1E293B';
        ctx.beginPath();
        ctx.roundRect(42, y, w - 84, 66, 12);
        ctx.fill();
      }
      ctx.fillStyle = '#FACC15';
      ctx.font = '900 54px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawWrappedText(ctx, labelTxt, w * 0.5, 92, w - 44, 56, 2);
    });
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(1.48, 2.55),
      new THREE.MeshBasicMaterial({ map: battTex }),
    );
    face.position.set(0, 1.62, 0.34);
    root.add(face);
  } else if (kind === 'power_cable_plug') {
    plaqueZ = 1.1;
    const plugBody = createInkOutlinedMesh(new THREE.BoxGeometry(0.95, 1.15, 0.72), primary || '#F8FAFC', inkHex);
    plugBody.position.set(0, 1.35, 0);
    root.add(plugBody);
    for (const px of [-0.22, 0.22]) {
      const prong = createInkOutlinedMesh(new THREE.BoxGeometry(0.12, 0.65, 0.14), '#CBD5E1', inkHex);
      prong.position.set(px, 2.25, 0);
      root.add(prong);
    }
    const cord = createInkOutlinedMesh(new THREE.TorusGeometry(0.75, 0.11, 10, 20, Math.PI * 1.4), '#1E293B', inkHex);
    cord.position.set(0.45, 0.55, 0);
    root.add(cord);
    const spark = createInkOutlinedMesh(new THREE.OctahedronGeometry(0.28, 0), '#FACC15', inkHex, false);
    spark.position.set(0, 2.85, 0);
    spark.userData.subAnim = { type: 'spin_bob', baseY: 2.85, ampY: 0.14, freq: 6, speed: 3.5 };
    root.add(spark);
  } else if (kind === 'carrot_charged') {
    plaqueZ = 1.05;
    // Giant cartoon carrot glowing with electric yellow sparks!
    const carrotBody = createInkOutlinedMesh(new THREE.ConeGeometry(0.62, 2.35, 14), '#F97316', inkHex);
    carrotBody.rotation.x = Math.PI;
    carrotBody.position.set(0, 1.35, 0);
    root.add(carrotBody);
    for (let i = -1; i <= 1; i++) {
      const leaf = createInkOutlinedMesh(new THREE.ConeGeometry(0.24, 0.85, 8), '#22C55E', inkHex);
      leaf.position.set(i * 0.26, 2.85, 0);
      leaf.rotation.z = -i * 0.38;
      root.add(leaf);
    }
    const ring = createInkOutlinedMesh(new THREE.TorusGeometry(0.92, 0.06, 8, 22), '#FACC15', inkHex, false);
    ring.position.set(0, 1.6, 0);
    ring.rotation.x = 0.65;
    ring.userData.subAnim = { type: 'spin_y', speed: 2.6 };
    root.add(ring);
  } else if (kind === 'pet_cage') {
    plaqueZ = 1.45;
    const tray = createInkOutlinedMesh(new THREE.BoxGeometry(3.4, 0.45, 2.2), primary || '#38BDF8', inkHex);
    tray.position.y = 0.22;
    root.add(tray);
    const roof = createInkOutlinedMesh(new THREE.BoxGeometry(3.45, 0.18, 2.25), primary || '#38BDF8', inkHex);
    roof.position.y = 2.65;
    root.add(roof);
    // Vertical cage wire bars around sides & back (keeping front doorway open for visual clarity!)
    for (let bx = -1.55; bx <= 1.56; bx += 0.38) {
      const barBack = createInkOutlinedMesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), '#CBD5E1', inkHex, false);
      barBack.position.set(bx, 1.52, -1.02);
      root.add(barBack);
    }
    for (const side of [-1.62, 1.62]) {
      for (let bz = -0.9; bz <= 0.92; bz += 0.45) {
        const barSide = createInkOutlinedMesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), '#CBD5E1', inkHex, false);
        barSide.position.set(side, 1.52, bz);
        root.add(barSide);
      }
    }
  } else if (kind === 'treadmill') {
    plaqueZ = 1.2;
    const deck = createInkOutlinedMesh(new THREE.BoxGeometry(3.1, 0.36, 1.35), '#334155', inkHex);
    deck.position.y = 0.22;
    root.add(deck);
    const belt = createInkOutlinedMesh(new THREE.BoxGeometry(2.8, 0.08, 1.05), '#0F172A', inkHex, false);
    belt.position.y = 0.42;
    root.add(belt);
    for (const pz of [-0.55, 0.55]) {
      const post = createInkOutlinedMesh(new THREE.BoxGeometry(0.16, 2.15, 0.14), '#94A3B8', inkHex);
      post.position.set(1.25, 1.35, pz);
      post.rotation.z = 0.18;
      root.add(post);
    }
    const consoleBox = createInkOutlinedMesh(new THREE.BoxGeometry(0.55, 0.72, 1.25), primary || '#1E293B', inkHex);
    consoleBox.position.set(1.08, 2.45, 0);
    consoleBox.rotation.z = -0.35;
    root.add(consoleBox);
  } else if (kind === 'food_bowl') {
    plaqueZ = 0.9;
    const bowl = createInkOutlinedMesh(new THREE.CylinderGeometry(0.88, 1.02, 0.58, 18), primary || '#EF4444', inkHex);
    bowl.position.y = 0.29;
    root.add(bowl);
    const kibble = createInkOutlinedMesh(new THREE.SphereGeometry(0.74, 12, 8), '#A16207', inkHex);
    kibble.scale.set(1, 0.38, 1);
    kibble.position.y = 0.58;
    root.add(kibble);
  } else if (kind === 'cheese_wedge') {
    plaqueZ = 1.0;
    const wedge = createInkOutlinedMesh(new THREE.CylinderGeometry(1.15, 1.15, 0.95, 3), '#FACC15', inkHex);
    wedge.position.y = 0.48;
    root.add(wedge);
    for (const [hx, hy, hz] of [[0.2, 0.65, 0.55], [-0.3, 0.42, 0.48], [0.42, 0.38, -0.1]]) {
      const hole = createInkOutlinedMesh(new THREE.SphereGeometry(0.18, 10, 8), '#D97706', inkHex, false);
      hole.position.set(hx, hy, hz);
      root.add(hole);
    }
  } else if (kind === 'liquid_nitrogen_vat') {
    hasBuiltInLabel = true;
    const tank = createInkOutlinedMesh(new THREE.CylinderGeometry(1.35, 1.42, 2.1, 20), '#CBD5E1', inkHex);
    tank.position.y = 1.05;
    root.add(tank);
    const liquid = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 20),
      new THREE.MeshBasicMaterial({ color: '#38BDF8' }),
    );
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 2.12;
    root.add(liquid);
    for (let i = 0; i < 4; i++) {
      const vapor = createInkOutlinedMesh(new THREE.SphereGeometry(0.32 + (i % 2) * 0.1, 10, 8), '#E0F2FE', inkHex, false);
      const bx = (i - 1.5) * 0.48;
      vapor.position.set(bx, 2.45 + (i % 2) * 0.25, 0);
      vapor.userData.subAnim = { type: 'steam_rise', baseX: bx, baseY: 2.35, phaseOffset: i * 0.7 };
      root.add(vapor);
    }
    const plaque = createPropLabelPlaque(obj.label || '-196°C NITROGEN', inkHex, '#38BDF8');
    plaque.position.set(0, 0, 1.55);
    root.add(plaque);
  } else if (kind === 'bowling_ball') {
    plaqueZ = 1.1;
    const ball = createInkOutlinedMesh(new THREE.SphereGeometry(1.05, 20, 16), primary || '#1E293B', inkHex);
    ball.position.y = 1.05;
    root.add(ball);
    for (const [hx, hy] of [[-0.22, 1.62], [0.22, 1.62], [0, 1.25]]) {
      const hole = createInkOutlinedMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.15, 10), '#020617', inkHex, false);
      hole.rotation.x = Math.PI / 2;
      hole.position.set(hx, hy, 0.96);
      root.add(hole);
    }
  } else if (kind === 'hover_drone') {
    plaqueZ = 1.2;
    const pod = createInkOutlinedMesh(new THREE.BoxGeometry(1.3, 0.48, 0.95), primary || '#38BDF8', inkHex);
    pod.position.y = 1.95;
    root.add(pod);
    for (const [rx, rz] of [[-1.05, -0.75], [1.05, -0.75], [-1.05, 0.75], [1.05, 0.75]]) {
      const arm = createInkOutlinedMesh(new THREE.BoxGeometry(0.85, 0.1, 0.12), '#475569', inkHex);
      arm.position.set(rx * 0.55, 1.95, rz * 0.55);
      arm.rotation.y = Math.atan2(rz, rx);
      root.add(arm);
      const rotor = createInkOutlinedMesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 14), '#FACC15', inkHex, false);
      rotor.position.set(rx, 2.15, rz);
      rotor.userData.subAnim = { type: 'spin_y', speed: 12 };
      root.add(rotor);
    }
  } else if (kind === 'office_cubicle') {
    plaqueZ = 1.4;
    const wallBack = createInkOutlinedMesh(new THREE.BoxGeometry(3.2, 2.3, 0.18), '#94A3B8', inkHex);
    wallBack.position.set(0, 1.15, -1.0);
    root.add(wallBack);
    for (const sx of [-1.55, 1.55]) {
      const wallSide = createInkOutlinedMesh(new THREE.BoxGeometry(0.18, 2.3, 2.0), '#CBD5E1', inkHex);
      wallSide.position.set(sx, 1.15, 0);
      root.add(wallSide);
    }
    const desk = createInkOutlinedMesh(new THREE.BoxGeometry(2.9, 0.16, 1.05), '#C28B56', inkHex);
    desk.position.set(0, 1.08, -0.4);
    root.add(desk);
    const monitor = createInkOutlinedMesh(new THREE.BoxGeometry(1.1, 0.72, 0.1), '#38BDF8', inkHex);
    monitor.position.set(0, 1.68, -0.65);
    root.add(monitor);
  } else if (kind === 'vending_machine') {
    hasBuiltInLabel = true;
    const lowerLbl = resolvedLabel.toLowerCase();
    if (/display|case|vitrine|showcase|glass/.test(lowerLbl)) {
      root.add(
        buildSemanticUniversalProp({
          baseKind: 'display_case',
          resolvedLabel,
          primary,
          secondary,
          inkHex,
          isSoftwareGl,
        }),
      );
    } else {
      const cabinet = createInkOutlinedMesh(new THREE.BoxGeometry(1.75, 2.85, 1.15), primary || '#DC2626', inkHex, true, 0.36, 0.25);
      cabinet.position.y = 1.425;
      root.add(cabinet);
      // Recessed interior shelves with colorful snacks visible behind real translucent glass!
      const recess = createInkOutlinedMesh(new THREE.BoxGeometry(1.16, 1.65, 0.35), '#0F172A', inkHex, false, 0.7, 0.1);
      recess.position.set(-0.14, 1.72, 0.42);
      root.add(recess);
      const snackColors = ['#FACC15', '#38BDF8', '#22C55E', '#F97316'];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const item = createInkOutlinedMesh(new THREE.BoxGeometry(0.22, 0.28, 0.16), snackColors[(row + col) % snackColors.length], inkHex, false, 0.45, 0.05);
          item.position.set(-0.46 + col * 0.32, 1.2 + row * 0.48, 0.48);
          root.add(item);
        }
      }
      const glassMat = createPhysicalGlassMaterial('#E0F7FF', 0.34, isSoftwareGl);
      const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.68, 0.05), glassMat);
      windowGlass.position.set(-0.14, 1.72, 0.6);
      windowGlass.renderOrder = 2;
      root.add(windowGlass);
      const slot = createInkOutlinedMesh(new THREE.BoxGeometry(1.18, 0.4, 0.12), '#1E293B', inkHex, true, 0.3, 0.5);
      slot.position.set(-0.14, 0.48, 0.58);
      root.add(slot);
      const plaque = createPropLabelPlaque(resolvedLabel || 'VENDING', inkHex, '#FACC15');
      plaque.position.set(0, 0, 0.85);
      root.add(plaque);
    }
  } else if (kind === 'tv_screen') {
    hasBuiltInLabel = true;
    const stand = createInkOutlinedMesh(new THREE.BoxGeometry(1.2, 0.22, 0.75), '#1E293B', inkHex);
    stand.position.y = 0.11;
    root.add(stand);
    const neck = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.16, 0.7, 10), '#334155', inkHex);
    neck.position.y = 0.55;
    root.add(neck);
    const bezel = createInkOutlinedMesh(new THREE.BoxGeometry(3.1, 1.95, 0.22), '#0F172A', inkHex);
    bezel.position.y = 1.85;
    root.add(bezel);
    const tvTex = makeCanvasTexture(512, 320, (ctx, w, h) => {
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(0, 0, w, 64);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 36px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BREAKING', w * 0.5, 34);
      ctx.fillStyle = '#FACC15';
      ctx.font = '900 54px "Plus Jakarta Sans", sans-serif';
      drawWrappedText(ctx, (obj.label || 'LIVE UPDATE').toUpperCase(), w * 0.5, 195, w - 56, 58, 2);
    });
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(2.86, 1.72),
      new THREE.MeshBasicMaterial({ map: tvTex }),
    );
    screen.position.set(0, 1.85, 0.125);
    root.add(screen);
  } else if (kind === 'bed_bedroom') {
    plaqueZ = 1.65;
    const frame = createInkOutlinedMesh(new THREE.BoxGeometry(2.6, 0.52, 3.3), '#8B5A2B', inkHex);
    frame.position.y = 0.32;
    root.add(frame);
    const headboard = createInkOutlinedMesh(new THREE.BoxGeometry(2.65, 1.65, 0.24), '#6B4223', inkHex);
    headboard.position.set(0, 0.95, -1.55);
    root.add(headboard);
    const mattress = createInkOutlinedMesh(new THREE.BoxGeometry(2.42, 0.42, 3.05), '#F8FAFC', inkHex);
    mattress.position.y = 0.78;
    root.add(mattress);
    const blanket = createInkOutlinedMesh(new THREE.BoxGeometry(2.46, 0.46, 2.0), primary || '#3B82F6', inkHex);
    blanket.position.set(0, 0.82, 0.55);
    root.add(blanket);
    const pillow = createInkOutlinedMesh(new THREE.BoxGeometry(1.6, 0.28, 0.68), '#FFFDF7', inkHex);
    pillow.position.set(0, 1.08, -1.05);
    root.add(pillow);
  } else if (kind === 'doorway_portal') {
    hasBuiltInLabel = true;
    root.add(
      buildSemanticUniversalProp({
        baseKind: 'glass_door',
        resolvedLabel: resolvedLabel || 'GLASS DOOR',
        primary,
        secondary,
        inkHex,
        isSoftwareGl,
      }),
    );
  } else if (kind === 'trash_can') {
    plaqueZ = 0.9;
    const can = createInkOutlinedMesh(new THREE.CylinderGeometry(0.68, 0.56, 1.55, 16), '#64748B', inkHex);
    can.position.y = 0.78;
    root.add(can);
    const lid = createInkOutlinedMesh(new THREE.CylinderGeometry(0.76, 0.76, 0.16, 16), '#94A3B8', inkHex);
    lid.position.set(0.18, 1.68, 0);
    lid.rotation.z = -0.25;
    root.add(lid);
  } else if (kind === 'hourglass') {
    plaqueZ = 1.0;
    const bot = createInkOutlinedMesh(new THREE.CylinderGeometry(0.88, 0.95, 0.22, 16), '#8B5A2B', inkHex);
    bot.position.y = 0.11;
    root.add(bot);
    const top = createInkOutlinedMesh(new THREE.CylinderGeometry(0.95, 0.88, 0.22, 16), '#8B5A2B', inkHex);
    top.position.y = 2.85;
    root.add(top);
    const upperGlass = createInkOutlinedMesh(new THREE.ConeGeometry(0.75, 1.28, 16), '#BAE6FD', inkHex);
    upperGlass.rotation.x = Math.PI;
    upperGlass.position.y = 2.1;
    root.add(upperGlass);
    const lowerGlass = createInkOutlinedMesh(new THREE.ConeGeometry(0.75, 1.28, 16), '#FACC15', inkHex);
    lowerGlass.position.y = 0.85;
    root.add(lowerGlass);
  } else if (kind === 'maze_labyrinth') {
    plaqueZ = 2.0;
    const floor = createInkOutlinedMesh(new THREE.BoxGeometry(4.6, 0.18, 4.6), '#E2E8F0', inkHex);
    floor.position.y = 0.09;
    root.add(floor);
    const walls: Array<[number, number, number, number]> = [
      [0, -2.2, 4.6, 0.24],
      [-2.2, 0, 0.24, 4.6],
      [2.2, 0, 0.24, 4.6],
      [-0.8, -0.9, 2.2, 0.24],
      [0.8, 0.4, 2.2, 0.24],
      [-0.6, 1.4, 2.6, 0.24],
    ];
    for (const [wx, wz, ww, wd] of walls) {
      const wall = createInkOutlinedMesh(new THREE.BoxGeometry(ww, 1.35, wd), primary || '#475569', inkHex);
      wall.position.set(wx, 0.85, wz);
      root.add(wall);
    }
  } else if (kind === 'crying_wallet') {
    hasBuiltInLabel = true;
    // Giant open leather bifold wallet literally crying tears with flying "-$$$" alert!
    const backFlap = createInkOutlinedMesh(new THREE.BoxGeometry(2.3, 1.65, 0.34), '#7C4321', inkHex);
    backFlap.position.set(0, 1.0, -0.18);
    backFlap.rotation.x = -0.1;
    root.add(backFlap);

    const frontFlap = createInkOutlinedMesh(new THREE.BoxGeometry(2.3, 1.5, 0.28), '#9A542B', inkHex);
    frontFlap.position.set(0, 0.88, 0.24);
    frontFlap.rotation.x = 0.22;
    root.add(frontFlap);

    // Clasp strap + gold button
    const clasp = createInkOutlinedMesh(new THREE.BoxGeometry(0.48, 0.56, 0.14), '#653519', inkHex);
    clasp.position.set(0, 1.25, 0.52);
    root.add(clasp);

    // Pained cartoon wallet face + tears painted onto front flap
    const faceTex = makeCanvasTexture(512, 360, (ctx, w, h) => {
      ctx.fillStyle = '#9A542B';
      ctx.fillRect(0, 0, w, h);
      // Dashed stitching border
      ctx.strokeStyle = '#F5C97B';
      ctx.lineWidth = 6;
      ctx.setLineDash([16, 12]);
      ctx.strokeRect(20, 20, w - 40, h - 40);
      ctx.setLineDash([]);

      // Crying sad eyes + blue tear streams
      ctx.fillStyle = '#53C6FF';
      ctx.beginPath();
      ctx.roundRect(118, 130, 34, 145, 16);
      ctx.roundRect(360, 130, 34, 145, 16);
      ctx.fill();

      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      // Furrowed pained eyes "> <"
      ctx.beginPath();
      ctx.moveTo(105, 102);
      ctx.lineTo(165, 132);
      ctx.lineTo(105, 162);
      ctx.moveTo(407, 102);
      ctx.lineTo(347, 132);
      ctx.lineTo(407, 162);
      ctx.stroke();

      // Wavy crying mouth
      ctx.fillStyle = '#8F2424';
      ctx.beginPath();
      ctx.ellipse(256, 245, 58, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Label stamp
      ctx.fillStyle = '#FFE478';
      ctx.font = '900 40px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((obj.label || 'WALLET IN PAIN').toUpperCase().slice(0, 18), 256, 326);
    });
    const facePlate = new THREE.Mesh(
      new THREE.PlaneGeometry(2.14, 1.38),
      new THREE.MeshBasicMaterial({ map: faceTex }),
    );
    facePlate.position.set(0, 0.89, 0.42);
    facePlate.rotation.x = 0.22;
    root.add(facePlate);

    // Floating red "-$$$" pain tag & winged dollar escaping from inside wallet
    const tagTex = makeCanvasTexture(384, 160, (ctx, w, h) => {
      ctx.fillStyle = '#E53935';
      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.roundRect(10, 10, w - 20, h - 20, 24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 72px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('-$$$!', w * 0.5, h * 0.54);
    });
    const painSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.62),
      new THREE.MeshBasicMaterial({ map: tagTex, side: THREE.DoubleSide }),
    );
    painSign.position.set(0.35, 2.38, 0.05);
    painSign.rotation.z = -0.14;
    painSign.userData.subAnim = { type: 'bob_tilt', baseY: 2.38, ampY: 0.16, freq: 5.5, baseRotZ: -0.14, ampZ: 0.1 };
    root.add(painSign);

    // 2 blue 3D teardrop beads splashing beside wallet
    for (const side of [-1, 1]) {
      const tear = createInkOutlinedMesh(new THREE.ConeGeometry(0.16, 0.42, 10), '#47C4FF', inkHex, false);
      tear.position.set(side * 1.4, 1.35, 0.25);
      tear.rotation.z = side * -0.55;
      tear.userData.subAnim = { type: 'bob_y', baseY: 1.35, ampY: 0.18, freq: 7.5, phaseOffset: side > 0 ? 1.4 : 0 };
      root.add(tear);
    }
  } else if (kind === 'credit_card') {
    hasBuiltInLabel = true;
    const pedestal = createInkOutlinedMesh(new THREE.BoxGeometry(2.2, 0.2, 0.8), '#374151', inkHex);
    pedestal.position.y = 0.1;
    root.add(pedestal);
    const body = createInkOutlinedMesh(new THREE.BoxGeometry(2.6, 1.65, 0.14), primary || '#1D4ED8', inkHex);
    body.position.set(0, 1.15, 0);
    root.add(body);
    const cardTex = makeCanvasTexture(512, 320, (ctx, w, h) => {
      ctx.fillStyle = primary || '#1D4ED8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 36, w, 52);
      // Gold EMV chip
      ctx.fillStyle = '#F5C542';
      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(42, 118, 84, 62, 10);
      ctx.fill();
      ctx.stroke();
      // Bold alert label
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText((obj.label || 'MAXED OUT').toUpperCase().slice(0, 16), 42, 245);
      ctx.fillStyle = '#FDE047';
      ctx.font = '700 28px monospace';
      ctx.fillText('4242 •••• •••• 9999', 42, 290);
    });
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.48, 1.54),
      new THREE.MeshBasicMaterial({ map: cardTex }),
    );
    face.position.set(0, 1.15, 0.085);
    root.add(face);
  } else if (kind === 'price_tag_giant') {
    hasBuiltInLabel = true;
    // Giant hanging yellow/red price tag on metal post
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.65, 0.78, 0.2, 14), '#4B5563', inkHex);
    base.position.y = 0.1;
    root.add(base);
    const pole = createInkOutlinedMesh(new THREE.CylinderGeometry(0.08, 0.08, 2.75, 10), '#9CA3AF', inkHex);
    pole.position.set(-0.95, 1.45, -0.15);
    root.add(pole);
    const arm = createInkOutlinedMesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), '#9CA3AF', inkHex);
    arm.position.set(-0.42, 2.78, -0.15);
    root.add(arm);

    const tagBody = createInkOutlinedMesh(new THREE.BoxGeometry(1.75, 2.15, 0.18), primary || '#FFE047', inkHex);
    tagBody.position.set(0.1, 1.55, 0);
    tagBody.rotation.z = -0.07;
    root.add(tagBody);

    const tagTex = makeCanvasTexture(420, 512, (ctx, w, h) => {
      ctx.fillStyle = primary || '#FFE047';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(0, 0, w, 128);
      // Grommet hole
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = inkHex;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(w * 0.5, 64, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#DC2626';
      ctx.font = '900 84px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = (obj.label || '$18!').toUpperCase();
      drawWrappedText(ctx, label, w * 0.5, 295, w - 48, 86, 3);
      ctx.fillStyle = inkHex;
      ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('NO ESCAPE TAX', w * 0.5, 456);
    });
    const tagFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 2.06),
      new THREE.MeshBasicMaterial({ map: tagTex }),
    );
    tagFace.position.set(0.1, 1.55, 0.105);
    tagFace.rotation.z = -0.07;
    root.add(tagFace);
  } else if (kind === 'airport_terminal') {
    hasBuiltInLabel = true;
    // Modern terminal hall with sloped cantilevered roof, blue glass bays & glowing departure board
    const mainHall = createInkOutlinedMesh(new THREE.BoxGeometry(5.2, 2.9, 2.8), '#E5EDF5', inkHex);
    mainHall.position.y = 1.45;
    root.add(mainHall);
    const roof = createInkOutlinedMesh(new THREE.BoxGeometry(5.9, 0.34, 3.6), '#334155', inkHex);
    roof.position.set(0, 3.05, 0.2);
    roof.rotation.x = -0.08;
    root.add(roof);
    for (const gx of [-1.75, 0, 1.75]) {
      const glass = createInkOutlinedMesh(new THREE.BoxGeometry(1.35, 1.85, 0.1), '#67C6FF', inkHex, false);
      glass.position.set(gx, 1.25, 1.42);
      root.add(glass);
    }
    const boardTex = makeCanvasTexture(640, 160, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#FACC15';
      ctx.font = '900 54px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || 'TERMINAL • GATE B12').toUpperCase().slice(0, 22), w * 0.5, h * 0.52);
    });
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 0.88),
      new THREE.MeshBasicMaterial({ map: boardTex }),
    );
    board.position.set(0, 2.65, 1.46);
    root.add(board);
    // Air-traffic control tower wing on right
    const tower = createInkOutlinedMesh(new THREE.CylinderGeometry(0.45, 0.55, 4.4, 10), '#CBD5E1', inkHex);
    tower.position.set(2.9, 2.2, -0.6);
    root.add(tower);
    const cab = createInkOutlinedMesh(new THREE.CylinderGeometry(0.95, 0.65, 0.85, 10), '#38BDF8', inkHex);
    cab.position.set(2.9, 4.6, -0.6);
    root.add(cab);
  } else if (kind === 'airplane_jet') {
    plaqueZ = 1.65;
    // Sleek cartoon passenger jet elevated slightly on nose/main wheels
    const fuselage = createInkOutlinedMesh(new THREE.CylinderGeometry(0.58, 0.58, 4.2, 16), '#F8FAFC', inkHex);
    fuselage.rotation.z = Math.PI / 2;
    fuselage.position.set(0, 1.45, 0);
    root.add(fuselage);
    const nose = createInkOutlinedMesh(new THREE.ConeGeometry(0.58, 1.15, 16), '#F8FAFC', inkHex);
    nose.rotation.z = -Math.PI / 2;
    nose.position.set(2.65, 1.45, 0);
    root.add(nose);
    const cockpit = createInkOutlinedMesh(new THREE.BoxGeometry(0.55, 0.32, 0.72), '#1E293B', inkHex, false);
    cockpit.position.set(2.1, 1.68, 0);
    root.add(cockpit);
    // Swept main wings
    const wings = createInkOutlinedMesh(new THREE.BoxGeometry(1.15, 0.14, 4.5), primary || '#38BDF8', inkHex);
    wings.position.set(0.15, 1.32, 0);
    root.add(wings);
    // Twin engines under wings
    for (const ez of [-1.25, 1.25]) {
      const eng = createInkOutlinedMesh(new THREE.CylinderGeometry(0.24, 0.26, 0.78, 12), '#64748B', inkHex);
      eng.rotation.z = Math.PI / 2;
      eng.position.set(0.35, 1.05, ez);
      root.add(eng);
    }
    // Tail fin & stabilizer
    const tailFin = createInkOutlinedMesh(new THREE.BoxGeometry(0.95, 1.25, 0.14), secondary || '#EF4444', inkHex);
    tailFin.position.set(-1.75, 2.25, 0);
    tailFin.rotation.z = 0.25;
    root.add(tailFin);
    const tailWing = createInkOutlinedMesh(new THREE.BoxGeometry(0.6, 0.1, 1.75), '#E2E8F0', inkHex);
    tailWing.position.set(-1.85, 1.55, 0);
    root.add(tailWing);
    // Landing gear struts + wheels
    for (const [wx, wz] of [[1.6, 0], [-0.2, -0.65], [-0.2, 0.65]]) {
      const strut = createInkOutlinedMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.85, 8), '#475569', inkHex);
      strut.position.set(wx, 0.55, wz);
      root.add(strut);
      const wheel = createInkOutlinedMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 12), '#1E293B', inkHex);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.2, wz);
      root.add(wheel);
    }
  } else if (kind === 'baggage_carousel') {
    hasBuiltInLabel = true;
    // Oval airport baggage claim conveyor with rotating colorful bags & central sign
    const belt = createInkOutlinedMesh(new THREE.CylinderGeometry(2.35, 2.45, 0.55, 24), '#334155', inkHex);
    belt.position.y = 0.28;
    root.add(belt);
    const trim = createInkOutlinedMesh(new THREE.TorusGeometry(2.36, 0.08, 8, 28), '#94A3B8', inkHex);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.56;
    root.add(trim);
    const island = createInkOutlinedMesh(new THREE.CylinderGeometry(1.1, 1.2, 0.95, 18), '#CBD5E1', inkHex);
    island.position.y = 0.5;
    root.add(island);
    const pillar = createInkOutlinedMesh(new THREE.CylinderGeometry(0.16, 0.16, 1.6, 10), '#475569', inkHex);
    pillar.position.y = 1.7;
    root.add(pillar);
    const signTex = makeCanvasTexture(512, 160, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(0, 0, w, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 48px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || 'BAGGAGE CLAIM').toUpperCase().slice(0, 18), w * 0.5, h * 0.58);
    });
    const signBox = createInkOutlinedMesh(new THREE.BoxGeometry(2.15, 0.68, 0.24), '#0F172A', inkHex);
    signBox.position.y = 2.55;
    root.add(signBox);
    const signFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.05, 0.6),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    signFace.position.set(0, 2.55, 0.13);
    root.add(signFace);

    // 4 colorful suitcases revolving smoothly on the carousel track
    const bagRing = new THREE.Group();
    bagRing.userData.subAnim = { type: 'spin_y', speed: 0.85 };
    const bagColors = ['#EF4444', '#3B82F6', '#F59E0B', '#10B981'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.35;
      const bag = createInkOutlinedMesh(new THREE.BoxGeometry(0.75, 0.52, 0.48), bagColors[i], inkHex);
      bag.position.set(Math.cos(a) * 1.72, 0.82, Math.sin(a) * 1.72);
      bag.rotation.y = -a;
      bagRing.add(bag);
    }
    root.add(bagRing);
  } else if (kind === 'suitcase_luggage') {
    plaqueZ = 0.95;
    const body = createInkOutlinedMesh(new THREE.BoxGeometry(1.15, 1.55, 0.58), primary || '#2563EB', inkHex);
    body.position.y = 0.95;
    root.add(body);
    // Rib stripes
    for (const ry of [0.65, 0.95, 1.25]) {
      const rib = createInkOutlinedMesh(new THREE.BoxGeometry(1.19, 0.08, 0.62), secondary || '#1D4ED8', inkHex);
      rib.position.y = ry;
      root.add(rib);
    }
    // Telescopic handle
    for (const hx of [-0.24, 0.24]) {
      const rod = createInkOutlinedMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.72, 8), '#94A3B8', inkHex);
      rod.position.set(hx, 2.08, 0);
      root.add(rod);
    }
    const grip = createInkOutlinedMesh(new THREE.BoxGeometry(0.62, 0.12, 0.14), '#1E293B', inkHex);
    grip.position.set(0, 2.45, 0);
    root.add(grip);
    // 4 wheels
    for (const wx of [-0.42, 0.42]) {
      for (const wz of [-0.18, 0.18]) {
        const wheel = createInkOutlinedMesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), '#1E293B', inkHex);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.1, wz);
        root.add(wheel);
      }
    }
  } else if (kind === 'duty_free_shop' || kind === 'market_stall') {
    hasBuiltInLabel = true;
    const isDutyFree = kind === 'duty_free_shop';
    const counter = createInkOutlinedMesh(new THREE.BoxGeometry(3.4, 1.1, 1.4), isDutyFree ? '#1E293B' : '#A46431', inkHex);
    counter.position.y = 0.55;
    root.add(counter);
    for (const px of [-1.55, 1.55]) {
      const post = createInkOutlinedMesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), isDutyFree ? '#E2E8F0' : '#6B4223', inkHex);
      post.position.set(px, 1.4, -0.45);
      root.add(post);
    }
    // Striped awning
    const awningColors = isDutyFree ? ['#F59E0B', '#1E293B'] : [secondary || '#DC2626', '#FFFBF0'];
    for (let i = 0; i < 6; i++) {
      const stripe = createInkOutlinedMesh(new THREE.BoxGeometry(0.62, 0.22, 1.7), awningColors[i % 2], inkHex);
      stripe.position.set(-1.55 + i * 0.62, 2.75, 0.1);
      stripe.rotation.x = 0.22;
      root.add(stripe);
    }
    // Colorful merchandise bottles/boxes on counter
    const itemColors = ['#EC4899', '#FACC15', '#38BDF8', '#22C55E', '#A855F7'];
    for (let i = 0; i < 5; i++) {
      const item = createInkOutlinedMesh(new THREE.BoxGeometry(0.36, 0.52 + (i % 2) * 0.2, 0.34), itemColors[i], inkHex);
      item.position.set(-1.15 + i * 0.58, 1.38, 0.1);
      root.add(item);
    }
    // Glowing shop header sign
    const signTex = makeCanvasTexture(512, 140, (ctx, w, h) => {
      ctx.fillStyle = isDutyFree ? '#0F172A' : '#FFF8E7';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = isDutyFree ? '#FACC15' : inkHex;
      ctx.lineWidth = 10;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = isDutyFree ? '#FACC15' : '#B91C1C';
      ctx.font = '900 54px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || (isDutyFree ? 'DUTY FREE $$$' : 'MARKET STALL')).toUpperCase().slice(0, 18), w * 0.5, h * 0.53);
    });
    const header = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 0.78),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    header.position.set(0, 3.32, 0.45);
    root.add(header);
  } else if (kind === 'shopping_cart') {
    plaqueZ = 1.15;
    const basket = createInkOutlinedMesh(new THREE.BoxGeometry(1.7, 1.0, 1.15), '#CBD5E1', inkHex);
    basket.position.set(0, 1.15, 0);
    root.add(basket);
    const handle = createInkOutlinedMesh(new THREE.BoxGeometry(0.14, 0.14, 1.18), '#DC2626', inkHex);
    handle.position.set(-1.05, 1.82, 0);
    root.add(handle);
    for (const hz of [-0.52, 0.52]) {
      const arm = createInkOutlinedMesh(new THREE.BoxGeometry(0.45, 0.1, 0.1), '#94A3B8', inkHex);
      arm.position.set(-0.88, 1.65, hz);
      arm.rotation.z = -0.5;
      root.add(arm);
    }
    // Overflowing colorful boxes inside cart
    const boxColors = ['#F59E0B', '#EC4899', '#38BDF8', '#22C55E'];
    for (let i = 0; i < 4; i++) {
      const pkg = createInkOutlinedMesh(new THREE.BoxGeometry(0.52, 0.52, 0.48), boxColors[i], inkHex);
      pkg.position.set(-0.35 + i * 0.25, 1.72 + (i % 2) * 0.25, (i % 2 === 0 ? -0.2 : 0.22));
      pkg.rotation.y = i * 0.35;
      root.add(pkg);
    }
    for (const wx of [-0.65, 0.65]) {
      for (const wz of [-0.45, 0.45]) {
        const leg = createInkOutlinedMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), '#64748B', inkHex);
        leg.position.set(wx, 0.42, wz);
        root.add(leg);
        const w = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10), '#1E293B', inkHex);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, 0.14, wz);
        root.add(w);
      }
    }
  } else if (kind === 'signpost_arrows') {
    hasBuiltInLabel = true;
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.48, 0.58, 0.22, 12), '#64748B', inkHex);
    base.position.y = 0.11;
    root.add(base);
    const pole = createInkOutlinedMesh(new THREE.CylinderGeometry(0.11, 0.13, 3.25, 10), '#475569', inkHex);
    pole.position.y = 1.68;
    root.add(pole);

    const arrowTexts = [
      (obj.label || 'BAGGAGE →').toUpperCase(),
      'SHOPS ←',
      'LONG WALK →',
    ];
    const arrowColors = ['#FACC15', '#38BDF8', '#FB7185'];
    arrowTexts.forEach((txt, i) => {
      const dir = i === 1 ? -1 : 1;
      const sign = createInkOutlinedMesh(new THREE.BoxGeometry(2.1, 0.54, 0.14), arrowColors[i], inkHex);
      sign.position.set(dir * 0.45, 2.95 - i * 0.68, 0);
      sign.rotation.y = dir * 0.12;
      root.add(sign);

      const tex = makeCanvasTexture(420, 120, (ctx, w, h) => {
        ctx.fillStyle = arrowColors[i];
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#0F172A';
        ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt.slice(0, 16), w * 0.5, h * 0.52);
      });
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(1.98, 0.46),
        new THREE.MeshBasicMaterial({ map: tex }),
      );
      face.position.set(dir * 0.45, 2.95 - i * 0.68, 0.085);
      face.rotation.y = dir * 0.12;
      root.add(face);
    });
  } else if (kind === 'stopwatch_timer') {
    hasBuiltInLabel = true;
    const stand = createInkOutlinedMesh(new THREE.BoxGeometry(1.4, 0.24, 0.8), '#334155', inkHex);
    stand.position.y = 0.12;
    root.add(stand);
    const rim = createInkOutlinedMesh(new THREE.CylinderGeometry(1.22, 1.22, 0.34, 24), '#E2E8F0', inkHex);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1.5;
    root.add(rim);
    const crown = createInkOutlinedMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 12), '#DC2626', inkHex);
    crown.position.y = 2.86;
    root.add(crown);
    const dialTex = makeCanvasTexture(512, 512, (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, cy, 240, 0, Math.PI * 2);
      ctx.fill();
      // Red danger wedge
      ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 215, -Math.PI / 2, 0.35);
      ctx.closePath();
      ctx.fill();
      // Tick marks
      ctx.strokeStyle = inkHex;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.lineWidth = i % 3 === 0 ? 12 : 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 182, cy + Math.sin(a) * 182);
        ctx.lineTo(cx + Math.cos(a) * 218, cy + Math.sin(a) * 218);
        ctx.stroke();
      }
      // Clock hands
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 125, cy - 95);
      ctx.stroke();
      ctx.fillStyle = inkHex;
      ctx.beginPath();
      ctx.arc(cx, cy, 20, 0, Math.PI * 2);
      ctx.fill();
      // Label
      ctx.fillStyle = '#0F172A';
      ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((obj.label || 'WAIT TIME').toUpperCase().slice(0, 14), cx, cy + 125);
    });
    const dial = new THREE.Mesh(
      new THREE.CircleGeometry(1.08, 24),
      new THREE.MeshBasicMaterial({ map: dialTex }),
    );
    dial.position.set(0, 1.5, 0.185);
    root.add(dial);

    // Live ticking 3D second hand pivoted at dial center
    const handPivot = new THREE.Group();
    handPivot.position.set(0, 1.5, 0.21);
    const redHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.78, 0.03),
      new THREE.MeshBasicMaterial({ color: '#EF4444' }),
    );
    redHand.position.y = 0.32;
    handPivot.add(redHand);
    handPivot.userData.subAnim = { type: 'spin_z', speed: -2.4 };
    root.add(handPivot);
  } else if (kind === 'smartphone_screen') {
    hasBuiltInLabel = true;
    const frame = createInkOutlinedMesh(new THREE.BoxGeometry(1.75, 3.1, 0.18), '#1E293B', inkHex);
    frame.position.y = 1.6;
    root.add(frame);
    const screenTex = makeCanvasTexture(420, 740, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      // Status bar pill
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(w * 0.32, 24, w * 0.36, 28, 14);
      ctx.fill();
      // Notification card
      ctx.fillStyle = '#FEF3C7';
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.roundRect(28, 130, w - 56, 310, 26);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#DC2626';
      ctx.font = '900 34px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ALERT', w * 0.5, 188);

      ctx.fillStyle = '#0F172A';
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textBaseline = 'middle';
      drawWrappedText(ctx, (obj.label || 'NEW UPDATE').toUpperCase(), w * 0.5, 310, w - 96, 54, 3);

      // Bottom graphic bars
      const cols = ['#38BDF8', '#FACC15', '#F43F5E'];
      cols.forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(44 + i * 116, 510 + (2 - i) * 35, 92, 160 - (2 - i) * 35, 14);
        ctx.fill();
      });
    });
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.56, 2.86),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    screen.position.set(0, 1.6, 0.105);
    root.add(screen);
  } else if (kind === 'coffee_cup') {
    hasBuiltInLabel = true;
    const cup = createInkOutlinedMesh(new THREE.CylinderGeometry(0.72, 0.52, 1.9, 18), '#FFFDF7', inkHex);
    cup.position.y = 0.95;
    root.add(cup);
    const sleeve = createInkOutlinedMesh(new THREE.CylinderGeometry(0.69, 0.61, 0.78, 18), '#C28B56', inkHex);
    sleeve.position.y = 1.05;
    root.add(sleeve);
    const lid = createInkOutlinedMesh(new THREE.CylinderGeometry(0.76, 0.78, 0.24, 18), '#F1F5F9', inkHex);
    lid.position.y = 2.02;
    root.add(lid);
    // Label on sleeve front
    const lblTex = makeCanvasTexture(384, 160, (ctx, w, h) => {
      ctx.fillStyle = '#C28B56';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1E293B';
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || '$12 COFFEE').toUpperCase().slice(0, 14), w * 0.5, h * 0.52);
    });
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(1.12, 0.46),
      new THREE.MeshBasicMaterial({ map: lblTex }),
    );
    badge.position.set(0, 1.05, 0.68);
    root.add(badge);
    // Animated rising hot steam puffs
    for (let i = 0; i < 3; i++) {
      const puff = createInkOutlinedMesh(new THREE.SphereGeometry(0.18 + i * 0.04, 10, 8), '#FFFFFF', inkHex, false);
      const baseY = 2.45 + i * 0.3;
      puff.position.set((i - 1) * 0.22, baseY, 0);
      puff.userData.subAnim = { type: 'steam_rise', baseX: (i - 1) * 0.22, baseY, phaseOffset: i * 1.2 };
      root.add(puff);
    }
  } else if (kind === 'car_sedan') {
    plaqueZ = 1.35;
    const chassis = createInkOutlinedMesh(new THREE.BoxGeometry(3.2, 0.75, 1.5), primary || '#EF4444', inkHex);
    chassis.position.y = 0.62;
    root.add(chassis);
    const cabin = createInkOutlinedMesh(new THREE.BoxGeometry(1.75, 0.72, 1.35), primary || '#EF4444', inkHex);
    cabin.position.set(-0.1, 1.32, 0);
    root.add(cabin);
    const windshield = createInkOutlinedMesh(new THREE.BoxGeometry(1.52, 0.52, 1.38), '#93C5FD', inkHex, false);
    windshield.position.set(-0.1, 1.32, 0);
    root.add(windshield);
    for (const wz of [-0.52, 0.52]) {
      const headlight = createInkOutlinedMesh(new THREE.BoxGeometry(0.1, 0.22, 0.26), '#FEF08A', inkHex, false);
      headlight.position.set(1.62, 0.68, wz);
      root.add(headlight);
    }
    for (const wx of [-0.95, 0.95]) {
      for (const wz of [-0.76, 0.76]) {
        const wheel = createInkOutlinedMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14), '#1E293B', inkHex);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.34, wz);
        root.add(wheel);
      }
    }
  } else if (kind === 'megaphone_alert') {
    hasBuiltInLabel = true;
    const cone = createInkOutlinedMesh(new THREE.ConeGeometry(0.76, 1.65, 16), primary || '#EF4444', inkHex, true, 0.38, 0.18);
    cone.rotation.z = Math.PI / 2;
    cone.position.set(-0.2, 1.48, 0);
    root.add(cone);
    const rim = createInkOutlinedMesh(new THREE.TorusGeometry(0.76, 0.075, 8, 18), '#FFFFFF', inkHex, true, 0.35, 0.1);
    rim.rotation.y = Math.PI / 2;
    rim.position.set(0.62, 1.48, 0);
    root.add(rim);
    const grip = createInkOutlinedMesh(new THREE.BoxGeometry(0.22, 0.78, 0.2), '#334155', inkHex, true, 0.45, 0.4);
    grip.position.set(-0.78, 0.92, 0);
    grip.rotation.z = 0.25;
    root.add(grip);
    // Animated pulsing sound wave rings
    for (let i = 1; i <= 2; i++) {
      const wave = createInkOutlinedMesh(new THREE.TorusGeometry(0.46 + i * 0.26, 0.042, 8, 18), '#FACC15', inkHex, false, 0.25, 0.2);
      wave.rotation.y = Math.PI / 2;
      wave.position.set(0.72 + i * 0.28, 1.48, 0);
      wave.userData.subAnim = { type: 'ripple_pulse', freq: 3.2, phaseOffset: i * 0.9 };
      root.add(wave);
    }
    // Dynamic parsed bracketed alert callout badge floating cleanly above/in front of megaphone
    const alertText = resolvedLabel || chalkboardContent?.title || 'ALERT';
    const alertTex = makeAutoFittedBadgeTexture(alertText, {
      width: 512,
      height: 168,
      bgHex: '#FEF08A',
      borderHex: inkHex,
      accentHex: '#EF4444',
      textHex: inkHex,
      maxLines: 2,
    });
    const alertBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(1.56, 0.52),
      new THREE.MeshBasicMaterial({ map: alertTex, side: THREE.DoubleSide }),
    );
    alertBoard.position.set(0.15, 2.48, 0.15);
    alertBoard.userData.subAnim = { type: 'bob_y', baseY: 2.48, ampY: 0.07, freq: 5.5 };
    root.add(alertBoard);
  } else if (kind === 'earth_globe') {
    plaqueZ = 1.25;
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.72, 0.88, 0.26, 16), '#7C4D25', inkHex);
    base.position.y = 0.13;
    root.add(base);
    const stem = createInkOutlinedMesh(new THREE.CylinderGeometry(0.12, 0.16, 0.72, 10), '#D4AF37', inkHex);
    stem.position.y = 0.56;
    root.add(stem);
    const arc = createInkOutlinedMesh(new THREE.TorusGeometry(1.15, 0.07, 10, 24, Math.PI), '#D4AF37', inkHex);
    arc.position.y = 1.95;
    arc.rotation.z = -Math.PI / 2;
    root.add(arc);

    const earthTex = makeCanvasTexture(512, 256, (ctx, w, h) => {
      ctx.fillStyle = '#2B8AE2';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#4EBA5B';
      const blobs: Array<[number, number, number, number]> = [
        [120, 95, 65, 42],
        [155, 165, 42, 50],
        [270, 90, 82, 48],
        [285, 160, 48, 46],
        [395, 115, 68, 42],
        [420, 190, 38, 26],
      ];
      for (const [x, y, rx, ry] of blobs) {
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Polar caps
      ctx.fillStyle = '#EFF6FF';
      ctx.fillRect(0, 0, w, 20);
      ctx.fillRect(0, h - 20, w, 20);
    });
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.02, 22, 18),
      new THREE.MeshToonMaterial({ map: earthTex, gradientMap: SHARED_GRADIENT }),
    );
    sphere.position.y = 1.95;
    sphere.rotation.z = 0.35;
    sphere.castShadow = true;
    sphere.userData.subAnim = { type: 'spin_y', speed: 0.75 };
    root.add(sphere);
  } else if (kind === 'brain_model') {
    plaqueZ = 1.25;
    const plinth = createInkOutlinedMesh(new THREE.CylinderGeometry(0.95, 1.1, 0.45, 16), '#334155', inkHex);
    plinth.position.y = 0.22;
    root.add(plinth);
    const stem = createInkOutlinedMesh(new THREE.CylinderGeometry(0.24, 0.32, 0.72, 12), '#F5B8C8', inkHex);
    stem.position.y = 0.76;
    root.add(stem);
    // Dual sculpted hemispheres
    const lobes: Array<[number, number, number, number]> = [
      [-0.45, 1.62, 0.15, 0.62],
      [0.45, 1.62, 0.15, 0.62],
      [-0.38, 1.85, -0.32, 0.52],
      [0.38, 1.85, -0.32, 0.52],
      [-0.42, 1.35, -0.22, 0.45],
      [0.42, 1.35, -0.22, 0.45],
    ];
    for (const [lx, ly, lz, r] of lobes) {
      const lobe = createInkOutlinedMesh(new THREE.DodecahedronGeometry(r, 1), '#F48FB1', inkHex);
      lobe.position.set(lx, ly, lz);
      root.add(lobe);
    }
    // Glowing yellow thought spark hovering & spinning on top
    const spark = createInkOutlinedMesh(new THREE.OctahedronGeometry(0.32, 0), '#FACC15', inkHex, false);
    spark.position.set(0, 2.75, 0);
    spark.userData.subAnim = { type: 'spin_bob', baseY: 2.75, ampY: 0.16, freq: 4.5, speed: 2.4 };
    root.add(spark);
  } else if (kind === 'hospital_heart') {
    plaqueZ = 1.25;
    const stand = createInkOutlinedMesh(new THREE.BoxGeometry(1.9, 0.28, 1.1), '#E2E8F0', inkHex);
    stand.position.y = 0.14;
    root.add(stand);
    // Pulsing anatomical cartoon heart pivoted at center
    const heartGroup = new THREE.Group();
    heartGroup.position.set(0, 1.48, 0.15);
    const lobeL = createInkOutlinedMesh(new THREE.SphereGeometry(0.56, 14, 12), '#EF4444', inkHex);
    lobeL.position.set(-0.42, 0.3, 0);
    heartGroup.add(lobeL);
    const lobeR = createInkOutlinedMesh(new THREE.SphereGeometry(0.56, 14, 12), '#EF4444', inkHex);
    lobeR.position.set(0.42, 0.3, 0);
    heartGroup.add(lobeR);
    const tip = createInkOutlinedMesh(new THREE.ConeGeometry(0.86, 1.32, 14), '#DC2626', inkHex);
    tip.rotation.x = Math.PI;
    tip.position.set(0, -0.43, 0);
    heartGroup.add(tip);
    heartGroup.userData.subAnim = { type: 'pulse', amp: 0.11, freq: 6.2 };
    root.add(heartGroup);
    // ECG screen behind heart
    const ecgTex = makeCanvasTexture(420, 220, (ctx, w, h) => {
      ctx.fillStyle = '#0B1324';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.55);
      ctx.lineTo(120, h * 0.55);
      ctx.lineTo(155, h * 0.2);
      ctx.lineTo(190, h * 0.85);
      ctx.lineTo(225, h * 0.35);
      ctx.lineTo(260, h * 0.55);
      ctx.lineTo(w, h * 0.55);
      ctx.stroke();
    });
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 1.15),
      new THREE.MeshBasicMaterial({ map: ecgTex }),
    );
    screen.position.set(0, 1.65, -0.55);
    root.add(screen);
  } else if (kind === 'chart_bar_graph') {
    hasBuiltInLabel = true;
    const base = createInkOutlinedMesh(new THREE.BoxGeometry(3.2, 0.28, 1.2), '#334155', inkHex);
    base.position.y = 0.14;
    root.add(base);
    const heights = [0.75, 1.35, 2.05, 2.85];
    const barColors = ['#38BDF8', '#FACC15', '#FB923C', '#22C55E'];
    heights.forEach((bh, i) => {
      const bar = createInkOutlinedMesh(new THREE.BoxGeometry(0.52, bh, 0.52), barColors[i], inkHex);
      bar.position.set(-1.05 + i * 0.7, 0.28 + bh * 0.5, 0);
      root.add(bar);
    });
    // Header plaque at top
    const titleTex = makeCanvasTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 46px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((obj.label || 'PROFIT SPIKE ↑').toUpperCase().slice(0, 18), w * 0.5, h * 0.54);
    });
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.65),
      new THREE.MeshBasicMaterial({ map: titleTex }),
    );
    banner.position.set(0, 3.65, 0.1);
    root.add(banner);
  } else if (kind === 'bank_vault' || kind === 'vault_door') {
    plaqueZ = 1.35;
    const safeBody = createInkOutlinedMesh(new THREE.BoxGeometry(2.8, 2.8, 1.6), '#475569', inkHex);
    safeBody.position.y = 1.4;
    root.add(safeBody);
    const door = createInkOutlinedMesh(new THREE.CylinderGeometry(1.05, 1.05, 0.26, 20), '#94A3B8', inkHex);
    door.rotation.x = Math.PI / 2;
    door.position.set(0, 1.45, 0.85);
    root.add(door);
    const vaultWheel = new THREE.Group();
    vaultWheel.position.set(0, 1.45, 1.04);
    const wheel = createInkOutlinedMesh(new THREE.TorusGeometry(0.45, 0.07, 8, 16), '#F5C542', inkHex);
    vaultWheel.add(wheel);
    for (let s = 0; s < 4; s++) {
      const spoke = createInkOutlinedMesh(new THREE.BoxGeometry(0.92, 0.09, 0.09), '#F5C542', inkHex);
      spoke.rotation.z = (s * Math.PI) / 4;
      vaultWheel.add(spoke);
    }
    vaultWheel.userData.subAnim = { type: 'spin_z', speed: 0.95 };
    root.add(vaultWheel);
  } else if (kind === 'factory_conveyor') {
    plaqueZ = 1.25;
    const belt = createInkOutlinedMesh(new THREE.BoxGeometry(4.2, 0.36, 1.3), '#334155', inkHex);
    belt.position.y = 1.05;
    root.add(belt);
    for (const lx of [-1.7, 0, 1.7]) {
      const leg = createInkOutlinedMesh(new THREE.BoxGeometry(0.22, 0.9, 1.1), '#64748B', inkHex);
      leg.position.set(lx, 0.45, 0);
      root.add(leg);
    }
    const crateColors = ['#F59E0B', '#38BDF8', '#22C55E'];
    for (let i = 0; i < 3; i++) {
      const crate = createInkOutlinedMesh(new THREE.BoxGeometry(0.75, 0.72, 0.75), crateColors[i], inkHex);
      crate.position.set(-1.3 + i * 1.3, 1.6, 0);
      root.add(crate);
    }
  } else if (kind === 'bridge_truss') {
    plaqueZ = 1.45;
    const deck = createInkOutlinedMesh(new THREE.BoxGeometry(5.6, 0.35, 1.9), '#64748B', inkHex);
    deck.position.y = 1.25;
    root.add(deck);
    for (const px of [-2.4, 2.4]) {
      const pier = createInkOutlinedMesh(new THREE.BoxGeometry(0.75, 1.25, 1.95), '#94A3B8', inkHex);
      pier.position.set(px, 0.62, 0);
      root.add(pier);
    }
    for (const az of [-0.88, 0.88]) {
      const arch = createInkOutlinedMesh(new THREE.TorusGeometry(2.15, 0.11, 8, 20, Math.PI), secondary || '#DC2626', inkHex);
      arch.position.set(0, 1.35, az);
      root.add(arch);
    }
  } else if (kind === 'water_tank') {
    plaqueZ = 1.25;
    for (const lx of [-0.75, 0.75]) {
      for (const lz of [-0.75, 0.75]) {
        const leg = createInkOutlinedMesh(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 8), '#475569', inkHex);
        leg.position.set(lx, 0.8, lz);
        root.add(leg);
      }
    }
    const drum = createInkOutlinedMesh(new THREE.CylinderGeometry(1.05, 1.05, 1.6, 16), primary || '#38BDF8', inkHex);
    drum.position.y = 2.35;
    root.add(drum);
    const cap = createInkOutlinedMesh(new THREE.ConeGeometry(1.15, 0.65, 16), '#64748B', inkHex);
    cap.position.y = 3.45;
    root.add(cap);
  } else if (kind === 'bookshelf_desk') {
    plaqueZ = 1.15;
    const top = createInkOutlinedMesh(new THREE.BoxGeometry(2.6, 0.18, 1.3), '#A46431', inkHex);
    top.position.y = 1.15;
    root.add(top);
    for (const lx of [-1.1, 1.1]) {
      const leg = createInkOutlinedMesh(new THREE.BoxGeometry(0.18, 1.1, 1.1), '#6B4223', inkHex);
      leg.position.set(lx, 0.55, 0);
      root.add(leg);
    }
    const laptop = createInkOutlinedMesh(new THREE.BoxGeometry(0.85, 0.62, 0.08), '#38BDF8', inkHex);
    laptop.position.set(-0.2, 1.56, -0.15);
    root.add(laptop);
    const bookColors = ['#DC2626', '#2563EB', '#F59E0B'];
    bookColors.forEach((bc, i) => {
      const book = createInkOutlinedMesh(new THREE.BoxGeometry(0.55, 0.16, 0.42), bc, inkHex);
      book.position.set(0.75, 1.32 + i * 0.17, 0.05);
      root.add(book);
    });
  } else if (kind === 'trophy_pedestal') {
    plaqueZ = 1.05;
    const step1 = createInkOutlinedMesh(new THREE.BoxGeometry(1.4, 0.4, 1.4), '#CBD5E1', inkHex);
    step1.position.y = 0.2;
    root.add(step1);
    const step2 = createInkOutlinedMesh(new THREE.BoxGeometry(0.95, 0.75, 0.95), '#E2E8F0', inkHex);
    step2.position.y = 0.78;
    root.add(step2);
    const stem = createInkOutlinedMesh(new THREE.CylinderGeometry(0.16, 0.24, 0.45, 12), '#F5C542', inkHex);
    stem.position.y = 1.38;
    root.add(stem);
    const cup = createInkOutlinedMesh(new THREE.CylinderGeometry(0.58, 0.3, 0.85, 16), '#FFD84D', inkHex);
    cup.position.y = 1.98;
    root.add(cup);
  } else if (kind === 'street_lamp') {
    plaqueZ = 0.85;
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.28, 0.38, 0.35, 10), '#1E293B', inkHex);
    base.position.y = 0.18;
    root.add(base);
    const post = createInkOutlinedMesh(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 10), '#334155', inkHex);
    post.position.y = 1.95;
    root.add(post);
    const arm = createInkOutlinedMesh(new THREE.BoxGeometry(0.85, 0.1, 0.1), '#334155', inkHex);
    arm.position.set(0.35, 3.7, 0);
    root.add(arm);
    const lamp = createInkOutlinedMesh(new THREE.SphereGeometry(0.32, 12, 10), '#FEF08A', inkHex, false);
    lamp.position.set(0.75, 3.45, 0);
    root.add(lamp);
  } else if (kind === 'wooden_cart') {
    plaqueZ = 1.25;
    const bed = createInkOutlinedMesh(new THREE.BoxGeometry(2.4, 0.62, 1.35), '#A46431', inkHex);
    bed.position.y = 0.85;
    root.add(bed);
    for (const wx of [-0.8, 0.8]) {
      for (const wz of [-0.74, 0.74]) {
        const wheel = createInkOutlinedMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14), '#5C381A', inkHex);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.42, wz);
        root.add(wheel);
      }
    }
  } else if (kind === 'protest_sign') {
    hasBuiltInLabel = true;
    const base = createInkOutlinedMesh(new THREE.BoxGeometry(0.9, 0.2, 0.6), '#6B4223', inkHex);
    base.position.y = 0.1;
    root.add(base);
    const stick = createInkOutlinedMesh(new THREE.BoxGeometry(0.14, 2.3, 0.14), '#8B5A2B', inkHex);
    stick.position.y = 1.2;
    root.add(stick);
    const board = createInkOutlinedMesh(new THREE.BoxGeometry(2.3, 1.35, 0.12), '#FFFDF4', inkHex);
    board.position.y = 2.6;
    root.add(board);
    const tex = makeCanvasTexture(512, 300, (ctx, w, h) => {
      ctx.fillStyle = '#FFFDF4';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 16;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#DC2626';
      ctx.font = '900 62px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawWrappedText(ctx, (obj.label || 'STOP THIS!').toUpperCase(), w * 0.5, h * 0.52, w - 56, 68, 2);
    });
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.18, 1.24),
      new THREE.MeshBasicMaterial({ map: tex }),
    );
    face.position.set(0, 2.6, 0.075);
    root.add(face);
  } else if (kind === 'giant_hand') {
    plaqueZ = 1.05;
    const wrist = createInkOutlinedMesh(new THREE.CylinderGeometry(0.42, 0.48, 0.65, 12), '#334155', inkHex);
    wrist.position.y = 0.32;
    root.add(wrist);
    const palm = createInkOutlinedMesh(new THREE.BoxGeometry(1.25, 1.15, 0.42), '#F3C69F', inkHex);
    palm.position.y = 1.2;
    root.add(palm);
    for (let i = 0; i < 4; i++) {
      const fh = i === 1 ? 0.95 : 0.72;
      const finger = createInkOutlinedMesh(new THREE.CylinderGeometry(0.13, 0.14, fh, 10), '#F3C69F', inkHex);
      finger.position.set(-0.44 + i * 0.29, 1.85 + fh * 0.45, 0);
      root.add(finger);
    }
    const thumb = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.15, 0.68, 10), '#F3C69F', inkHex);
    thumb.position.set(-0.78, 1.35, 0.08);
    thumb.rotation.z = 0.65;
    root.add(thumb);
  } else if (kind === 'village_house') {
    plaqueZ = 1.7;
    const body = createInkOutlinedMesh(new THREE.BoxGeometry(3.4, 3.6, 2.8), primary || '#F5E4BE', inkHex);
    body.position.y = 1.8;
    root.add(body);
    const roof = createInkOutlinedMesh(new THREE.ConeGeometry(2.85, 1.65, 4), secondary || '#C84B31', inkHex);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 4.4;
    root.add(roof);
    const door = createInkOutlinedMesh(new THREE.BoxGeometry(0.78, 1.35, 0.14), '#6F4324', inkHex);
    door.position.set(0, 0.68, 1.42);
    root.add(door);
    for (const wy of [1.2, 2.6]) {
      for (const wx of [-0.95, 0.95]) {
        const win = createInkOutlinedMesh(new THREE.BoxGeometry(0.62, 0.72, 0.12), '#8CD3FF', inkHex);
        win.position.set(wx, wy, 1.42);
        root.add(win);
        const shutterL = createInkOutlinedMesh(new THREE.BoxGeometry(0.22, 0.72, 0.14), secondary || '#B83B3B', inkHex);
        shutterL.position.set(wx - 0.42, wy, 1.43);
        root.add(shutterL);
        const shutterR = createInkOutlinedMesh(new THREE.BoxGeometry(0.22, 0.72, 0.14), secondary || '#B83B3B', inkHex);
        shutterR.position.set(wx + 0.42, wy, 1.43);
        root.add(shutterR);
      }
    }
    const chimney = createInkOutlinedMesh(new THREE.BoxGeometry(0.45, 1.1, 0.45), '#9A5B47', inkHex);
    chimney.position.set(0.95, 4.4, -0.4);
    root.add(chimney);
  } else if (kind === 'coin_pile') {
    plaqueZ = 1.95;
    const mound = createInkOutlinedMesh(new THREE.ConeGeometry(1.9, 1.35, 12), '#E2B22B', inkHex);
    mound.position.y = 0.68;
    root.add(mound);
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const rad = 0.6 + (i % 3) * 0.4;
      const coin = createInkOutlinedMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 16), '#FFD84D', inkHex);
      coin.position.set(Math.cos(angle) * rad, 0.24 + (i % 4) * 0.26, Math.sin(angle) * rad);
      coin.rotation.set(0.3 * (i % 2), angle, 0.2);
      root.add(coin);
    }
  } else if (kind === 'wooden_barrel') {
    plaqueZ = 1.0;
    const body = createInkOutlinedMesh(new THREE.CylinderGeometry(0.74, 0.68, 1.35, 12), primary || '#9C6233', inkHex);
    body.position.y = 0.68;
    root.add(body);
    for (const hy of [0.28, 0.68, 1.08]) {
      const hoop = createInkOutlinedMesh(new THREE.TorusGeometry(0.73, 0.045, 8, 18), '#434A57', inkHex);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      root.add(hoop);
    }
    const rim = new THREE.Mesh(
      new THREE.CircleGeometry(0.64, 16),
      new THREE.MeshBasicMaterial({ color: '#2B1B12' }),
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 1.36;
    root.add(rim);
  } else if (kind === 'chicken_coop') {
    plaqueZ = 1.5;
    for (const sx of [-1.0, 1.0]) {
      for (const sz of [-0.75, 0.75]) {
        const leg = createInkOutlinedMesh(new THREE.BoxGeometry(0.16, 0.7, 0.16), '#5C381A', inkHex);
        leg.position.set(sx, 0.35, sz);
        root.add(leg);
      }
    }
    const house = createInkOutlinedMesh(new THREE.BoxGeometry(2.4, 1.4, 1.8), primary || '#B86A31', inkHex);
    house.position.y = 1.35;
    root.add(house);
    const roof = createInkOutlinedMesh(new THREE.BoxGeometry(2.7, 0.22, 2.15), secondary || '#8A2525', inkHex);
    roof.position.y = 2.15;
    roof.rotation.x = 0.12;
    root.add(roof);
    const hatch = createInkOutlinedMesh(new THREE.BoxGeometry(0.55, 0.65, 0.08), '#241726', inkHex);
    hatch.position.set(0, 1.02, 0.92);
    root.add(hatch);
    const ramp = createInkOutlinedMesh(new THREE.BoxGeometry(0.55, 0.09, 1.25), '#D49A4A', inkHex);
    ramp.position.set(0, 0.36, 1.42);
    ramp.rotation.x = 0.56;
    root.add(ramp);
  } else if (kind === 'chalkboard_easel') {
    hasBuiltInLabel = true;
    for (const [lx, lz, rz] of [
      [-0.72, 0, -0.14],
      [0.72, 0, 0.14],
      [0, -0.62, 0],
    ]) {
      const leg = createInkOutlinedMesh(new THREE.BoxGeometry(0.11, 3.05, 0.11), '#A46431', inkHex, true, 0.72, 0.02);
      leg.position.set(lx, 1.48, lz);
      leg.rotation.z = rz;
      if (lz < 0) leg.rotation.x = 0.28;
      root.add(leg);
    }
    const frame = createInkOutlinedMesh(new THREE.BoxGeometry(2.26, 2.52, 0.16), '#BA7236', inkHex, true, 0.68, 0.02);
    frame.position.set(0, 2.24, 0.05);
    root.add(frame);

    // Strictly dynamic chalkboard parsing — ZERO hardcoded "1. SETUP / 2. MECHANISM / 3. REAL REASON" ever!
    const rawBracketOrLabel = parsed.bracketText || resolvedLabel || chalkboardContent?.title || '';
    const explicitLines = (chalkboardContent?.lines || []).map((l) => l.trim()).filter(Boolean);
    const fallbackSentence = (chalkboardContent?.fallbackText || '').trim();

    let boardTitle = (chalkboardContent?.title || rawBracketOrLabel || 'KEY INSIGHT').trim().toUpperCase();
    let bodyLines: string[] = [];

    if (explicitLines.length > 0) {
      bodyLines = explicitLines;
    } else if (rawBracketOrLabel.includes('|') || rawBracketOrLabel.includes('\n')) {
      const parts = rawBracketOrLabel
        .split(/[|\n]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      boardTitle = (parts[0] || boardTitle).toUpperCase();
      bodyLines = parts.slice(1);
    } else if (fallbackSentence) {
      // Split active shot's spoken narration cleanly into punchy chalk lines
      const words = fallbackSentence.split(/\s+/).filter(Boolean);
      const chunks: string[] = [];
      let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > 22 && cur) {
          chunks.push(cur);
          cur = w;
          if (chunks.length >= 3) break;
        } else {
          cur = (cur + ' ' + w).trim();
        }
      }
      if (cur && chunks.length < 4) chunks.push(cur);
      bodyLines = chunks;
    } else if (rawBracketOrLabel) {
      bodyLines = [rawBracketOrLabel];
    }

    const boardTex = makeCanvasTexture(512, 576, (bCtx, w, h) => {
      bCtx.fillStyle = '#1B4332';
      bCtx.fillRect(0, 0, w, h);
      // Subtle chalk board inner border
      bCtx.strokeStyle = 'rgba(255,255,255,0.22)';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(18, 18, w - 36, h - 36);

      // Auto-scaled wrapped title
      bCtx.fillStyle = '#FFE066';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      let titleSize = 46;
      for (; titleSize >= 26; titleSize -= 4) {
        bCtx.font = `900 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
        if (bCtx.measureText(boardTitle).width <= w - 72) break;
      }
      bCtx.font = `900 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
      drawWrappedText(bCtx, boardTitle, w * 0.5, 92, w - 72, titleSize * 1.15, 2);

      bCtx.strokeStyle = 'rgba(255,255,255,0.75)';
      bCtx.lineWidth = 5;
      bCtx.beginPath();
      bCtx.moveTo(46, 154);
      bCtx.lineTo(w - 46, 154);
      bCtx.stroke();

      // Dynamic wrapped chalk body lines (auto-sized to fit cleanly inside board!)
      const activeLines = bodyLines.slice(0, 4);
      const bodyFontSize = activeLines.length <= 2 ? 36 : 30;
      bCtx.font = `800 ${bodyFontSize}px "Plus Jakarta Sans", sans-serif`;
      const availStartY = 225;
      const stepY = activeLines.length <= 2 ? 96 : 74;
      activeLines.forEach((line, idx) => {
        bCtx.fillStyle = idx === 0 ? '#FFFFFF' : '#E2F5EA';
        drawWrappedText(bCtx, line.toUpperCase(), w * 0.5, availStartY + idx * stepY, w - 76, bodyFontSize * 1.16, 2);
      });
    });
    const boardFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.02, 2.28),
      new THREE.MeshBasicMaterial({ map: boardTex }),
    );
    boardFace.position.set(0, 2.24, 0.145);
    root.add(boardFace);
  } else if (kind === 'campfire_spit') {
    plaqueZ = 1.05;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const log = createInkOutlinedMesh(new THREE.CylinderGeometry(0.11, 0.13, 1.1, 8), '#6C4224', inkHex);
      log.position.set(Math.cos(a) * 0.25, 0.12, Math.sin(a) * 0.25);
      log.rotation.z = Math.PI / 2 - 0.2;
      log.rotation.y = a;
      root.add(log);
    }
    const flameOuter = createInkOutlinedMesh(new THREE.ConeGeometry(0.45, 1.15, 7), '#FF6A1A', inkHex, false);
    flameOuter.position.y = 0.65;
    flameOuter.userData.subAnim = { type: 'pulse', amp: 0.12, freq: 11 };
    root.add(flameOuter);
    const flameInner = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.72, 7),
      new THREE.MeshBasicMaterial({ color: '#FFE047' }),
    );
    flameInner.position.y = 0.48;
    flameInner.userData.subAnim = { type: 'pulse', amp: 0.16, freq: 14 };
    root.add(flameInner);
  } else if (kind === 'mechanism_gears' || kind === 'energy_core') {
    plaqueZ = 1.3;
    const pedestal = createInkOutlinedMesh(new THREE.CylinderGeometry(1.1, 1.25, 0.45, 16), '#4B5563', inkHex);
    pedestal.position.y = 0.22;
    root.add(pedestal);
    const gearWheel = new THREE.Group();
    gearWheel.position.set(0, 1.5, 0);
    const gear = createInkOutlinedMesh(new THREE.CylinderGeometry(0.95, 0.95, 0.28, 12), primary || '#F59E0B', inkHex);
    gear.rotation.x = Math.PI / 2;
    gearWheel.add(gear);
    for (let t = 0; t < 8; t++) {
      const a = (t / 8) * Math.PI * 2;
      const tooth = createInkOutlinedMesh(new THREE.BoxGeometry(0.24, 0.24, 0.26), primary || '#F59E0B', inkHex);
      tooth.position.set(Math.cos(a) * 1.04, Math.sin(a) * 1.04, 0);
      tooth.rotation.z = a;
      gearWheel.add(tooth);
    }
    gearWheel.userData.subAnim = { type: 'spin_z', speed: 1.35 };
    root.add(gearWheel);

    const core = createInkOutlinedMesh(new THREE.OctahedronGeometry(0.52, 0), secondary || '#38BDF8', inkHex);
    core.position.set(0, 1.5, 0.28);
    core.userData.subAnim = { type: 'spin_y', speed: -2.2 };
    root.add(core);
  } else if (kind === 'rocket_cutaway' || kind === 'clock_tower') {
    plaqueZ = 1.25;
    if (kind === 'clock_tower') {
      const shaft = createInkOutlinedMesh(new THREE.BoxGeometry(1.5, 3.6, 1.5), primary || '#E7DEC8', inkHex);
      shaft.position.y = 1.8;
      root.add(shaft);
      const spire = createInkOutlinedMesh(new THREE.ConeGeometry(1.15, 1.4, 4), secondary || '#334155', inkHex);
      spire.rotation.y = Math.PI / 4;
      spire.position.y = 4.3;
      root.add(spire);
      const clock = createInkOutlinedMesh(new THREE.CylinderGeometry(0.56, 0.56, 0.12, 18), '#FFFDF7', inkHex);
      clock.rotation.x = Math.PI / 2;
      clock.position.set(0, 2.85, 0.78);
      root.add(clock);
    } else {
      const hull = createInkOutlinedMesh(new THREE.CylinderGeometry(0.75, 0.92, 3.2, 16), primary || '#E2E8F0', inkHex);
      hull.position.y = 1.9;
      root.add(hull);
      const nose = createInkOutlinedMesh(new THREE.ConeGeometry(0.75, 1.25, 16), secondary || '#DC2626', inkHex);
      nose.position.y = 4.1;
      root.add(nose);
      const windowRing = createInkOutlinedMesh(new THREE.TorusGeometry(0.32, 0.08, 10, 18), '#38BDF8', inkHex);
      windowRing.position.set(0, 2.55, 0.78);
      root.add(windowRing);
      for (let f = 0; f < 3; f++) {
        const a = (f / 3) * Math.PI * 2;
        const fin = createInkOutlinedMesh(new THREE.BoxGeometry(0.14, 0.95, 0.65), secondary || '#DC2626', inkHex);
        fin.position.set(Math.cos(a) * 0.95, 0.75, Math.sin(a) * 0.95);
        fin.rotation.y = -a;
        root.add(fin);
      }
    }
  } else if (kind === 'scale_balance') {
    plaqueZ = 1.25;
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.85, 1.0, 0.28, 14), '#5A4A3A', inkHex);
    base.position.y = 0.14;
    root.add(base);
    const pillar = createInkOutlinedMesh(new THREE.CylinderGeometry(0.14, 0.18, 2.3, 12), primary || '#D4AF37', inkHex);
    pillar.position.y = 1.3;
    root.add(pillar);
    const balanceRig = new THREE.Group();
    balanceRig.position.y = 2.4;
    const beam = createInkOutlinedMesh(new THREE.BoxGeometry(2.6, 0.16, 0.16), primary || '#D4AF37', inkHex);
    balanceRig.add(beam);
    for (const side of [-1, 1]) {
      const pan = createInkOutlinedMesh(new THREE.CylinderGeometry(0.55, 0.35, 0.16, 14), '#F5D061', inkHex);
      pan.position.set(side * 1.15, -0.78, 0);
      balanceRig.add(pan);
    }
    balanceRig.userData.subAnim = { type: 'tilt_z', baseRotZ: 0.06, ampZ: 0.16, freq: 2.3 };
    root.add(balanceRig);
  } else if (kind === 'lightbulb_float') {
    plaqueZ = 0.95;
    const bulb = createInkOutlinedMesh(new THREE.SphereGeometry(0.65, 14, 12), '#FFE659', inkHex, false);
    bulb.position.y = 2.8;
    bulb.userData.subAnim = { type: 'pulse', amp: 0.09, freq: 5.0 };
    root.add(bulb);
    const base = createInkOutlinedMesh(new THREE.CylinderGeometry(0.28, 0.24, 0.42, 12), '#9CA3AF', inkHex, false);
    base.position.y = 2.05;
    root.add(base);
  } else if (kind === 'bush_cluster') {
    hasBuiltInLabel = true;
    const trunk = createInkOutlinedMesh(new THREE.CylinderGeometry(0.15, 0.24, 0.72, 10), '#7C4D25', inkHex, true, 0.8, 0.02);
    trunk.position.y = 0.36;
    root.add(trunk);
    const spheres: Array<[number, number, number, number, string]> = [
      [0, 0.92, 0, 0.78, primary || '#4ADE80'],
      [-0.62, 0.72, 0.18, 0.56, '#22C55E'],
      [0.62, 0.74, -0.12, 0.6, '#16A34A'],
      [0.12, 1.44, 0.08, 0.52, '#86EFAC'],
    ];
    for (const [x, y, z, r, col] of spheres) {
      const puff = createInkOutlinedMesh(new THREE.SphereGeometry(r, 16, 14), col, inkHex, true, 0.68, 0.02);
      puff.position.set(x, y, z);
      root.add(puff);
    }
  } else {
    // Universal Semantic Procedural Prop & Holographic Fallback — ZERO empty shots or crude placeholder boxes ever!
    hasBuiltInLabel = true;
    const universalGroup = buildSemanticUniversalProp({
      baseKind: kind,
      resolvedLabel: resolvedLabel || kind.replace(/_/g, ' '),
      primary,
      secondary,
      inkHex,
      isSoftwareGl,
    });
    root.add(universalGroup);
  }

  // Soft radial contact shadow grounding every hero prop to the floor
  const contactShadow = createPropContactShadow(1.3);
  root.add(contactShadow);

  // Attach compact crisp 3D label plaque at front base if the director supplied a visual label on a non-sign prop
  if (!hasBuiltInLabel && resolvedLabel && resolvedLabel.trim().length > 0) {
    const plaque = createPropLabelPlaque(resolvedLabel, inkHex, primary);
    plaque.position.set(0, 0, plaqueZ);
    root.add(plaque);
  }

  root.position.set(obj.position[0], Math.max(0, obj.position[1]), obj.position[2]);
  root.rotation.y = obj.rotationY || 0;
  root.scale.setScalar(obj.scale || 1);
  return root;
}
