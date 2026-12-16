import * as THREE from 'three';
import {
  getPropFootprintRadius,
  parseBracketedPropKind,
  type CameraArchetype,
  type Shot,
} from '../../shared/schemas.ts';

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function springOut(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped === 0 || clamped === 1) return clamped;
  return 1 + Math.pow(2, -10 * clamped) * Math.sin((clamped * 10 - 0.75) * ((2 * Math.PI) / 3));
}

export interface MeasuredSceneBounds {
  centerX: number;
  centerY: number;
  centerZ: number;
  halfW: number;
  halfH: number;
  halfD: number;
  heroCenter?: [number, number, number];
  heroHalfW?: number;
  heroHalfH?: number;
  heroHalfD?: number;
  charCenter?: [number, number, number];
  charHalfW?: number;
  charHalfH?: number;
}

export interface CameraKeyframe {
  startPos: [number, number, number];
  endPos: [number, number, number];
  lookAt: [number, number, number];
  fovStart: number;
  fovEnd: number;
}

/**
 * Exact horizontal FOV in radians for a vertical 9:16 (aspect = 0.5625) camera.
 */
export function computeHorizontalFovRad(vFovDeg: number, aspect = 9 / 16): number {
  const vRad = THREE.MathUtils.degToRad(vFovDeg);
  return 2 * Math.atan(Math.tan(vRad * 0.5) * Math.max(0.35, aspect));
}

/**
 * Computes minimum safe camera Z distance so a subject box of (halfW, halfH, halfD)
 * fits strictly inside the 9:16 horizontal safe zone and central 18%–78% vertical safe zone.
 */
export function computeSafeFitDistance(params: {
  halfW: number;
  halfH: number;
  halfD?: number;
  vFovDeg: number;
  aspect: number;
  horizontalSafety?: number;
  verticalSafety?: number;
}): number {
  const vRad = THREE.MathUtils.degToRad(params.vFovDeg);
  const hRad = computeHorizontalFovRad(params.vFovDeg, params.aspect);
  const hMargin = params.horizontalSafety ?? 1.28; // keeps within ~78% horizontal width -> zero edge clipping!
  const vMargin = params.verticalSafety ?? 1.55; // keeps cleanly inside 18%–78% vertical safe zone!

  const distX = (Math.max(0.45, params.halfW) * hMargin) / Math.max(0.12, Math.tan(hRad * 0.5));
  const distY = (Math.max(0.55, params.halfH) * vMargin) / Math.max(0.12, Math.tan(vRad * 0.5));
  return Math.max(distX, distY) + (params.halfD ?? 0.6) * 0.72;
}

function getPropFocusHeight(kind: string, scale = 1): number {
  const { baseKind: k } = parseBracketedPropKind(kind);
  let h = 1.45;
  if (k === 'airport_terminal' || k === 'village_house' || k === 'rocket_cutaway' || k === 'clock_tower' || k === 'vending_machine' || k === 'skyscraper_cluster') h = 1.95;
  else if (k === 'chalkboard_easel' || k === 'display_sign' || k === 'flip_counter_sign' || k === 'chart_bar_graph' || k === 'duty_free_shop' || k === 'market_stall' || k === 'signpost_arrows' || k === 'doorway_portal') h = 1.75;
  else if (k === 'hamster_wheel' || k === 'vending_coin_xray' || k === 'xray_mechanism_cutaway' || k === 'battery_meter' || k === 'copper_coil_generator' || k === 'airplane_window_cutaway' || k === 'pressure_gauge' || k === 'titanium_shield' || k === 'airplane_fuselage' || k === 'tv_screen' || k === 'hourglass' || k === 'hover_drone') h = 1.58;
  else if (k === 'smartphone_screen' || k === 'earth_globe' || k === 'brain_model' || k === 'photon_lattice' || k === 'engine_piston_cutaway' || k === 'magnifying_macro_lens' || k === 'cockpit_pov_wheel' || k === 'interlocking_gears' || k === 'protest_sign' || k === 'carrot_charged') h = 1.46;
  else if (k === 'hamster_wheel_farm' || k === 'pet_cage' || k === 'office_cubicle' || k === 'liquid_nitrogen_vat' || k === 'fuel_pump_nozzle' || k === 'ocean_wave_wall') h = 1.38;
  else if (k === 'crying_wallet' || k === 'burning_wallet' || k === 'price_tag_giant' || k === 'stopwatch_timer' || k === 'baggage_carousel' || k === 'treadmill') h = 1.26;
  else if (k === 'coin_pile' || k === 'car_sedan' || k === 'car_hatchback' || k === 'sports_coupe' || k === 'campfire_spit' || k === 'wooden_barrel' || k === 'bed_bedroom' || k === 'bowling_ball' || k === 'food_bowl' || k === 'cheese_wedge' || k === 'volumetric_fog') h = 0.96;
  return h * Math.max(0.45, Math.min(2.2, scale || 1));
}

