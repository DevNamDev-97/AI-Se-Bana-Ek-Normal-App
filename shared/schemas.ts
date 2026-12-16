import { z } from 'zod';

export const TRANSITION_TYPES = [
  'hard_cut',
  'whip_pan_left',
  'whip_pan_right',
  'zoom_punch_in',
  'zoom_punch_out',
  'camera_glide',
  'ink_wipe',
  'flash_impact',
  'scale_pop',
  'match_cut',
  'cross_dissolve',
] as const;

export type TransitionType = (typeof TRANSITION_TYPES)[number];

export const BGM_MOODS = [
  'curiosity_plucky',
  'suspense_tension',
  'dramatic_riser',
  'comic_meme',
  'silence_punchline',
  'emotional_warm',
  'epic_payoff',
] as const;

export type BgmMood = (typeof BGM_MOODS)[number];

export const ATMOSPHERE_TYPES = [
  'monsoon_overcast',
  'warm_day',
  'golden_evening',
  'night_lantern',
  'dramatic_spotlight',
] as const;

export type AtmosphereType = (typeof ATMOSPHERE_TYPES)[number];

export const CAMERA_ARCHETYPES = [
  'PROTAGONIST_MCU',
  'TIGHT_REACTION_CU',
  'SIDE_PROFILE_ACTION',
  'ESTABLISHING_WIDE',
  'HERO_OBJECT_MACRO_INSERT',
  'OVER_THE_SHOULDER_POV',
  'BYSTANDER_REACTION',
  'HIGH_ANGLE_OVERVIEW',
  'LOW_ANGLE_HERO',
  'SIDE_BY_SIDE_COMPARISON',
  'CUTAWAY_CROSS_SECTION',
  'PULL_BACK_REVEAL',
  'MEME_DEADPAN_ZOOM',
  'PAYOFF_WIDE',
] as const;

export type CameraArchetype = (typeof CAMERA_ARCHETYPES)[number];

export const ENVIRONMENT_PRESETS = [
  'ASPHALT_ROAD_OUTDOOR',
  'AIRCRAFT_CABIN_DAYLIGHT',
  'STRATOSPHERE_EXTERIOR',
  'DARK_TECH_BLUEPRINT_STUDIO',
  'STUDIO_CYCLORAMA_CLEAN',
  'LIVING_ROOM_INTERIOR',
  'OCEAN_COASTAL_HORIZON',
  'URBAN_STOREFRONT_STREET',
] as const;

export type EnvironmentPreset = (typeof ENVIRONMENT_PRESETS)[number];

export const VISUAL_MODES = [
  'diorama_3d',
  'blueprint_schematic',
  'macro_cutaway_3d',
  'reaction_backdrop',
] as const;

export type VisualMode = (typeof VISUAL_MODES)[number];

export const CHARACTER_PLACEMENTS = [
  'none',
  'left_foreground',
  'right_foreground',
  'center_closeup',
] as const;

export type CharacterPlacement = (typeof CHARACTER_PLACEMENTS)[number];

export const CAMERA_MOTIONS = [
  'slow_push_in',
  'smooth_orbit',
  'whip_pan_clean',
  'impact_shake',
  'vertical_ascend',
  'bullet_time_arc',
] as const;

export type CameraMotion = (typeof CAMERA_MOTIONS)[number];

export const CHARACTER_EXPRESSIONS = [
  'neutral',
  'happy',
  'curious',
  'skeptical',
  'deadpan',
  'shock',
  'smug_meme',
  'laugh',
  'nervous',
  'stern',
  'pained',
  'relief',
  'celebrate',
] as const;

export type CharacterExpression = (typeof CHARACTER_EXPRESSIONS)[number];

export const CHARACTER_ARCHETYPES = [
  'male_protagonist',
  'female_protagonist',
  'kid',
  'rich_monocle',
  'bystander',
  'hamster',
  'cat',
  'dog',
  'mouse',
  'robot',
  'alien',
  'bird',
  'mascot',
  'brain_model',
  'chicken_mascot',
] as const;

export type CharacterArchetype = (typeof CHARACTER_ARCHETYPES)[number];

export const MOUNT_RELATIONS = [
  'grounded',
  'inside_hero_prop',
  'on_top_of_hero_prop',
] as const;

export type MountRelation = (typeof MOUNT_RELATIONS)[number];

