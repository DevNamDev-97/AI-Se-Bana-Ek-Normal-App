import * as THREE from 'three';

/**
 * Multi-Part Sculpted 3D Hero Prop Engine (Section 3B).
 * ZERO generic boxes, ZERO beige cones, ZERO spinning icosahedron pedestals!
 * Builds tactile, shaded, ink-outlined multi-part PBR assemblies for vehicles,
 * mechanical cutaways, finance/energy visuals, nature/science, dynamic signs,
 * and semantic noun-based composite fallbacks.
 */

export function makeAutoFittedBadgeTexture(
  rawText: string,
  options?: {
    width?: number;
    height?: number;
    bgHex?: string;
    borderHex?: string;
    accentHex?: string;
    textHex?: string;
    maxLines?: number;
  },
): THREE.CanvasTexture {
  const w = options?.width || 512;
  const h = options?.height || 168;
  const bgHex = options?.bgHex || '#0F172A';
  const borderHex = options?.borderHex || '#38BDF8';
  const accentHex = options?.accentHex || '#FACC15';
  const textHex = options?.textHex || '#F8FAFC';
  const maxLines = options?.maxLines || 2;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 22);
  ctx.fill();

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.fillRect(28, 16, w - 56, 8);

  const clean = (rawText || 'OBJECT').trim().toUpperCase().replace(/\s+/g, ' ');
  const words = clean.split(' ').filter(Boolean);
  const safeMaxW = w - 64;

  let fontSize = Math.round(h * 0.32);
  let lines: string[] = [clean];

  while (fontSize >= 20) {
    ctx.font = `900 ${fontSize}px "Plus Jakarta Sans", "Inter", sans-serif`;
    const built: string[] = [];
    let cur = '';
    for (const word of words) {
      const candidate = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(candidate).width > safeMaxW && cur) {
        built.push(cur);
        cur = word;
      } else {
        cur = candidate;
      }
    }
    if (cur) built.push(cur);
    const widest = Math.max(...built.map((l) => ctx.measureText(l).width), 0);
    if (built.length <= maxLines && widest <= safeMaxW) {
      lines = built;
      break;
    }
    fontSize -= 3;
  }

  ctx.font = `900 ${fontSize}px "Plus Jakarta Sans", "Inter", sans-serif`;
  ctx.fillStyle = textHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lineH = fontSize * 1.18;
  const startY = h * 0.54 - ((lines.length - 1) * lineH) * 0.5;
  lines.forEach((line, idx) => {
    ctx.fillText(line, w * 0.5, startY + idx * lineH, safeMaxW);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function createPhysicalGlassMaterial(
  tintHex = '#BAE6FD',
  opacity = 0.38,
  isSoftwareGl = false,
): THREE.Material {
  if (isSoftwareGl) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(tintHex),
      transparent: true,
      opacity: Math.max(0.28, opacity),
      roughness: 0.14,
      metalness: 0.15,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(tintHex),
    transparent: true,
    opacity,
    roughness: 0.08,
    metalness: 0.05,
    transmission: 0.55,
    thickness: 0.28,
    ior: 1.48,
    reflectivity: 0.85,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    side: THREE.DoubleSide,
  });
}

function addStyledMesh(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  colorHex: string,
  inkHex: string,
  opts?: {
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: [number, number, number];
    roughness?: number;
    metalness?: number;
    emissiveHex?: string;
    emissiveIntensity?: number;
    edges?: boolean;
    castShadow?: boolean;
  },
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: opts?.roughness ?? 0.45,
    metalness: opts?.metalness ?? 0.1,
    ...(opts?.emissiveHex
      ? {
          emissive: new THREE.Color(opts.emissiveHex),
          emissiveIntensity: opts.emissiveIntensity ?? 0.55,
        }
      : {}),
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = opts?.castShadow ?? true;
  mesh.receiveShadow = true;
  if (opts?.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts?.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (opts?.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  parent.add(mesh);

  if (opts?.edges !== false) {
    const edgeLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 28),
      new THREE.LineBasicMaterial({ color: new THREE.Color(inkHex) }),
    );
    mesh.add(edgeLines);
  }
  return mesh;
}

function addWheelAssembly(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  radius: number,
  width: number,
  inkHex: string,
  spinSpeed = -4.0,
): void {
  const wheelGrp = new THREE.Group();
  wheelGrp.position.set(x, y, z);

  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 20),
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.84 }),
  );
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  wheelGrp.add(tire);

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.03, 14),
    new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.22, metalness: 0.78 }),
  );
  rim.rotation.z = Math.PI / 2;
  wheelGrp.add(rim);

  // 5-spoke star bar so wheel rotation reads clearly on screen
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.05, radius * 1.12, 0.055),
      new THREE.MeshStandardMaterial({ color: inkHex, roughness: 0.4 }),
    );
    spoke.rotation.x = (s / 3) * Math.PI;
    wheelGrp.add(spoke);
  }

  wheelGrp.userData.subAnim = { type: 'spin_x', speed: spinSpeed };
  parent.add(wheelGrp);
}

/**
 * Multi-part sculpted stylized PBR vehicle (`car_hatchback`, `car_sedan`, `sports_coupe`)
 * with sloped hood, cabin greenhouse, tinted translucent glass windows, headlights, grille,
 * taillights, wheel arches, and spinning 5-spoke alloy wheels.
 */
export function buildSculptedVehicle(
  variant: 'car_hatchback' | 'car_sedan' | 'sports_coupe',
  primary: string,
  secondary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const isSports = variant === 'sports_coupe';
  const isHatch = variant === 'car_hatchback';

  const bodyLen = isHatch ? 2.55 : isSports ? 2.95 : 2.85;
  const bodyH = isSports ? 0.46 : 0.56;
  const bodyW = isSports ? 1.48 : 1.38;
  const bodyCol = primary || (isSports ? '#EF4444' : isHatch ? '#3B82F6' : '#2563EB');

  // Lower chassis + bumpers
  addStyledMesh(g, new THREE.BoxGeometry(bodyW, bodyH, bodyLen), bodyCol, inkHex, {
    pos: [0, 0.34 + bodyH * 0.5, 0],
    roughness: 0.28,
    metalness: 0.22,
  });

  // Sloped aerodynamic hood & front bumper lip
  const hood = addStyledMesh(
    g,
    new THREE.BoxGeometry(bodyW * 0.94, 0.16, bodyLen * 0.34),
    bodyCol,
    inkHex,
    {
      pos: [0, 0.34 + bodyH + 0.02, bodyLen * 0.31],
      rot: [0.16, 0, 0],
      roughness: 0.26,
      metalness: 0.24,
    },
  );
  void hood;

  // Front grille + chrome trim
  addStyledMesh(g, new THREE.BoxGeometry(bodyW * 0.62, 0.22, 0.08), '#111827', inkHex, {
    pos: [0, 0.54, bodyLen * 0.5 + 0.03],
    roughness: 0.4,
    metalness: 0.5,
  });

  // Glowing headlights + red taillights
  for (const side of [-1, 1]) {
    addStyledMesh(g, new THREE.BoxGeometry(0.28, 0.16, 0.08), '#FEF08A', inkHex, {
      pos: [side * (bodyW * 0.36), 0.64, bodyLen * 0.5 + 0.03],
      emissiveHex: '#FEF08A',
      emissiveIntensity: 0.75,
    });
    addStyledMesh(g, new THREE.BoxGeometry(0.32, 0.14, 0.08), '#EF4444', inkHex, {
      pos: [side * (bodyW * 0.35), 0.66, -bodyLen * 0.5 - 0.03],
      emissiveHex: '#EF4444',
      emissiveIntensity: 0.65,
    });
  }

  // Sculpted cabin roof & sloped greenhouse pillars
  const cabinLen = isHatch ? 1.48 : isSports ? 1.18 : 1.38;
  const cabinH = isSports ? 0.46 : 0.58;
  const cabinZ = isHatch ? -0.26 : -0.14;

  addStyledMesh(g, new THREE.BoxGeometry(bodyW * 0.84, 0.1, cabinLen * 0.82), bodyCol, inkHex, {
    pos: [0, 0.34 + bodyH + cabinH, cabinZ],
    roughness: 0.28,
    metalness: 0.22,
  });

  // Translucent tinted glass cabin core (front windshield + side windows + rear glass)
  const glassMat = createPhysicalGlassMaterial('#38BDF8', 0.46, isSoftwareGl);
  const cabinGlass = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW * 0.82, cabinH - 0.06, cabinLen),
    glassMat,
  );
  cabinGlass.position.set(0, 0.34 + bodyH + cabinH * 0.48, cabinZ);
  g.add(cabinGlass);

  // Dark interior seat silhouettes inside glass cabin
  for (const sx of [-0.28, 0.28]) {
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.38, 0.28),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.8 }),
    );
    seat.position.set(sx, 0.34 + bodyH + 0.18, cabinZ);
    g.add(seat);
  }

  // Side mirrors
  for (const side of [-1, 1]) {
    addStyledMesh(g, new THREE.BoxGeometry(0.18, 0.11, 0.14), bodyCol, inkHex, {
      pos: [side * (bodyW * 0.54), 0.34 + bodyH + 0.1, cabinZ + cabinLen * 0.32],
    });
  }

  // Rear spoiler for sports_coupe
  if (isSports) {
    addStyledMesh(g, new THREE.BoxGeometry(bodyW * 0.96, 0.07, 0.24), secondary || '#111827', inkHex, {
      pos: [0, 0.34 + bodyH + 0.24, -bodyLen * 0.45],
      rot: [-0.14, 0, 0],
    });
    for (const sx of [-0.46, 0.46]) {
      addStyledMesh(g, new THREE.BoxGeometry(0.08, 0.24, 0.14), '#111827', inkHex, {
        pos: [sx, 0.34 + bodyH + 0.12, -bodyLen * 0.45],
      });
    }
  }

  // 4 alloy wheels with wheel-arch cutouts
  const wheelZ = bodyLen * 0.31;
  const wheelR = isSports ? 0.34 : 0.32;
  for (const sx of [-1, 1]) {
    for (const wz of [-wheelZ, wheelZ]) {
      addWheelAssembly(g, sx * (bodyW * 0.5 + 0.04), wheelR, wz, wheelR, 0.22, inkHex, -3.5);
    }
  }

  return g;
}