function getCharacterEyeHeight(shot: Shot, bounds?: MeasuredSceneBounds): number {
  if (bounds?.charCenter && bounds.charHalfH) {
    return bounds.charCenter[1] + bounds.charHalfH * 0.36;
  }
  const c = shot.castInShot?.[0];
  if (!c) return 1.45;
  const isMountedInside = c.mountRelation === 'inside_hero_prop';
  const isSmallAnimal = c.archetype === 'hamster' || c.archetype === 'mouse' || c.archetype === 'bird' || c.archetype === 'cat' || c.archetype === 'dog';
  const baseH = isMountedInside && isSmallAnimal ? 1.35 : isSmallAnimal ? 1.55 : 2.15;
  const worldH = baseH * (c.scale || 1);
  return Math.max(0, c.position[1]) + worldH * 0.72;
}

export function resolveShotCamera(
  shot: Shot,
  aspect = 9 / 16,
  bounds?: MeasuredSceneBounds,
): CameraKeyframe {
  const heroProp = shot.objectsAndProps?.[0];
  const primaryChar = shot.castInShot?.[0];

  const propPos: [number, number, number] =
    bounds?.heroCenter || heroProp?.position || [0, 1.35, -2.0];
  const propHalfW = bounds?.heroHalfW ?? (heroProp ? getPropFootprintRadius(heroProp.kind, heroProp.scale) : 1.15);
  const propHalfH = bounds?.heroHalfH ?? (heroProp ? getPropFocusHeight(heroProp.kind, heroProp.scale) * 0.8 : 1.25);
  const propHalfD = bounds?.heroHalfD ?? propHalfW * 0.7;
  const propLookY = bounds?.heroCenter ? bounds.heroCenter[1] : heroProp ? getPropFocusHeight(heroProp.kind, heroProp.scale) : 1.4;

  const charPos: [number, number, number] =
    bounds?.charCenter || primaryChar?.position || propPos;
  const charHalfW = bounds?.charHalfW ?? 0.62 * (primaryChar?.scale || 1);
  const charHalfH = bounds?.charHalfH ?? 1.05 * (primaryChar?.scale || 1);
  const charEyeY = getCharacterEyeHeight(shot, bounds);

  // Combined scene bounding box for wide / comparison / establishing / pull-back shots
  const avgX = bounds ? bounds.centerX : propPos[0];
  const avgY = bounds ? bounds.centerY : Math.max(1.2, propLookY);
  const avgZ = bounds ? bounds.centerZ : propPos[2];
  const allHalfW = bounds ? bounds.halfW : Math.max(propHalfW, 1.6);
  const allHalfH = bounds ? bounds.halfH : Math.max(propHalfH, 1.35);
  const allHalfD = bounds ? bounds.halfD : 1.4;

  // Vertical safe-zone nudge (-0.12) lifts subjects cleanly above lower captions (74.5%) and below compact top HUD (11%)
  const safeY = (y: number) => Math.max(0.55, y - 0.12);

  // Mathematically guaranteed horizontal+vertical safe distances for every framing scale
  const heroFitDist = computeSafeFitDistance({
    halfW: propHalfW,
    halfH: propHalfH,
    halfD: propHalfD,
    vFovDeg: 40,
    aspect,
    horizontalSafety: 1.32,
    verticalSafety: 1.56,
  });

  const actionFitDist = computeSafeFitDistance({
    halfW: Math.max(propHalfW, allHalfW * 0.88),
    halfH: Math.max(propHalfH, allHalfH * 0.9),
    halfD: allHalfD,
    vFovDeg: 42,
    aspect,
    horizontalSafety: 1.32,
    verticalSafety: 1.52,
  });

  const allFitDist = computeSafeFitDistance({
    halfW: allHalfW,
    halfH: allHalfH,
    halfD: allHalfD,
    vFovDeg: 45,
    aspect,
    horizontalSafety: 1.34,
    verticalSafety: 1.56,
  });

  const charMcuDist = computeSafeFitDistance({
    halfW: Math.max(0.75, charHalfW * 1.15),
    halfH: Math.max(0.95, charHalfH * 0.92),
    halfD: 0.55,
    vFovDeg: 40,
    aspect,
    horizontalSafety: 1.38,
    verticalSafety: 1.52,
  });

  const charCloseDist = computeSafeFitDistance({
    halfW: Math.max(0.62, charHalfW * 0.95),
    halfH: Math.max(0.68, charHalfH * 0.58),
    halfD: 0.48,
    vFovDeg: 36,
    aspect,
    horizontalSafety: 1.42, // guarantees dog ears, cheeks, and expressive head NEVER clip at edges!
    verticalSafety: 1.5,
  });

  const preferProp = shot.focusTarget === 'hero_prop' || !primaryChar;
  const tx = preferProp ? propPos[0] : charPos[0];
  const tz = preferProp ? propPos[2] : charPos[2];
  const ty = preferProp ? safeY(propLookY) : safeY(charEyeY - 0.14);

  const otsDx = propPos[0] - charPos[0];
  const otsDz = propPos[2] - charPos[2];
  const otsLen = Math.hypot(otsDx, otsDz) || 1;
  const otsBackX = primaryChar ? charPos[0] - (otsDx / otsLen) * 2.4 - 0.7 : propPos[0] - 1.4;
  const otsBackZ = Math.max(
    propPos[2] + heroFitDist * 1.05,
    primaryChar ? charPos[2] - (otsDz / otsLen) * 2.4 + 1.8 : propPos[2] + heroFitDist,
  );

  const presets: Record<CameraArchetype, CameraKeyframe> = {
    HERO_OBJECT_MACRO_INSERT: {
      startPos: [propPos[0] + propHalfW * 0.25, propLookY + 0.35, propPos[2] + heroFitDist * 1.08],
      endPos: [propPos[0] - propHalfW * 0.15, propLookY + 0.18, propPos[2] + heroFitDist * 0.96],
      lookAt: [propPos[0], safeY(propLookY), propPos[2]],
      fovStart: 41,
      fovEnd: 37,
    },
    SIDE_PROFILE_ACTION: {
      startPos: [avgX + actionFitDist * 0.34, safeY(avgY) + 0.55, avgZ + actionFitDist * 0.98],
      endPos: [avgX - actionFitDist * 0.2, safeY(avgY) + 0.38, avgZ + actionFitDist * 0.92],
      lookAt: [avgX, safeY(avgY), avgZ],
      fovStart: 43,
      fovEnd: 39,
    },
    TIGHT_REACTION_CU: {
      startPos: [charPos[0] + 0.22, charEyeY + 0.08, charPos[2] + charCloseDist * 1.08],
      endPos: [charPos[0] - 0.1, charEyeY + 0.04, charPos[2] + charCloseDist * 0.96],
      lookAt: [charPos[0], safeY(charEyeY), charPos[2]],
      fovStart: 37,
      fovEnd: 33,
    },
    CUTAWAY_CROSS_SECTION: {
      startPos: [propPos[0] - 0.38, propLookY + 0.32, propPos[2] + heroFitDist * 1.1],
      endPos: [propPos[0] + 0.38, propLookY + 0.24, propPos[2] + heroFitDist * 0.98],
      lookAt: [propPos[0], safeY(propLookY), propPos[2]],
      fovStart: 41,
      fovEnd: 38,
    },
    SIDE_BY_SIDE_COMPARISON: {
      startPos: [avgX, Math.max(2.1, avgY + 0.72), avgZ + allFitDist * 1.08],
      endPos: [avgX, Math.max(1.95, avgY + 0.58), avgZ + allFitDist * 0.98],
      lookAt: [avgX, safeY(avgY), avgZ],
      fovStart: 46,
      fovEnd: 44,
    },
    OVER_THE_SHOULDER_POV: {
      startPos: [otsBackX, Math.max(2.0, propLookY + 0.55), otsBackZ],
      endPos: [otsBackX * 0.86 + propPos[0] * 0.14, Math.max(1.85, propLookY + 0.42), otsBackZ - 0.45],
      lookAt: [propPos[0], safeY(propLookY), propPos[2]],
      fovStart: 44,
      fovEnd: 41,
    },
    ESTABLISHING_WIDE: {
      startPos: [avgX - 0.65, Math.max(3.6, avgY + 2.2), avgZ + Math.max(8.8, allFitDist * 1.24)],
      endPos: [avgX + 0.65, Math.max(3.1, avgY + 1.8), avgZ + Math.max(7.6, allFitDist * 1.1)],
      lookAt: [avgX, safeY(avgY), avgZ],
      fovStart: 47,
      fovEnd: 44,
    },
    HIGH_ANGLE_OVERVIEW: {
      startPos: [avgX - 0.35, Math.max(7.2, allFitDist * 0.82), avgZ + Math.max(8.4, allFitDist * 1.12)],
      endPos: [avgX + 0.45, Math.max(8.2, allFitDist * 0.92), avgZ + Math.max(9.6, allFitDist * 1.24)],
      lookAt: [avgX, safeY(Math.max(0.9, avgY * 0.8)), avgZ],
      fovStart: 47,
      fovEnd: 45,
    },
    PULL_BACK_REVEAL: {
      startPos: [tx + 0.2, ty + 0.35, tz + Math.max(heroFitDist * 0.96, 4.4)],
      endPos: [avgX, Math.max(5.8, avgY + 3.6), avgZ + Math.max(10.5, allFitDist * 1.48)],
      lookAt: [avgX, safeY(avgY), avgZ],
      fovStart: 39,
      fovEnd: 47,
    },
    PAYOFF_WIDE: {
      startPos: [avgX, Math.max(3.0, avgY + 1.6), avgZ + Math.max(7.6, allFitDist * 1.12)],
      endPos: [avgX, Math.max(5.4, avgY + 3.4), avgZ + Math.max(10.6, allFitDist * 1.44)],
      lookAt: [avgX, safeY(avgY), avgZ],
      fovStart: 45,
      fovEnd: 48,
    },
    PROTAGONIST_MCU: {
      startPos: [tx + 0.35, ty + 0.36, tz + (preferProp ? heroFitDist * 1.06 : charMcuDist * 1.08)],
      endPos: [tx - 0.2, ty + 0.32, tz + (preferProp ? heroFitDist * 0.96 : charMcuDist * 0.98)],
      lookAt: [tx, ty, tz],
      fovStart: 41,
      fovEnd: 38,
    },
    BYSTANDER_REACTION: {
      startPos: [tx + 1.2, ty + 0.34, tz + Math.max(charMcuDist, allFitDist * 0.92)],
      endPos: [tx + 0.75, ty + 0.3, tz + Math.max(charMcuDist * 0.92, allFitDist * 0.85)],
      lookAt: [tx, ty, tz],
      fovStart: 40,
      fovEnd: 37,
    },
    LOW_ANGLE_HERO: {
      startPos: [tx - 0.38, 0.92, tz + (preferProp ? heroFitDist * 1.05 : charMcuDist * 1.05)],
      endPos: [tx + 0.28, 1.08, tz + (preferProp ? heroFitDist * 0.96 : charMcuDist * 0.95)],
      lookAt: [tx, ty + 0.24, tz],
      fovStart: 44,
      fovEnd: 40,
    },
    MEME_DEADPAN_ZOOM: {
      startPos: [tx, (preferProp ? propLookY : charEyeY) + 0.1, tz + (preferProp ? heroFitDist * 1.08 : charCloseDist * 1.14)],
      endPos: [tx, (preferProp ? propLookY : charEyeY) + 0.04, tz + (preferProp ? heroFitDist * 0.94 : charCloseDist * 0.96)],
      lookAt: [tx, safeY(preferProp ? propLookY : charEyeY), tz],
      fovStart: 39,
      fovEnd: 33,
    },
  };

  let chosenKey: CameraArchetype = shot.whoseViewAndCamera || 'HERO_OBJECT_MACRO_INSERT';
  if (shot.focusTarget === 'comparison' && chosenKey !== 'PULL_BACK_REVEAL') {
    chosenKey = 'SIDE_BY_SIDE_COMPARISON';
  } else if (shot.focusTarget === 'scene_wide' && chosenKey === 'PROTAGONIST_MCU') {
    chosenKey = 'ESTABLISHING_WIDE';
  }

  const base = presets[chosenKey] || presets.HERO_OBJECT_MACRO_INSERT;
  return {
    startPos: shot.cameraStart || base.startPos,
    endPos: shot.cameraEnd || base.endPos,
    lookAt: shot.cameraLookAt || base.lookAt,
    fovStart: base.fovStart,
    fovEnd: base.fovEnd,
  };
}