export const PROP_KINDS = [
  // Animals, Pets, Physics & Viral Science Visuals
  'hamster_wheel',
  'hamster_wheel_farm',
  'copper_coil_generator',
  'battery_meter',
  'power_cable_plug',
  'carrot_charged',
  'pet_cage',
  'treadmill',
  'food_bowl',
  'cheese_wedge',
  'liquid_nitrogen_vat',
  'bowling_ball',
  'hover_drone',
  // Finance & Money Visual Metaphors
  'crying_wallet',
  'credit_card',
  'price_tag_giant',
  'bank_vault',
  'coin_pile',
  'chart_bar_graph',
  'scale_balance',
  // Travel, Airports, Retail & Everyday Modern World
  'airport_terminal',
  'airplane_jet',
  'baggage_carousel',
  'suitcase_luggage',
  'duty_free_shop',
  'shopping_cart',
  'signpost_arrows',
  'stopwatch_timer',
  'smartphone_screen',
  'coffee_cup',
  'car_sedan',
  'car_hatchback',
  'sports_coupe',
  'airplane_fuselage',
  'engine_piston_cutaway',
  'airplane_window_cutaway',
  'fuel_pump_nozzle',
  'burning_wallet',
  'titanium_shield',
  'interlocking_gears',
  'pressure_gauge',
  'photon_lattice',
  'ocean_wave_wall',
  'skyscraper_cluster',
  'volumetric_fog',
  'display_sign',
  'megaphone_alert',
  'office_cubicle',
  'vending_machine',
  'vending_coin_xray',
  'xray_mechanism_cutaway',
  'flip_counter_sign',
  'magnifying_macro_lens',
  'cockpit_pov_wheel',
  'tv_screen',
  'bed_bedroom',
  'doorway_portal',
  'trash_can',
  'hourglass',
  'maze_labyrinth',
  // Science, Mind, Tech & Engineering
  'earth_globe',
  'brain_model',
  'hospital_heart',
  'chalkboard_easel',
  'lightbulb_float',
  'mechanism_gears',
  'energy_core',
  'rocket_cutaway',
  'clock_tower',
  'factory_conveyor',
  'bridge_truss',
  'water_tank',
  // Storybook, Village & Classic Props
  'village_house',
  'market_stall',
  'bookshelf_desk',
  'trophy_pedestal',
  'street_lamp',
  'wooden_barrel',
  'chicken_coop',
  'campfire_spit',
  'wooden_cart',
  'bush_cluster',
  'protest_sign',
  'giant_hand',
  'vault_door',
  // Universal LLM-authored multi-part 3D sculpture (uses customParts[])
  'custom_3d_assembly',
] as const;

export type PropKind = (typeof PROP_KINDS)[number];

export const GROUND_STYLES = [
  'cobblestone_village',
  'grass_meadow',
  'desert_plaza',
  'workshop_floor',
  'night_street',
  'airport_tile',
  'studio_minimal',
] as const;

export type GroundStyle = (typeof GROUND_STYLES)[number];

export const CHARACTER_POSES = [
  'idle',
  'wave',
  'point',
  'arms_wide',
  'inside_barrel',
  'walk',
  'hold_coin',
  'deadpan_blink',
  'shocked_hands_up',
  'facepalm',
  'running',
  'kneeling_crying',
] as const;

export type CharacterPose = (typeof CHARACTER_POSES)[number];

export const HAND_PROPS = [
  'none',
  'coin',
  'pointer_stick',
  'sign',
  'drumstick',
  'egg_basket',
  'empty_wallet',
  'suitcase',
  'phone',
  'credit_card',
  'coffee',
  'magnifying_glass',
  'carrot',
  'lightning_bolt',
] as const;

export type HandProp = (typeof HAND_PROPS)[number];

export const SHOT_FOCUS_TARGETS = [
  'hero_prop',
  'character',
  'scene_wide',
  'comparison',
] as const;

export type ShotFocusTarget = (typeof SHOT_FOCUS_TARGETS)[number];

export const PROCEDURAL_SFX_NAMES = [
  'whoosh',
  'whip_snap',
  'pop',
  'impact_boom',
  'vine_boom',
  'ding',
  'rimshot',
  'record_scratch',
  'crickets',
  'cartoon_boing',
  'footstep',
  'rain_burst',
  'water_drop',
  'shimmer_chime',
  'electric_hum',
] as const;

export type ProceduralSfxName = (typeof PROCEDURAL_SFX_NAMES)[number];

export const GEMINI_MODEL_CHAIN = [
  'gemini-4-neon',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
] as const;

export const GROQ_MODEL_CHAIN = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
] as const;

export const RENDER_RESOLUTIONS = [
  {
    id: '2k_1440x2560',
    label: '2K QHD (1440×2560)',
    shortLabel: '2K 1440×2560',
    width: 1440,
    height: 2560,
    crf: 17,
  },
  {
    id: '1080p_1080x1920',
    label: '1080p Full HD (1080×1920)',
    shortLabel: '1080p 1080×1920',
    width: 1080,
    height: 1920,
    crf: 18,
  },
  {
    id: '720p_720x1280',
    label: '720p HD (720×1280)',
    shortLabel: '720p 720×1280',
    width: 720,
    height: 1280,
    crf: 20,
  },
  {
    id: '540p_540x960',
    label: '540p Fast Draft (540×960)',
    shortLabel: '540p 540×960',
    width: 540,
    height: 960,
    crf: 22,
  },
] as const;

export type RenderResolutionId = (typeof RENDER_RESOLUTIONS)[number]['id'];

export const RENDER_FPS_OPTIONS = [15, 24, 30, 60] as const;
export type RenderFps = (typeof RENDER_FPS_OPTIONS)[number];

export function getRenderResolutionSpec(id?: string) {
  return (
    RENDER_RESOLUTIONS.find((r) => r.id === id) || RENDER_RESOLUTIONS[0]
  );
}

export function normalizeRenderFps(fps?: number): RenderFps {
  const n = Number(fps);
  if ((RENDER_FPS_OPTIONS as readonly number[]).includes(n)) {
    return n as RenderFps;
  }
  return 30;
}