/**
 * Multi-part sculpted engine_piston_cutaway:
 * Open cutaway cylinder block, 3 reciprocating aluminum pistons + connecting rods,
 * rotating crankshaft, valve head, and pulsing spark-plug combustion glow!
 */
export function buildEnginePistonCutaway(
  primary: string,
  secondary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // Heavy machined metallic crankcase base
  addStyledMesh(g, new THREE.BoxGeometry(2.55, 0.65, 1.35), '#334155', inkHex, {
    pos: [0, 0.325, 0],
    roughness: 0.34,
    metalness: 0.65,
  });

  // Cutaway transparent/open front engine block walls (back + sides open at front!)
  addStyledMesh(g, new THREE.BoxGeometry(2.45, 1.48, 0.24), '#475569', inkHex, {
    pos: [0, 1.38, -0.54],
    roughness: 0.35,
    metalness: 0.6,
  });
  for (const sx of [-1.18, 1.18]) {
    addStyledMesh(g, new THREE.BoxGeometry(0.2, 1.48, 1.24), '#475569', inkHex, {
      pos: [sx, 1.38, 0],
      roughness: 0.35,
      metalness: 0.6,
    });
  }

  // Top cylinder head & red/gold valve cover
  addStyledMesh(g, new THREE.BoxGeometry(2.56, 0.34, 1.32), primary || '#DC2626', inkHex, {
    pos: [0, 2.28, 0],
    roughness: 0.32,
    metalness: 0.38,
  });

  // Translucent cutaway glass cylinder sleeves + reciprocating pistons
  const sleeveMat = createPhysicalGlassMaterial('#93C5FD', 0.28, isSoftwareGl);
  const xs = [-0.72, 0, 0.72];
  xs.forEach((px, idx) => {
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 1.32, 18, 1, true),
      sleeveMat,
    );
    sleeve.position.set(px, 1.42, 0.04);
    g.add(sleeve);

    // Reciprocating piston head + connecting rod
    const pistonUnit = new THREE.Group();
    const baseY = 1.34;
    pistonUnit.position.set(px, baseY, 0.04);
    addStyledMesh(pistonUnit, new THREE.CylinderGeometry(0.24, 0.24, 0.34, 16), '#E2E8F0', inkHex, {
      pos: [0, 0, 0],
      roughness: 0.22,
      metalness: 0.82,
    });
    // Piston compression rings
    for (const ry of [0.09, 0.02]) {
      addStyledMesh(pistonUnit, new THREE.TorusGeometry(0.245, 0.018, 8, 20), '#F59E0B', inkHex, {
        pos: [0, ry, 0],
        rot: [Math.PI / 2, 0, 0],
        edges: false,
      });
    }
    // Connecting rod down to crankshaft
    addStyledMesh(pistonUnit, new THREE.BoxGeometry(0.09, 0.72, 0.09), '#94A3B8', inkHex, {
      pos: [0, -0.46, 0],
      roughness: 0.28,
      metalness: 0.78,
    });
    pistonUnit.userData.subAnim = {
      type: 'piston_reciprocate',
      baseY,
      ampY: 0.34,
      freq: 6.5,
      phaseOffset: idx * ((Math.PI * 2) / 3),
    };
    g.add(pistonUnit);

    // Spark plug + combustion glow above piston
    addStyledMesh(g, new THREE.CylinderGeometry(0.055, 0.055, 0.28, 10), '#F8FAFC', inkHex, {
      pos: [px, 2.55, 0.04],
    });
    const spark = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 10),
      new THREE.MeshBasicMaterial({
        color: secondary || '#FACC15',
        transparent: true,
        opacity: 0.85,
      }),
    );
    spark.position.set(px, 1.96, 0.04);
    spark.userData.subAnim = {
      type: 'flame_flicker',
      baseY: 1.96,
      freq: 6.5,
      phaseOffset: idx * ((Math.PI * 2) / 3),
    };
    g.add(spark);
  });

  // Rotating crankshaft rod & flywheel on side
  const crank = new THREE.Group();
  crank.position.set(0, 0.52, 0.04);
  addStyledMesh(crank, new THREE.CylinderGeometry(0.11, 0.11, 2.75, 14), '#CBD5E1', inkHex, {
    rot: [0, 0, Math.PI / 2],
    roughness: 0.25,
    metalness: 0.82,
  });
  const flywheel = addStyledMesh(
    crank,
    new THREE.CylinderGeometry(0.46, 0.46, 0.14, 18),
    '#F59E0B',
    inkHex,
    {
      pos: [1.38, 0, 0],
      rot: [0, 0, Math.PI / 2],
      roughness: 0.32,
      metalness: 0.7,
    },
  );
  void flywheel;
  crank.userData.subAnim = { type: 'spin_x', speed: 6.5 };
  g.add(crank);

  return g;
}

/**
 * Multi-part sculpted airplane_window_cutaway:
 * 3 beveled translucent MeshPhysicalMaterial acrylic panes separated along Z
 * (OUTER / MIDDLE / INNER), visible breather pinhole on the middle pane,
 * animated cyan airflow stream particles, and clean leader badges.
 */
export function buildAirplaneWindowCutaway(
  primary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // Outer fuselage structural frame collar
  addStyledMesh(g, new THREE.BoxGeometry(2.35, 2.75, 0.18), '#CBD5E1', inkHex, {
    pos: [0, 1.55, -0.78],
    roughness: 0.32,
    metalness: 0.55,
  });

  const paneSpecs: Array<{ z: number; tint: string; tag: string; badgeCol: string; hasHole?: boolean }> = [
    { z: -0.56, tint: '#38BDF8', tag: 'OUTER PANE', badgeCol: '#0284C7' },
    { z: 0.0, tint: '#7DD3FC', tag: 'MIDDLE + HOLE', badgeCol: '#F59E0B', hasHole: true },
    { z: 0.56, tint: '#BAE6FD', tag: 'INNER PANE', badgeCol: '#22C55E' },
  ];

  paneSpecs.forEach((p, idx) => {
    const paneGrp = new THREE.Group();
    paneGrp.position.set(0, 1.55, p.z);

    // Beveled metallic window bezel ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.075, 12, 28),
      new THREE.MeshStandardMaterial({
        color: idx === 1 ? '#F59E0B' : '#94A3B8',
        roughness: 0.25,
        metalness: 0.72,
      }),
    );
    ring.scale.set(0.84, 1.18, 1.0);
    paneGrp.add(ring);

    // Translucent acrylic glass disc
    const paneMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.68, 0.055, 28),
      createPhysicalGlassMaterial(p.tint, 0.36, isSoftwareGl),
    );
    paneMesh.rotation.x = Math.PI / 2;
    paneMesh.scale.set(0.84, 1.0, 1.18);
    paneGrp.add(paneMesh);

    if (p.hasHole) {
      // Crisp glowing breather pinhole near bottom center of middle pane
      const holeRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.085, 0.025, 10, 20),
        new THREE.MeshBasicMaterial({ color: '#FACC15' }),
      );
      holeRing.position.set(0, -0.44, 0.035);
      paneGrp.add(holeRing);

      const holeCore = new THREE.Mesh(
        new THREE.CircleGeometry(0.06, 16),
        new THREE.MeshBasicMaterial({ color: '#0F172A' }),
      );
      holeCore.position.set(0, -0.44, 0.04);
      paneGrp.add(holeCore);
    }

    // Small crisp side tag badge for each layer
    const tagTex = makeAutoFittedBadgeTexture(p.tag, {
      width: 280,
      height: 84,
      bgHex: '#0F172A',
      borderHex: p.badgeCol,
      accentHex: p.badgeCol,
      textHex: '#FFFFFF',
      maxLines: 1,
    });
    const tagPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.28),
      new THREE.MeshBasicMaterial({ map: tagTex, side: THREE.DoubleSide }),
    );
    tagPlane.position.set(idx === 1 ? -1.08 : 1.08, 0.55 - idx * 0.45, 0);
    paneGrp.add(tagPlane);

    g.add(paneGrp);
  });

  // Animated cyan pressure-equalization airflow particles moving through the breather hole
  for (let i = 0; i < 6; i++) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ color: primary || '#38BDF8' }),
    );
    dot.position.set(0, 1.11, -0.4 + i * 0.16);
    dot.userData.subAnim = {
      type: 'airflow_stream',
      baseZ: -0.55,
      spanZ: 1.1,
      speed: 0.9,
      phaseOffset: i / 6,
    };
    g.add(dot);
  }

  return g;
}

