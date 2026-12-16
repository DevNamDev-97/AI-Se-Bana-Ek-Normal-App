import fs from 'node:fs';
import path from 'node:path';
import {
  ATMOSPHERE_TYPES,
  BGM_MOODS,
  CAMERA_ARCHETYPES,
  CAMERA_MOTIONS,
  CHARACTER_ARCHETYPES,
  CHARACTER_EXPRESSIONS,
  CHARACTER_PLACEMENTS,
  CHARACTER_POSES,
  ENVIRONMENT_PRESETS,
  GROUND_STYLES,
  HAND_PROPS,
  MOUNT_RELATIONS,
  PROCEDURAL_SFX_NAMES,
  PROP_KINDS,
  SHOT_FOCUS_TARGETS,
  ShotPlanSchema,
  TRANSITION_TYPES,
  VISUAL_MODES,
  getRenderResolutionSpec,
  normalizeRenderFps,
  parseBracketedPropKind,
  retargetShotPlanForRender,
  type CameraMotion,
  type CharacterArchetype,
  type CharacterPlacement,
  type EnvironmentPreset,
  type PhrasesFile,
  type ScriptDraft,
  type ShotPlan,
  type VisualMode,
} from '../../shared/schemas.ts';
import { callLlmJson, normalizeShotPlanTimeline } from './llmBridge.ts';
import {
  WORK_DIR,
  getStyleBlueprint,
  loadAppState,
  loadLearningMemory,
  loadSfxIndex,
  writeJsonAtomic,
} from './stateStore.ts';

export function buildPlanMarkdown(plan: ShotPlan): string {
  const lines: string[] = [
    `# Director Shot Plan: ${plan.title}`,
    '',
    `- **Resolution:** ${plan.width}x${plan.height} @ ${plan.fps} fps (${plan.totalFrames} frames / ${(plan.totalFrames / plan.fps).toFixed(2)}s)`,
    `- **Total Dynamic Beats:** ${plan.shots.length} shots`,
    `- **Palette:** Sky ${plan.palette.skyTop} -> ${plan.palette.skyHorizon} | Ink ${plan.palette.inkHex} | Accent ${plan.palette.accentHex}`,
    '',
    '## Shot-by-Shot Breakdown',
    '',
  ];

  for (const s of plan.shots) {
    lines.push(
      `### Shot ${s.shotIndex + 1} (Frames ${s.startFrame}–${s.endFrame}, ${((s.endFrame - s.startFrame) / plan.fps).toFixed(2)}s)`,
    );
    lines.push(`- **Beat:** ${s.beatSummary}`);
    if (s.spokenText) lines.push(`- **Spoken:** "${s.spokenText}"`);
    lines.push(
      `- **Visual Mode & Framing:** \`${s.visualMode || 'diorama_3d'}\` | placement: \`${s.characterPlacement || 'left_foreground'}\` | \`${s.environmentPreset || s.groundStyle}\` | \`${s.whoseViewAndCamera}\` (${s.cameraMotion || 'slow_push_in'})`,
    );
    if (s.sceneImagePrompt) {
      lines.push(`- **9:16 Scene Visual Prompt:** ${s.sceneImagePrompt}`);
    }
    lines.push(
      `- **Transitions:** In \`${s.transitionIn}\` -> Out \`${s.transitionOut}\` (${s.transitionFrames}f)`,
    );
    lines.push(
      `- **Dynamic BGM:** \`${s.bgmMood}\` (energy ${s.bgmEnergy.toFixed(2)})${s.isMemePunchline ? ' [MEME / DEADPAN BEAT]' : ''}`,
    );
    if (s.hudCallout) lines.push(`- **HUD Callout:** "${s.hudCallout}"`);
    lines.push(
      `- **Cast (${s.castInShot.length}):** ${s.castInShot.map((c) => `${c.name}(${c.archetype}, ${c.expression}, ${c.pose}, mount:${c.mountRelation || 'grounded'}, hand:${c.propInHand})`).join(', ') || 'None (Hero Prop / Mechanism Focus)'}`,
    );
    lines.push(
      `- **3D Objects (${s.objectsAndProps.length}):** ${s.objectsAndProps.map((o) => `${o.kind}${o.customParts?.length ? `[${o.customParts.length} parts]` : ''}${o.label ? `("${o.label}")` : ''}[${o.animation}]`).join(', ')}`,
    );
    lines.push(
      `- **SFX Cues:** ${s.sfxCues.map((c) => `${c.sfxName}@+${c.frameOffset}f`).join(', ') || 'None'}`,
    );
    lines.push('');
  }
  return lines.join('\n');
}