export const TTS_PROVIDER_MODES = [
  'auto',
  'cartesia_primary',
  'cartesia_backup',
  'elevenlabs',
  'edge_tts',
] as const;

export type TtsProviderMode = (typeof TTS_PROVIDER_MODES)[number];

export const Custom3DPartSchema = z.object({
  shape: z.enum(['box', 'cylinder', 'sphere', 'cone', 'torus', 'capsule', 'ring', 'plane_sign']).default('box'),
  pos: z.tuple([z.number(), z.number(), z.number()]).default([0, 1, 0]),
  rot: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  size: z.tuple([z.number(), z.number(), z.number()]).default([1, 1, 1]),
  colorHex: z.string().default('#F5C542'),
  text: z.string().optional(),
  anim: z.enum(['none', 'spin_x', 'spin_y', 'spin_z', 'bob_y', 'pulse', 'tilt_z']).default('none'),
});

export type Custom3DPart = z.infer<typeof Custom3DPartSchema>;

export const ShotObjectSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  label: z.string().optional(),
  position: z.tuple([z.number(), z.number(), z.number()]),
  rotationY: z.number().default(0),
  scale: z.number().min(0.1).max(8).default(1),
  colorHex: z.string().default('#F5C542'),
  secondaryHex: z.string().optional(),
  animation: z
    .enum(['none', 'spring_pop', 'bob', 'spin', 'rain_fall', 'shake', 'pulse', 'slide_in'])
    .default('spring_pop'),
  customParts: z.array(Custom3DPartSchema).max(16).optional(),
});

export type ShotObject = z.infer<typeof ShotObjectSchema>;

export const CharacterVisualSchema = z.object({
  primaryColor: z.string().optional(),
  bellyColor: z.string().optional(),
  accessory: z
    .enum(['none', 'glasses', 'cap', 'crown', 'headband', 'headphones', 'tie', 'monocle', 'sweatband'])
    .default('none'),
});

export type CharacterVisual = z.infer<typeof CharacterVisualSchema>;

export const ShotCharacterSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('Bean'),
  archetype: z.enum(CHARACTER_ARCHETYPES).default('male_protagonist'),
  expression: z.enum(CHARACTER_EXPRESSIONS).default('curious'),
  pose: z.enum(CHARACTER_POSES).default('idle'),
  position: z.tuple([z.number(), z.number(), z.number()]),
  facingYaw: z.number().default(0),
  scale: z.number().min(0.3).max(3).default(1),
  shirtColor: z.string().default('#2E6F40'),
  propInHand: z.enum(HAND_PROPS).default('none'),
  signText: z.string().optional(),
  mountRelation: z.enum(MOUNT_RELATIONS).default('grounded'),
  mountTargetId: z.string().optional(),
  characterVisual: CharacterVisualSchema.optional(),
});

export type ShotCharacter = z.infer<typeof ShotCharacterSchema>;

export const SfxCueSchema = z.object({
  frameOffset: z.number().int().min(0),
  sfxName: z.string().min(1),
  volume: z.number().min(0.05).max(1).default(0.45),
});

export type SfxCue = z.infer<typeof SfxCueSchema>;

export const ShotSchema = z.object({
  shotIndex: z.number().int().min(0),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  beatSummary: z.string().min(1),
  spokenText: z.string().default(''),
  visualMode: z.enum(VISUAL_MODES).default('diorama_3d'),
  sceneImagePrompt: z.string().default(''),
  sceneImageUrl: z.string().optional(),
  characterPlacement: z.enum(CHARACTER_PLACEMENTS).default('left_foreground'),
  atmosphere: z.enum(ATMOSPHERE_TYPES).default('warm_day'),
  groundStyle: z.enum(GROUND_STYLES).default('studio_minimal'),
  environmentPreset: z.enum(ENVIRONMENT_PRESETS).optional(),
  whoseViewAndCamera: z.enum(CAMERA_ARCHETYPES).default('PROTAGONIST_MCU'),
  cameraMotion: z.enum(CAMERA_MOTIONS).optional(),
  focusTarget: z.enum(SHOT_FOCUS_TARGETS).optional(),
  cameraStart: z.tuple([z.number(), z.number(), z.number()]).optional(),
  cameraEnd: z.tuple([z.number(), z.number(), z.number()]).optional(),
  cameraLookAt: z.tuple([z.number(), z.number(), z.number()]).optional(),
  transitionIn: z.enum(TRANSITION_TYPES).default('hard_cut'),
  transitionOut: z.enum(TRANSITION_TYPES).default('hard_cut'),
  transitionFrames: z.number().int().min(0).max(24).default(10),
  bgmMood: z.enum(BGM_MOODS).default('curiosity_plucky'),
  bgmEnergy: z.number().min(0).max(1).default(0.65),
  hudCallout: z.string().max(60).optional(),
  isMemePunchline: z.boolean().default(false),
  chalkboardTitle: z.string().optional(),
  chalkboardLines: z.array(z.string()).optional(),
  castInShot: z.array(ShotCharacterSchema).max(8).default([]),
  objectsAndProps: z.array(ShotObjectSchema).min(1),
  sfxCues: z.array(SfxCueSchema).default([]),
});