/**
 * Multi-part sculpted interlocking_gears:
 * Three meshed multi-tooth cogwheels with rims, hubs, and shafts rotating at inverse ratios!
 */
export function buildInterlockingGears(
  primary: string,
  secondary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();

  const buildGear = (
    radius: number,
    teeth: number,
    thickness: number,
    colorHex: string,
    speed: number,
  ): THREE.Group => {
    const gear = new THREE.Group();
    addStyledMesh(
      gear,
      new THREE.CylinderGeometry(radius, radius, thickness, 24),
      colorHex,
      inkHex,
      {
        rot: [Math.PI / 2, 0, 0],
        roughness: 0.3,
        metalness: 0.68,
      },
    );
    addStyledMesh(
      gear,
      new THREE.CylinderGeometry(radius * 0.32, radius * 0.32, thickness + 0.08, 16),
      '#1E293B',
      inkHex,
      {
        rot: [Math.PI / 2, 0, 0],
        roughness: 0.25,
        metalness: 0.8,
      },
    );
    for (let t = 0; t < teeth; t++) {
      const a = (t / teeth) * Math.PI * 2;
      const tooth = addStyledMesh(
        gear,
        new THREE.BoxGeometry(0.18, 0.22, thickness * 0.94),
        colorHex,
        inkHex,
        {
          pos: [Math.cos(a) * (radius + 0.08), Math.sin(a) * (radius + 0.08), 0],
          rot: [0, 0, a],
          roughness: 0.32,
          metalness: 0.68,
        },
      );
      void tooth;
    }
    gear.userData.subAnim = { type: 'spin_z', speed };
    return gear;
  };

  // Back mounting frame plate
  addStyledMesh(g, new THREE.BoxGeometry(2.6, 2.2, 0.16), '#1E293B', inkHex, {
    pos: [0, 1.35, -0.22],
    roughness: 0.45,
    metalness: 0.5,
  });

  const g1 = buildGear(0.68, 12, 0.22, primary || '#F59E0B', 1.6);
  g1.position.set(-0.52, 1.38, 0.02);
  g.add(g1);

  const g2 = buildGear(0.52, 10, 0.22, secondary || '#38BDF8', -2.08);
  g2.position.set(0.66, 1.72, 0.02);
  g.add(g2);

  const g3 = buildGear(0.42, 8, 0.22, '#94A3B8', 2.6);
  g3.position.set(0.56, 0.72, 0.02);
  g.add(g3);

  return g;
}

/**
 * Multi-part sculpted burning_wallet (ZERO beige cones!):
 * Stitched leather bi-fold wallet, fanned green cash bills, and multi-layered
 * glowing translucent emissive flame tongues flickering dynamically.
 */
export function buildBurningWallet(
  primary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();

  // Sculpted stitched leather wallet halves opened at a V-angle
  const leatherCol = primary && primary !== '#F5C542' ? primary : '#6B3E26';
  addStyledMesh(g, new THREE.BoxGeometry(1.75, 1.15, 0.24), leatherCol, inkHex, {
    pos: [0, 0.65, -0.12],
    rot: [-0.14, 0, 0],
    roughness: 0.72,
  });
  addStyledMesh(g, new THREE.BoxGeometry(1.75, 1.1, 0.22), '#7C4A2D', inkHex, {
    pos: [0, 0.62, 0.18],
    rot: [0.22, 0, 0],
    roughness: 0.72,
  });
  // Clasp strap + brass button
  addStyledMesh(g, new THREE.BoxGeometry(0.32, 0.42, 0.42), '#522E1C', inkHex, {
    pos: [0.58, 0.72, 0.14],
    roughness: 0.68,
  });
  addStyledMesh(g, new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12), '#FACC15', inkHex, {
    pos: [0.58, 0.72, 0.36],
    rot: [Math.PI / 2, 0, 0],
    metalness: 0.75,
    roughness: 0.25,
  });

  // Fanned green dollar bills sticking out of the wallet top
  for (let b = -2; b <= 2; b++) {
    addStyledMesh(g, new THREE.BoxGeometry(0.52, 0.85, 0.04), '#22C55E', inkHex, {
      pos: [b * 0.24, 1.24 + Math.abs(b) * -0.04, 0.02 + b * 0.02],
      rot: [0, 0, -b * 0.18],
      roughness: 0.55,
    });
  }

  // Multi-layered animated emissive stylized 3D flames (outer red/orange + inner glowing yellow cores)
  const flameSpecs: Array<[number, number, number, number, string, number]> = [
    [-0.42, 1.72, 0.06, 0.34, '#EF4444', 0],
    [0.0, 1.95, 0.04, 0.44, '#F97316', 1.2],
    [0.42, 1.68, 0.06, 0.32, '#EF4444', 2.4],
    [-0.18, 1.82, 0.14, 0.26, '#FACC15', 0.7],
    [0.2, 1.8, 0.14, 0.25, '#FEF08A', 1.9],
  ];
  flameSpecs.forEach(([fx, fy, fz, r, col, phase]) => {
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(r, 12, 10),
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.9,
      }),
    );
    flame.scale.set(0.75, 1.65, 0.75);
    flame.position.set(fx, fy, fz);
    flame.userData.subAnim = {
      type: 'flame_flicker',
      baseY: fy,
      freq: 9.5,
      phaseOffset: phase,
    };
    g.add(flame);
  });

  return g;
}

/**
 * Multi-part sculpted fuel_pump_nozzle:
 * Gas dispenser handle, trigger guard, curved chrome spout, and flexible black hose.
 */
export function buildFuelPumpNozzle(
  primary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();
  const bodyCol = primary || '#EF4444';

  // Pump dispenser base block
  addStyledMesh(g, new THREE.BoxGeometry(0.95, 1.85, 0.58), '#1E293B', inkHex, {
    pos: [-0.85, 0.925, -0.35],
    roughness: 0.38,
    metalness: 0.35,
  });
  // Glowing fuel digital readout screen
  const screenTex = makeAutoFittedBadgeTexture('$$$ / GAL', {
    width: 256,
    height: 112,
    bgHex: '#052E16',
    borderHex: '#22C55E',
    accentHex: '#4ADE80',
    textHex: '#4ADE80',
    maxLines: 1,
  });
  const readout = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.34),
    new THREE.MeshBasicMaterial({ map: screenTex }),
  );
  readout.position.set(-0.85, 1.48, -0.05);
  g.add(readout);

  // Foreground stylized fuel nozzle grip + lever + curved chrome spout
  const nozzle = new THREE.Group();
  nozzle.position.set(0.35, 1.38, 0.15);
  nozzle.rotation.z = -0.22;

  addStyledMesh(nozzle, new THREE.BoxGeometry(0.92, 0.34, 0.28), bodyCol, inkHex, {
    pos: [0, 0.18, 0],
    roughness: 0.32,
  });
  addStyledMesh(nozzle, new THREE.BoxGeometry(0.24, 0.72, 0.24), bodyCol, inkHex, {
    pos: [-0.36, -0.28, 0],
    rot: [0, 0, 0.28],
    roughness: 0.35,
  });
  // Trigger lever
  addStyledMesh(nozzle, new THREE.BoxGeometry(0.08, 0.44, 0.14), '#CBD5E1', inkHex, {
    pos: [-0.14, -0.2, 0],
    rot: [0, 0, 0.22],
    metalness: 0.75,
  });
  // Spout pipe
  addStyledMesh(nozzle, new THREE.CylinderGeometry(0.075, 0.095, 1.05, 14), '#E2E8F0', inkHex, {
    pos: [0.88, 0.08, 0],
    rot: [0, 0, -Math.PI / 2 - 0.24],
    roughness: 0.2,
    metalness: 0.85,
  });
  nozzle.userData.subAnim = { type: 'bob_y', baseY: 1.38, ampY: 0.08, freq: 2.2 };
  g.add(nozzle);

  // Curved rubber hose connecting pump to nozzle
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, 1.15, -0.2),
    new THREE.Vector3(-0.35, 0.42, 0.02),
    new THREE.Vector3(0.02, 0.75, 0.12),
  ]);
  const hose = new THREE.Mesh(
    new THREE.TubeGeometry(hoseCurve, 18, 0.065, 10, false),
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.82 }),
  );
  g.add(hose);

  return g;
}

