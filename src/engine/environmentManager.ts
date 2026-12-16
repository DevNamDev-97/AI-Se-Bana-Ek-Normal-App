import * as THREE from 'three';
import type { AtmosphereType, EnvironmentPreset, Shot } from '../../shared/schemas.ts';

export interface EnvironmentLightingSpec {
  bgHex: string;
  fogHex: string;
  fogDensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  keyHex: string;
  keyIntensity: number;
  keyPos: [number, number, number];
  rimHex: string;
  rimIntensity: number;
  rimPos: [number, number, number];
}

export interface BuiltEnvironmentWorld {
  preset: EnvironmentPreset;
  root: THREE.Group;
  lighting: EnvironmentLightingSpec;
  disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture>;
}

/**
 * Infers an accurate context-aware 3D environment preset for any shot (including legacy plans)
 * so outdoor roads, science cutaways, and tight reactions NEVER fall back to indoor wood planks.
 */
export function inferEnvironmentPreset(shot: Shot): EnvironmentPreset {
  if (shot.environmentPreset) return shot.environmentPreset;

  const propKinds = (shot.objectsAndProps || []).map((o) => o.kind.toLowerCase()).join(' ');
  const ctx = `${shot.beatSummary || ''} ${shot.spokenText || ''} ${propKinds}`.toLowerCase();

  if (
    shot.whoseViewAndCamera === 'TIGHT_REACTION_CU' ||
    shot.whoseViewAndCamera === 'MEME_DEADPAN_ZOOM' ||
    shot.isMemePunchline
  ) {
    return 'STUDIO_CYCLORAMA_CLEAN';
  }

  if (
    shot.whoseViewAndCamera === 'CUTAWAY_CROSS_SECTION' ||
    /\b(vending_coin_xray|xray_mechanism_cutaway|engine_piston_cutaway|airplane_window_cutaway|magnifying_macro_lens|interlocking_gears|pressure_gauge|photon_lattice|copper_coil_generator|rocket_cutaway|energy_core|brain_model|titanium_shield|cutaway|x-?ray|magnetic sensor|copper coil|blueprint|diagram|piston|atom|pressure|gear|force|circuit)\b/.test(
      ctx,
    )
  ) {
    return 'DARK_TECH_BLUEPRINT_STUDIO';
  }

  if (/\b(stratosphere|35,?000|cruising altitude|jet stream|exterior fuselage)\b/.test(ctx)) {
    return 'STRATOSPHERE_EXTERIOR';
  }
  if (/\b(aircraft cabin|airplane cabin|airline seat|overhead bin|in-flight|seatbelt|airplane_fuselage)\b/.test(ctx)) {
    return 'AIRCRAFT_CABIN_DAYLIGHT';
  }
  if (
    /\b(car_hatchback|car_sedan|sports_coupe|fuel_pump_nozzle|road|highway|asphalt|street|traffic|driving|driver|car|gas station|commute)\b/.test(
      ctx,
    )
  ) {
    return 'ASPHALT_ROAD_OUTDOOR';
  }
  if (/\b(ocean_wave_wall|ocean|sea|beach|coast|wave|tsunami|shark|ship|marine|water_tank)\b/.test(ctx)) {
    return 'OCEAN_COASTAL_HORIZON';
  }
  if (
    /\b(skyscraper_cluster|duty_free_shop|shopping_cart|vending_machine|market_stall|airport_terminal|bank_vault|store|shop|mall|city|downtown|office)\b/.test(
      ctx,
    )
  ) {
    return 'URBAN_STOREFRONT_STREET';
  }
  if (/\b(living room|sofa|couch|bedroom|bed_bedroom|kitchen|home|apartment|bookshelf|tv_screen)\b/.test(ctx)) {
    return 'LIVING_ROOM_INTERIOR';
  }

  if (shot.groundStyle === 'night_street' || shot.groundStyle === 'cobblestone_village' || shot.groundStyle === 'grass_meadow') {
    return 'ASPHALT_ROAD_OUTDOOR';
  }
  if (shot.groundStyle === 'airport_tile') {
    return 'URBAN_STOREFRONT_STREET';
  }
  return 'STUDIO_CYCLORAMA_CLEAN';
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  maxAnisotropy = 8,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, maxAnisotropy || 8);
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function buildSkyDome(topHex: string, midHex: string, horizonHex: string): THREE.Mesh {
  const skyTex = makeCanvasTexture(64, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, topHex);
    grad.addColorStop(0.45, midHex);
    grad.addColorStop(0.72, horizonHex);
    grad.addColorStop(1.0, horizonHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(58, 28, 18),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  return mesh;
}

function addStylizedTree(root: THREE.Group, x: number, z: number, scale = 1, inkHex = '#1F2937'): void {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.22, 1.35, 10),
    new THREE.MeshStandardMaterial({ color: '#784A27', roughness: 0.82 }),
  );
  trunk.position.y = 0.675;
  trunk.castShadow = true;
  g.add(trunk);

  const foliageCols = ['#22C55E', '#16A34A', '#4ADE80'];
  const puffs: Array<[number, number, number, number]> = [
    [0, 1.72, 0, 0.72],
    [-0.45, 1.48, 0.16, 0.52],
    [0.44, 1.52, -0.14, 0.54],
    [0.05, 2.18, 0.05, 0.48],
  ];
  puffs.forEach(([px, py, pz, r], i) => {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(r, 14, 12),
      new THREE.MeshStandardMaterial({ color: foliageCols[i % foliageCols.length], roughness: 0.68 }),
    );
    puff.position.set(px, py, pz);
    puff.castShadow = true;
    g.add(puff);
  });

  // Subtle dark contact shadow base
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 16),
    new THREE.MeshBasicMaterial({ color: inkHex, transparent: true, opacity: 0.18, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  g.add(shadow);

  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  root.add(g);
}

function addSoftClouds(root: THREE.Group, yMin: number, yMax: number, zMin: number, zMax: number, count = 8): void {
  const mat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.92,
    metalness: 0.0,
  });
  for (let i = 0; i < count; i++) {
    const cloud = new THREE.Group();
    const cx = -16 + ((i * 7.3) % 32);
    const cy = yMin + ((i * 2.1) % Math.max(1, yMax - yMin));
    const cz = zMin - ((i * 3.7) % Math.max(2, Math.abs(zMax - zMin)));
    for (let p = 0; p < 4; p++) {
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(0.95 + (p % 2) * 0.42, 12, 10),
        mat,
      );
      s.position.set((p - 1.5) * 0.85, (p % 2) * 0.28, (p % 3) * 0.18);
      s.scale.set(1.25, 0.72, 0.85);
      cloud.add(s);
    }
    cloud.position.set(cx, cy, cz);
    cloud.userData.subAnim = {
      type: 'bob_y',
      baseY: cy,
      ampY: 0.12,
      freq: 0.45 + (i % 3) * 0.12,
      phaseOffset: i * 1.1,
    };
    root.add(cloud);
  }
}