export type Shot = z.infer<typeof ShotSchema>;

/**
 * Parses bracketed prop notation such as `chalkboard_easel[BLAME NATURAL SELECTION]`,
 * `megaphone_alert[PANIC SIGNAL]`, or `custom_3d_assembly[SPOTLESS GLASS DOOR]`.
 */
export function parseBracketedPropKind(
  rawKind: string,
  explicitLabel?: string,
): { baseKind: string; bracketText: string; resolvedLabel: string } {
  const raw = (rawKind || '').trim();
  const match = raw.match(/^([^\[\]]+)\[(.+)\]$/);
  const baseKind = (match ? match[1] : raw).trim().toLowerCase().replace(/\s+/g, '_');
  const bracketText = match ? match[2].trim() : '';
  const cleanExplicit = (explicitLabel || '').trim();
  const resolvedLabel = cleanExplicit || bracketText;
  return {
    baseKind: baseKind || 'custom_3d_assembly',
    bracketText,
    resolvedLabel,
  };
}

/**
 * Horizontal bounding footprint radius for each 3D composite prop (at scale = 1).
 * Used for deterministic collision separation so characters never clip into props.
 */
export function getPropFootprintRadius(kind: string, scale = 1): number {
  const { baseKind: k } = parseBracketedPropKind(kind);
  let base = 1.15;
  if (k === 'airport_terminal' || k === 'bridge_truss' || k === 'hamster_wheel_farm' || k === 'maze_labyrinth' || k === 'skyscraper_cluster' || k === 'ocean_wave_wall') base = 2.45;
  else if (k === 'baggage_carousel' || k === 'airplane_jet' || k === 'airplane_fuselage' || k === 'factory_conveyor' || k === 'bed_bedroom') base = 2.15;
  else if (k === 'village_house' || k === 'duty_free_shop' || k === 'market_stall' || k === 'office_cubicle' || k === 'pet_cage') base = 1.95;
  else if (k === 'coin_pile' || k === 'car_sedan' || k === 'car_hatchback' || k === 'sports_coupe' || k === 'wooden_cart' || k === 'treadmill') base = 1.72;
  else if (k === 'hamster_wheel' || k === 'copper_coil_generator' || k === 'engine_piston_cutaway' || k === 'airplane_window_cutaway' || k === 'vending_coin_xray' || k === 'xray_mechanism_cutaway' || k === 'chicken_coop' || k === 'bank_vault' || k === 'vault_door' || k === 'chart_bar_graph') base = 1.48;
  else if (k === 'crying_wallet' || k === 'burning_wallet' || k === 'chalkboard_easel' || k === 'display_sign' || k === 'flip_counter_sign' || k === 'cockpit_pov_wheel' || k === 'bookshelf_desk' || k === 'shopping_cart' || k === 'vending_machine' || k === 'tv_screen' || k === 'liquid_nitrogen_vat') base = 1.32;
  else if (k === 'scale_balance' || k === 'mechanism_gears' || k === 'interlocking_gears' || k === 'titanium_shield' || k === 'photon_lattice' || k === 'magnifying_macro_lens' || k === 'energy_core' || k === 'water_tank' || k === 'battery_meter' || k === 'doorway_portal') base = 1.24;
  else if (k === 'credit_card' || k === 'price_tag_giant' || k === 'smartphone_screen' || k === 'stopwatch_timer' || k === 'pressure_gauge' || k === 'fuel_pump_nozzle' || k === 'hourglass' || k === 'hover_drone') base = 1.12;
  else if (k === 'earth_globe' || k === 'brain_model' || k === 'hospital_heart' || k === 'rocket_cutaway' || k === 'clock_tower' || k === 'volumetric_fog') base = 1.16;
  else if (k === 'suitcase_luggage' || k === 'coffee_cup' || k === 'trophy_pedestal' || k === 'bush_cluster' || k === 'bowling_ball' || k === 'cheese_wedge' || k === 'carrot_charged') base = 0.96;
  else if (k === 'wooden_barrel' || k === 'campfire_spit' || k === 'signpost_arrows' || k === 'street_lamp' || k === 'protest_sign' || k === 'food_bowl' || k === 'trash_can' || k === 'power_cable_plug') base = 0.84;
  else if (k === 'lightbulb_float' || k === 'megaphone_alert' || k === 'giant_hand') base = 0.86;
  return base * Math.max(0.25, Math.min(3.5, scale || 1));
}

function getMountElevationY(propKind: string, propScale = 1, relation: MountRelation): number {
  const k = (propKind || '').toLowerCase();
  const s = Math.max(0.4, Math.min(3, propScale || 1));
  if (relation === 'inside_hero_prop') {
    if (k === 'hamster_wheel') return Number((0.46 * s).toFixed(2));
    if (k === 'pet_cage') return Number((0.25 * s).toFixed(2));
    if (k === 'wooden_barrel') return 0;
    return Number((0.35 * s).toFixed(2));
  }
  if (relation === 'on_top_of_hero_prop') {
    if (k === 'coin_pile') return Number((1.28 * s).toFixed(2));
    if (k === 'treadmill') return Number((0.48 * s).toFixed(2));
    if (k === 'bookshelf_desk') return Number((1.24 * s).toFixed(2));
    if (k === 'wooden_barrel') return Number((1.35 * s).toFixed(2));
    if (k === 'car_sedan') return Number((1.68 * s).toFixed(2));
    return Number((1.35 * s).toFixed(2));
  }
  return 0;
}