/**
 * Multi-part sculpted pressure_gauge:
 * Heavy industrial brass/steel pipe manifold, dial housing, glass cover, and sweeping red needle.
 */
export function buildPressureGauge(
  label: string,
  primary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // Horizontal steel pressure pipe + flanged vertical stem
  addStyledMesh(g, new THREE.CylinderGeometry(0.24, 0.24, 2.2, 16), '#64748B', inkHex, {
    pos: [0, 0.35, 0],
    rot: [0, 0, Math.PI / 2],
    roughness: 0.35,
    metalness: 0.7,
  });
  addStyledMesh(g, new THREE.CylinderGeometry(0.14, 0.18, 0.72, 14), '#F59E0B', inkHex, {
    pos: [0, 0.76, 0],
    roughness: 0.3,
    metalness: 0.75,
  });

  // Circular gauge bezel housing
  addStyledMesh(g, new THREE.CylinderGeometry(0.98, 0.98, 0.32, 28), '#334155', inkHex, {
    pos: [0, 1.88, 0],
    rot: [Math.PI / 2, 0, 0],
    roughness: 0.32,
    metalness: 0.65,
  });

  // Dial face canvas with green/yellow/red PSI danger zone
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();

  // Safe/Warn/Danger colored arc segments
  const arcs: Array<[number, number, string]> = [
    [Math.PI * 0.75, Math.PI * 1.35, '#22C55E'],
    [Math.PI * 1.35, Math.PI * 1.85, '#F59E0B'],
    [Math.PI * 1.85, Math.PI * 2.25, '#EF4444'],
  ];
  for (const [a0, a1, col] of arcs) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(cx, cy, 190, a0, a1);
    ctx.stroke();
  }
  ctx.fillStyle = '#0F172A';
  ctx.font = '900 44px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText((label || 'PRESSURE PSI').toUpperCase().slice(0, 14), cx, cy + 125);

  const dialTex = new THREE.CanvasTexture(canvas);
  dialTex.colorSpace = THREE.SRGBColorSpace;
  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(0.86, 28),
    new THREE.MeshBasicMaterial({ map: dialTex }),
  );
  dial.position.set(0, 1.88, 0.17);
  g.add(dial);

  // Sweeping red indicator needle
  const needlePivot = new THREE.Group();
  needlePivot.position.set(0, 1.88, 0.2);
  const needle = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.68, 0.03),
    new THREE.MeshBasicMaterial({ color: primary || '#EF4444' }),
  );
  needle.position.y = 0.26;
  needlePivot.add(needle);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.06, 14),
    new THREE.MeshStandardMaterial({ color: '#0F172A', metalness: 0.6 }),
  );
  cap.rotation.x = Math.PI / 2;
  needlePivot.add(cap);
  needlePivot.userData.subAnim = { type: 'needle_sweep', ampZ: 1.05, freq: 2.4 };
  g.add(needlePivot);

  // Specular protective glass cover
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 28),
    createPhysicalGlassMaterial('#E0F2FE', 0.24, isSoftwareGl),
  );
  glass.position.set(0, 1.88, 0.24);
  g.add(glass);

  return g;
}

/**
 * Multi-part sculpted titanium_shield:
 * Beveled metallic hexagonal kite shield with perimeter rivets & glowing energy rim.
 */
export function buildTitaniumShield(
  label: string,
  primary: string,
  secondary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();

  const shape = new THREE.Shape();
  shape.moveTo(0, 1.15);
  shape.lineTo(0.88, 0.82);
  shape.lineTo(0.76, -0.25);
  shape.lineTo(0, -1.08);
  shape.lineTo(-0.76, -0.25);
  shape.lineTo(-0.88, 0.82);
  shape.closePath();

  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  extrudeGeom.center();

  const shieldGrp = new THREE.Group();
  shieldGrp.position.set(0, 1.52, 0);
  addStyledMesh(shieldGrp, extrudeGeom, primary || '#94A3B8', inkHex, {
    roughness: 0.24,
    metalness: 0.82,
  });

  // Glowing emblem core
  addStyledMesh(shieldGrp, new THREE.OctahedronGeometry(0.26, 0), secondary || '#38BDF8', inkHex, {
    pos: [0, 0.14, 0.16],
    emissiveHex: secondary || '#38BDF8',
    emissiveIntensity: 0.8,
    roughness: 0.15,
  });

  // Corner titanium rivets
  const rivets: Array<[number, number]> = [
    [-0.64, 0.64],
    [0.64, 0.64],
    [-0.56, -0.16],
    [0.56, -0.16],
    [0, -0.78],
  ];
  for (const [rx, ry] of rivets) {
    addStyledMesh(shieldGrp, new THREE.SphereGeometry(0.055, 10, 8), '#E2E8F0', inkHex, {
      pos: [rx, ry, 0.14],
      metalness: 0.85,
      roughness: 0.2,
      edges: false,
    });
  }

  if (label) {
    const tex = makeAutoFittedBadgeTexture(label, {
      width: 384,
      height: 112,
      bgHex: '#0F172A',
      borderHex: secondary || '#38BDF8',
      accentHex: '#FACC15',
      textHex: '#FFFFFF',
      maxLines: 1,
    });
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.32, 0.38),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    tag.position.set(0, -1.24, 0.2);
    shieldGrp.add(tag);
  }

  shieldGrp.userData.subAnim = { type: 'bob_y', baseY: 1.52, ampY: 0.08, freq: 2.0 };
  g.add(shieldGrp);
  return g;
}

/**
 * Multi-part sculpted airplane_fuselage:
 * Cylindrical airliner fuselage section with cockpit nose, swept wings, turbofan engines, tail fin, and lit windows.
 */
export function buildAirplaneFuselage(
  primary: string,
  secondary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();
  const plane = new THREE.Group();
  plane.position.set(0, 1.55, 0);
  plane.rotation.y = 0.35;

  // Cylindrical fuselage + nose cone + tail cone
  addStyledMesh(plane, new THREE.CylinderGeometry(0.46, 0.46, 2.6, 20), primary || '#F8FAFC', inkHex, {
    rot: [0, 0, Math.PI / 2],
    roughness: 0.28,
    metalness: 0.25,
  });
  addStyledMesh(plane, new THREE.SphereGeometry(0.46, 16, 14), primary || '#F8FAFC', inkHex, {
    pos: [1.3, 0, 0],
    scale: [1.55, 0.94, 0.94],
    roughness: 0.28,
    metalness: 0.25,
  });
  addStyledMesh(plane, new THREE.ConeGeometry(0.46, 1.05, 18), primary || '#F8FAFC', inkHex, {
    pos: [-1.8, 0.08, 0],
    rot: [0, 0, Math.PI / 2 + 0.1],
    roughness: 0.28,
    metalness: 0.25,
  });

  // Airline livery accent stripe & cockpit windshield
  addStyledMesh(plane, new THREE.BoxGeometry(2.62, 0.12, 0.94), secondary || '#2563EB', inkHex, {
    pos: [0, -0.05, 0],
    edges: false,
  });
  addStyledMesh(plane, new THREE.BoxGeometry(0.42, 0.18, 0.56), '#0F172A', inkHex, {
    pos: [1.46, 0.18, 0],
    roughness: 0.15,
    metalness: 0.4,
  });

  // Lit oval passenger windows along fuselage
  for (let i = -4; i <= 4; i++) {
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(
        new THREE.CircleGeometry(0.06, 12),
        new THREE.MeshBasicMaterial({ color: '#BAE6FD', side: THREE.DoubleSide }),
      );
      win.position.set(i * 0.24, 0.12, side * 0.468);
      if (side === -1) win.rotation.y = Math.PI;
      plane.add(win);
    }
  }

  // Swept wings + under-wing turbofan engines
  for (const side of [-1, 1]) {
    addStyledMesh(plane, new THREE.BoxGeometry(0.68, 0.08, 1.75), '#E2E8F0', inkHex, {
      pos: [0.05, -0.14, side * 1.15],
      rot: [0, side * -0.28, 0],
      roughness: 0.3,
      metalness: 0.35,
    });
    addStyledMesh(plane, new THREE.CylinderGeometry(0.16, 0.15, 0.58, 14), '#475569', inkHex, {
      pos: [0.22, -0.32, side * 0.82],
      rot: [0, 0, Math.PI / 2],
      metalness: 0.65,
      roughness: 0.28,
    });
  }

  // Vertical tail fin
  addStyledMesh(plane, new THREE.BoxGeometry(0.68, 0.92, 0.09), secondary || '#2563EB', inkHex, {
    pos: [-1.62, 0.58, 0],
    rot: [0, 0, 0.32],
  });

  plane.userData.subAnim = { type: 'bob_y', baseY: 1.55, ampY: 0.12, freq: 1.9 };
  g.add(plane);
  return g;
}

