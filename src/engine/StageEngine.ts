import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  resolveNonOverlappingShotLayout,
  type PhrasesFile,
  type Shot,
  type ShotCharacter,
  type ShotPlan,
  type VisualMode,
} from '../../shared/schemas.ts';
import {
  applyCameraForFrame,
  smootherstep,
  springOut,
  type MeasuredSceneBounds,
} from './cameraRig.ts';
import { createToonCharacterActor, type ToonCharacterActor } from './toonCharacter.ts';
import {
  computeShotTransitionEffect,
  renderHudAndTransitionOverlay,
  type CaptionOverlayInput,
} from './transitions.ts';
import {
  createAmbientParticles,
  type AmbientParticlesHandle,
} from './worldBuilder.ts';

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Clean blueprint/diorama studio fallback texture used ONLY when a shot's 9:16 AI diorama/blueprint
 * image has not been generated yet (renders a subtle grid frame + cleanly faded beat summary,
 * NEVER an empty solid blue screen or primitive toy boxes).
 */
function createCleanStudioFallbackTexture(
  mode: VisualMode,
  skyTop = '#2563EB',
  skyHorizon = '#DBEAFE',
  beatSummary = '',
  shotIndex?: number,
): THREE.CanvasTexture {
  const w = 720;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const isDarkTheme = mode === 'blueprint_schematic' || mode === 'macro_cutaway_3d';

  if (mode === 'blueprint_schematic') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, h * 0.72);
    grad.addColorStop(0, '#103463');
    grad.addColorStop(1, '#071A34');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (mode === 'macro_cutaway_3d') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.42, 30, w * 0.5, h * 0.5, h * 0.68);
    grad.addColorStop(0, '#1B2A4A');
    grad.addColorStop(0.55, '#0D172B');
    grad.addColorStop(1, '#060B16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.44, 240);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  } else if (mode === 'reaction_backdrop') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.4, 30, w * 0.5, h * 0.5, h * 0.72);
    grad.addColorStop(0, '#FFF7ED');
    grad.addColorStop(0.5, '#FED7AA');
    grad.addColorStop(1, '#93C5FD');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const orbs = [
      { x: 0.2, y: 0.22, r: 120, c: 'rgba(255,255,255,0.34)' },
      { x: 0.82, y: 0.3, r: 140, c: 'rgba(253,224,71,0.22)' },
      { x: 0.24, y: 0.72, r: 110, c: 'rgba(147,197,253,0.26)' },
      { x: 0.78, y: 0.78, r: 130, c: 'rgba(255,255,255,0.25)' },
    ];
    for (const orb of orbs) {
      const og = ctx.createRadialGradient(
        w * orb.x,
        h * orb.y,
        5,
        w * orb.x,
        h * orb.y,
        orb.r,
      );
      og.addColorStop(0, orb.c);
      og.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = og;
      ctx.fillRect(0, 0, w, h);
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, skyTop || '#1E3A8A');
    grad.addColorStop(0.5, skyHorizon || '#BFDBFE');
    grad.addColorStop(0.84, '#E2E8F0');
    grad.addColorStop(1, '#CBD5E1');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const sunGlow = ctx.createRadialGradient(w * 0.5, h * 0.36, 20, w * 0.5, h * 0.36, 340);
    sunGlow.addColorStop(0, 'rgba(255, 251, 235, 0.52)');
    sunGlow.addColorStop(1, 'rgba(255, 251, 235, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);
  }

  // Crisp subtle blueprint / diorama architectural grid overlay across all fallback modes
  ctx.strokeStyle = isDarkTheme ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 23, 42, 0.085)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle inner 9:16 storyboard frame border & corner brackets
  const padX = 76;
  const padY = 170;
  const frameW = w - padX * 2;
  const frameH = h - padY * 2;
  ctx.strokeStyle = isDarkTheme ? 'rgba(125, 211, 252, 0.24)' : 'rgba(15, 23, 42, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, padY, frameW, frameH);

  const corner = 28;
  ctx.strokeStyle = isDarkTheme ? 'rgba(56, 189, 248, 0.55)' : 'rgba(30, 41, 59, 0.35)';
  ctx.lineWidth = 3.5;
  const corners: Array<[number, number, number, number]> = [
    [padX, padY, 1, 1],
    [padX + frameW, padY, -1, 1],
    [padX, padY + frameH, 1, -1],
    [padX + frameW, padY + frameH, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * corner);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * corner, cy);
    ctx.stroke();
  }

  // Subtle center blueprint targeting reticle
  ctx.strokeStyle = isDarkTheme ? 'rgba(125, 211, 252, 0.22)' : 'rgba(30, 41, 59, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.44, 145, 0, Math.PI * 2);
  ctx.stroke();

  // Cleanly faded center storyboard card showing the shot's beat summary
  const summaryText = (beatSummary || '').trim();
  const modeLabel = mode.replace(/_/g, ' ').toUpperCase();
  const headerLabel =
    typeof shotIndex === 'number'
      ? `SHOT ${String(shotIndex + 1).padStart(2, '0')} · ${modeLabel}`
      : modeLabel;

  const boxW = w - 180;
  const boxX = (w - boxW) * 0.5;
  const boxY = h * 0.36;
  const maxTextW = boxW - 56;

  ctx.font = '600 26px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const words = (summaryText || 'Generate or upload a 9:16 backdrop in Stage 4').split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxTextW && current) {
      lines.push(current);
      current = word;
      if (lines.length >= 4) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < 4) lines.push(current);

  const lineHeight = 36;
  const boxH = 84 + lines.length * lineHeight;

  ctx.save();
  ctx.fillStyle = isDarkTheme ? 'rgba(7, 20, 42, 0.62)' : 'rgba(255, 255, 255, 0.62)';
  ctx.strokeStyle = isDarkTheme ? 'rgba(125, 211, 252, 0.32)' : 'rgba(15, 23, 42, 0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 18);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = isDarkTheme ? 'rgba(125, 211, 252, 0.82)' : 'rgba(30, 58, 138, 0.78)';
  ctx.fillText(headerLabel, w * 0.5, boxY + 32);

  ctx.font = '600 25px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = isDarkTheme ? 'rgba(241, 245, 249, 0.84)' : 'rgba(15, 23, 42, 0.78)';
  lines.forEach((line, idx) => {
    ctx.fillText(line, w * 0.5, boxY + 76 + idx * lineHeight);
  });
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class ShortsStageEngine {
  private container: HTMLElement;
  private width: number;
  private height: number;
  private isCaptureMode: boolean;
  private isSoftwareGl: boolean;
  private showPreviewCaptions: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;

  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  private shotGroup: THREE.Group;
  private activeShotIndex = -1;
  private activeActors: ToonCharacterActor[] = [];
  private activeParticles: AmbientParticlesHandle | null = null;
  private activeBackdropMat: THREE.MeshBasicMaterial | null = null;
  private activeBackdropMesh: THREE.Mesh | null = null;
  private activeFallbackTexture: THREE.CanvasTexture | null = null;
  private activeSceneBounds: MeasuredSceneBounds | undefined = undefined;

  // Cached AI-generated 9:16 diorama/blueprint backdrop textures keyed by sceneImageUrl
  private backdropTextureCache = new Map<string, THREE.Texture>();
  private backdropLoadPromises = new Map<string, Promise<THREE.Texture | null>>();

  private plan: ShotPlan | null = null;
  private phrases: PhrasesFile | null = null;
  private currentFrame = 0;
  private disposed = false;

  constructor(options: {
    container: HTMLElement;
    width: number;
    height: number;
    captureMode?: boolean;
    showPreviewCaptions?: boolean;
  }) {
    this.container = options.container;
    this.width = options.width;
    this.height = options.height;
    this.isCaptureMode = Boolean(options.captureMode);
    this.showPreviewCaptions = Boolean(options.showPreviewCaptions);
    this.isSoftwareGl = detectSoftwareWebGL();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, this.width / this.height, 0.1, 140);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl || this.isCaptureMode,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(1); // Strict deterministic 1:1 native pixel ratio
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = false;

    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';

    // Procedural studio environment for clean sheen
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced studio lights
    this.hemiLight = new THREE.HemisphereLight('#D8ECFF', '#9C8A70', 1.0);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#FFF6E3', 1.35);
    this.keyLight.position.set(7, 14, 10);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#93C5FD', 0.55);
    this.rimLight.position.set(-9, 8, -10);
    this.scene.add(this.rimLight);

    this.shotGroup = new THREE.Group();
    this.scene.add(this.shotGroup);

    // 2D HUD + Clean 1–2 Word Outlined Captions + Vignette Overlay Canvas
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = this.width;
    this.hudCanvas.height = this.height;
    this.hudCanvas.style.position = 'absolute';
    this.hudCanvas.style.inset = '0';
    this.hudCanvas.style.width = '100%';
    this.hudCanvas.style.height = '100%';
    this.hudCanvas.style.pointerEvents = 'none';
    this.hudCtx = this.hudCanvas.getContext('2d')!;

    this.container.innerHTML = '';
    this.container.style.position = 'relative';
    this.container.appendChild(this.renderer.domElement);
    this.container.appendChild(this.hudCanvas);
  }

  public setShowPreviewCaptions(enabled: boolean): void {
    this.showPreviewCaptions = enabled;
    if (this.plan) {
      this.setFrame(this.currentFrame);
    }
  }

  public setPhrases(phrases: PhrasesFile | null): void {
    this.phrases = phrases;
    if (this.plan) {
      this.setFrame(this.currentFrame);
    }
  }

  public setShotPlan(plan: ShotPlan): void {
    this.plan = {
      ...plan,
      shots: plan.shots.map((s) => resolveNonOverlappingShotLayout(s)),
    };
    this.activeShotIndex = -1;
    this.setFrame(Math.min(this.currentFrame, Math.max(0, plan.totalFrames - 1)));
  }

  private loadBackdropTexture(url: string): Promise<THREE.Texture | null> {
    const existing = this.backdropTextureCache.get(url);
    if (existing) return Promise.resolve(existing);

    const inflight = this.backdropLoadPromises.get(url);
    if (inflight) return inflight;

    const basePath = url.split('?')[0];
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const planeAspect = this.width / Math.max(1, this.height);

    const promise = new Promise<THREE.Texture | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.disposed) {
          resolve(null);
          return;
        }
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(16, maxAniso || 8);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;

        // UV "cover" aspect-fit calculation so ANY image ratio fills the 1.26x 9:16 plane without stretching
        const imgW = img.naturalWidth || img.width || 9;
        const imgH = img.naturalHeight || img.height || 16;
        const imgAspect = imgW / Math.max(1, imgH);
        if (imgAspect > planeAspect) {
          const repeatX = planeAspect / imgAspect;
          tex.repeat.set(repeatX, 1);
          tex.offset.set((1 - repeatX) * 0.5, 0);
        } else if (imgAspect < planeAspect) {
          const repeatY = imgAspect / planeAspect;
          tex.repeat.set(1, repeatY);
          tex.offset.set(0, (1 - repeatY) * 0.5);
        } else {
          tex.repeat.set(1, 1);
          tex.offset.set(0, 0);
        }
        tex.needsUpdate = true;

        // Evict stale cache entries sharing the same /work/scenes/shot_XX.png path prefix on regen/upload
        for (const [cachedKey, oldTex] of Array.from(this.backdropTextureCache.entries())) {
          if (cachedKey !== url && cachedKey.split('?')[0] === basePath) {
            if (this.activeBackdropMat?.map === oldTex) {
              this.activeBackdropMat.map = tex;
              this.activeBackdropMat.needsUpdate = true;
            }
            oldTex.dispose();
            this.backdropTextureCache.delete(cachedKey);
          }
        }

        this.backdropTextureCache.set(url, tex);
        this.backdropLoadPromises.delete(url);
        resolve(tex);
      };
      img.onerror = () => {
        this.backdropLoadPromises.delete(url);
        resolve(null);
      };
      img.src = url;
    });

    this.backdropLoadPromises.set(url, promise);
    return promise;
  }

  /**
   * Deterministic preloader used by Stage 5 Headless Playwright & Browser-GPU 2K Render
   * so EVERY shot's 9:16 diorama/blueprint image is 100% decoded before Frame 0 is captured.
   */
  public async preloadSceneBackdrops(): Promise<void> {
    if (!this.plan) return;
    const urls = Array.from(
      new Set(
        this.plan.shots
          .map((s) => s.sceneImageUrl?.trim())
          .filter((u): u is string => Boolean(u)),
      ),
    );
    if (urls.length === 0) return;
    await Promise.all(urls.map((u) => this.loadBackdropTexture(u)));
    // Re-mount active shot immediately so decoded texture is bound
    this.activeShotIndex = -1;
    this.setFrame(this.currentFrame);
  }

  private clearActiveShot(): void {
    for (const actor of this.activeActors) {
      actor.dispose();
    }
    this.activeActors = [];
    this.activeParticles = null;
    this.activeBackdropMat = null;
    this.activeBackdropMesh = null;
    this.activeSceneBounds = undefined;

    if (this.activeFallbackTexture) {
      this.activeFallbackTexture.dispose();
      this.activeFallbackTexture = null;
    }

    this.shotGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else if (m.material) {
          m.material.dispose();
        }
      }
    });
    this.shotGroup.clear();
  }

  private mountShot(shot: Shot): void {
    this.clearActiveShot();
    if (!this.plan) return;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const inkHex = this.plan.palette?.inkHex || '#1E1424';
    const visualMode: VisualMode = shot.visualMode || 'diorama_3d';
    const aspect = this.width / Math.max(1, this.height);

    // 1. Clean atmospheric scene clear color matching visualMode
    const bgHex =
      visualMode === 'blueprint_schematic'
        ? '#081C3A'
        : visualMode === 'macro_cutaway_3d'
          ? '#0B1325'
          : visualMode === 'reaction_backdrop'
            ? '#1E293B'
            : '#0F172A';
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = null;

    // 2. Overscanned 2.5D Backdrop Plane at Z = -4.5
    //    Camera baseline sits at Z = +4.6, vFov = 42deg -> distance D = 9.1 units.
    //    Overscan 1.26x visible 9:16 frustum so camera slow_push_in, ±0.35 parallax drift,
    //    whip-pans, and impact shakes NEVER expose blank edges!
    const backdropZ = -4.5;
    const distFromBaseCam = 4.6 - backdropZ; // 9.1 units
    const visibleH = 2 * distFromBaseCam * Math.tan(THREE.MathUtils.degToRad(42 * 0.5));
    const visibleW = visibleH * aspect;
    const overscan = 1.26;
    const planeW = visibleW * overscan;
    const planeH = visibleH * overscan;

    const sceneUrl = shot.sceneImageUrl?.trim();
    const cachedTex = sceneUrl ? this.backdropTextureCache.get(sceneUrl) : undefined;

    let activeTex: THREE.Texture;
    if (cachedTex) {
      activeTex = cachedTex;
    } else {
      const fallbackTex = createCleanStudioFallbackTexture(
        visualMode,
        this.plan.palette?.skyTop,
        this.plan.palette?.skyHorizon,
        shot.beatSummary,
        shot.shotIndex,
      );
      this.activeFallbackTexture = fallbackTex;
      activeTex = fallbackTex;

      // Kick off async texture decode for live preview (never triggers any AI generation API — just fetches cached PNG!)
      if (sceneUrl) {
        const expectedShotIdx = shot.shotIndex;
        void this.loadBackdropTexture(sceneUrl).then((loadedTex) => {
          if (
            !this.disposed &&
            loadedTex &&
            this.activeShotIndex === expectedShotIdx &&
            this.activeBackdropMat
          ) {
            this.activeBackdropMat.map = loadedTex;
            this.activeBackdropMat.needsUpdate = true;
            this.renderer.render(this.scene, this.camera);
          }
        });
      }
    }

    // toneMapped: false preserves crisp, exact sRGB colors of our 9:16 diorama & cobalt blueprint renders
    const backdropMat = new THREE.MeshBasicMaterial({
      map: activeTex,
      toneMapped: false,
      depthWrite: false,
    });
    const backdropGeom = new THREE.PlaneGeometry(planeW, planeH);
    const backdropMesh = new THREE.Mesh(backdropGeom, backdropMat);
    backdropMesh.position.set(0, 1.15, backdropZ);
    backdropMesh.renderOrder = 0;
    this.shotGroup.add(backdropMesh);
    this.activeBackdropMat = backdropMat;
    this.activeBackdropMesh = backdropMesh;

    // 3. Living 2.5D Atmosphere Particles floating in Z-space between backdrop (-4.5) and character (-0.6)
    const particles = createAmbientParticles(shot.atmosphere);
    particles.mesh.position.set(0, 0.3, -2.5);
    particles.mesh.scale.set(0.32, 0.42, 0.16);
    particles.mesh.renderOrder = 1;
    this.shotGroup.add(particles.mesh);
    this.activeParticles = particles;

    // 4. Foreground 2D Illustrated Comic Character at Z = -0.6 for Authentic 2.5D Parallax!
    //    NEVER spawn characters on unobstructed macro_cutaway_3d, blueprint_schematic, or placement === 'none'.
    const placement =
      visualMode === 'macro_cutaway_3d' || visualMode === 'blueprint_schematic'
        ? 'none'
        : shot.characterPlacement || (shot.castInShot?.length ? 'left_foreground' : 'none');

    if (placement !== 'none' && shot.castInShot && shot.castInShot.length > 0) {
      const lead = shot.castInShot[0];
      const fgChar = this.buildForeground25DCharacter(lead, placement);
      const actor = createToonCharacterActor(fgChar, maxAniso, inkHex);
      // Always hide floor shadowDisc on Hybrid 2.5D shots so no black oval floats over dioramas/dashboards
      actor.shadowDisc.visible = false;
      this.shotGroup.add(actor.group);
      this.activeActors.push(actor);
    }
  }

  private buildForeground25DCharacter(
    raw: ShotCharacter,
    placement: 'left_foreground' | 'right_foreground' | 'center_closeup',
  ): ShotCharacter {
    if (placement === 'center_closeup') {
      return {
        ...raw,
        position: [0, -0.22, -0.6],
        facingYaw: 0,
        scale: 1.28,
        mountRelation: 'grounded',
      };
    }
    if (placement === 'right_foreground') {
      return {
        ...raw,
        position: [0.62, -0.34, -0.6],
        facingYaw: -0.18,
        scale: 1.12,
        mountRelation: 'grounded',
      };
    }
    // left_foreground — clean waist/thigh-up framing from bottom edge
    return {
      ...raw,
      position: [-0.62, -0.34, -0.6],
      facingYaw: 0.18,
      scale: 1.12,
      mountRelation: 'grounded',
    };
  }

  private resolveCaptionInput(
    frameIndex: number,
    fps: number,
    shot: Shot,
    localFrame: number,
    shotDuration: number,
    exactTimeSec?: number,
  ): { caption?: CaptionOverlayInput; isSpeaking: boolean } {
    // Use exact audioEl.currentTime when available (+0.04s syllable lead) for 0-lag word sync!
    const rawTimeSec =
      typeof exactTimeSec === 'number' && Number.isFinite(exactTimeSec)
        ? exactTimeSec
        : frameIndex / Math.max(1, fps);
    const timeSec = Math.max(0, rawTimeSec + 0.04);
    const shotProgress = Math.max(0, Math.min(0.999, localFrame / Math.max(1, shotDuration)));

    if (this.phrases && this.phrases.phrases.length > 0) {
      const matched = this.phrases.phrases.find(
        (p) => timeSec >= p.startSec - 0.02 && timeSec <= p.endSec + 0.06,
      );
      if (matched?.text) {
        const isSpeaking = matched.words?.length
          ? matched.words.some((w) => timeSec >= w.startSec - 0.02 && timeSec <= w.endSec + 0.04)
          : true;
        return {
          caption: this.showPreviewCaptions
            ? {
                text: matched.text,
                words: matched.words,
                currentTimeSec: timeSec,
                shotProgress,
              }
            : undefined,
          isSpeaking,
        };
      }
      return { caption: undefined, isSpeaking: false };
    }

    const fallbackText = shot.spokenText?.trim();
    if (fallbackText) {
      return {
        caption: this.showPreviewCaptions
          ? {
              text: fallbackText,
              currentTimeSec: timeSec,
              shotProgress,
            }
          : undefined,
        isSpeaking: true,
      };
    }

    return { caption: undefined, isSpeaking: false };
  }

  public setFrame(frameIndex: number, exactTimeSec?: number): void {
    if (!this.plan || this.plan.shots.length === 0) return;

    const clamped = Math.max(0, Math.min(this.plan.totalFrames - 1, Math.round(frameIndex)));
    this.currentFrame = clamped;

    const shot =
      this.plan.shots.find((s) => clamped >= s.startFrame && clamped < s.endFrame) ||
      this.plan.shots[this.plan.shots.length - 1];

    if (shot.shotIndex !== this.activeShotIndex) {
      this.activeShotIndex = shot.shotIndex;
      this.mountShot(shot);
    }

    const localFrame = Math.max(0, clamped - shot.startFrame);
    const shotDuration = Math.max(1, shot.endFrame - shot.startFrame);
    const fps = this.plan.fps || 30;
    const globalT = clamped / fps;

    // 1. Evaluate deterministic transition effect
    const tx = computeShotTransitionEffect(shot, localFrame, shotDuration);

    // 2. Hybrid 2.5D Parallax Camera (slow_push_in, ±0.35 smooth_orbit drift, impact_shake, micro-float)
    applyCameraForFrame(
      this.camera,
      shot,
      localFrame,
      shotDuration,
      tx,
      this.activeSceneBounds,
      fps,
      true,
    );

    // 3. Subtle breathing Ken Burns depth zoom on backdrop mesh itself (adds tactile cinematic polish)
    if (this.activeBackdropMesh) {
      const u = smootherstep(0, Math.max(18, shotDuration - 1), localFrame);
      const subtlePop =
        shot.transitionIn === 'scale_pop'
          ? 1 + (1 - springOut(Math.min(1, localFrame / 14))) * 0.04
          : 1;
      const kbScale = (1 + u * 0.035) * subtlePop;
      this.activeBackdropMesh.scale.setScalar(kbScale);
    }

    // 4. Animate floating atmosphere depth particles between backdrop (-4.5) and character (-0.6)
    if (this.activeParticles) {
      this.activeParticles.update(globalT);
    }

    // 5. Resolve zero-lag live captions + active speaking state
    const { caption, isSpeaking } = this.resolveCaptionInput(
      clamped,
      fps,
      shot,
      localFrame,
      shotDuration,
      exactTimeSec,
    );

    // 6. Animate crisp foreground 2D comic character (blink, spring bounce, subtle speaking emphasis)
    for (const actor of this.activeActors) {
      actor.updateFrame(clamped, fps, this.camera.position, localFrame, isSpeaking);
    }

    // 7. Render Three.js 2.5D Hybrid Scene
    this.renderer.render(this.scene, this.camera);

    // 8. Render 1–2 Word Outlined Captions, Compact Punchline Badge & Subtle Color-Matched Radial Vignette
    const overallProgress = (clamped + 1) / Math.max(1, this.plan.totalFrames);
    renderHudAndTransitionOverlay(
      this.hudCtx,
      this.width,
      this.height,
      shot,
      localFrame,
      tx,
      this.plan.palette?.inkHex || '#1E1424',
      caption,
      overallProgress,
    );
  }

  public async captureCompositePngBlob(): Promise<Blob> {
    const out = document.createElement('canvas');
    out.width = this.width;
    out.height = this.height;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(this.renderer.domElement, 0, 0, this.width, this.height);
    ctx.drawImage(this.hudCanvas, 0, 0, this.width, this.height);
    return new Promise<Blob>((resolve, reject) => {
      out.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode composite PNG blob'));
      }, 'image/png');
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.clearActiveShot();
    for (const tex of this.backdropTextureCache.values()) {
      tex.dispose();
    }
    this.backdropTextureCache.clear();
    this.backdropLoadPromises.clear();
    this.renderer.dispose();
    this.container.innerHTML = '';
  }
}