/**
 * Deterministic spatial collision guard:
 * Guarantees NO grounded character clips inside any 3D prop, while faithfully mounting
 * characters that explicitly belong INSIDE a hollow prop (e.g. hamster running inside a hamster_wheel,
 * villager inside wooden_barrel) or ON TOP of a hero prop (e.g. rich character atop coin_pile).
 */
export function resolveNonOverlappingShotLayout(shot: Shot): Shot {
  const props = (shot.objectsAndProps || []).map((p) => ({
    ...p,
    position: [p.position[0], Math.max(0, p.position[1]), p.position[2]] as [number, number, number],
  }));

  // 1. Separate overlapping props gently (keep prop[0] anchored as the hero anchor)
  for (let i = 1; i < props.length; i++) {
    const cur = props[i];
    const rCur = getPropFootprintRadius(cur.kind, cur.scale);
    for (let j = 0; j < i; j++) {
      const other = props[j];
      const rOther = getPropFootprintRadius(other.kind, other.scale);
      const minDist = rCur + rOther + 0.35;
      const dx = cur.position[0] - other.position[0];
      const dz = cur.position[2] - other.position[2];
      const dist = Math.hypot(dx, dz);
      if (dist < minDist) {
        const angle = dist > 0.05 ? Math.atan2(dz, dx) : (i % 2 === 0 ? 0.25 : Math.PI - 0.25);
        cur.position = [
          Number((other.position[0] + Math.cos(angle) * minDist).toFixed(2)),
          cur.position[1],
          Number((other.position[2] + Math.sin(angle) * minDist).toFixed(2)),
        ];
      }
    }
  }

  // 2. Mount or separate characters cleanly
  const cast = (shot.castInShot || []).map((c, idx) => {
    const relation: MountRelation =
      c.mountRelation ||
      (c.pose === 'inside_barrel' ? 'inside_hero_prop' : 'grounded');

    // Explicit mounted interaction: snap cleanly inside or on top of the target prop!
    if (relation === 'inside_hero_prop' || relation === 'on_top_of_hero_prop') {
      const targetProp =
        (c.mountTargetId ? props.find((p) => p.id === c.mountTargetId) : undefined) ||
        props.find((p) => p.kind.toLowerCase() === 'hamster_wheel') ||
        props.find((p) => p.kind.toLowerCase() === 'wooden_barrel') ||
        props[0];

      if (targetProp) {
        const mountY = getMountElevationY(targetProp.kind, targetProp.scale, relation);
        // Slightly forward on z (+0.08) inside a hollow hamster wheel so the character stays crisp in front of back rim
        const zNudge =
          relation === 'inside_hero_prop' && targetProp.kind.toLowerCase() === 'hamster_wheel'
            ? 0.08
            : 0;
        return {
          ...c,
          mountRelation: relation,
          mountTargetId: targetProp.id,
          position: [
            Number(targetProp.position[0].toFixed(2)),
            Number((targetProp.position[1] + mountY).toFixed(2)),
            Number((targetProp.position[2] + zNudge).toFixed(2)),
          ] as [number, number, number],
        };
      }
    }

    let cx = c.position[0];
    const cy = Math.max(0, c.position[1]);
    let cz = c.position[2];
    const charRadius = 0.72 * Math.max(0.45, c.scale || 1);

    // Run 3 relaxation passes so pushing out of prop A doesn't land inside prop B
    for (let pass = 0; pass < 3; pass++) {
      for (const prop of props) {
        if (c.pose === 'inside_barrel' && prop.kind.toLowerCase() === 'wooden_barrel') {
          continue;
        }
        const propR = getPropFootprintRadius(prop.kind, prop.scale);
        const minDist = propR + charRadius + 0.35;
        const dx = cx - prop.position[0];
        const dz = cz - prop.position[2];
        const dist = Math.hypot(dx, dz);
        if (dist < minDist) {
          const sideSign = Math.abs(dx) > 0.15 ? Math.sign(dx) : (idx % 2 === 0 ? -1 : 1);
          if (dist < 0.25) {
            cx = prop.position[0] + sideSign * (minDist * 0.88);
            cz = prop.position[2] + minDist * 0.55;
          } else {
            const nx = dx / dist;
            const nz = dz / dist;
            cx = prop.position[0] + nx * minDist;
            cz = prop.position[2] + nz * minDist;
          }
        }
      }
    }

    return {
      ...c,
      mountRelation: 'grounded' as const,
      position: [Number(cx.toFixed(2)), cy, Number(cz.toFixed(2))] as [number, number, number],
    };
  });

  // 3. Separate grounded characters from each other (skip characters mounted to different props)
  for (let i = 1; i < cast.length; i++) {
    if (cast[i].mountRelation && cast[i].mountRelation !== 'grounded') continue;
    for (let j = 0; j < i; j++) {
      if (cast[j].mountRelation && cast[j].mountRelation !== 'grounded') continue;
      const dx = cast[i].position[0] - cast[j].position[0];
      const dz = cast[i].position[2] - cast[j].position[2];
      const dist = Math.hypot(dx, dz);
      const minCharDist = 1.35;
      if (dist < minCharDist) {
        const dir = dist > 0.05 ? dx / dist : i % 2 === 0 ? 1 : -1;
        cast[i].position = [
          Number((cast[j].position[0] + dir * minCharDist).toFixed(2)),
          cast[i].position[1],
          cast[i].position[2],
        ];
      }
    }
  }

  // 4. Strict 9:16 horizontal safe staging envelope:
  //    Keep grounded characters strictly within X in [-0.85, +0.85] (up to ±1.15 in wide/comparison shots)
  //    and foreground hero props within X in [-1.15, +1.15] (up to ±1.45 in wide/comparison shots)
  //    so zero faces, arms, or hero props ever clip off vertical 9:16 edges.
  const isWideOrCompare =
    shot.whoseViewAndCamera === 'ESTABLISHING_WIDE' ||
    shot.whoseViewAndCamera === 'HIGH_ANGLE_OVERVIEW' ||
    shot.whoseViewAndCamera === 'PAYOFF_WIDE' ||
    shot.whoseViewAndCamera === 'PULL_BACK_REVEAL' ||
    shot.whoseViewAndCamera === 'SIDE_BY_SIDE_COMPARISON';
  const maxPropSafeX = isWideOrCompare ? 1.45 : 1.15;
  const maxCastSafeX = isWideOrCompare ? 1.15 : 0.85;

  for (const p of props) {
    if (Math.abs(p.position[0]) > maxPropSafeX) {
      p.position = [
        Number((Math.sign(p.position[0]) * maxPropSafeX).toFixed(2)),
        p.position[1],
        p.position[2],
      ];
    }
  }
  for (const c of cast) {
    if (c.mountRelation === 'grounded' && Math.abs(c.position[0]) > maxCastSafeX) {
      c.position = [
        Number((Math.sign(c.position[0]) * maxCastSafeX).toFixed(2)),
        c.position[1],
        c.position[2],
      ];
    }
  }

  return {
    ...shot,
    castInShot: cast,
    objectsAndProps: props,
  };
}