/**
 * Multi-part sculpted volumetric_fog (soft translucent cloud puffs — NEVER opaque brown balls)
 */
export function buildVolumetricFog(primary: string): THREE.Group {
  const g = new THREE.Group();
  const puffs: Array<[number, number, number, number, number]> = [
    [-0.78, 0.72, 0.14, 0.65, 0.48],
    [0.0, 0.98, 0.0, 0.85, 0.56],
    [0.82, 0.76, -0.12, 0.68, 0.46],
    [-0.36, 1.38, 0.22, 0.58, 0.44],
    [0.42, 1.36, 0.18, 0.56, 0.42],
  ];
  puffs.forEach(([x, y, z, r, op], i) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(r, 16, 14),
      new THREE.MeshStandardMaterial({
        color: primary && primary !== '#F5C542' ? primary : '#E2E8F0',
        roughness: 0.95,
        transparent: true,
        opacity: op,
        depthWrite: false,
      }),
    );
    mesh.scale.set(1.3, 0.72, 1.0);
    mesh.position.set(x, y, z);
    mesh.userData.subAnim = {
      type: 'bob_y',
      baseY: y,
      ampY: 0.1,
      freq: 1.2 + i * 0.2,
      phaseOffset: i * 0.9,
    };
    g.add(mesh);
  });
  return g;
}

/**
 * Multi-part sculpted photon_lattice:
 * 3D atomic/crystal lattice grid + volumetric glowing light beam passing cleanly through it.
 */
export function buildPhotonLattice(
  primary: string,
  secondary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();
  const lattice = new THREE.Group();
  lattice.position.set(0, 1.5, 0);

  const coords = [-0.68, 0, 0.68];
  for (const x of coords) {
    for (const y of coords) {
      for (const z of [-0.45, 0.45]) {
        addStyledMesh(lattice, new THREE.SphereGeometry(0.12, 12, 10), primary || '#38BDF8', inkHex, {
          pos: [x, y, z],
          emissiveHex: primary || '#38BDF8',
          emissiveIntensity: 0.45,
          roughness: 0.2,
          edges: false,
        });
      }
    }
  }
  const bondMat = new THREE.MeshBasicMaterial({ color: '#94A3B8', transparent: true, opacity: 0.55 });
  for (const x of coords) {
    for (const z of [-0.45, 0.45]) {
      const rodV = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.36, 8), bondMat);
      rodV.position.set(x, 0, z);
      lattice.add(rodV);
    }
  }
  for (const y of coords) {
    for (const z of [-0.45, 0.45]) {
      const rodH = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.36, 8), bondMat);
      rodH.rotation.z = Math.PI / 2;
      rodH.position.set(0, y, z);
      lattice.add(rodH);
    }
  }
  lattice.userData.subAnim = { type: 'spin_y', speed: 0.55 };
  g.add(lattice);

  // Volumetric photon beam shooting straight through the lattice
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 3.2, 16),
    new THREE.MeshBasicMaterial({
      color: secondary || '#FACC15',
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  beam.rotation.z = Math.PI / 2;
  beam.position.set(0, 1.5, 0);
  g.add(beam);

  return g;
}

/**
 * Multi-part sculpted ocean_wave_wall:
 * Layered curling translucent blue ocean wave with white foam crest.
 */
export function buildOceanWaveWall(primary: string, isSoftwareGl: boolean): THREE.Group {
  const g = new THREE.Group();
  const waterMat = createPhysicalGlassMaterial(primary || '#0284C7', 0.68, isSoftwareGl);

  const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.25, 1.4), waterMat);
  base.position.set(0, 0.625, 0);
  g.add(base);

  const curl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 0.95, 3.2, 20, 1, false, 0, Math.PI * 1.15),
    waterMat,
  );
  curl.rotation.z = Math.PI / 2;
  curl.position.set(0, 1.45, 0.15);
  g.add(curl);

  // Foam crest spheres bobbing dynamically
  const foamMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.72 });
  for (let i = 0; i < 8; i++) {
    const foam = new THREE.Mesh(new THREE.SphereGeometry(0.24 + (i % 2) * 0.08, 12, 10), foamMat);
    const fy = 2.15 + (i % 2) * 0.12;
    foam.position.set(-1.35 + i * 0.38, fy, 0.55);
    foam.userData.subAnim = { type: 'bob_y', baseY: fy, ampY: 0.1, freq: 3.0, phaseOffset: i * 0.7 };
    g.add(foam);
  }
  return g;
}

/**
 * Multi-part sculpted skyscraper_cluster:
 * Crisp architectural glass & steel downtown towers with lit windows and rooftop spires.
 */
export function buildSkyscraperCluster(
  primary: string,
  secondary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();
  const towers: Array<[number, number, number, number, number, string]> = [
    [-0.95, 2.4, -0.3, 0.85, 0.85, '#64748B'],
    [0.0, 3.45, 0.0, 1.02, 1.02, primary || '#334155'],
    [0.98, 2.75, -0.2, 0.88, 0.88, '#475569'],
  ];
  for (const [x, h, z, w, d, col] of towers) {
    addStyledMesh(g, new THREE.BoxGeometry(w, h, d), col, inkHex, {
      pos: [x, h / 2, z],
      roughness: 0.36,
      metalness: 0.42,
    });
    // Lit window strips
    for (let row = 0; row < Math.floor(h * 2.2); row++) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.72, 0.12),
        new THREE.MeshBasicMaterial({ color: row % 3 === 0 ? secondary || '#FEF08A' : '#7DD3FC' }),
      );
      win.position.set(x, 0.45 + row * 0.38, z + d / 2 + 0.015);
      g.add(win);
    }
  }
  // Rooftop antenna spire on center tower
  addStyledMesh(g, new THREE.CylinderGeometry(0.03, 0.06, 0.75, 8), '#E2E8F0', inkHex, {
    pos: [0, 3.82, 0],
    metalness: 0.8,
  });
  return g;
}

/**
 * Clean freestanding dynamic display_sign (for concise visual callouts & facts — zero generic pedestals).
 */
export function buildDisplaySign(
  label: string,
  primary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();
  for (const sx of [-0.72, 0.72]) {
    addStyledMesh(g, new THREE.CylinderGeometry(0.06, 0.07, 1.65, 10), '#475569', inkHex, {
      pos: [sx, 0.825, 0],
      metalness: 0.6,
      roughness: 0.35,
    });
  }
  addStyledMesh(g, new THREE.BoxGeometry(2.05, 0.92, 0.16), '#1E293B', inkHex, {
    pos: [0, 1.78, 0],
    roughness: 0.35,
  });
  const tex = makeAutoFittedBadgeTexture(label || 'KEY INSIGHT', {
    width: 512,
    height: 224,
    bgHex: '#0F172A',
    borderHex: primary || '#F5C542',
    accentHex: primary || '#F5C542',
    textHex: '#FFFFFF',
    maxLines: 2,
  });
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.8),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  face.position.set(0, 1.78, 0.095);
  g.add(face);
  return g;
}

/**
 * 16. VENDING MACHINE COIN VALIDATOR X-RAY CUTAWAY (`vending_coin_xray`)
 * Shows the literal internal mechanism: peeled translucent outer casing, upper coin slot,
 * angled metallic coin chute track, animated copper/gold coin physically descending the rail,
 * copper-wound electromagnetic sensor coil emitting pulsing magnetic field rings,
 * optical infrared diameter laser gate, live oscilloscope readout, and electromechanical
 * accept/reject diverter flipper!
 */