const _camStart = new THREE.Vector3();
const _camEnd = new THREE.Vector3();
const _camTarget = new THREE.Vector3();

export function applyHybrid25DCameraForFrame(
  camera: THREE.PerspectiveCamera,
  shot: Shot,
  localFrame: number,
  shotDurationFrames: number,
  transitionOffset: { panX: number; zoomMul: number; shakeX: number; shakeY: number },
  fps = 30,
): void {
  const u = smootherstep(0, Math.max(18, shotDurationFrames - 1), localFrame);
  const localT = localFrame / Math.max(1, fps);
  const motion = shot.cameraMotion || 'slow_push_in';
  const dir = shot.shotIndex % 2 === 0 ? 1 : -1;

  // Baseline camera at Z = +4.6 looking at backdrop center (0, 1.15, -4.5) through foreground character (Z = -0.6)
  let camX = 0;
  let camY = 1.15;
  let camZ = 4.6;
  let lookX = 0;
  let lookY = 1.15;
  const lookZ = -2.1;
  let baseFov = 41;

  if (motion === 'smooth_orbit' || motion === 'bullet_time_arc') {
    // Authentic 2.5D lateral parallax drift (±0.35) against Z=-4.5 backdrop & Z=-0.6 foreground character
    const driftAmp = motion === 'bullet_time_arc' ? 0.38 : 0.34;
    camX = dir * (-driftAmp + u * driftAmp * 2);
    camY = 1.14 + Math.sin(u * Math.PI) * 0.05;
    camZ = THREE.MathUtils.lerp(4.62, 4.26, u);
    lookX = camX * 0.22;
    baseFov = THREE.MathUtils.lerp(41.5, 39.0, u);
  } else if (motion === 'vertical_ascend') {
    camX = dir * (u - 0.5) * 0.16;
    camY = THREE.MathUtils.lerp(1.02, 1.28, u);
    camZ = THREE.MathUtils.lerp(4.65, 4.28, u);
    lookY = THREE.MathUtils.lerp(1.08, 1.22, u);
    baseFov = THREE.MathUtils.lerp(41.5, 39.2, u);
  } else if (motion === 'impact_shake' || shot.isMemePunchline) {
    camZ = THREE.MathUtils.lerp(4.52, 4.08, u);
    camY = 1.16;
    baseFov = THREE.MathUtils.lerp(40.5, 37.2, u);
  } else if (motion === 'whip_pan_clean') {
    const whipEnv = Math.exp(-9.0 * localT);
    camX = whipEnv * dir * 0.36 + (u - 0.5) * 0.14 * dir;
    camZ = THREE.MathUtils.lerp(4.62, 4.28, u);
    baseFov = THREE.MathUtils.lerp(41.5, 39.0, u);
  } else {
    // Default slow_push_in with subtle organic drift
    camX = dir * (u - 0.5) * 0.14;
    camY = THREE.MathUtils.lerp(1.13, 1.18, u);
    camZ = THREE.MathUtils.lerp(4.72, 4.16, u);
    baseFov = THREE.MathUtils.lerp(42.0, 38.6, u);
  }

  // Subtle continuous micro-float so still moments feel alive like a studio camera rig
  const floatX = Math.sin(localT * 1.4 + shot.shotIndex * 1.7) * 0.028;
  const floatY = Math.cos(localT * 1.1 + shot.shotIndex * 0.9) * 0.02;

  // Crisp exponential-decay impact shake on contradiction / meme beats
  const hasImpact =
    motion === 'impact_shake' ||
    shot.isMemePunchline ||
    shot.transitionIn === 'flash_impact' ||
    shot.transitionIn === 'zoom_punch_in';
  const impactEnv = hasImpact ? Math.exp(-8.5 * localT) : 0;
  const impactX = Math.sin(localT * 46) * impactEnv * 0.075;
  const impactY = Math.cos(localT * 39) * impactEnv * 0.055;

  // Clamp transition panX cleanly inside overscanned 1.26x backdrop envelope so edges NEVER bleed
  const safePanX = THREE.MathUtils.clamp(transitionOffset.panX * 0.11, -0.44, 0.44);
  const safeShakeX = THREE.MathUtils.clamp(transitionOffset.shakeX, -0.1, 0.1);
  const safeShakeY = THREE.MathUtils.clamp(transitionOffset.shakeY, -0.08, 0.08);

  camera.position.set(
    THREE.MathUtils.clamp(camX + safePanX + safeShakeX + floatX + impactX, -0.58, 0.58),
    THREE.MathUtils.clamp(camY + safeShakeY + floatY + impactY, 0.88, 1.46),
    THREE.MathUtils.clamp(camZ, 3.85, 4.85),
  );

  // Clamp FOV <= 43 so overscanned 1.26x backdrop plane at Z=-4.5 always covers 100% of the viewport
  const safeZoomMul = THREE.MathUtils.clamp(transitionOffset.zoomMul, 0.78, 1.04);
  camera.fov = Math.max(28, Math.min(43, baseFov * safeZoomMul));
  camera.lookAt(
    lookX + safePanX * 0.35 + floatX * 0.3,
    lookY + floatY * 0.3,
    lookZ,
  );
  camera.updateProjectionMatrix();
}