export function buildEnvironmentWorld(params: {
  preset: EnvironmentPreset;
  atmosphere: AtmosphereType;
  inkHex: string;
  accentHex: string;
  maxAnisotropy: number;
}): BuiltEnvironmentWorld {
  const { preset, atmosphere, inkHex, maxAnisotropy } = params;
  const root = new THREE.Group();
  const isNight = atmosphere === 'night_lantern';
  const isSunset = atmosphere === 'golden_evening';

  let lighting: EnvironmentLightingSpec = {
    bgHex: '#8EC5FC',
    fogHex: '#C7E2FF',
    fogDensity: 0.014,
    hemiSkyHex: '#E0F2FE',
    hemiGroundHex: '#94A3B8',
    hemiIntensity: 1.12,
    keyHex: '#FFF6E3',
    keyIntensity: 1.75,
    keyPos: [9, 16, 11],
    rimHex: '#7DD3FC',
    rimIntensity: 0.72,
    rimPos: [-8, 9, -10],
  };

  if (preset === 'ASPHALT_ROAD_OUTDOOR') {
    const skyTop = isNight ? '#0F172A' : isSunset ? '#2563EB' : '#3B82F6';
    const skyMid = isNight ? '#1E293B' : isSunset ? '#FB923C' : '#7DD3FC';
    const skyHor = isNight ? '#334155' : isSunset ? '#FDE68A' : '#E0F2FE';
    root.add(buildSkyDome(skyTop, skyMid, skyHor));

    lighting = {
      bgHex: skyMid,
      fogHex: skyHor,
      fogDensity: 0.015,
      hemiSkyHex: isNight ? '#64748B' : '#E0F2FE',
      hemiGroundHex: '#475569',
      hemiIntensity: isNight ? 0.85 : 1.18,
      keyHex: isSunset ? '#FDBA74' : '#FFF8E8',
      keyIntensity: isNight ? 1.15 : 1.85,
      keyPos: [10, 18, 12],
      rimHex: '#93C5FD',
      rimIntensity: 0.65,
      rimPos: [-9, 8, -11],
    };

    // Grassy shoulders on either side of the road
    const grassTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = isNight ? '#1E3A2F' : '#4FA65B';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 240; i++) {
          ctx.fillStyle = i % 2 === 0 ? (isNight ? '#183026' : '#45954F') : (isNight ? '#244638' : '#5DB869');
          ctx.fillRect((i * 73) % w, (i * 41) % h, 22, 8);
        }
      },
      maxAnisotropy,
      14,
      14,
    );
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.88 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    root.add(ground);

    // Wide textured asphalt road running through center with dashed lane stripes & concrete curbs
    const roadTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#2B313B';
        ctx.fillRect(0, 0, w, h);
        // Subtle asphalt grain
        for (let i = 0; i < 1600; i++) {
          const x = (i * 97) % w;
          const y = (i * 53) % h;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
          ctx.fillRect(x, y, 3, 3);
        }
        // White solid edge lines
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(22, 0, 12, h);
        ctx.fillRect(w - 34, 0, 12, h);
        // Yellow dashed center divider
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(w / 2 - 8, 36, 16, 165);
        ctx.fillRect(w / 2 - 8, 290, 16, 165);
      },
      maxAnisotropy,
      1,
      9,
    );
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(8.6, 86),
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.78, metalness: 0.05 }),
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.012;
    road.receiveShadow = true;
    root.add(road);

    // Concrete curbs & sidewalks
    const curbMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.72 });
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 84), curbMat);
      curb.position.set(side * 4.5, 0.08, 0);
      curb.receiveShadow = true;
      root.add(curb);
    }

    // Roadside trees + distant low-poly buildings + clouds in background depth (z <= -8)
    for (const tz of [-7, -14, -22, -30]) {
      addStylizedTree(root, -6.4, tz, 1.05, inkHex);
      addStylizedTree(root, 6.4, tz - 2.2, 1.0, inkHex);
    }
    const bldgCols = ['#94A3B8', '#CBD5E1', '#64748B', '#E2E8F0'];
    for (let i = 0; i < 6; i++) {
      const bx = (i % 2 === 0 ? -1 : 1) * (8.5 + (i % 3) * 2.2);
      const bz = -15 - i * 4.5;
      const bh = 4.2 + (i % 3) * 2.4;
      const bldg = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, bh, 3.0),
        new THREE.MeshStandardMaterial({ color: bldgCols[i % bldgCols.length], roughness: 0.7 }),
      );
      bldg.position.set(bx, bh / 2, bz);
      root.add(bldg);
    }
    if (!isNight) addSoftClouds(root, 7.5, 13.5, -14, -36, 7);
  } else if (preset === 'DARK_TECH_BLUEPRINT_STUDIO') {
    root.add(buildSkyDome('#050914', '#0B1326', '#111C33'));

    lighting = {
      bgHex: '#0B1120',
      fogHex: '#0B1120',
      fogDensity: 0.022,
      hemiSkyHex: '#38BDF8',
      hemiGroundHex: '#0F172A',
      hemiIntensity: 0.78,
      keyHex: '#FFFFFF',
      keyIntensity: 1.95,
      keyPos: [6, 13, 9],
      rimHex: '#38BDF8',
      rimIntensity: 1.35,
      rimPos: [-7, 7, -8],
    };

    // Glowing cyan coordinate blueprint grid floor
    const gridTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#0B1120';
        ctx.fillRect(0, 0, w, h);
        // Minor grid lines
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= w; i += 64) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, h);
          ctx.moveTo(0, i);
          ctx.lineTo(w, i);
          ctx.stroke();
        }
        // Major glowing lines
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, w - 4, h - 4);
        // Crosshair intersection dots
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.arc(w / 2, h / 2, 5, 0, Math.PI * 2);
        ctx.fill();
      },
      maxAnisotropy,
      20,
      20,
    );
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(76, 76),
      new THREE.MeshStandardMaterial({
        map: gridTex,
        roughness: 0.38,
        metalness: 0.25,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    // Subtle illuminated circular floor measurement ring around stage center
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.46, 48),
      new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.018, -1.6);
    root.add(ring);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 4.26, 56),
      new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
      }),
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.set(0, 0.016, -1.6);
    root.add(outerRing);
  } else if (preset === 'AIRCRAFT_CABIN_DAYLIGHT') {
    root.add(buildSkyDome('#2563EB', '#60A5FA', '#E0F2FE'));

    lighting = {
      bgHex: '#DCE8F5',
      fogHex: '#DCE8F5',
      fogDensity: 0.01,
      hemiSkyHex: '#FFFFFF',
      hemiGroundHex: '#94A3B8',
      hemiIntensity: 1.28,
      keyHex: '#FFFDF6',
      keyIntensity: 1.75,
      keyPos: [6, 10, 8],
      rimHex: '#BAE6FD',
      rimIntensity: 0.78,
      rimPos: [-7, 6, -5],
    };

    // Cabin aisle carpet floor
    const carpetTex = makeCanvasTexture(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#3B4B61';
        for (let y = 0; y < h; y += 16) {
          ctx.fillRect(0, y, w, 6);
        }
      },
      maxAnisotropy,
      12,
      12,
    );
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 0.88 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    // Curved white composite cabin wall + sunlit oval windows along background
    const wallMat = new THREE.MeshStandardMaterial({ color: '#F1F5F9', roughness: 0.42, metalness: 0.08 });
    const cabinWall = new THREE.Mesh(new THREE.BoxGeometry(18, 7.5, 0.4), wallMat);
    cabinWall.position.set(0, 3.75, -5.8);
    cabinWall.receiveShadow = true;
    root.add(cabinWall);

    // Overhead bin curve
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 18, 16, 1, false, 0, Math.PI), wallMat);
    bin.rotation.z = Math.PI / 2;
    bin.position.set(0, 6.4, -4.7);
    root.add(bin);

    // Bright sunlit cabin windows along back wall
    for (const wx of [-4.2, -1.4, 1.4, 4.2]) {
      const bezel = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.46, 0.48, 8, 16),
        new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.35 }),
      );
      bezel.scale.set(1, 1, 0.2);
      bezel.position.set(wx, 3.1, -5.56);
      root.add(bezel);

      const pane = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.37, 0.38, 8, 16),
        new THREE.MeshBasicMaterial({ color: '#BAE6FD' }),
      );
      pane.scale.set(1, 1, 0.14);
      pane.position.set(wx, 3.1, -5.48);
      root.add(pane);
    }

    // Blue upholstered airline seats in depth
    const seatMat = new THREE.MeshStandardMaterial({ color: '#1D4ED8', roughness: 0.72 });
    const headrestMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.65 });
    for (const sx of [-3.4, -2.1, 2.2, 3.5]) {
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.65, 0.24), seatMat);
      seatBack.position.set(sx, 1.45, -4.4);
      seatBack.rotation.x = -0.1;
      seatBack.castShadow = true;
      root.add(seatBack);

      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.85), seatMat);
      cushion.position.set(sx, 0.68, -3.98);
      root.add(cushion);

      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.36, 0.08), headrestMat);
      headrest.position.set(sx, 2.02, -4.24);
      root.add(headrest);
    }
  } else if (preset === 'STRATOSPHERE_EXTERIOR') {
    root.add(buildSkyDome('#0B1D51', '#1D4ED8', '#93C5FD'));

    lighting = {
      bgHex: '#1D4ED8',
      fogHex: '#60A5FA',
      fogDensity: 0.01,
      hemiSkyHex: '#93C5FD',
      hemiGroundHex: '#1E3A8A',
      hemiIntensity: 1.05,
      keyHex: '#FFFBEB',
      keyIntensity: 2.0,
      keyPos: [12, 14, 10],
      rimHex: '#38BDF8',
      rimIntensity: 1.15,
      rimPos: [-10, 8, -10],
    };

    // High-altitude sunlit cloud sea far below
    const cloudFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({
        color: '#E0F2FE',
        roughness: 0.9,
        transparent: true,
        opacity: 0.85,
      }),
    );
    cloudFloor.rotation.x = -Math.PI / 2;
    cloudFloor.position.y = -0.05;
    cloudFloor.receiveShadow = true;
    root.add(cloudFloor);

    addSoftClouds(root, 0.5, 4.5, -6, -28, 12);
    addSoftClouds(root, 6.0, 12.0, -14, -36, 6);
  } else if (preset === 'LIVING_ROOM_INTERIOR') {
    root.add(buildSkyDome('#E7DFD3', '#EFE9DF', '#F7F3EC'));

    lighting = {
      bgHex: '#EFE9DF',
      fogHex: '#EFE9DF',
      fogDensity: 0.01,
      hemiSkyHex: '#FFF8EB',
      hemiGroundHex: '#B49A7D',
      hemiIntensity: 1.18,
      keyHex: '#FFF3DC',
      keyIntensity: 1.65,
      keyPos: [7, 11, 9],
      rimHex: '#BAE6FD',
      rimIntensity: 0.55,
      rimPos: [-7, 7, -8],
    };

    // Warm light oak floor with subtle modern woven rug
    const floorTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#D7B992';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(138, 98, 57, 0.25)';
        ctx.lineWidth = 3;
        for (let y = 0; y < h; y += 64) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      },
      maxAnisotropy,
      8,
      8,
    );
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 44),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 0.04, 4.6),
      new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.92 }),
    );
    rug.position.set(0, 0.02, -1.2);
    rug.receiveShadow = true;
    root.add(rug);

    // Warm plaster back wall + baseboard + sunlit window + cozy sofa + bookshelf
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(24, 9, 0.4),
      new THREE.MeshStandardMaterial({ color: '#F5EFE6', roughness: 0.82 }),
    );
    backWall.position.set(0, 4.5, -6.5);
    backWall.receiveShadow = true;
    root.add(backWall);

    const sofaMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.78 });
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.85, 1.5), sofaMat);
    sofaBase.position.set(-2.6, 0.425, -5.2);
    root.add(sofaBase);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.05, 0.35), sofaMat);
    sofaBack.position.set(-2.6, 1.22, -5.78);
    root.add(sofaBack);

    // Sunlit window on back wall
    const winFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.4, 0.16),
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.4 }),
    );
    winFrame.position.set(2.4, 3.6, -6.26);
    root.add(winFrame);
    const winSky = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 2.1),
      new THREE.MeshBasicMaterial({ color: '#BAE6FD' }),
    );
    winSky.position.set(2.4, 3.6, -6.16);
    root.add(winSky);
  } else if (preset === 'OCEAN_COASTAL_HORIZON') {
    root.add(buildSkyDome('#1D4ED8', '#60A5FA', '#E0F2FE'));

    lighting = {
      bgHex: '#60A5FA',
      fogHex: '#CFE8FF',
      fogDensity: 0.012,
      hemiSkyHex: '#E0F2FE',
      hemiGroundHex: '#0369A1',
      hemiIntensity: 1.15,
      keyHex: '#FFF8E1',
      keyIntensity: 1.9,
      keyPos: [10, 18, 12],
      rimHex: '#38BDF8',
      rimIntensity: 0.88,
      rimPos: [-9, 8, -12],
    };

    // Animated translucent water surface + sandy foreground beach shore
    const waterTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#0284C7';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
        ctx.lineWidth = 6;
        for (let y = 24; y < h; y += 54) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += 32) {
            const wy = y + Math.sin((x / w) * Math.PI * 4) * 10;
            if (x === 0) ctx.moveTo(x, wy);
            else ctx.lineTo(x, wy);
          }
          ctx.stroke();
        }
      },
      maxAnisotropy,
      10,
      10,
    );
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({
        map: waterTex,
        roughness: 0.22,
        metalness: 0.12,
      }),
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = 0.0;
    ocean.receiveShadow = true;
    root.add(ocean);

    // Warm sandy pier/shore apron in foreground so grounded characters have solid footing
    const shore = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 5.2, 0.12, 32),
      new THREE.MeshStandardMaterial({ color: '#FDE68A', roughness: 0.88 }),
    );
    shore.position.set(0, 0.02, -0.5);
    shore.receiveShadow = true;
    root.add(shore);

    addSoftClouds(root, 7.0, 13.0, -14, -36, 8);
  } else if (preset === 'URBAN_STOREFRONT_STREET') {
    root.add(buildSkyDome('#38BDF8', '#93C5FD', '#E2E8F0'));

    lighting = {
      bgHex: '#CBD5E1',
      fogHex: '#E2E8F0',
      fogDensity: 0.013,
      hemiSkyHex: '#F8FAFC',
      hemiGroundHex: '#64748B',
      hemiIntensity: 1.15,
      keyHex: '#FFF9EC',
      keyIntensity: 1.75,
      keyPos: [9, 16, 11],
      rimHex: '#7DD3FC',
      rimIntensity: 0.65,
      rimPos: [-8, 8, -10],
    };

    // Clean tiled urban plaza pavement
    const tileTex = makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#CBD5E1';
        ctx.fillRect(0, 0, w, h);
        const step = 128;
        for (let x = 0; x < w; x += step) {
          for (let y = 0; y < h; y += step) {
            ctx.fillStyle = ((x + y) / step) % 2 === 0 ? '#E2E8F0' : '#D4DCE6';
            ctx.fillRect(x + 3, y + 3, step - 6, step - 6);
          }
        }
      },
      maxAnisotropy,
      14,
      14,
    );
    const pavement = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.64 }),
    );
    pavement.rotation.x = -Math.PI / 2;
    pavement.receiveShadow = true;
    root.add(pavement);

    // Clean modern glass-front city buildings in background depth
    const facades: Array<[number, number, number, string]> = [
      [-6.5, 6.2, -10.5, '#E2E8F0'],
      [0.0, 7.8, -12.0, '#CBD5E1'],
      [6.5, 6.6, -10.5, '#F1F5F9'],
    ];
    for (const [fx, fh, fz, col] of facades) {
      const building = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, fh, 3.6),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.52 }),
      );
      building.position.set(fx, fh / 2, fz);
      root.add(building);

      const glassBand = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 1.9, 0.14),
        new THREE.MeshStandardMaterial({
          color: '#38BDF8',
          roughness: 0.18,
          metalness: 0.25,
          transparent: true,
          opacity: 0.72,
        }),
      );
      glassBand.position.set(fx, 1.35, fz + 1.82);
      root.add(glassBand);
    }
    addSoftClouds(root, 8.0, 14.0, -16, -34, 6);
  } else {
    // STUDIO_CYCLORAMA_CLEAN — bright warm-grey seamless studio backdrop for crisp reactions & comparisons
    root.add(buildSkyDome('#E8ECF2', '#F3F5F8', '#FAFBFD'));

    lighting = {
      bgHex: '#F1F5F9',
      fogHex: '#F1F5F9',
      fogDensity: 0.011,
      hemiSkyHex: '#FFFFFF',
      hemiGroundHex: '#CBD5E1',
      hemiIntensity: 1.22,
      keyHex: '#FFFDF7',
      keyIntensity: 1.65,
      keyPos: [7, 13, 10],
      rimHex: '#BAE6FD',
      rimIntensity: 0.72,
      rimPos: [-8, 8, -9],
    };

    const cycMat = new THREE.MeshStandardMaterial({
      color: '#F3F5F8',
      roughness: 0.84,
      metalness: 0.02,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), cycMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    root.add(floor);

    // Subtle studio center radial highlight pad
    const padTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 16, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.65)');
      g.addColorStop(0.7, 'rgba(226,232,240,0.22)');
      g.addColorStop(1, 'rgba(226,232,240,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(6.5, 32),
      new THREE.MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, 0.01, -0.8);
    root.add(pad);
  }

  return {
    preset,
    root,
    lighting,
    disposables: [],
  };
}