export function buildVendingCoinXray(
  label: string,
  primary: string,
  secondary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // Base steel pedestal deck
  addStyledMesh(g, new THREE.BoxGeometry(2.55, 0.18, 1.3), '#1E293B', inkHex, {
    pos: [0, 0.09, 0],
    metalness: 0.65,
    roughness: 0.35,
  });

  // Illuminated dark-steel X-ray interior chassis backwall
  addStyledMesh(g, new THREE.BoxGeometry(2.25, 2.75, 0.18), '#0B1324', inkHex, {
    pos: [0, 1.56, -0.45],
    metalness: 0.45,
    roughness: 0.55,
  });

  // Outer translucent X-ray vending shell halves gently peeled open left & right!
  const shellGlassMat = createPhysicalGlassMaterial(primary || '#38BDF8', 0.24, isSoftwareGl);
  for (const side of [-1, 1] as const) {
    const shellHalf = new THREE.Group();
    const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.72, 0.92), shellGlassMat);
    outerFrame.renderOrder = 4;
    shellHalf.add(outerFrame);
    const rimBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 2.74, 0.96),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(primary || '#DC2626'),
        metalness: 0.4,
        roughness: 0.35,
      }),
    );
    rimBar.position.x = side * 0.45;
    shellHalf.add(rimBar);
    shellHalf.position.set(side * 1.18, 1.56, 0.06);
    shellHalf.userData.subAnim = {
      type: 'shell_peel_x',
      baseX: side * 0.72,
      amp: side * 0.52,
    };
    g.add(shellHalf);
  }

  // Top metallic coin slot bezel
  addStyledMesh(g, new THREE.BoxGeometry(0.68, 0.24, 0.34), '#CBD5E1', inkHex, {
    pos: [-0.62, 2.78, 0.02],
    metalness: 0.85,
    roughness: 0.2,
  });
  addStyledMesh(g, new THREE.BoxGeometry(0.32, 0.07, 0.36), '#020617', inkHex, {
    pos: [-0.62, 2.84, 0.04],
    edges: false,
  });

  // Angled brushed-steel coin chute rail (top-left [-0.62, 2.62] -> bottom-right [0.46, 0.92])
  addStyledMesh(g, new THREE.BoxGeometry(1.98, 0.1, 0.22), '#94A3B8', inkHex, {
    pos: [-0.08, 1.76, -0.02],
    rot: [0, 0, -0.78],
    metalness: 0.82,
    roughness: 0.22,
  });
  // Upper guide rail parallel to chute
  addStyledMesh(g, new THREE.BoxGeometry(1.98, 0.06, 0.18), '#64748B', inkHex, {
    pos: [0.16, 2.02, -0.02],
    rot: [0, 0, -0.78],
    metalness: 0.75,
    roughness: 0.28,
  });

  // COPPER-TUNED ELECTROMAGNETIC SENSOR COIL wrapped around mid-chute!
  const coilGroup = new THREE.Group();
  coilGroup.position.set(-0.04, 1.82, 0.02);
  coilGroup.rotation.z = -0.78;
  for (let i = -3; i <= 3; i++) {
    addStyledMesh(coilGroup, new THREE.TorusGeometry(0.28, 0.042, 12, 24), '#D97706', inkHex, {
      pos: [i * 0.075, 0, 0],
      rot: [0, Math.PI / 2, 0],
      metalness: 0.92,
      roughness: 0.18,
      emissiveHex: '#F59E0B',
      emissiveIntensity: 0.22,
      edges: false,
    });
  }
  // Pulsing cyan/gold electromagnetic field rings radiating from the copper coil!
  for (let r = 0; r < 3; r++) {
    const fieldRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.38 + r * 0.14, 0.022, 10, 28),
      new THREE.MeshBasicMaterial({
        color: r % 2 === 0 ? '#38BDF8' : '#FACC15',
        transparent: true,
        opacity: 0.82,
      }),
    );
    fieldRing.rotation.y = Math.PI / 2;
    fieldRing.userData.subAnim = {
      type: 'sensor_field_pulse',
      freq: 2.2,
      phaseOffset: r * 0.33,
    };
    coilGroup.add(fieldRing);
  }
  g.add(coilGroup);

  // Optical Infrared Diameter Laser Gate (lower-mid chute)
  for (const lz of [-0.18, 0.18]) {
    addStyledMesh(g, new THREE.CylinderGeometry(0.055, 0.055, 0.12, 12), '#1E293B', inkHex, {
      pos: [0.28, 1.44, lz],
      rot: [Math.PI / 2, 0, 0],
      metalness: 0.7,
    });
  }
  const laserBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.36, 10),
    new THREE.MeshBasicMaterial({ color: '#EF4444', transparent: true, opacity: 0.9 }),
  );
  laserBeam.rotation.x = Math.PI / 2;
  laserBeam.position.set(0.28, 1.44, 0);
  laserBeam.userData.subAnim = { type: 'pulse', amp: 0.28, freq: 10 };
  g.add(laserBeam);

  // ANIMATED METALLIC PENNY / COIN sliding & rolling smoothly down the chute right through the copper sensor!
  const coin = new THREE.Group();
  addStyledMesh(coin, new THREE.CylinderGeometry(0.17, 0.17, 0.048, 22), '#F59E0B', inkHex, {
    rot: [Math.PI / 2, 0, 0],
    metalness: 0.88,
    roughness: 0.18,
    emissiveHex: '#FDE047',
    emissiveIntensity: 0.32,
  });
  coin.position.set(-0.62, 2.55, 0.02);
  coin.userData.subAnim = {
    type: 'chute_coin_travel',
    speed: 0.58,
    baseX: -0.62,
    baseY: 2.55,
    amp: 1.08, // dx down-right
    ampY: -1.62, // dy drop
  };
  g.add(coin);

  // Live Mini Oscilloscope / Alloy Sensor Readout Panel inside chassis (top-right)
  const oscTex = makeAutoFittedBadgeTexture(label || 'COPPER SENSOR', {
    width: 384,
    height: 168,
    bgHex: '#020617',
    borderHex: '#38BDF8',
    accentHex: '#22C55E',
    textHex: '#38BDF8',
    maxLines: 2,
  });
  const oscPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.96, 0.42),
    new THREE.MeshBasicMaterial({ map: oscTex }),
  );
  oscPanel.position.set(0.56, 2.48, -0.34);
  g.add(oscPanel);

  // Electromechanical ACCEPT / REJECT Diverter Flipper Gate at bottom of chute
  const diverter = new THREE.Group();
  diverter.position.set(0.45, 0.94, 0.02);
  addStyledMesh(diverter, new THREE.BoxGeometry(0.56, 0.08, 0.18), secondary || '#FACC15', inkHex, {
    pos: [0.22, 0, 0],
    metalness: 0.6,
    roughness: 0.25,
  });
  addStyledMesh(diverter, new THREE.CylinderGeometry(0.08, 0.08, 0.22, 12), '#334155', inkHex, {
    rot: [Math.PI / 2, 0, 0],
    metalness: 0.8,
  });
  diverter.userData.subAnim = { type: 'diverter_flip', freq: 2.4, ampZ: 0.52 };
  g.add(diverter);

  // Green ACCEPT Vault Bin (right) vs Red REJECT Return Tray (left)
  addStyledMesh(g, new THREE.BoxGeometry(0.68, 0.42, 0.42), '#16A34A', inkHex, {
    pos: [0.68, 0.4, 0.02],
    emissiveHex: '#22C55E',
    emissiveIntensity: 0.25,
  });
  addStyledMesh(g, new THREE.BoxGeometry(0.68, 0.42, 0.42), '#DC2626', inkHex, {
    pos: [-0.52, 0.4, 0.02],
    emissiveHex: '#EF4444',
    emissiveIntensity: 0.25,
  });

  return g;
}

/**
 * 17. UNIVERSAL TOPIC-AGNOSTIC 3D X-RAY CUTAWAY MECHANISM (`xray_mechanism_cutaway`)
 * Peels open an outer shell to reveal a live 3-stage animated interior process:
 * (1) Traveling Carrier/Signal along internal rail, (2) Active Copper Coil / Laser Core Sensor,
 * (3) Animated Output Valve/Gate + crisp mechanism header!
 */