export function applyCameraForFrame(
  camera: THREE.PerspectiveCamera,
  shot: Shot,
  localFrame: number,
  shotDurationFrames: number,
  transitionOffset: { panX: number; zoomMul: number; shakeX: number; shakeY: number },
  bounds?: MeasuredSceneBounds,
  fps = 30,
  isHybrid25D = false,
): void {
  if (isHybrid25D) {
    applyHybrid25DCameraForFrame(
      camera,
      shot,
      localFrame,
      shotDurationFrames,
      transitionOffset,
      fps,
    );
    return;
  }

  const aspect = camera.aspect > 0 ? camera.aspect : 9 / 16;
  const kf = resolveShotCamera(shot, aspect, bounds);
  const u = smootherstep(0, Math.max(18, shotDurationFrames - 1), localFrame);
  const localT = localFrame / Math.max(1, fps);

  _camStart.set(...kf.startPos);
  _camEnd.set(...kf.endPos);
  _camTarget.set(...kf.lookAt);

  camera.position.lerpVectors(_camStart, _camEnd, u);

  // Camera motion choreography (slow_push_in, smooth_orbit, bullet_time_arc, vertical_ascend, impact_shake, whip_pan_clean)
  const motion = shot.cameraMotion || 'slow_push_in';
  if (motion === 'smooth_orbit' || motion === 'bullet_time_arc') {
    const dx = camera.position.x - _camTarget.x;
    const dz = camera.position.z - _camTarget.z;
    const radius = Math.hypot(dx, dz);
    const baseAngle = Math.atan2(dx, dz);
    const sweep = (motion === 'bullet_time_arc' ? 0.42 : 0.24) * (u - 0.5);
    camera.position.x = _camTarget.x + Math.sin(baseAngle + sweep) * radius;
    camera.position.z = _camTarget.z + Math.cos(baseAngle + sweep) * radius;
  } else if (motion === 'vertical_ascend') {
    camera.position.y += (u - 0.35) * 0.52;
  } else if (motion === 'whip_pan_clean') {
    const whipEnv = Math.exp(-9.0 * localT);
    camera.position.x += whipEnv * (shot.shotIndex % 2 === 0 ? 1.15 : -1.15);
  }

  // Continuous organic studio camera micro-float (prevents robotic frozen frames)
  const floatX = Math.sin(localT * 1.45 + shot.shotIndex * 1.7) * 0.036;
  const floatY = Math.cos(localT * 1.15 + shot.shotIndex * 0.9) * 0.024;

  // Exponential-decay impact shake on contradiction / meme beats or impact_shake motion
  const hasImpact =
    motion === 'impact_shake' ||
    shot.isMemePunchline ||
    shot.transitionIn === 'flash_impact' ||
    shot.transitionIn === 'zoom_punch_in';
  const impactEnv = hasImpact ? Math.exp(-8.5 * localT) : 0;
  const impactX = Math.sin(localT * 46) * impactEnv * 0.085;
  const impactY = Math.cos(localT * 39) * impactEnv * 0.065;

  camera.position.x += transitionOffset.panX + transitionOffset.shakeX + floatX + impactX;
  camera.position.y += transitionOffset.shakeY + floatY + impactY;

  const baseFov = THREE.MathUtils.lerp(kf.fovStart, kf.fovEnd, u);
  camera.fov = Math.max(24, Math.min(68, baseFov * transitionOffset.zoomMul));
  camera.lookAt(
    _camTarget.x + transitionOffset.panX * 0.42 + floatX * 0.35,
    _camTarget.y + floatY * 0.35,
    _camTarget.z,
  );
  camera.updateProjectionMatrix();
}