const SHORT_NEGATION_RE =
  /^\s*(?:wrong|nope|not even close|not quite|false|actually no|think again|dead wrong|no way|here(?:'s| is) why)[.!?]*\s*$/i;

function isExplicitNonHumanScript(text: string): boolean {
  return /\b(hamster|mouse|rat|cat|kitten|dog|puppy|bird|chicken|duck|robot|android|cyborg|alien|martian|mascot)\b/i.test(
    text,
  );
}

function inferCorrectSpecies(
  rawArchetype: string,
  charName: string,
  beatSummary: string,
  spokenText: string,
  fallback: CharacterArchetype,
): CharacterArchetype {
  const combined = `${charName} ${beatSummary} ${spokenText}`.toLowerCase();
  const exact = CHARACTER_ARCHETYPES.find(
    (a) => a.toLowerCase() === rawArchetype.trim().toLowerCase(),
  );

  // Prevent catastrophic species substitutions (e.g., rendering a hamster as a chicken!)
  if (/\bhamster\b/.test(combined) && (!exact || exact === 'chicken_mascot' || exact === 'bystander')) {
    return 'hamster';
  }
  if (/\b(mouse|rat|rodent)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'mouse';
  }
  if (/\b(cat|kitten|feline)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'cat';
  }
  if (/\b(dog|puppy|canine)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'dog';
  }
  if (/\b(robot|android|cyborg|bot)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'robot';
  }
  if (/\b(alien|martian|ufo)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'alien';
  }
  if (/\b(bird|eagle|pigeon|owl)\b/.test(combined) && (!exact || exact === 'chicken_mascot')) {
    return 'bird';
  }

  // Ban lazy mascot spam when the script is about ordinary human everyday/science/car/tech topics
  if (
    (exact === 'mascot' || exact === 'chicken_mascot') &&
    !isExplicitNonHumanScript(`${charName} ${beatSummary} ${spokenText}`)
  ) {
    return 'male_protagonist';
  }

  if (exact) return exact;
  return fallback;
}

function inferCorrectPropKind(
  rawKind: string,
  id: string,
  label: string,
  beatSummary: string,
  spokenText: string,
): string {
  const k = (rawKind || '').trim().toLowerCase();
  const ctx = `${id} ${label} ${beatSummary} ${spokenText}`.toLowerCase();

  // Section 1B deterministic anti-mismatch & X-Ray Cutaway guards:
  // 0. VENDING / COIN MECHANISM X-RAY: whenever narration explains coin detection, copper magnetic sensor, chute, reject tray, etc.
  if (
    /\b(vending|coin|penny|quarter|nickel|dime|slug|slot)\b/.test(ctx) &&
    /\b(sensor|copper|magnet|detect|scan|chute|reject|accept|diverter|inside|x-?ray|cutaway|alloy|thickness|diameter|optical|laser|mechanism|work)\b/.test(
      ctx,
    )
  ) {
    return 'vending_coin_xray';
  }
  // 1. NEVER map automotive engines/pistons/turbos/motors to rocket_cutaway
  if (
    (k === 'rocket_cutaway' || k === 'mechanism_gears' || k === 'custom_3d_assembly') &&
    /\b(engine|piston|cylinder|crankshaft|combustion|spark plug|horsepower|car motor|diesel|gasoline|petrol|rpm|v8|turbo)\b/.test(
      ctx,
    )
  ) {
    return 'engine_piston_cutaway';
  }
  // 2. NEVER map burning cash/wallet/spending/fuel waste to campfire_spit
  if (
    (k === 'campfire_spit' || k === 'crying_wallet') &&
    /\b(burn|fire|flame|cash|money|wallet|waste|drain|cost|expensive|bill)\b/.test(ctx)
  ) {
    return 'burning_wallet';
  }
  if (
    (k === 'campfire_spit' || k === 'water_tank' || k === 'power_cable_plug') &&
    /\b(fuel|gas pump|petrol|diesel|nozzle|fill up|tank|octane|mpg|mileage)\b/.test(ctx)
  ) {
    return 'fuel_pump_nozzle';
  }
  // 3. Vehicle & cockpit POV precision
  if (/\b(steering wheel|dashboard|speedometer|driver pov|hands on the wheel)\b/.test(ctx)) {
    return 'cockpit_pov_wheel';
  }
  if (k === 'car_sedan' && /\b(hatchback|compact|economy|budget|small car|commuter)\b/.test(ctx)) {
    return 'car_hatchback';
  }
  if (k === 'car_sedan' && /\b(sports car|supercar|coupe|ferrari|lambo|porsche|race|fast car|aerodynamic)\b/.test(ctx)) {
    return 'sports_coupe';
  }
  // 4. Aviation windows / fuselage / pressure
  if (
    (k === 'custom_3d_assembly' || k === 'airplane_jet') &&
    /\b(window|pane|acrylic|breather hole|pinhole|outer pane|inner pane)\b/.test(ctx)
  ) {
    return 'airplane_window_cutaway';
  }
  if (k === 'airplane_jet' && /\b(cabin|fuselage|pressure|altitude|35,?000|stratosphere)\b/.test(ctx)) {
    return 'airplane_fuselage';
  }
  // 5. Mechanical flip counter & macro magnifying inspection
  if (/\b(days since|flip counter|scoreboard|tally board|ticks up|resets to zero)\b/.test(ctx)) {
    return 'flip_counter_sign';
  }
  if (/\b(magnifying glass|microscope|under a lens|macro zoom|tiny flakes|closely inspect)\b/.test(ctx)) {
    return 'magnifying_macro_lens';
  }
  // 6. Universal X-ray cutaway whenever narration explains internal sensors, scanners, magnetic coils, or hidden mechanisms
  if (
    (k === 'custom_3d_assembly' || k === 'display_sign' || k === 'vending_machine' || k === 'energy_core') &&
    /\b(x-?ray|cutaway|cross.?section|magnetic sensor|copper[- ]tuned|copper coil|optical sensor|infrared|detector|scanner|internal mechanism|inside the|passes through|hollow tube|underneath)\b/.test(
      ctx,
    )
  ) {
    return 'xray_mechanism_cutaway';
  }
  // 7. Mechanics, shields, gauges, waves, fog, optics, city
  if (k === 'mechanism_gears' && !/\b(hamster|wheel|cage|runner)\b/.test(ctx)) {
    return 'interlocking_gears';
  }
  if (k === 'mechanism_gears' && /\b(hamster|wheel|cage|runner)\b/.test(ctx)) {
    return /\b(15|farm|army|row|intern|many|multiple)\b/.test(ctx)
      ? 'hamster_wheel_farm'
      : 'hamster_wheel';
  }
  if (k === 'factory_conveyor' && /\b(hamster|wheel|intern)\b/.test(ctx)) {
    return 'hamster_wheel_farm';
  }
  if (k === 'rocket_cutaway' && /\b(magnet|coil|copper|electric|volt|dynamo|generator|watt)\b/.test(ctx)) {
    return 'copper_coil_generator';
  }
  if (k === 'wooden_barrel' && /\b(nitrogen|liquid)\b/.test(ctx)) {
    return 'liquid_nitrogen_vat';
  }
  if ((k === 'trophy_pedestal' || k === 'custom_3d_assembly') && /\b(pressure|psi|bar|gauge|meter|dial|valve)\b/.test(ctx)) {
    return 'pressure_gauge';
  }
  if (k === 'custom_3d_assembly' && /\b(shield|armor|titanium|kevlar|protect|defense|barrier)\b/.test(ctx)) {
    return 'titanium_shield';
  }
  if (k === 'custom_3d_assembly' && /\b(photon|atom|electron|lattice|quantum|crystal|laser|molecule|glass light)\b/.test(ctx)) {
    return 'photon_lattice';
  }
  if (k === 'custom_3d_assembly' && /\b(wave|tsunami|ocean|tide|surf|sea wall)\b/.test(ctx)) {
    return 'ocean_wave_wall';
  }
  if (k === 'custom_3d_assembly' && /\b(skyscraper|city|tower|downtown|building|manhattan)\b/.test(ctx)) {
    return 'skyscraper_cluster';
  }
  if (k === 'custom_3d_assembly' && /\b(fog|mist|cloud|vapor|smoke|steam|condensation)\b/.test(ctx)) {
    return 'volumetric_fog';
  }
  // Ban empty pedestal tropes
  if (k === 'trophy_pedestal' && !/\b(trophy|award|medal|champion|winner|olympic)\b/.test(ctx)) {
    return 'display_sign';
  }
  return k || 'display_sign';
}

function inferEnvironmentPresetForShot(params: {
  rawPreset?: unknown;
  groundStyle?: string;
  cameraArchetype: string;
  beatSummary: string;
  spokenText: string;
  propKinds: string[];
  isNegationOrDeadpan: boolean;
}): EnvironmentPreset {
  if (typeof params.rawPreset === 'string') {
    const exact = ENVIRONMENT_PRESETS.find(
      (p) => p.toLowerCase() === params.rawPreset!.toString().trim().toLowerCase(),
    );
    if (exact) return exact;
  }

  const ctx = `${params.beatSummary} ${params.spokenText} ${params.propKinds.join(' ')}`.toLowerCase();

  // Tight reaction / deadpan contradiction beats belong in a crisp seamless cyclorama
  if (
    params.isNegationOrDeadpan ||
    params.cameraArchetype === 'TIGHT_REACTION_CU' ||
    params.cameraArchetype === 'MEME_DEADPAN_ZOOM'
  ) {
    return 'STUDIO_CYCLORAMA_CLEAN';
  }

  // Cutaways, X-rays, sensors, engines, physics, atoms, pressure diagrams -> Dark Tech Blueprint Studio
  if (
    params.cameraArchetype === 'CUTAWAY_CROSS_SECTION' ||
    /\b(vending_coin_xray|xray_mechanism_cutaway|engine_piston_cutaway|airplane_window_cutaway|magnifying_macro_lens|interlocking_gears|pressure_gauge|photon_lattice|copper_coil_generator|rocket_cutaway|energy_core|brain_model|titanium_shield|cutaway|x-?ray|cross-section|cross section|blueprint|diagram|magnetic sensor|copper coil|force|pressure|atom|photon|piston|gear|circuit|voltage)\b/.test(
      ctx,
    )
  ) {
    return 'DARK_TECH_BLUEPRINT_STUDIO';
  }

  // Aviation cabin vs stratosphere exterior
  if (/\b(stratosphere|35,?000|cruising altitude|wing outside|exterior fuselage|jet stream|sky high)\b/.test(ctx)) {
    return 'STRATOSPHERE_EXTERIOR';
  }
  if (/\b(aircraft cabin|airplane cabin|airline seat|passenger seat|overhead bin|in-flight|seatbelt|cabin window|airplane_fuselage)\b/.test(ctx)) {
    return 'AIRCRAFT_CABIN_DAYLIGHT';
  }

  // Roads, cars, traffic, gas stations
  if (
    /\b(car_hatchback|car_sedan|sports_coupe|fuel_pump_nozzle|road|highway|asphalt|street|traffic|driving|driver|car|vehicle|gas station|parking|lane|commute)\b/.test(
      ctx,
    )
  ) {
    return 'ASPHALT_ROAD_OUTDOOR';
  }

  // Ocean, waves, coastal, marine
  if (/\b(ocean_wave_wall|ocean|sea|beach|coast|wave|tsunami|shark|ship|submarine|marine|island|water_tank)\b/.test(ctx)) {
    return 'OCEAN_COASTAL_HORIZON';
  }

  // Storefront, mall, airport, shopping, bank, city street
  if (
    /\b(skyscraper_cluster|duty_free_shop|shopping_cart|vending_machine|market_stall|airport_terminal|bank_vault|store|shop|mall|supermarket|retail|price tag|checkout|city|downtown|cafe|restaurant|office)\b/.test(
      ctx,
    )
  ) {
    return 'URBAN_STOREFRONT_STREET';
  }

  // Indoor home ONLY when script is explicitly home/bedroom/living room/kitchen
  if (/\b(living room|sofa|couch|bedroom|bed_bedroom|kitchen|home|house|apartment|desk|bookshelf|morning routine|alarm clock|tv_screen)\b/.test(ctx)) {
    return 'LIVING_ROOM_INTERIOR';
  }

  if (params.groundStyle === 'night_street') return 'ASPHALT_ROAD_OUTDOOR';
  if (params.groundStyle === 'airport_tile') return 'URBAN_STOREFRONT_STREET';
  if (params.groundStyle === 'grass_meadow' || params.groundStyle === 'cobblestone_village') {
    return 'ASPHALT_ROAD_OUTDOOR';
  }

  return 'STUDIO_CYCLORAMA_CLEAN';
}

function defaultCameraMotionForShot(
  cameraArchetype: string,
  isPunchline: boolean,
  idx: number,
): CameraMotion {
  if (isPunchline) return 'impact_shake';
  if (cameraArchetype === 'CUTAWAY_CROSS_SECTION' || cameraArchetype === 'HERO_OBJECT_MACRO_INSERT') {
    return 'smooth_orbit';
  }
  if (cameraArchetype === 'LOW_ANGLE_HERO' || cameraArchetype === 'HIGH_ANGLE_OVERVIEW') {
    return 'vertical_ascend';
  }
  if (cameraArchetype === 'SIDE_PROFILE_ACTION') {
    return idx % 2 === 0 ? 'bullet_time_arc' : 'slow_push_in';
  }
  if (cameraArchetype === 'TIGHT_REACTION_CU' || cameraArchetype === 'MEME_DEADPAN_ZOOM') {
    return 'slow_push_in';
  }
  return idx % 3 === 0 ? 'smooth_orbit' : 'slow_push_in';
}

export async function generateDynamicShotPlan(params: {
  scriptDraft: ScriptDraft;
  phrases: PhrasesFile;
  customNotes?: string;
}): Promise<{ shotPlan: ShotPlan; planMarkdown: string; providerUsed: string }> {
  const state = loadAppState();
  const memory = loadLearningMemory();
  const blueprint = getStyleBlueprint(state.settings.activeStyleBlueprintId);
  const localSfx = loadSfxIndex();
  const availableSfxTags = Array.from(
    new Set([...localSfx.map((e) => e.tag), ...PROCEDURAL_SFX_NAMES]),
  );

  const resSpec = getRenderResolutionSpec(state.settings.resolution);
  const width = resSpec.width;
  const height = resSpec.height;
  const targetFps = normalizeRenderFps(state.settings.renderFps);
  const targetShotCount = Math.max(
    12,
    Math.min(16, Math.round(params.phrases.durationSec / 3.0)),
  );

  const llmRes = await callLlmJson({
    taskName: 'dynamic_storyline_director',
    systemPrompt: `You are the Lead Visual Storyboard Director and Retention Architect for ShortsForge 2K Studio — a **Hybrid 2.5D Stylized 3D Diorama Engine** (AI-generated 9:16 stylized 3D diorama & dark-blue engineering blueprint backdrops inside Three.js with real 2.5D camera parallax + crisp foreground 2D comic character + 1–2 word outlined captions).

======================================================================
1. HYBRID 2.5D DIORAMA & MUTE-TEST VISUAL LITERALISM (CRITICAL)
======================================================================
Imagine a viewer watching the video ON MUTE: they MUST understand 100% of what the narrator is explaining purely from each shot's 9:16 visual backdrop + foreground character expression + captions!
- Every single shot MUST output FOUR Hybrid 2.5D fields:
  1. \`visualMode\`:
     * \`"diorama_3d"\`: Stylized 3D Blender Eevee vertical 9:16 world/set/location/object render (car interior dashboard, street scene, kitchen counter, airport terminal, vending machine aisle, ocean wave wall, etc.) with rich foreground-to-background depth.
     * \`"macro_cutaway_3d"\`: Stylized 3D macro cross-section / X-ray cutaway on a sleek dark navy studio background showing translucent housing & glowing internal mechanics centered in 9:16 framing (magnetic sensors, copper coils, coin chutes, pistons, airplane window layers, circuits, gears, organs, optics).
     * \`"blueprint_schematic"\`: Clean minimalist dark-blue architectural engineering blueprint schematic on deep cobalt grid paper (#0B2545) with crisp glowing white & cyan technical diagram lines centered in 9:16 framing (forces, ratios, trajectories, physics steps, energy flows, comparisons).
     * \`"reaction_backdrop"\`: Softly blurred stylized 3D environmental bokeh backdrop matching the current location — used for tight deadpan / punchline / shock close-ups of our 2D comic character!
  2. \`characterPlacement\`:
     * \`"none"\`: MANDATORY for ALL \`macro_cutaway_3d\` and \`blueprint_schematic\` shots (and pure hero-object inserts) — set \`castInShot: []\` so the cutaway or diagram fills 100% of the 9:16 frame completely unobstructed!
     * \`"left_foreground"\` or \`"right_foreground"\`: Places our 2D comic character in the foreground on the left or right third (Z = -0.6) for authentic 2.5D parallax over the 3D diorama! Compose the opposite side of the backdrop with the main subject/action, leaving clean breathing space on the character's side.
     * \`"center_closeup"\`: Used with \`reaction_backdrop\` on sharp contradiction / punchline / deadpan reaction beats ("Wrong.", "Not even close.", "Wait—what?").
  3. \`sceneImagePrompt\`:
     * A vivid, ultra-specific 9:16 visual description of the EXACT literal physical set, object, or internal mechanism being spoken in \`spokenText\`.
     * NEVER write vague descriptions or generic signboards/posters! Describe concrete physical lighting, materials, foreground-midground-background composition, and exact mechanical parts being named in that beat.
     * **ZERO DUPLICATE CHARACTERS IN BACKDROP:** Whenever \`characterPlacement !== "none"\`, leave clean breathing room on the character's side (left or right) AND explicitly end \`sceneImagePrompt\` with: \`EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS\`.
     * Even on \`macro_cutaway_3d\` and \`blueprint_schematic\` shots, include \`NO PEOPLE, NO GARBLED TEXT, NO WATERMARKS\`.
  4. \`objectsAndProps\` & \`castInShot\`:
     * Still provide clean matching \`objectsAndProps\` (at least 1 concise fallback entry) and \`castInShot\` (empty \`[]\` when \`characterPlacement === "none"\`, 1 expressive character matching the speaker/reaction when \`characterPlacement !== "none"\`).
- **STRICT ANTI-CLONING RULE:**
  Every storyline, backdrop prompt, character, and mechanism MUST be 100% freshly derived from the current script — NEVER copy topics, scripts, jokes, or scenes from any sample or unrelated video!
- **Expressive 2D Comic Cast Discipline:**
  * Cast \`male_protagonist\`, \`female_protagonist\`, \`bystander\`, \`kid\`, \`rich_monocle\`, or the exact animal (\`hamster\`, \`cat\`, \`dog\`, \`bird\`) ONLY if the script is actually about that animal.
  * NEVER spawn \`mascot\`, \`chicken_mascot\`, or \`megaphone_alert\` for short negation lines like "Wrong." or "Not even close." — use \`visualMode: "reaction_backdrop"\`, \`characterPlacement: "center_closeup"\`, \`expression: "deadpan"\` or \`"skeptical"\`!

======================================================================
2. HIGH-RETENTION SHOT PACING & VISUAL VARIETY (12–16 SHOTS)
======================================================================
- Shot 0 (0–2.8s): Immediate visual pattern-interrupt \`diorama_3d\` or \`macro_cutaway_3d\` hero hook showing the exact topic subject in vivid 9:16 depth.
- Mix \`diorama_3d\`, \`macro_cutaway_3d\`, \`blueprint_schematic\`, and \`reaction_backdrop\` rhythmically so the visual world transforms every 2–4 seconds!
- For EVERY internal mechanism, hidden physics, or step-by-step "how it works" sentence, use \`macro_cutaway_3d\` or \`blueprint_schematic\` with \`characterPlacement: "none"\` and \`castInShot: []\`.
- For short contradiction / meme punchline beats (1.5–2.5s), use \`visualMode: "reaction_backdrop"\`, \`characterPlacement: "center_closeup"\`, \`whoseViewAndCamera: "TIGHT_REACTION_CU"\`, \`cameraMotion: "impact_shake"\`, \`bgmMood: "silence_punchline"\`, \`sfxName: "vine_boom"\`.
- Leave \`hudCallout\` EMPTY (\`""\`) on most shots so the 9:16 screen stays uncluttered; ONLY set \`hudCallout\` (2–3 UPPERCASE WORDS MAX) on punchline twists or key stats.
- Alternate \`cameraMotion\` (\`slow_push_in\`, \`smooth_orbit\`, \`impact_shake\`, \`vertical_ascend\`) and \`characterPlacement\` (\`left_foreground\`, \`right_foreground\`, \`none\`, \`center_closeup\`) so consecutive shots feel cinematic and alive.
Output STRICT JSON matching the exact schema.`,
    userPrompt: `Title: ${params.scriptDraft.youtubeMetadata.title}
Topic: ${params.scriptDraft.topic}
Visual Hook: ${params.scriptDraft.visualHook}
Visual Hook Callout: ${params.scriptDraft.visualHookCallout}
Humor Beats to Stage: ${JSON.stringify(params.scriptDraft.humorBeats)}

EXACT TIMED PHRASES FROM AUDIO (totalFrames=${params.phrases.totalFrames}, fps=${params.phrases.fps}, duration=${params.phrases.durationSec.toFixed(2)}s):
${JSON.stringify(
  params.phrases.phrases.map((p) => ({
    i: p.index,
    sf: p.startFrame,
    ef: p.endFrame,
    t: p.text,
  })),
)}
NOTE: Produce ${targetShotCount} distinct, visually evolving shots covering frame 0 through ${params.phrases.totalFrames}. Every shot MUST have a rich, literal \`sceneImagePrompt\`, accurate \`visualMode\`, and \`characterPlacement\`!

ACTIVE STYLE BLUEPRINT (Abstract Lighting, Palette & Pacing Craft ONLY — ZERO topic/prop copying):
${blueprint ? JSON.stringify({ visualDNA: blueprint.visualDNA, transitionDNA: blueprint.transitionDNA, editingRhythm: blueprint.editingRhythm, craftProfile: blueprint.craftProfile }) : 'Stylized 3D Blender Eevee diorama warmth, dark-blue engineering blueprints, crisp 2D comic foreground characters, punchy whip_pan_left, zoom_punch_in, hard_cut.'}

SELF-LEARNING CORRECTIONS:
${memory.pacingTransitionAndBgmLessons.length > 0 ? memory.pacingTransitionAndBgmLessons.join('\n') : 'Every sceneImagePrompt must literally depict the spoken line, keep zero people in backdrop images, and leave macro_cutaway_3d & blueprint_schematic shots 100% unobstructed (characterPlacement: none).'}
${params.customNotes ? `\nCreator Manual Override Notes: ${params.customNotes}` : ''}

ALLOWED ENUMS:
- VISUAL_MODES: ${VISUAL_MODES.join(', ')}
- CHARACTER_PLACEMENTS: ${CHARACTER_PLACEMENTS.join(', ')}
- ENVIRONMENT_PRESETS: ${ENVIRONMENT_PRESETS.join(', ')}
- CAMERA_MOTIONS: ${CAMERA_MOTIONS.join(', ')}
- PROP_KINDS: ${PROP_KINDS.join(', ')}
- GROUND_STYLES: ${GROUND_STYLES.join(', ')}
- CHARACTER_ARCHETYPES: ${CHARACTER_ARCHETYPES.join(', ')}
- MOUNT_RELATIONS: ${MOUNT_RELATIONS.join(', ')}
- CHARACTER_EXPRESSIONS: ${CHARACTER_EXPRESSIONS.join(', ')}
- CHARACTER_POSES: ${CHARACTER_POSES.join(', ')}
- HAND_PROPS: ${HAND_PROPS.join(', ')}
- CAMERA_ARCHETYPES: ${CAMERA_ARCHETYPES.join(', ')}
- FOCUS_TARGETS: ${SHOT_FOCUS_TARGETS.join(', ')}
- TRANSITION_TYPES: ${TRANSITION_TYPES.join(', ')}
- BGM_MOODS: ${BGM_MOODS.join(', ')}
- ATMOSPHERE_TYPES: ${ATMOSPHERE_TYPES.join(', ')}
- AVAILABLE_SFX_TAGS: ${availableSfxTags.join(', ')}

Return STRICT JSON:
{
  "title": "${params.scriptDraft.youtubeMetadata.title.replace(/"/g, '')}",
  "fps": ${params.phrases.fps},
  "width": ${width},
  "height": ${height},
  "totalFrames": ${params.phrases.totalFrames},
  "palette": {
    "skyTop": "${blueprint?.visualDNA.skyTopHex || '#379BE8'}",
    "skyHorizon": "${blueprint?.visualDNA.skyHorizonHex || '#CDEFFF'}",
    "inkHex": "${blueprint?.visualDNA.inkOutlineHex || '#1F1A16'}",
    "accentHex": "${blueprint?.visualDNA.paletteHex?.[1] || '#F2C94C'}",
    "groundHex": "#D9CBB3"
  },
  "shots": [
    {
      "shotIndex": 0,
      "startFrame": 0,
      "endFrame": 96,
      "beatSummary": "Pattern-interrupt hero visual establishing the exact topic subject in its real-world 3D diorama setting",
      "spokenText": "Exact spoken narration for beat 0",
      "visualMode": "diorama_3d",
      "characterPlacement": "left_foreground",
      "sceneImagePrompt": "Detailed 9:16 stylized 3D diorama of the exact real-world setting and hero subject positioned slightly on the right two-thirds with clean breathing space on the left foreground, tactile PBR surfaces, warm sunlight and soft shadows, EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS",
      "environmentPreset": "<EXACT MATCHING ENVIRONMENT_PRESET>",
      "atmosphere": "warm_day",
      "groundStyle": "studio_minimal",
      "whoseViewAndCamera": "SIDE_PROFILE_ACTION",
      "cameraMotion": "slow_push_in",
      "focusTarget": "hero_prop",
      "transitionIn": "hard_cut",
      "transitionOut": "whip_pan_left",
      "transitionFrames": 8,
      "bgmMood": "curiosity_plucky",
      "bgmEnergy": 0.8,
      "hudCallout": "",
      "isMemePunchline": false,
      "castInShot": [
        {
          "id": "hero_char_0",
          "name": "Host",
          "archetype": "male_protagonist",
          "expression": "curious",
          "pose": "point",
          "position": [-0.58, 0, -0.6],
          "facingYaw": 0.18,
          "scale": 1.0,
          "shirtColor": "#2563EB",
          "propInHand": "none",
          "mountRelation": "grounded"
        }
      ],
      "objectsAndProps": [
        {
          "id": "hero_prop_0",
          "kind": "<MATCHING PROP KIND>",
          "label": "2-3 WORD LABEL",
          "position": [0.65, 0, -1.5],
          "rotationY": -0.25,
          "scale": 1.05,
          "colorHex": "#38BDF8",
          "secondaryHex": "#F5C542",
          "animation": "spring_pop"
        }
      ],
      "sfxCues": [
        { "frameOffset": 4, "sfxName": "pop", "volume": 0.5 },
        { "frameOffset": 86, "sfxName": "whoosh", "volume": 0.45 }
      ]
    },
    {
      "shotIndex": 1,
      "startFrame": 96,
      "endFrame": 162,
      "beatSummary": "Sharp deadpan contradiction reaction beat",
      "spokenText": "Exact short contradiction line",
      "visualMode": "reaction_backdrop",
      "characterPlacement": "center_closeup",
      "sceneImagePrompt": "Softly blurred stylized 3D environmental bokeh background matching the current location, bright warm-cool studio rim glow, clean center framing, EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS",
      "environmentPreset": "STUDIO_CYCLORAMA_CLEAN",
      "atmosphere": "warm_day",
      "groundStyle": "studio_minimal",
      "whoseViewAndCamera": "TIGHT_REACTION_CU",
      "cameraMotion": "impact_shake",
      "focusTarget": "character",
      "transitionIn": "zoom_punch_in",
      "transitionOut": "hard_cut",
      "transitionFrames": 6,
      "bgmMood": "silence_punchline",
      "bgmEnergy": 0.0,
      "hudCallout": "NOT EVEN CLOSE",
      "isMemePunchline": true,
      "castInShot": [
        {
          "id": "hero_char_1",
          "name": "Host",
          "archetype": "male_protagonist",
          "expression": "deadpan",
          "pose": "deadpan_blink",
          "position": [0, 0, -0.6],
          "facingYaw": 0,
          "scale": 1.28,
          "shirtColor": "#2563EB",
          "propInHand": "none",
          "mountRelation": "grounded"
        }
      ],
      "objectsAndProps": [
        {
          "id": "sign_1",
          "kind": "display_sign",
          "position": [0, 0, -2.6],
          "rotationY": 0,
          "scale": 0.9,
          "colorHex": "#F5C542",
          "animation": "spring_pop"
        }
      ],
      "sfxCues": [{ "frameOffset": 3, "sfxName": "vine_boom", "volume": 0.65 }]
    },
    {
      "shotIndex": 2,
      "startFrame": 162,
      "endFrame": 270,
      "beatSummary": "Macro 3D cutaway showing exact inner mechanism completely unobstructed",
      "spokenText": "Exact mechanism explanation line",
      "visualMode": "macro_cutaway_3d",
      "characterPlacement": "none",
      "sceneImagePrompt": "Detailed 9:16 stylized 3D macro cross-section cutaway of the exact internal mechanism named in the narration, translucent glass casing revealing glowing metallic components centered cleanly in vertical framing, NO PEOPLE, NO CHARACTERS, NO GARBLED TEXT, NO WATERMARKS",
      "environmentPreset": "DARK_TECH_BLUEPRINT_STUDIO",
      "atmosphere": "dramatic_spotlight",
      "groundStyle": "studio_minimal",
      "whoseViewAndCamera": "CUTAWAY_CROSS_SECTION",
      "cameraMotion": "smooth_orbit",
      "focusTarget": "hero_prop",
      "transitionIn": "whip_pan_left",
      "transitionOut": "whip_pan_right",
      "transitionFrames": 8,
      "bgmMood": "suspense_tension",
      "bgmEnergy": 0.82,
      "hudCallout": "",
      "isMemePunchline": false,
      "castInShot": [],
      "objectsAndProps": [
        {
          "id": "mech_2",
          "kind": "xray_mechanism_cutaway",
          "label": "CORE MECHANISM",
          "position": [0, 0, -1.6],
          "rotationY": 0,
          "scale": 1.1,
          "colorHex": "#38BDF8",
          "secondaryHex": "#F59E0B",
          "animation": "pulse"
        }
      ],
      "sfxCues": [{ "frameOffset": 6, "sfxName": "pop", "volume": 0.5 }]
    }
  ]
}

FINAL CHECKLIST:
1. Output ALL ${targetShotCount} distinct shots covering 0..${params.phrases.totalFrames}.
2. Every shot MUST have \`visualMode\`, \`characterPlacement\`, and a vivid literal \`sceneImagePrompt\`.
3. ALL \`macro_cutaway_3d\` and \`blueprint_schematic\` shots MUST set \`characterPlacement: "none"\` and \`castInShot: []\`.
4. Whenever \`characterPlacement !== "none"\`, \`sceneImagePrompt\` MUST specify clean breathing room on the character's side and end with \`EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS\`.`,
    preprocess: (raw) => {
      if (!raw || typeof raw !== 'object') return raw;
      const obj = raw as Record<string, unknown>;
      const pickEnum = <T extends string>(val: unknown, list: readonly T[], fallback: T): T => {
        if (typeof val === 'string') {
          const exact = list.find((item) => item.toLowerCase() === val.trim().toLowerCase());
          if (exact) return exact;
          const partial = list.find(
            (item) =>
              val.toLowerCase().includes(item.toLowerCase()) ||
              item.toLowerCase().includes(val.toLowerCase()),
          );
          if (partial) return partial;
        }
        return fallback;
      };
      const toTuple3 = (val: unknown, fb: [number, number, number]): [number, number, number] => {
        if (Array.isArray(val) && val.length >= 3) {
          const n0 = Number(val[0]);
          const n1 = Number(val[1]);
          const n2 = Number(val[2]);
          return [
            Number.isFinite(n0) ? n0 : fb[0],
            Number.isFinite(n1) ? n1 : fb[1],
            Number.isFinite(n2) ? n2 : fb[2],
          ];
        }
        return fb;
      };
      const ANIMS = [
        'none',
        'spring_pop',
        'bob',
        'spin',
        'rain_fall',
        'shake',
        'pulse',
        'slide_in',
      ] as const;
      const PART_SHAPES = [
        'box',
        'cylinder',
        'sphere',
        'cone',
        'torus',
        'capsule',
        'ring',
        'plane_sign',
      ] as const;
      const PART_ANIMS = [
        'none',
        'spin_x',
        'spin_y',
        'spin_z',
        'bob_y',
        'pulse',
        'tilt_z',
      ] as const;
      const ACCESSORIES = [
        'none',
        'glasses',
        'cap',
        'crown',
        'headband',
        'headphones',
        'tie',
        'monocle',
        'sweatband',
      ] as const;

      const nestedPlan =
        (obj.shotPlan && typeof obj.shotPlan === 'object'
          ? (obj.shotPlan as Record<string, unknown>)
          : null) ||
        (obj.plan && typeof obj.plan === 'object'
          ? (obj.plan as Record<string, unknown>)
          : null);
      const rawShots = Array.isArray(obj.shots)
        ? obj.shots
        : Array.isArray(obj.scenes)
          ? obj.scenes
          : Array.isArray(nestedPlan?.shots)
            ? (nestedPlan.shots as unknown[])
            : Array.isArray(obj.beats)
              ? obj.beats
              : [];

      const coercedShots = rawShots.map((item, idx) => {
        const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const beatSummary =
          typeof s.beatSummary === 'string' && s.beatSummary.trim()
            ? s.beatSummary.trim()
            : typeof s.beat_summary === 'string' && s.beat_summary.trim()
              ? s.beat_summary.trim()
              : `Visual beat ${idx + 1}`;
        const spokenText =
          typeof s.spokenText === 'string'
            ? s.spokenText
            : typeof s.spoken_line === 'string'
              ? s.spoken_line
              : '';

        const isShortNegation = SHORT_NEGATION_RE.test(spokenText.trim());
        const rawHud =
          typeof s.hudCallout === 'string' && s.hudCallout.trim()
            ? s.hudCallout.trim()
            : typeof s.hud_badge === 'string' && s.hud_badge.trim()
              ? s.hud_badge.trim()
              : '';
        // Enforce crisp 2-3 word uppercase badge
        const cleanHud = rawHud
          ? rawHud
              .replace(/[^\w\s!?%$-]/g, '')
              .trim()
              .split(/\s+/)
              .slice(0, 3)
              .join(' ')
              .toUpperCase()
              .slice(0, 32)
          : undefined;

        const beatText = cleanHud || beatSummary.slice(0, 22);

        const rawObjs = Array.isArray(s.objectsAndProps)
          ? s.objectsAndProps
          : Array.isArray(s.props)
            ? s.props
            : [];
        const objectsAndProps = (
          rawObjs.length > 0
            ? rawObjs
            : [
                {
                  id: `prop_${idx}_0`,
                  kind: 'display_sign',
                  label: beatText,
                  position: [0, 0, -2.2],
                },
              ]
        ).map((o, oi) => {
          const ob = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
          const id =
            typeof ob.id === 'string' && ob.id.trim() ? ob.id.trim() : `obj_${idx}_${oi}`;
          const rawLabel =
            typeof ob.label === 'string' && ob.label.trim()
              ? ob.label.trim().slice(0, 64)
              : '';
          const rawKind =
            typeof ob.kind === 'string' && ob.kind.trim()
              ? ob.kind.trim()
              : typeof ob.prop_type === 'string' && ob.prop_type.trim()
                ? ob.prop_type.trim()
                : 'display_sign';
          const parsedProp = parseBracketedPropKind(rawKind, rawLabel);
          let fixedBaseKind = inferCorrectPropKind(
            parsedProp.baseKind,
            id,
            parsedProp.bracketText || rawLabel,
            beatSummary,
            spokenText,
          );
          // Ban megaphone_alert on simple negation beats like "Wrong."
          if (isShortNegation && fixedBaseKind === 'megaphone_alert') {
            fixedBaseKind = 'display_sign';
          }
          const finalLabel = (parsedProp.bracketText || rawLabel).slice(0, 64);

          const rawParts = Array.isArray(ob.customParts)
            ? ob.customParts.slice(0, 16)
            : undefined;
          const customParts =
            rawParts && rawParts.length > 0
              ? rawParts
                  .filter((p) => p && typeof p === 'object')
                  .map((p) => {
                    const pt = p as Record<string, unknown>;
                    return {
                      shape: pickEnum(pt.shape, PART_SHAPES, 'box'),
                      pos: toTuple3(pt.pos, [0, 1, 0]),
                      rot: toTuple3(pt.rot, [0, 0, 0]),
                      size: toTuple3(pt.size, [1, 1, 1]),
                      colorHex:
                        typeof pt.colorHex === 'string' && pt.colorHex.startsWith('#')
                          ? pt.colorHex
                          : '#F5C542',
                      ...(typeof pt.text === 'string' && pt.text.trim()
                        ? { text: pt.text.trim().slice(0, 24) }
                        : {}),
                      anim: pickEnum(pt.anim, PART_ANIMS, 'none'),
                    };
                  })
              : undefined;

          const xOffset = Number(ob.x_offset);
          const fallbackPos: [number, number, number] = [
            Number.isFinite(xOffset) ? Math.max(-1.25, Math.min(1.25, xOffset)) : 0,
            0,
            -1.9,
          ];

          return {
            id,
            kind: fixedBaseKind,
            ...(finalLabel ? { label: finalLabel } : {}),
            position: toTuple3(ob.position, fallbackPos),
            rotationY: Number.isFinite(Number(ob.rotationY)) ? Number(ob.rotationY) : 0,
            scale: Math.max(0.1, Math.min(8, Number(ob.scale) || 1)),
            colorHex:
              typeof ob.colorHex === 'string' && ob.colorHex.startsWith('#')
                ? ob.colorHex
                : '#F5C542',
            ...(typeof ob.secondaryHex === 'string' && ob.secondaryHex.startsWith('#')
              ? { secondaryHex: ob.secondaryHex }
              : {}),
            animation: pickEnum(ob.animation, ANIMS, 'spring_pop'),
            ...(customParts && customParts.length > 0 ? { customParts } : {}),
          };
        });

        const hasHamsterWheel = objectsAndProps.some((o) => o.kind === 'hamster_wheel');
        const rawCast = Array.isArray(s.castInShot)
          ? s.castInShot.slice(0, 8)
          : Array.isArray(s.cast)
            ? s.cast.slice(0, 8)
            : [];
        let castInShot = rawCast.map((c, ci) => {
          const ch = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
          const charName =
            typeof ch.name === 'string' && ch.name.trim() ? ch.name.trim() : 'Host';
          const rawArch =
            typeof ch.archetype === 'string'
              ? ch.archetype
              : typeof ch.role === 'string'
                ? ch.role
                : '';
          const archetype = inferCorrectSpecies(
            rawArch,
            charName,
            beatSummary,
            spokenText,
            'male_protagonist',
          );
          const pose = pickEnum(ch.pose, CHARACTER_POSES, 'point');

          let mountRelation = pickEnum(ch.mountRelation, MOUNT_RELATIONS, 'grounded');
          let mountTargetId =
            typeof ch.mountTargetId === 'string' && ch.mountTargetId.trim()
              ? ch.mountTargetId.trim()
              : undefined;

          if (
            archetype === 'hamster' &&
            hasHamsterWheel &&
            mountRelation === 'grounded' &&
            (pose === 'running' || /inside|wheel|sprint|run/i.test(`${beatSummary} ${spokenText}`))
          ) {
            const wheelObj = objectsAndProps.find((o) => o.kind === 'hamster_wheel');
            if (wheelObj && ci === 0) {
              mountRelation = 'inside_hero_prop';
              mountTargetId = wheelObj.id;
            }
          }

          const rawVis =
            ch.characterVisual && typeof ch.characterVisual === 'object'
              ? (ch.characterVisual as Record<string, unknown>)
              : null;
          const characterVisual = rawVis
            ? {
                ...(typeof rawVis.primaryColor === 'string' &&
                rawVis.primaryColor.startsWith('#')
                  ? { primaryColor: rawVis.primaryColor }
                  : {}),
                ...(typeof rawVis.bellyColor === 'string' && rawVis.bellyColor.startsWith('#')
                  ? { bellyColor: rawVis.bellyColor }
                  : {}),
                accessory: pickEnum(rawVis.accessory, ACCESSORIES, 'none'),
              }
            : undefined;

          const xOffset = Number(ch.x_offset);
          const rawPos = toTuple3(ch.position, [
            Number.isFinite(xOffset) ? xOffset : ci === 0 ? -0.7 : 0.7,
            0,
            0.35,
          ]);
          const clampedPos: [number, number, number] = [
            Number(Math.max(-0.85, Math.min(0.85, rawPos[0])).toFixed(2)),
            Math.max(0, rawPos[1]),
            rawPos[2],
          ];

          return {
            id: typeof ch.id === 'string' && ch.id.trim() ? ch.id : `char_${idx}_${ci}`,
            name: charName,
            archetype,
            expression: pickEnum(ch.expression, CHARACTER_EXPRESSIONS, 'curious'),
            pose,
            position: clampedPos,
            facingYaw: Number.isFinite(Number(ch.facingYaw)) ? Number(ch.facingYaw) : 0,
            scale: Math.max(0.3, Math.min(3, Number(ch.scale) || 1)),
            shirtColor:
              typeof ch.shirtColor === 'string' && ch.shirtColor.startsWith('#')
                ? ch.shirtColor
                : '#2563EB',
            propInHand: pickEnum(ch.propInHand, HAND_PROPS, 'none'),
            ...(typeof ch.signText === 'string' ? { signText: ch.signText.slice(0, 40) } : {}),
            mountRelation,
            ...(mountTargetId ? { mountTargetId } : {}),
            ...(characterVisual ? { characterVisual } : {}),
          };
        });

        // Section 1B negation guard: ensure short negation beats ("Wrong.", "Not even close.")
        // have an expressive human protagonist deadpan close-up instead of empty/mascot spam!
        if (isShortNegation && castInShot.length === 0) {
          castInShot = [
            {
              id: `char_${idx}_neg`,
              name: 'Host',
              archetype: 'male_protagonist',
              expression: 'deadpan',
              pose: 'deadpan_blink',
              position: [0, 0, 0.15],
              facingYaw: 0,
              scale: 1.0,
              shirtColor: '#2563EB',
              propInHand: 'none',
              mountRelation: 'grounded',
            },
          ];
        } else if (isShortNegation && castInShot.length > 0) {
          castInShot[0].expression =
            castInShot[0].expression === 'neutral' ? 'deadpan' : castInShot[0].expression;
          castInShot[0].position = [0, 0, 0.15];
        }

        const rawSfx = Array.isArray(s.sfxCues) ? s.sfxCues : [];
        const sfxCues = rawSfx
          .filter((q) => q && typeof q === 'object')
          .map((q) => {
            const cu = q as Record<string, unknown>;
            return {
              frameOffset: Math.max(0, Math.round(Number(cu.frameOffset) || 0)),
              sfxName:
                typeof cu.sfxName === 'string' && cu.sfxName.trim()
                  ? cu.sfxName.trim()
                  : 'pop',
              volume: Math.max(0.05, Math.min(1, Number(cu.volume) || 0.45)),
            };
          });

        const startFrame = Math.max(0, Math.round(Number(s.startFrame) || idx * 60));
        const endFrame = Math.max(
          startFrame + 15,
          Math.round(Number(s.endFrame) || startFrame + 60),
        );

        // Mandatory X-Ray Cutaway Enforcement:
        // Whenever a shot depicts an internal mechanism / X-ray cutaway (e.g. vending machine copper magnetic sensor,
        // coin chute, engine pistons, airplane window panes, macro lens), clear idle foreground characters so the
        // animated mechanism fills center frame cleanly in DARK_TECH_BLUEPRINT_STUDIO!
        const XRAY_KINDS = new Set([
          'vending_coin_xray',
          'xray_mechanism_cutaway',
          'engine_piston_cutaway',
          'airplane_window_cutaway',
          'magnifying_macro_lens',
        ]);
        const hasXrayMechanismProp = objectsAndProps.some((p) => XRAY_KINDS.has(p.kind));
        const isMechanismNarration =
          !isShortNegation &&
          (hasXrayMechanismProp ||
            /\b(x-?ray|copper[- ]tuned|magnetic sensor|optical sensor|coin chute|reject tray|diverter|cutaway|cross[- ]section|internal mechanism)\b/i.test(
              `${beatSummary} ${spokenText}`,
            ));

        if (isMechanismNarration) {
          castInShot = [];
          if (objectsAndProps.length > 0) {
            objectsAndProps[0].position = [0, 0, -1.55];
          }
        }

        const whoseViewAndCamera = isShortNegation
          ? 'TIGHT_REACTION_CU'
          : isMechanismNarration
            ? 'CUTAWAY_CROSS_SECTION'
            : pickEnum(
                s.whoseViewAndCamera || s.camera_archetype,
                CAMERA_ARCHETYPES,
                'SIDE_PROFILE_ACTION',
              );
        const focusTarget = isShortNegation
          ? 'character'
          : isMechanismNarration
            ? 'hero_prop'
            : typeof s.focusTarget === 'string'
              ? pickEnum(s.focusTarget, SHOT_FOCUS_TARGETS, 'hero_prop')
              : undefined;

        const groundStyle = pickEnum(s.groundStyle, GROUND_STYLES, 'studio_minimal');
        const isMemePunchline = Boolean(s.isMemePunchline) || isShortNegation;

        const environmentPreset = isMechanismNarration
          ? 'DARK_TECH_BLUEPRINT_STUDIO'
          : inferEnvironmentPresetForShot({
              rawPreset: s.environmentPreset ?? s.environment_preset,
              groundStyle,
              cameraArchetype: whoseViewAndCamera,
              beatSummary,
              spokenText,
              propKinds: objectsAndProps.map((p) => p.kind),
              isNegationOrDeadpan: isShortNegation,
            });

        const cameraMotion = pickEnum(
          s.cameraMotion ?? s.camera_motion,
          CAMERA_MOTIONS,
          defaultCameraMotionForShot(whoseViewAndCamera, isMemePunchline, idx),
        );

        const hasValidCamStart =
          Array.isArray(s.cameraStart) &&
          s.cameraStart.length >= 3 &&
          s.cameraStart.every((v) => Number.isFinite(Number(v)));
        const hasValidCamEnd =
          Array.isArray(s.cameraEnd) &&
          s.cameraEnd.length >= 3 &&
          s.cameraEnd.every((v) => Number.isFinite(Number(v)));
        const hasValidCamLook =
          Array.isArray(s.cameraLookAt) &&
          s.cameraLookAt.length >= 3 &&
          s.cameraLookAt.every((v) => Number.isFinite(Number(v)));

        const isBlueprintText =
          /\b(blueprint|schematic|diagram|chart|compare|comparison|ratio|percent|physics|formula|trajectory|force|graph|statistics|timeline|step by step)\b/i.test(
            `${beatSummary} ${spokenText}`,
          );

        const inferredVisualMode: VisualMode = isShortNegation
          ? 'reaction_backdrop'
          : isMechanismNarration
            ? isBlueprintText && !hasXrayMechanismProp
              ? 'blueprint_schematic'
              : 'macro_cutaway_3d'
            : isBlueprintText
              ? 'blueprint_schematic'
              : whoseViewAndCamera === 'TIGHT_REACTION_CU' || whoseViewAndCamera === 'MEME_DEADPAN_ZOOM'
                ? 'reaction_backdrop'
                : 'diorama_3d';

        let visualMode: VisualMode = pickEnum(
          s.visualMode ?? s.visual_mode,
          VISUAL_MODES,
          inferredVisualMode,
        );
        if (isShortNegation) visualMode = 'reaction_backdrop';
        else if (isMechanismNarration && visualMode === 'diorama_3d') {
          visualMode = 'macro_cutaway_3d';
        }

        const isUnobstructedVisual =
          visualMode === 'macro_cutaway_3d' || visualMode === 'blueprint_schematic';

        let characterPlacement: CharacterPlacement = isUnobstructedVisual
          ? 'none'
          : isShortNegation || visualMode === 'reaction_backdrop'
            ? 'center_closeup'
            : pickEnum(
                s.characterPlacement ?? s.character_placement,
                CHARACTER_PLACEMENTS,
                castInShot.length === 0
                  ? 'none'
                  : idx % 2 === 0
                    ? 'left_foreground'
                    : 'right_foreground',
              );

        if (isUnobstructedVisual) {
          characterPlacement = 'none';
          castInShot = [];
        } else if (characterPlacement === 'none') {
          castInShot = [];
        } else if (castInShot.length === 0) {
          castInShot = [
            {
              id: `char_${idx}_fg`,
              name: 'Host',
              archetype: 'male_protagonist',
              expression: isShortNegation ? 'deadpan' : 'curious',
              pose: isShortNegation ? 'deadpan_blink' : 'point',
              position: [
                characterPlacement === 'left_foreground'
                  ? -0.58
                  : characterPlacement === 'right_foreground'
                    ? 0.58
                    : 0,
                0,
                -0.6,
              ],
              facingYaw: characterPlacement === 'left_foreground' ? 0.16 : characterPlacement === 'right_foreground' ? -0.16 : 0,
              scale: characterPlacement === 'center_closeup' ? 1.28 : 1.0,
              shirtColor: '#2563EB',
              propInHand: 'none',
              mountRelation: 'grounded',
            },
          ];
        }

        const rawPrompt =
          typeof s.sceneImagePrompt === 'string' && s.sceneImagePrompt.trim().length >= 16
            ? s.sceneImagePrompt.trim()
            : typeof s.scene_image_prompt === 'string' && s.scene_image_prompt.trim().length >= 16
              ? s.scene_image_prompt.trim()
              : '';

        const placementSpaceHint =
          characterPlacement === 'left_foreground'
            ? 'Compose main subject slightly right of center with clean breathing space on the left foreground.'
            : characterPlacement === 'right_foreground'
              ? 'Compose main subject slightly left of center with clean breathing space on the right foreground.'
              : characterPlacement === 'center_closeup'
                ? 'Softly blurred environmental bokeh backdrop with clean open framing behind center.'
                : 'Center the subject cleanly in vertical 9:16 framing with crisp focal clarity.';

        const literalFallbackSubject = spokenText.trim()
          ? `${beatSummary}. Literally depict: ${spokenText.trim()}`
          : `${beatSummary} for topic "${params.scriptDraft.topic}"`;

        let sceneImagePrompt = rawPrompt
          ? rawPrompt
          : visualMode === 'blueprint_schematic'
            ? `Minimalist technical engineering diagram illustrating: ${literalFallbackSubject}. ${placementSpaceHint}`
            : visualMode === 'macro_cutaway_3d'
              ? `Detailed 3D cross-section macro cutaway revealing internal mechanics for: ${literalFallbackSubject}. ${placementSpaceHint}`
              : visualMode === 'reaction_backdrop'
                ? `Softly blurred 3D studio environment bokeh matching: ${literalFallbackSubject}. ${placementSpaceHint}`
                : `Detailed 3D miniature diorama set depicting: ${literalFallbackSubject}. ${placementSpaceHint}`;

        // Enforce strict zero-duplicate-characters clause on every prompt
        if (characterPlacement !== 'none' && !/ZERO PEOPLE/i.test(sceneImagePrompt)) {
          sceneImagePrompt = `${sceneImagePrompt} EMPTY SCENE WITH ZERO PEOPLE, ZERO CHARACTERS, ZERO TEXT, ZERO WATERMARKS.`;
        } else if (characterPlacement === 'none' && !/NO PEOPLE/i.test(sceneImagePrompt)) {
          sceneImagePrompt = `${sceneImagePrompt} NO PEOPLE, NO CHARACTERS, NO GARBLED TEXT, NO WATERMARKS.`;
        }

        return {
          shotIndex: idx,
          startFrame,
          endFrame,
          beatSummary,
          spokenText,
          visualMode,
          sceneImagePrompt,
          characterPlacement,
          atmosphere:
            environmentPreset === 'DARK_TECH_BLUEPRINT_STUDIO'
              ? 'dramatic_spotlight'
              : pickEnum(
                  s.atmosphere,
                  ATMOSPHERE_TYPES,
                  blueprint?.visualDNA.atmosphere || 'warm_day',
                ),
          groundStyle,
          environmentPreset,
          whoseViewAndCamera,
          cameraMotion,
          ...(focusTarget ? { focusTarget } : {}),
          ...(hasValidCamStart ? { cameraStart: toTuple3(s.cameraStart, [0, 2, 6]) } : {}),
          ...(hasValidCamEnd ? { cameraEnd: toTuple3(s.cameraEnd, [0, 2, 5]) } : {}),
          ...(hasValidCamLook ? { cameraLookAt: toTuple3(s.cameraLookAt, [0, 1.4, -2]) } : {}),
          transitionIn: pickEnum(
            s.transitionIn,
            TRANSITION_TYPES,
            idx === 0 ? 'hard_cut' : 'whip_pan_left',
          ),
          transitionOut: pickEnum(s.transitionOut, TRANSITION_TYPES, 'hard_cut'),
          transitionFrames: Math.max(0, Math.min(24, Math.round(Number(s.transitionFrames) || 8))),
          bgmMood: isShortNegation
            ? 'silence_punchline'
            : pickEnum(s.bgmMood, BGM_MOODS, 'curiosity_plucky'),
          bgmEnergy: isShortNegation ? 0.0 : Math.max(0, Math.min(1, Number(s.bgmEnergy ?? 0.65))),
          ...(cleanHud ? { hudCallout: cleanHud } : {}),
          isMemePunchline,
          ...(typeof s.chalkboardTitle === 'string' ? { chalkboardTitle: s.chalkboardTitle } : {}),
          ...(Array.isArray(s.chalkboardLines)
            ? { chalkboardLines: s.chalkboardLines.map(String) }
            : {}),
          castInShot,
          objectsAndProps,
          sfxCues,
        };
      });

      const pal = (
        obj.palette && typeof obj.palette === 'object' ? obj.palette : {}
      ) as Record<string, unknown>;
      return {
        title:
          typeof obj.title === 'string' && obj.title.trim()
            ? obj.title.trim()
            : params.scriptDraft.youtubeMetadata.title,
        fps: params.phrases.fps || 30,
        width,
        height,
        totalFrames: Math.max(300, params.phrases.totalFrames),
        palette: {
          skyTop:
            typeof pal.skyTop === 'string'
              ? pal.skyTop
              : blueprint?.visualDNA.skyTopHex || '#379BE8',
          skyHorizon:
            typeof pal.skyHorizon === 'string'
              ? pal.skyHorizon
              : blueprint?.visualDNA.skyHorizonHex || '#CDEFFF',
          inkHex:
            typeof pal.inkHex === 'string'
              ? pal.inkHex
              : blueprint?.visualDNA.inkOutlineHex || '#1F1A16',
          accentHex:
            typeof pal.accentHex === 'string'
              ? pal.accentHex
              : blueprint?.visualDNA.paletteHex?.[1] || '#F2C94C',
          groundHex: typeof pal.groundHex === 'string' ? pal.groundHex : '#D9CBB3',
        },
        shots: coercedShots,
      };
    },
    schema: ShotPlanSchema,
  });

  const baseNormalized = normalizeShotPlanTimeline(
    {
      ...llmRes.data,
      width,
      height,
      styleBlueprintId: blueprint?.id,
    },
    params.phrases,
  );
  const normalized = retargetShotPlanForRender(baseNormalized, resSpec.id, targetFps);

  const planMarkdown = buildPlanMarkdown(normalized);
  writeJsonAtomic(path.join(WORK_DIR, 'shots.json'), normalized);
  fs.writeFileSync(path.join(WORK_DIR, 'PLAN.md'), planMarkdown, 'utf8');

  return {
    shotPlan: normalized,
    planMarkdown,
    providerUsed: `${llmRes.providerUsed}/${llmRes.modelUsed}`,
  };
}