export function buildUniversalXrayMechanismCutaway(
  label: string,
  primary: string,
  secondary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const ctx = (label || '').toLowerCase();
  if (/\b(vending|coin|penny|quarter|nickel|dime|slot|reject|chute)\b/.test(ctx)) {
    return buildVendingCoinXray(label, primary, secondary, inkHex, isSoftwareGl);
  }
  const g = new THREE.Group();

  // Technical chassis base
  addStyledMesh(g, new THREE.CylinderGeometry(1.38, 1.48, 0.18, 28), '#1E293B', inkHex, {
    pos: [0, 0.09, 0],
    metalness: 0.65,
    roughness: 0.35,
  });

  // Peeling outer cutaway cylinder shell halves (Sample Video 3 hollow steel tree peel-open aesthetic!)
  const shellGlass = createPhysicalGlassMaterial(primary || '#38BDF8', 0.26, isSoftwareGl);
  for (const side of [-1, 1] as const) {
    const shell = new THREE.Group();
    const arc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.92, 2.35, 20, 1, true, side === -1 ? Math.PI * 0.55 : -Math.PI * 0.45, Math.PI * 0.9),
      shellGlass,
    );
    arc.renderOrder = 4;
    shell.add(arc);
    const capRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.04, 10, 22, Math.PI * 0.9),
      new THREE.MeshStandardMaterial({ color: primary || '#38BDF8', metalness: 0.75, roughness: 0.25 }),
    );
    capRim.rotation.x = Math.PI / 2;
    capRim.rotation.z = side === -1 ? Math.PI * 0.55 : -Math.PI * 0.45;
    capRim.position.y = 1.18;
    shell.add(capRim);

    shell.position.set(side * 0.42, 1.44, 0);
    shell.userData.subAnim = {
      type: 'shell_peel_x',
      baseX: side * 0.14,
      amp: side * 0.46,
    };
    g.add(shell);
  }

  // Internal Core Chamber Spine
  addStyledMesh(g, new THREE.CylinderGeometry(0.32, 0.36, 2.25, 18), '#0F172A', inkHex, {
    pos: [0, 1.4, -0.22],
    metalness: 0.65,
    roughness: 0.35,
  });

  // Glowing copper electromagnetic / sensor coil rings around the interior spine
  for (let i = 0; i < 5; i++) {
    addStyledMesh(g, new THREE.TorusGeometry(0.42, 0.045, 10, 24), '#D97706', inkHex, {
      pos: [0, 0.95 + i * 0.22, 0.02],
      rot: [Math.PI / 2, 0, 0],
      metalness: 0.9,
      roughness: 0.18,
      emissiveHex: '#F59E0B',
      emissiveIntensity: 0.25,
      edges: false,
    });
  }

  // Pulsing cyan/amber scan field waves
  for (let r = 0; r < 3; r++) {
    const wave = new THREE.Mesh(
      new THREE.TorusGeometry(0.5 + r * 0.16, 0.024, 10, 28),
      new THREE.MeshBasicMaterial({
        color: r % 2 === 0 ? '#38BDF8' : secondary || '#FACC15',
        transparent: true,
        opacity: 0.85,
      }),
    );
    wave.rotation.x = Math.PI / 2;
    wave.position.set(0, 1.4, 0.02);
    wave.userData.subAnim = {
      type: 'sensor_field_pulse',
      freq: 2.3,
      phaseOffset: r * 0.33,
    };
    g.add(wave);
  }

  // Animated traveling input carriers descending through the cutaway core
  for (let p = 0; p < 3; p++) {
    const carrier = addStyledMesh(g, new THREE.SphereGeometry(0.14, 14, 12), '#FACC15', inkHex, {
      pos: [0, 2.4, 0.14],
      metalness: 0.75,
      roughness: 0.2,
      emissiveHex: '#FDE047',
      emissiveIntensity: 0.5,
      edges: false,
    });
    carrier.userData.subAnim = {
      type: 'chute_coin_travel',
      speed: 0.65,
      baseX: -0.22,
      baseY: 2.48,
      amp: 0.44,
      ampY: -1.75,
      phaseOffset: p * 0.33,
    };
  }

  // Top X-ray mechanism callout plate
  const tex = makeAutoFittedBadgeTexture(label || 'X-RAY CUTAWAY', {
    width: 480,
    height: 128,
    bgHex: '#020617',
    borderHex: '#38BDF8',
    accentHex: '#FACC15',
    textHex: '#F8FAFC',
    maxLines: 1,
  });
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.75, 0.46),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  plate.position.set(0, 2.88, 0.12);
  g.add(plate);

  return g;
}

/**
 * 18. MECHANICAL SPLIT-FLAP COUNTER SIGN (`flip_counter_sign`)
 * Inspired by Sample Video 4 & 6: retro marquee board with warm glowing bulbs + flipping digit tile!
 */
export function buildFlipCounterSign(
  label: string,
  primary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();

  // Twin steel mounting posts
  for (const sx of [-0.78, 0.78]) {
    addStyledMesh(g, new THREE.CylinderGeometry(0.06, 0.07, 1.5, 10), '#475569', inkHex, {
      pos: [sx, 0.75, 0],
      metalness: 0.7,
      roughness: 0.3,
    });
  }

  // Marquee board housing
  addStyledMesh(g, new THREE.BoxGeometry(2.1, 1.55, 0.24), primary || '#15803D', inkHex, {
    pos: [0, 1.92, 0],
    roughness: 0.42,
    metalness: 0.18,
  });

  // Warm perimeter marquee bulbs
  for (let i = 0; i < 8; i++) {
    const bx = -0.92 + (i / 7) * 1.84;
    for (const by of [2.62, 1.22]) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.048, 10, 8),
        new THREE.MeshStandardMaterial({
          color: '#FEF08A',
          emissive: '#FACC15',
          emissiveIntensity: 0.9,
        }),
      );
      bulb.position.set(bx, by, 0.14);
      bulb.userData.subAnim = { type: 'pulse', amp: 0.18, freq: 5.5, phaseOffset: i * 0.45 };
      g.add(bulb);
    }
  }

  // Header sign plate
  const headTex = makeAutoFittedBadgeTexture(label || 'COUNTER', {
    width: 512,
    height: 112,
    bgHex: '#0F172A',
    borderHex: '#FACC15',
    accentHex: '#EF4444',
    textHex: '#FFFFFF',
    maxLines: 1,
  });
  const headMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.82, 0.36),
    new THREE.MeshBasicMaterial({ map: headTex }),
  );
  headMesh.position.set(0, 2.38, 0.13);
  g.add(headMesh);

  // Twin mechanical split-flap cards with animated flipping front tile
  for (const [idx, fx] of [-0.46, 0.46].entries()) {
    addStyledMesh(g, new THREE.BoxGeometry(0.76, 0.78, 0.08), '#111827', inkHex, {
      pos: [fx, 1.72, 0.12],
      roughness: 0.35,
    });
    const digitTex = makeAutoFittedBadgeTexture(idx === 0 ? '0' : '1', {
      width: 192,
      height: 224,
      bgHex: '#18181B',
      borderHex: '#3F3F46',
      accentHex: '#18181B',
      textHex: '#FFFFFF',
      maxLines: 1,
    });
    const flapPivot = new THREE.Group();
    flapPivot.position.set(fx, 1.72, 0.17);
    const flapCard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.7),
      new THREE.MeshBasicMaterial({ map: digitTex, side: THREE.DoubleSide }),
    );
    flapPivot.add(flapCard);
    if (idx === 1) {
      flapPivot.userData.subAnim = { type: 'flap_tick', freq: 2.2 };
    }
    g.add(flapPivot);
  }

  return g;
}

/**
 * 19. MACRO MAGNIFYING INSPECTION LENS (`magnifying_macro_lens`)
 * Inspired by Sample Video 5: oversized brass/chrome lens hovering over micro-specimens!
 */
export function buildMagnifyingMacroLens(
  label: string,
  primary: string,
  secondary: string,
  inkHex: string,
  isSoftwareGl: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // Detailed specimen base plate with glistening micro-particles
  addStyledMesh(g, new THREE.CylinderGeometry(1.25, 1.32, 0.22, 24), '#334155', inkHex, {
    pos: [0, 0.11, 0],
    metalness: 0.55,
    roughness: 0.4,
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 0.22 + (i % 4) * 0.22;
    addStyledMesh(g, new THREE.CylinderGeometry(0.08, 0.09, 0.04, 10), secondary || '#FACC15', inkHex, {
      pos: [Math.cos(a) * r, 0.24, Math.sin(a) * r],
      metalness: 0.9,
      roughness: 0.18,
      emissiveHex: '#FDE047',
      emissiveIntensity: 0.2,
      edges: false,
    });
  }

  // Hovering magnifying lens assembly
  const lensGroup = new THREE.Group();
  lensGroup.position.set(0, 1.52, 0.12);
  addStyledMesh(lensGroup, new THREE.TorusGeometry(0.76, 0.085, 14, 32), primary || '#D97706', inkHex, {
    metalness: 0.85,
    roughness: 0.2,
  });
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 0.06, 28),
    createPhysicalGlassMaterial('#E0F2FE', 0.36, isSoftwareGl),
  );
  glass.rotation.x = Math.PI / 2;
  glass.renderOrder = 4;
  lensGroup.add(glass);

  // Turned wooden/chrome handle
  addStyledMesh(lensGroup, new THREE.CylinderGeometry(0.09, 0.11, 1.05, 14), '#78350F', inkHex, {
    pos: [0.85, -0.85, 0],
    rot: [0, 0, Math.PI / 4],
    roughness: 0.5,
  });
  lensGroup.userData.subAnim = { type: 'bob_tilt', baseY: 1.52, ampY: 0.12, ampZ: 0.08, freq: 2.2 };
  g.add(lensGroup);

  if (label) {
    const tex = makeAutoFittedBadgeTexture(label, {
      width: 448,
      height: 112,
      bgHex: '#0F172A',
      borderHex: '#FACC15',
      accentHex: '#38BDF8',
      textHex: '#FFFFFF',
      maxLines: 1,
    });
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.38),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    tag.position.set(0, 2.66, 0);
    g.add(tag);
  }
  return g;
}

/**
 * 20. FIRST-PERSON COCKPIT / STEERING WHEEL POV (`cockpit_pov_wheel`)
 * Inspired by Sample Video 4 & 6: sculpted wheel + illuminated glowing dashboard gauges!
 */