export const ShotPlanSchema = z.object({
  title: z.string().min(1),
  fps: z.number().int().default(30),
  width: z.number().int().default(1440),
  height: z.number().int().default(2560),
  totalFrames: z.number().int().min(60),
  styleBlueprintId: z.string().optional(),
  palette: z
    .object({
      skyTop: z.string().default('#58A6F5'),
      skyHorizon: z.string().default('#B8DCFF'),
      inkHex: z.string().default('#241726'),
      accentHex: z.string().default('#F5C542'),
      groundHex: z.string().default('#D9CBB3'),
    })
    .default({
      skyTop: '#58A6F5',
      skyHorizon: '#B8DCFF',
      inkHex: '#241726',
      accentHex: '#F5C542',
      groundHex: '#D9CBB3',
    }),
  shots: z.array(ShotSchema).min(4),
});

export type ShotPlan = z.infer<typeof ShotPlanSchema>;

export function retargetShotPlanForRender(
  plan: ShotPlan,
  resolutionId: RenderResolutionId,
  targetFps: RenderFps,
): ShotPlan {
  const spec = getRenderResolutionSpec(resolutionId);
  const safeFps = normalizeRenderFps(targetFps);
  const sourceFps = plan.fps > 0 ? plan.fps : 30;
  const scale = safeFps / sourceFps;
  const newTotalFrames = Math.max(60, Math.round(plan.totalFrames * scale));

  const retargetedShots = plan.shots.map((shot, idx) => {
    const startFrame = idx === 0 ? 0 : Math.round(shot.startFrame * scale);
    const rawEnd =
      idx === plan.shots.length - 1 ? newTotalFrames : Math.round(shot.endFrame * scale);
    const endFrame = Math.max(startFrame + 8, Math.min(newTotalFrames, rawEnd));
    const durationFrames = Math.max(8, endFrame - startFrame);
    return {
      ...shot,
      startFrame,
      endFrame,
      transitionFrames: Math.max(2, Math.min(36, Math.round((shot.transitionFrames || 10) * scale))),
      sfxCues: (shot.sfxCues || []).map((cue) => ({
        ...cue,
        frameOffset: Math.max(0, Math.min(durationFrames - 1, Math.round(cue.frameOffset * scale))),
      })),
    };
  });

  // Enforce strict contiguity across shot boundaries
  for (let i = 1; i < retargetedShots.length; i++) {
    retargetedShots[i].startFrame = retargetedShots[i - 1].endFrame;
    if (retargetedShots[i].endFrame <= retargetedShots[i].startFrame) {
      retargetedShots[i].endFrame = Math.min(newTotalFrames, retargetedShots[i].startFrame + 8);
    }
  }
  if (retargetedShots.length > 0) {
    retargetedShots[0].startFrame = 0;
    retargetedShots[retargetedShots.length - 1].endFrame = newTotalFrames;
  }

  return {
    ...plan,
    width: spec.width,
    height: spec.height,
    fps: safeFps,
    totalFrames: newTotalFrames,
    shots: retargetedShots,
  };
}

export const WordTimingSchema = z.object({
  word: z.string(),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
});

export const PhraseTimingSchema = z.object({
  index: z.number().int().min(0),
  text: z.string(),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  emotionTag: z.string().optional(),
  words: z.array(WordTimingSchema).default([]),
});

export type PhraseTiming = z.infer<typeof PhraseTimingSchema>;

export const PhrasesFileSchema = z.object({
  durationSec: z.number().min(1),
  fps: z.number().int().default(30),
  totalFrames: z.number().int().min(30),
  voiceProvider: z.string(),
  voiceGender: z.enum(['male', 'female']),
  voiceName: z.string(),
  audioFile: z.string(),
  ttsStatusBadge: z.string().optional(),
  phrases: z.array(PhraseTimingSchema).min(1),
});

export type PhrasesFile = z.infer<typeof PhrasesFileSchema>;

export const TopicCandidateSchema = z.object({
  id: z.string(),
  topic: z.string(),
  angle: z.enum(['what', 'how', 'why']),
  verbalHook: z.string(),
  visualHook: z.string(),
  visualHookCallout: z.string(),
  memeBeatIdea: z.string(),
  dadJokePunchline: z.string(),
  sourceViewerQuestion: z.string().optional(),
  estimatedRetentionReason: z.string(),
});

export type TopicCandidate = z.infer<typeof TopicCandidateSchema>;

export const ScriptDraftSchema = z.object({
  topic: z.string(),
  verbalHook: z.string(),
  visualHook: z.string(),
  visualHookCallout: z.string(),
  scriptWithEmotionTags: z.string(),
  cleanSpokenScript: z.string(),
  wordCount: z.number().int(),
  charCount: z.number().int(),
  estimatedDurationSec: z.number(),
  humorBeats: z.array(
    z.object({
      line: z.string(),
      visualGag: z.string(),
      hudSticker: z.string(),
      suggestedSfx: z.string(),
    }),
  ),
  youtubeMetadata: z.object({
    title: z.string().max(75),
    description: z.string(),
    hashtags: z.array(z.string()).min(5).max(8),
    tags: z.array(z.string()).min(8).max(18),
    categoryId: z.enum(['27', '24']).default('27'),
    defaultLanguage: z.string().default('en'),
  }),
});

export type ScriptDraft = z.infer<typeof ScriptDraftSchema>;

export const SampleStyleBlueprintSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceVideoPath: z.string(),
  createdAt: z.string(),
  metadata: z.object({
    width: z.number(),
    height: z.number(),
    durationSec: z.number(),
    fps: z.number(),
    audioCodec: z.string().optional(),
    videoCodec: z.string().optional(),
    avgRmsDb: z.number().optional(),
    detectedSceneCuts: z.array(z.number()),
    keyframes: z.array(z.string()),
  }),
  visualDNA: z.object({
    paletteHex: z.array(z.string()).min(3),
    skyTopHex: z.string(),
    skyHorizonHex: z.string(),
    inkOutlineHex: z.string(),
    inkThicknessPx: z.number(),
    atmosphere: z.enum(ATMOSPHERE_TYPES),
    characterProportions: z.string(),
    cameraFramingMix: z.array(z.string()),
  }),
  transitionDNA: z.object({
    primaryTransitions: z.array(z.enum(TRANSITION_TYPES)).min(2),
    typicalFrameDuration: z.number().int().min(4).max(18),
    syncedSfxCues: z.array(z.string()),
  }),
  editingRhythm: z.object({
    avgShotDurationSec: z.number(),
    cutsPerMinute: z.number(),
    pacingNotes: z.string(),
  }),
  hookAndNarrativeDNA: z.object({
    openingHookPattern: z.string(),
    storyArcStructure: z.string(),
    payoffStyle: z.string(),
  }),
  captionStyle: z.object({
    fontName: z.string(),
    position: z.string(),
    outlineStyle: z.string(),
  }),
  craftProfile: z
    .object({
      lightingRig: z.string().default('3-point warm key + cool hemisphere fill + rim + PCFSoftShadowMap'),
      materialRoughnessRange: z.tuple([z.number(), z.number()]).default([0.28, 0.72]),
      cameraMicroFloatAmp: z.number().min(0).max(0.25).default(0.055),
      springEasingTension: z.number().min(4).max(20).default(10),
      outlineWeight: z.number().min(1.01).max(1.12).default(1.045),
      floatingCaptions: z.boolean().default(true),
    })
    .optional(),
  detectedVoiceGender: z.enum(['male', 'female']),
});

export type SampleStyleBlueprint = z.infer<typeof SampleStyleBlueprintSchema>;

export interface VideoLedgerEntry {
  youtubeVideoId: string;
  title: string;
  topic: string;
  verbalHook: string;
  visualHook: string;
  humorStyle: string;
  transitionProfile: string[];
  bgmMoodArc: string[];
  avgShotDuration: number;
  durationSec: number;
  voiceGender: 'male' | 'female';
  publishedAt: string;
  scheduledPublishAt?: string;
  privacyStatus?: string;
  metrics?: {
    views: number;
    likes: number;
    commentsCount: number;
    averageViewDuration: number;
    averageViewPercentage: number;
    subscribersGained: number;
    retentionCurve: Array<{ elapsedRatio: number; audienceWatchRatio: number }>;
    syncedAt: string;
  };
  minedComments?: Array<{
    author: string;
    text: string;
    likeCount: number;
    publishedAt: string;
    isQuestion: boolean;
  }>;
}