export function buildCockpitPovWheel(
  label: string,
  primary: string,
  inkHex: string,
): THREE.Group {
  const g = new THREE.Group();

  // Dashboard console hood
  addStyledMesh(g, new THREE.BoxGeometry(2.6, 0.88, 0.95), '#1E293B', inkHex, {
    pos: [0, 0.78, -0.42],
    roughness: 0.55,
    metalness: 0.25,
  });

  // Glowing digital instrument cluster display
  const dashTex = makeAutoFittedBadgeTexture(label || 'SPEED 45 MPH', {
    width: 512,
    height: 180,
    bgHex: '#020617',
    borderHex: '#38BDF8',
    accentHex: primary || '#22C55E',
    textHex: '#38BDF8',
    maxLines: 1,
  });
  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 0.52),
    new THREE.MeshBasicMaterial({ map: dashTex }),
  );
  dashScreen.position.set(0, 1.48, -0.24);
  g.add(dashScreen);

  // Sculpted steering wheel with animated gentle turn
  const wheel = new THREE.Group();
  wheel.position.set(0, 1.18, 0.35);
  addStyledMesh(wheel, new THREE.TorusGeometry(0.66, 0.075, 12, 28), '#0F172A', inkHex, {
    roughness: 0.42,
    metalness: 0.2,
  });
  addStyledMesh(wheel, new THREE.CylinderGeometry(0.18, 0.18, 0.12, 18), '#334155', inkHex, {
    rot: [Math.PI / 2, 0, 0],
    metalness: 0.65,
  });
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    addStyledMesh(wheel, new THREE.BoxGeometry(0.09, 0.62, 0.06), '#475569', inkHex, {
      pos: [Math.sin(ang) * 0.32, Math.cos(ang) * 0.32, 0],
      rot: [0, 0, -ang],
      metalness: 0.6,
    });
  }
  wheel.userData.subAnim = { type: 'tilt_z', baseRotZ: 0, ampZ: 0.24, freq: 1.9 };
  g.add(wheel);

  return g;
}

/**
 * Semantic Composite Fallback — NEVER builds a spinning polyhedron on a pedestal!
 * Parses nouns/adjectives in any new `custom_3d_assembly[LABEL]` to combine matching
 * concrete 3D sub-assemblies (X-ray cutaways, coin validators, glass panes, gears, shields,
 * vehicles, gauges, flames, atoms, waves, clouds, counters, lenses, or clean display signs).
 */
export function buildSemanticUniversalProp(params: {
  baseKind: string;
  resolvedLabel: string;
  primary: string;
  secondary: string;
  inkHex: string;
  isSoftwareGl?: boolean;
}): THREE.Group {
  const { baseKind, resolvedLabel, primary, secondary, inkHex, isSoftwareGl = false } = params;
  const k = baseKind.toLowerCase();
  const ctx = `${k} ${resolvedLabel}`.toLowerCase();

  // Direct sculpted hero builders first
  if (k === 'vending_coin_xray') return buildVendingCoinXray(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  if (k === 'xray_mechanism_cutaway') return buildUniversalXrayMechanismCutaway(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  if (k === 'flip_counter_sign') return buildFlipCounterSign(resolvedLabel, primary, inkHex);
  if (k === 'magnifying_macro_lens') return buildMagnifyingMacroLens(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  if (k === 'cockpit_pov_wheel') return buildCockpitPovWheel(resolvedLabel, primary, inkHex);
  if (k === 'car_hatchback') return buildSculptedVehicle('car_hatchback', primary, secondary, inkHex, isSoftwareGl);
  if (k === 'car_sedan') return buildSculptedVehicle('car_sedan', primary, secondary, inkHex, isSoftwareGl);
  if (k === 'sports_coupe') return buildSculptedVehicle('sports_coupe', primary, secondary, inkHex, isSoftwareGl);
  if (k === 'engine_piston_cutaway') return buildEnginePistonCutaway(primary, secondary, inkHex, isSoftwareGl);
  if (k === 'airplane_window_cutaway') return buildAirplaneWindowCutaway(primary, inkHex, isSoftwareGl);
  if (k === 'airplane_fuselage') return buildAirplaneFuselage(primary, secondary, inkHex);
  if (k === 'interlocking_gears' || k === 'mechanism_gears') return buildInterlockingGears(primary, secondary, inkHex);
  if (k === 'burning_wallet') return buildBurningWallet(primary, inkHex);
  if (k === 'fuel_pump_nozzle') return buildFuelPumpNozzle(primary, inkHex);
  if (k === 'pressure_gauge') return buildPressureGauge(resolvedLabel, primary, inkHex, isSoftwareGl);
  if (k === 'titanium_shield') return buildTitaniumShield(resolvedLabel, primary, secondary, inkHex);
  if (k === 'volumetric_fog') return buildVolumetricFog(primary);
  if (k === 'photon_lattice') return buildPhotonLattice(primary, secondary, inkHex);
  if (k === 'ocean_wave_wall') return buildOceanWaveWall(primary, isSoftwareGl);
  if (k === 'skyscraper_cluster') return buildSkyscraperCluster(primary, secondary, inkHex);
  if (k === 'display_sign') return buildDisplaySign(resolvedLabel, primary, inkHex);

  // Semantic noun/adjective routing for ANY brand-new custom_3d_assembly[LABEL]
  if (/\b(vending|coin|penny|quarter|validator|chute|reject tray|coin slot)\b/.test(ctx)) {
    return buildVendingCoinXray(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(x-ray|xray|cutaway|cross.?section|magnetic sensor|copper coil|sensor|detector|scanner|internal|inside|hollow|mechanism)\b/.test(ctx)) {
    return buildUniversalXrayMechanismCutaway(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(counter|days since|flip|scoreboard|tally|countdown)\b/.test(ctx)) {
    return buildFlipCounterSign(resolvedLabel, primary, inkHex);
  }
  if (/\b(magnif|microscope|inspect|macro|flake|zoom lens|clue)\b/.test(ctx)) {
    return buildMagnifyingMacroLens(resolvedLabel, primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(steering wheel|dashboard|cockpit|windshield|driver pov)\b/.test(ctx)) {
    return buildCockpitPovWheel(resolvedLabel, primary, inkHex);
  }
  if (/\b(piston|engine|crankshaft|motor|cylinder|combustion|turbo)\b/.test(ctx)) {
    return buildEnginePistonCutaway(primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(window|pane|acrylic|glass|barrier|door|forcefield|pinhole)\b/.test(ctx)) {
    return buildAirplaneWindowCutaway(primary, inkHex, isSoftwareGl);
  }
  if (/\b(sports car|supercar|coupe|race car|ferrari)\b/.test(ctx)) {
    return buildSculptedVehicle('sports_coupe', primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(hatchback|compact car|car|vehicle|sedan|taxi|truck|suv)\b/.test(ctx)) {
    return buildSculptedVehicle('car_hatchback', primary, secondary, inkHex, isSoftwareGl);
  }
  if (/\b(airplane|airliner|jet|fuselage|wing|plane|aircraft)\b/.test(ctx)) {
    return buildAirplaneFuselage(primary, secondary, inkHex);
  }
  if (/\b(gear|cog|clockwork|transmission|pulley|machine)\b/.test(ctx)) {
    return buildInterlockingGears(primary, secondary, inkHex);
  }
  if (/\b(fuel|gas pump|nozzle|petrol|diesel|tank|octane)\b/.test(ctx)) {
    return buildFuelPumpNozzle(primary, inkHex);
  }
  if (/\b(burn|flame|fire|wallet|cash burn|money fire)\b/.test(ctx)) {
    return buildBurningWallet(primary, inkHex);
  }
  if (/\b(pressure|psi|gauge|dial|valve|barometer|meter|temperature|speedometer)\b/.test(ctx)) {
    return buildPressureGauge(resolvedLabel, primary, inkHex, isSoftwareGl);
  }
  if (/\b(shield|armor|titanium|kevlar|protect|defense|vault)\b/.test(ctx)) {
    return buildTitaniumShield(resolvedLabel, primary, secondary, inkHex);
  }
  if (/\b(atom|photon|electron|molecule|crystal|lattice|laser|beam|radar|quantum|wave light)\b/.test(ctx)) {
    return buildPhotonLattice(primary, secondary, inkHex);
  }
  if (/\b(wave|ocean|water|sea|tsunami|tide|river|surf)\b/.test(ctx)) {
    return buildOceanWaveWall(primary, isSoftwareGl);
  }
  if (/\b(fog|mist|cloud|vapor|steam|smoke|weather|condensation)\b/.test(ctx)) {
    return buildVolumetricFog(primary);
  }
  if (/\b(city|skyscraper|tower|building|downtown|street|house)\b/.test(ctx)) {
    return buildSkyscraperCluster(primary, secondary, inkHex);
  }

  // Final semantic composite fallback: crisp architectural display sign (ZERO spinning icosahedron pedestals!)
  const fallbackGrp = new THREE.Group();
  fallbackGrp.add(buildDisplaySign(resolvedLabel || baseKind.replace(/_/g, ' '), primary, inkHex));
  return fallbackGrp;
}