export interface LearningMemory {
  updatedAt: string;
  ledger: VideoLedgerEntry[];
  hookLessons: string[];
  pacingTransitionAndBgmLessons: string[];
  nextVideoCorrections: string[];
  minedViewerQuestions: Array<{
    question: string;
    fromVideoId: string;
    author: string;
    used: boolean;
    minedAt: string;
  }>;
  evolutionLog: Array<{
    id: string;
    timestamp: string;
    analyzedVideoIds: string[];
    mistakesCaught: string[];
    correctionsApplied: string[];
  }>;
}

export interface OptimalSchedulePlan {
  updatedAt: string;
  timezone: string;
  dedicatedDailyTimeLocal: string; // HH:mm
  manualOverrideTimeLocal?: string;
  dataBacked: boolean;
  sampleVideoCount: number;
  reasoning: string;
  next7DaySlots: Array<{
    dayOffset: number;
    localDateLabel: string;
    localTime: string;
    publishAtIsoUtc: string;
  }>;
}

export interface SfxAssetEntry {
  name: string;
  tag: string;
  filename: string;
  relativePath: string;
  source: 'local_folder' | 'procedural_fallback';
  sizeBytes?: number;
}

export interface CaptchaVerificationState {
  active: boolean;
  reason?: string;
  provider?: string;
  authUrl?: string;
  triggeredAt?: string;
  interruptedStage?: string;
  details?: string;
}

export interface StudioSettings {
  omnirouteBaseUrl: string;
  omnirouteModel: string;
  hfToken?: string;
  routingMode: 'gemini_first' | 'omniroute_first' | 'omniroute_only' | 'free_round_robin';
  ttsProvider: TtsProviderMode;
  ttsProviderLockedByUser?: boolean;
  voiceGender: 'male' | 'female' | 'auto_from_sample';
  elevenLabsMaleVoiceId: string;
  elevenLabsFemaleVoiceId: string;
  elevenLabsModelId: 'eleven_v3' | 'eleven_multilingual_v2' | 'eleven_flash_v2_5';
  edgeTtsMaleVoice: string;
  edgeTtsFemaleVoice: string;
  batchSize: number;
  resolution: RenderResolutionId;
  renderFps: RenderFps;
  keepRawFrames: boolean;
  dynamicBgmEnabled: boolean;
  sfxEnabled: boolean;
  bgmVolumeDb: number;
  sfxVolumeDb: number;
  duckingThreshold: number;
  duckingRatio: number;
  timezone: string;
  defaultCategoryId: '27' | '24';
  defaultLanguage: string;
  defaultHashtags: string[];
  activeStyleBlueprintId: string | null;
}

export interface CurrentProjectState {
  projectId: string;
  createdAt: string;
  currentStage: 1 | 2 | 3 | 4 | 5 | 6;
  stageStatus: Record<number, 'idle' | 'running' | 'ready' | 'approved' | 'error'>;
  stageError?: string;
  candidates: TopicCandidate[];
  selectedCandidate: TopicCandidate | null;
  scriptDraft: ScriptDraft | null;
  phrases: PhrasesFile | null;
  voiceAudioUrl?: string;
  voiceStatusBadge?: string;
  shotPlan: ShotPlan | null;
  planMarkdown?: string;
  contactSheetUrl?: string;
  bgmAudioUrl?: string;
  sfxTimelineUrl?: string;
  masterAudioUrl?: string;
  finalVideoUrl?: string;
  captionsSrtUrl?: string;
  renderVerification?: {
    width: number;
    height: number;
    fps: number;
    durationSec: number;
    freezeDetections: number;
    blackDetections: number;
    verifiedAt: string;
  };
  uploadResult?: {
    youtubeVideoId: string;
    studioUrl: string;
    watchUrl: string;
    publishAt: string;
    privacyStatus: string;
    uploadedAt: string;
  };
}

export interface BatchItemState {
  slotIndex: number; // 1..batchSize
  scheduledPublishAt: string;
  status: 'pending' | 'running' | 'completed' | 'paused' | 'failed';
  currentStep?: string;
  topic?: string;
  youtubeVideoId?: string;
  projectId?: string;
  error?: string;
}

export interface BatchSession {
  batchId: string;
  startedAt: string;
  updatedAt: string;
  batchSize: number;
  status: 'idle' | 'running' | 'paused' | 'awaiting_verification' | 'completed' | 'failed';
  activeSlotIndex: number;
  items: BatchItemState[];
  logs: Array<{ timestamp: string; level: 'info' | 'warn' | 'error'; message: string }>;
}

export interface AppState {
  operationMode: 'manual' | 'auto';
  batchSize: number;
  pipelineState: 'IDLE' | 'RUNNING' | 'PAUSED' | 'AWAITING_VERIFICATION';
  verification: CaptchaVerificationState;
  settings: StudioSettings;
  currentProject: CurrentProjectState;
  activeBatchId: string | null;
  lastUpdatedAt: string;
}
