import * as THREE from 'three';
import type { CharacterExpression, CharacterPose, HandProp, ShotCharacter } from '../../shared/schemas.ts';

const DEFAULT_INK = '#1A141D';

export interface ToonCharacterActor {
  id: string;
  group: THREE.Group;
  rigRoot: THREE.Group;
  shadowDisc: THREE.Mesh;
  data: ShotCharacter;
  updateFrame: (
    frameIndex: number,
    fps: number,
    cameraPos: THREE.Vector3,
    localFrame?: number,
    isSpeaking?: boolean,
  ) => void;
  dispose: () => void;
}

/**
 * Crisp 2D Illustrated Comic Character Engine (Hybrid 2.5D — Paper-in-3D-World).
 * Directly modeled on high-retention viral explainer craft:
 * - Bold dark-ink outlines, clean warm-white oval head with subtle inner rim shade
 * - Iconic pill torso with tailored outfit details (vest, tie, hoodie, hat, cap, glasses, monocle)
 * - Articulated dark-ink stick arms & legs with clean round hands and 2D held props
 * - 13 ultra-expressive facial expressions (zero awkward lip-sync flapping — focus 100% on eyes, brows, teeth, sweat drops!)
 * - Crisp blink state switching (~3.2s cadence) + spring squash-and-stretch + real 3D ground contact shadow!
 */

function createSoftContactShadow(radius: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
    grad.addColorStop(0, 'rgba(14, 10, 20, 0.56)');
    grad.addColorStop(0.58, 'rgba(14, 10, 20, 0.24)');
    grad.addColorStop(1, 'rgba(14, 10, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geom = new THREE.CircleGeometry(radius, 28);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const disc = new THREE.Mesh(geom, mat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.018;
  return disc;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function shadeHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex || '#2563EB');
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function draw2DHandProp(
  ctx: CanvasRenderingContext2D,
  prop: HandProp,
  hx: number,
  hy: number,
  ink: string,
  signText?: string,
): void {
  if (!prop || prop === 'none') return;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (prop === 'coin') {
    ctx.fillStyle = '#F59E0B';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, -18, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(-4, -22, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#92400E';
    ctx.font = '900 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('¢', 0, -17);
  } else if (prop === 'magnifying_glass') {
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.lineTo(20, -28);
    ctx.stroke();
    ctx.fillStyle = 'rgba(186, 230, 253, 0.68)';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(36, -62, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(36, -62, 26, -2.5, -1.5);
    ctx.stroke();
  } else if (prop === 'phone') {
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    drawRoundedRectPath(ctx, -26, -64, 52, 86, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    drawRoundedRectPath(ctx, -18, -54, 36, 62, 5);
    ctx.fill();
  } else if (prop === 'coffee') {
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-24, -42);
    ctx.lineTo(24, -42);
    ctx.lineTo(18, 16);
    ctx.lineTo(-18, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#D97706';
    ctx.fillRect(-20, -24, 40, 20);
    ctx.fillStyle = '#334155';
    drawRoundedRectPath(ctx, -28, -54, 56, 14, 5);
    ctx.fill();
    ctx.stroke();
  } else if (prop === 'empty_wallet' || prop === 'credit_card') {
    ctx.fillStyle = prop === 'credit_card' ? '#0EA5E9' : '#92400E';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    drawRoundedRectPath(ctx, -38, -32, 76, 48, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-26, -16, 20, 14);
  } else if (prop === 'suitcase') {
    ctx.fillStyle = '#DC2626';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    drawRoundedRectPath(ctx, -40, 10, 80, 62, 10);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 10, 16, Math.PI, 0);
    ctx.stroke();
  } else if (prop === 'pointer_stick') {
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-10, 10);
    ctx.lineTo(95, -95);
    ctx.stroke();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(95, -95, 11, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop === 'carrot') {
    ctx.fillStyle = '#F97316';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-18, -56);
    ctx.lineTo(18, -56);
    ctx.lineTo(0, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.lineTo(-14, -76);
    ctx.moveTo(0, -56);
    ctx.lineTo(0, -82);
    ctx.moveTo(0, -56);
    ctx.lineTo(14, -76);
    ctx.stroke();
  } else if (prop === 'lightning_bolt') {
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(8, -74);
    ctx.lineTo(-22, -24);
    ctx.lineTo(2, -24);
    ctx.lineTo(-12, 16);
    ctx.lineTo(24, -36);
    ctx.lineTo(0, -36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (prop === 'sign') {
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(0, 22);
    ctx.lineTo(0, -110);
    ctx.stroke();
    ctx.fillStyle = '#FFFDF5';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 9;
    drawRoundedRectPath(ctx, -92, -172, 184, 88, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = '900 30px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((signText || 'FACT').toUpperCase().slice(0, 11), 0, -128, 164);
  }
  ctx.restore();
}

/**
 * Draws razor-sharp 2D expressive comic faces modeled directly on Sample Videos 3–6:
 * - Zero awkward flapping lip-sync; 100% crisp expressive eyes, brows, eyelids, teeth, grins, and sweat drops!
 */
function draw2DExpressiveFace(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  expr: CharacterExpression,
  ink: string,
  options: {
    blink?: boolean;
    speakingEmphasis?: boolean;
    lookX?: number;
    lookY?: number;
    hasMustache?: boolean;
    isRobot?: boolean;
    isAlien?: boolean;
    browColor?: string;
  } = {},
): void {
  const blink = Boolean(options.blink);
  const speaking = Boolean(options.speakingEmphasis);
  const lookX = options.lookX ?? 0;
  const lookY = options.lookY ?? 0;
  const browColor = options.browColor || ink;

  const eyeSpread = rx * 0.36;
  const eyeY = cy - ry * 0.08;
  const eyeR = rx * 0.165;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Helper to draw crisp eyes
  const drawEye = (side: -1 | 1) => {
    const ex = cx + side * eyeSpread;

    if (blink) {
      // Crisp closed blink arc
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(ex - eyeR, eyeY + 2);
      ctx.quadraticCurveTo(ex, eyeY + 12, ex + eyeR, eyeY + 2);
      ctx.stroke();
      return;
    }

    if (expr === 'happy' || expr === 'laugh' || expr === 'celebrate' || expr === 'relief') {
      // Classic viral happy/laughing inverted-U eyes (`^ ^`)
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(ex, eyeY + 8, eyeR * 0.88, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      return;
    }

    if (expr === 'pained') {
      // Squeezed `> <` eyes
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      if (side === -1) {
        ctx.moveTo(ex - eyeR * 0.75, eyeY - eyeR * 0.55);
        ctx.lineTo(ex + eyeR * 0.55, eyeY);
        ctx.lineTo(ex - eyeR * 0.75, eyeY + eyeR * 0.55);
      } else {
        ctx.moveTo(ex + eyeR * 0.75, eyeY - eyeR * 0.55);
        ctx.lineTo(ex - eyeR * 0.55, eyeY);
        ctx.lineTo(ex + eyeR * 0.75, eyeY + eyeR * 0.55);
      }
      ctx.stroke();
      return;
    }

    const scaleEye = expr === 'shock' ? 1.24 : expr === 'nervous' ? 1.12 : 1.0;
    const er = eyeR * scaleEye;

    // White sclera with crisp ink outline (or glowing cyan/red for robot/stern)
    ctx.fillStyle = options.isAlien ? '#0F172A' : options.isRobot ? '#38BDF8' : '#FFFFFF';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, er * 0.94, er * 1.04, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pupil + tiny crisp catchlight
    const pupilR = expr === 'shock' ? er * 0.24 : expr === 'nervous' ? er * 0.3 : er * 0.44;
    const px = ex + lookX * er * 0.36;
    const py = eyeY + lookY * er * 0.28 + (expr === 'deadpan' || expr === 'skeptical' ? 4 : 0);

    ctx.fillStyle = options.isAlien ? '#38BDF8' : '#111827';
    ctx.beginPath();
    ctx.arc(px, py, pupilR, 0, Math.PI * 2);
    ctx.fill();

    // Specular white sparkle dot
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(px + pupilR * 0.34, py - pupilR * 0.34, Math.max(2.5, pupilR * 0.28), 0, Math.PI * 2);
    ctx.fill();

    // Heavy flat comic top eyelids for deadpan / skeptical / smug / stern (iconic Sample Video 3–6 look!)
    const lidFraction =
      expr === 'deadpan'
        ? 0.46
        : expr === 'skeptical'
          ? side === -1
            ? 0.48
            : 0.2
          : expr === 'smug_meme'
            ? 0.42
            : expr === 'stern'
              ? 0.32
              : 0;

    if (lidFraction > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, er * 0.98, er * 1.08, 0, 0, Math.PI * 2);
      ctx.clip();
      const lidBottom = eyeY - er + er * 2 * lidFraction;
      ctx.fillStyle = '#FAF3E7';
      ctx.fillRect(ex - er * 1.3, eyeY - er * 1.3, er * 2.6, lidBottom - (eyeY - er * 1.3));
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(ex - er * 1.2, lidBottom);
      ctx.lineTo(ex + er * 1.2, lidBottom + (expr === 'stern' ? side * -8 : 0));
      ctx.stroke();
      ctx.restore();
    }
  };

  drawEye(-1);
  drawEye(1);

  // Expressive thick eyebrows (subtly lifted when speakingEmphasis is active)
  const drawBrow = (side: -1 | 1) => {
    const bx = cx + side * eyeSpread;
    const baseY = eyeY - eyeR * 1.42 - (speaking ? 7 : 0);
    const bw = eyeR * 1.02;

    ctx.strokeStyle = browColor;
    ctx.lineWidth = 11;
    ctx.beginPath();

    if (expr === 'stern' || expr === 'pained') {
      // Sharp angled angry V-brows
      ctx.moveTo(bx - side * bw * 0.85, baseY + 14);
      ctx.lineTo(bx + side * bw * 0.85, baseY - 12);
    } else if (expr === 'shock') {
      // High arched shocked brows
      ctx.arc(bx, baseY + 10, bw * 0.9, Math.PI * 1.15, Math.PI * 1.85);
    } else if (expr === 'nervous') {
      // Worried upturned inner brows
      ctx.moveTo(bx - side * bw * 0.85, baseY - 12);
      ctx.lineTo(bx + side * bw * 0.85, baseY + 12);
    } else if (expr === 'skeptical') {
      if (side === -1) {
        ctx.moveTo(bx - bw, baseY + 10);
        ctx.lineTo(bx + bw, baseY + 6);
      } else {
        ctx.moveTo(bx - bw, baseY - 2);
        ctx.quadraticCurveTo(bx, baseY - 22, bx + bw, baseY - 4);
      }
    } else if (expr === 'smug_meme') {
      if (side === -1) {
        ctx.moveTo(bx - bw, baseY + 8);
        ctx.lineTo(bx + bw, baseY - 2);
      } else {
        ctx.moveTo(bx - bw, baseY - 12);
        ctx.lineTo(bx + bw, baseY + 4);
      }
    } else if (expr === 'deadpan') {
      ctx.moveTo(bx - bw, baseY + 8);
      ctx.lineTo(bx + bw, baseY + 8);
    } else if (expr === 'curious') {
      ctx.moveTo(bx - bw, baseY + (side === 1 ? -10 : 4));
      ctx.quadraticCurveTo(bx, baseY - (side === 1 ? 20 : 8), bx + bw, baseY + (side === 1 ? -4 : 2));
    } else {
      // Friendly clean brow
      ctx.moveTo(bx - bw * 0.85, baseY + 2);
      ctx.quadraticCurveTo(bx, baseY - 8, bx + bw * 0.85, baseY + 2);
    }
    ctx.stroke();
  };

  drawBrow(-1);
  drawBrow(1);

  // Optional iconic handlebar mustache for rich_monocle / sheriff / executive archetypes
  const mouthY = cy + ry * 0.34;
  if (options.hasMustache) {
    ctx.fillStyle = '#2B1F1A';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, mouthY - 18);
    ctx.quadraticCurveTo(cx - 38, mouthY - 30, cx - 54, mouthY - 6);
    ctx.quadraticCurveTo(cx - 26, mouthY + 4, cx, mouthY - 4);
    ctx.quadraticCurveTo(cx + 26, mouthY + 4, cx + 54, mouthY - 6);
    ctx.quadraticCurveTo(cx + 38, mouthY - 30, cx, mouthY - 18);
    ctx.fill();
    ctx.stroke();
  }

  // Crisp static expressive mouths (ZERO choppy lip-sync! 100% iconic comic expressions!)
  ctx.strokeStyle = ink;
  ctx.lineWidth = 9;

  if (expr === 'shock') {
    // Open oval gasp mouth with dark interior & pink tongue
    ctx.fillStyle = '#2A1215';
    ctx.beginPath();
    ctx.ellipse(cx, mouthY + 6, rx * 0.2, ry * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.ellipse(cx, mouthY + 20, rx * 0.12, ry * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expr === 'stern' || expr === 'nervous' || expr === 'pained') {
    // Iconic Sample Video gritted white teeth rectangle!
    const tw = rx * 0.44;
    const th = ry * 0.18;
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRectPath(ctx, cx - tw * 0.5, mouthY - th * 0.5, tw, th, 10);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - tw * 0.5, mouthY);
    ctx.lineTo(cx + tw * 0.5, mouthY);
    for (const tx of [-0.25, 0, 0.25]) {
      ctx.moveTo(cx + tw * tx, mouthY - th * 0.5);
      ctx.lineTo(cx + tw * tx, mouthY + th * 0.5);
    }
    ctx.stroke();
  } else if (expr === 'happy' || expr === 'laugh' || expr === 'celebrate') {
    // Big joyful open grin D-mouth
    ctx.fillStyle = '#2A1215';
    ctx.beginPath();
    ctx.arc(cx, mouthY - 8, rx * 0.26, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - rx * 0.22, mouthY - 6, rx * 0.44, 12);
    ctx.fillStyle = '#FB7185';
    ctx.beginPath();
    ctx.arc(cx, mouthY + 18, rx * 0.13, Math.PI, 0);
    ctx.fill();
  } else if (expr === 'smug_meme') {
    // Cocky lopsided smirk (subtly opens when speaking)
    if (speaking) {
      ctx.fillStyle = '#2A1215';
      ctx.beginPath();
      ctx.ellipse(cx + rx * 0.06, mouthY + 4, rx * 0.16, ry * 0.1, -0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.22, mouthY + 6);
      ctx.quadraticCurveTo(cx + rx * 0.08, mouthY + 14, cx + rx * 0.28, mouthY - 8);
      ctx.stroke();
    }
  } else if (expr === 'deadpan' || expr === 'skeptical') {
    // Flat dry deadpan line (subtle crisp talk pill when speaking)
    if (speaking) {
      ctx.fillStyle = '#2A1215';
      drawRoundedRectPath(ctx, cx - rx * 0.16, mouthY - 4, rx * 0.32, 16, 8);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.2, mouthY + 4);
      ctx.lineTo(cx + rx * 0.2, mouthY + (expr === 'skeptical' ? -2 : 4));
      ctx.stroke();
    }
  } else if (expr === 'curious') {
    // Small curious 'o' (subtly widens on speaking beat)
    if (speaking) {
      ctx.fillStyle = '#2A1215';
      ctx.beginPath();
      ctx.ellipse(cx + 4, mouthY + 5, 16, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx + 4, mouthY + 4, 12, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    // Clean friendly confident smile (gentle expressive open talk curve when speaking)
    if (speaking) {
      ctx.fillStyle = '#2A1215';
      ctx.beginPath();
      ctx.arc(cx, mouthY - 6, rx * 0.2, 0.06 * Math.PI, 0.94 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(cx - rx * 0.15, mouthY - 4, rx * 0.3, 9);
    } else {
      ctx.beginPath();
      ctx.arc(cx, mouthY - 12, rx * 0.22, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    }
  }

  // Animated-style crisp blue comic sweat drop on nervous / shock / pained
  if (expr === 'nervous' || expr === 'shock' || expr === 'pained') {
    const sx = cx + rx * 0.72;
    const sy = cy - ry * 0.48;
    ctx.fillStyle = '#38BDF8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 28);
    ctx.quadraticCurveTo(sx + 20, sy + 6, sx, sy + 18);
    ctx.quadraticCurveTo(sx - 20, sy + 6, sx, sy - 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(sx - 4, sy + 2, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle rosy cheeks on happy/celebrate/curious
  if (expr === 'happy' || expr === 'celebrate' || expr === 'relief') {
    ctx.fillStyle = 'rgba(251, 113, 133, 0.28)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + side * rx * 0.56, cy + ry * 0.14, 18, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Renders the complete crisp 2D illustrated character onto a 768x1024 transparent canvas
 * (Sample Video 3/4/5/6 iconic aesthetic: white oval head, pill torso with outfit details,
 * bold dark-ink stick limbs, crisp hat/hair/accessories, expressive comic face).
 */
function render2DCharacterCanvas(
  char: ShotCharacter,
  inkHex: string,
  blink: boolean,
  speakingEmphasis = false,
): HTMLCanvasElement {
  const w = 768;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const ink = inkHex || DEFAULT_INK;
  const arch = char.archetype;
  const expr = char.expression || 'curious';
  const pose: CharacterPose = char.pose || 'idle';
  const cx = w * 0.5;

  const isHumanoid =
    arch === 'male_protagonist' ||
    arch === 'female_protagonist' ||
    arch === 'kid' ||
    arch === 'rich_monocle' ||
    arch === 'bystander';

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isHumanoid) {
    const isFemale = arch === 'female_protagonist';
    const isKid = arch === 'kid';
    const isRich = arch === 'rich_monocle';

    const shirtColor = char.shirtColor || (isFemale ? '#EC4899' : isRich ? '#F8FAFC' : '#2563EB');
    const shirtDark = shadeHex(shirtColor, 0.78);
    const hairColor = isFemale ? '#5B342E' : isRich ? '#2A1D18' : '#3E2723';

    const headR = isKid ? 148 : 162;
    const headY = isKid ? 345 : 300;
    const torsoTop = headY + headR - 14;
    const torsoW = isKid ? 156 : isFemale ? 168 : 184;
    const torsoH = isKid ? 245 : 288;
    const hipY = torsoTop + torsoH - 18;
    const footY = 985;

    // 1. Crisp Stick Legs (dark ink with slight dynamic stance)
    const isRun = pose === 'running';
    const isWalk = pose === 'walk';
    ctx.strokeStyle = '#261D2A';
    ctx.lineWidth = 22;

    // Left leg
    ctx.beginPath();
    ctx.moveTo(cx - 46, hipY);
    if (isRun) {
      ctx.quadraticCurveTo(cx - 115, hipY + 115, cx - 150, footY - 30);
    } else if (isWalk) {
      ctx.quadraticCurveTo(cx - 80, hipY + 120, cx - 102, footY - 6);
    } else {
      ctx.quadraticCurveTo(cx - 56, hipY + 125, cx - 58, footY - 8);
    }
    ctx.stroke();

    // Right leg
    ctx.beginPath();
    ctx.moveTo(cx + 46, hipY);
    if (isRun) {
      ctx.quadraticCurveTo(cx + 125, hipY + 100, cx + 155, footY - 45);
    } else if (isWalk) {
      ctx.quadraticCurveTo(cx + 80, hipY + 125, cx + 102, footY - 6);
    } else {
      ctx.quadraticCurveTo(cx + 56, hipY + 125, cx + 58, footY - 8);
    }
    ctx.stroke();

    // Clean comic oval feet / sneakers
    ctx.fillStyle = isRich ? '#1E293B' : '#261D2A';
    const lFootX = isRun ? cx - 150 : isWalk ? cx - 102 : cx - 64;
    const rFootX = isRun ? cx + 155 : isWalk ? cx + 102 : cx + 64;
    ctx.beginPath();
    ctx.ellipse(lFootX - 8, footY - 8, 28, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(rFootX + 8, footY - 8, 28, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Back hair (for female character)
    if (isFemale) {
      ctx.fillStyle = hairColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      drawRoundedRectPath(ctx, cx - headR * 1.06, headY - 20, headR * 2.12, headR * 1.55, 80);
      ctx.fill();
      ctx.stroke();
    }

    // 3. Pill Torso with Subtle Comic Cel Shading & Outfit Details
    const tx = cx - torsoW * 0.5;
    ctx.fillStyle = shirtColor;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    drawRoundedRectPath(ctx, tx, torsoTop, torsoW, torsoH, torsoW * 0.44);
    ctx.fill();

    // Soft side shadow inside torso for tactile depth
    ctx.save();
    drawRoundedRectPath(ctx, tx, torsoTop, torsoW, torsoH, torsoW * 0.44);
    ctx.clip();
    ctx.fillStyle = shirtDark;
    ctx.fillRect(tx, torsoTop, torsoW * 0.24, torsoH);

    // Outfit detailing (Rich suit vest & rose / Formal tie / Hoodie pocket & drawstrings)
    if (isRich) {
      // Crisp tuxedo vest buttons + red lapel rose
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(cx - 28, torsoTop + 10, 56, torsoH - 20);
      ctx.fillStyle = '#1E293B';
      for (let b = 0; b < 4; b++) {
        ctx.beginPath();
        ctx.arc(cx - 12, torsoTop + 58 + b * 48, 7, 0, Math.PI * 2);
        ctx.arc(cx + 12, torsoTop + 58 + b * 48, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Red boutonniere flower
      ctx.fillStyle = '#DC2626';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx + 46, torsoTop + 74, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (char.characterVisual?.accessory === 'tie') {
      // Crisp red tie + white collar
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(cx - 34, torsoTop + 6);
      ctx.lineTo(cx, torsoTop + 44);
      ctx.lineTo(cx + 34, torsoTop + 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 12, torsoTop + 34);
      ctx.lineTo(cx + 12, torsoTop + 34);
      ctx.lineTo(cx + 18, torsoTop + 172);
      ctx.lineTo(cx, torsoTop + 204);
      ctx.lineTo(cx - 18, torsoTop + 172);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Clean hoodie pocket + collar accent + zipper seam
      ctx.strokeStyle = 'rgba(26, 20, 29, 0.28)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx, torsoTop + 16);
      ctx.lineTo(cx, torsoTop + torsoH - 12);
      ctx.stroke();
      ctx.fillStyle = shadeHex(shirtColor, 0.88);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      drawRoundedRectPath(ctx, cx - 54, torsoTop + torsoH - 102, 108, 66, 16);
      ctx.fill();
      ctx.stroke();
      // White drawstrings
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 18, torsoTop + 18);
      ctx.lineTo(cx - 22, torsoTop + 88);
      ctx.moveTo(cx + 18, torsoTop + 18);
      ctx.lineTo(cx + 22, torsoTop + 88);
      ctx.stroke();
    }
    ctx.restore();

    // Re-stroke torso outline crisp over clip
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    drawRoundedRectPath(ctx, tx, torsoTop, torsoW, torsoH, torsoW * 0.44);
    ctx.stroke();

    // 4. Expressive Stick Arms + Round Hands + Held 2D Prop
    const shY = torsoTop + 66;
    const lShX = tx + 10;
    const rShX = tx + torsoW - 10;

    let lElbow: [number, number] = [lShX - 58, shY + 95];
    let lHand: [number, number] = [lShX - 30, shY + 185];
    let rElbow: [number, number] = [rShX + 58, shY + 95];
    let rHand: [number, number] = [rShX + 30, shY + 185];

    if (pose === 'shocked_hands_up' || expr === 'celebrate') {
      lElbow = [lShX - 88, shY - 35];
      lHand = [lShX - 104, shY - 145];
      rElbow = [rShX + 88, shY - 35];
      rHand = [rShX + 104, shY - 145];
    } else if (pose === 'point') {
      lElbow = [lShX - 54, shY + 96];
      lHand = [lShX - 24, shY + 180];
      rElbow = [rShX + 95, shY + 18];
      rHand = [rShX + 182, shY - 22];
    } else if (pose === 'wave') {
      lElbow = [lShX - 50, shY + 95];
      lHand = [lShX - 24, shY + 178];
      rElbow = [rShX + 92, shY - 12];
      rHand = [rShX + 135, shY - 128];
    } else if (pose === 'arms_wide') {
      lElbow = [lShX - 96, shY + 10];
      lHand = [lShX - 165, shY - 38];
      rElbow = [rShX + 96, shY + 10];
      rHand = [rShX + 165, shY - 38];
    } else if (pose === 'facepalm') {
      lElbow = [lShX - 48, shY + 98];
      lHand = [lShX - 24, shY + 180];
      rElbow = [rShX + 90, shY - 22];
      rHand = [cx + 42, headY + 18];
    } else if (char.propInHand && char.propInHand !== 'none') {
      rElbow = [rShX + 88, shY + 42];
      rHand = [rShX + 145, shY - 22];
    }

    ctx.strokeStyle = '#261D2A';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(lShX, shY);
    ctx.quadraticCurveTo(lElbow[0], lElbow[1], lHand[0], lHand[1]);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(rShX, shY);
    ctx.quadraticCurveTo(rElbow[0], rElbow[1], rHand[0], rHand[1]);
    ctx.stroke();

    // Small iconic round hands
    ctx.fillStyle = '#261D2A';
    ctx.beginPath();
    ctx.arc(lHand[0], lHand[1], 14, 0, Math.PI * 2);
    ctx.arc(rHand[0], rHand[1], 14, 0, Math.PI * 2);
    ctx.fill();

    // Held 2D prop in right hand
    if (char.propInHand && char.propInHand !== 'none') {
      draw2DHandProp(ctx, char.propInHand, rHand[0], rHand[1], ink, char.signText);
    }

    // 5. Iconic Crisp Warm-White Comic Head (Sample Video 3/4/5/6 signature look!)
    const headRx = headR * 1.04;
    const headRy = headR * 0.96;

    ctx.fillStyle = '#FFFDF8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.ellipse(cx, headY, headRx, headRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle warm crescent rim shade along lower-left inside head
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, headY, headRx, headRy, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(214, 198, 178, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx - 26, headY + 20, headRx, headRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFDF8';
    ctx.beginPath();
    ctx.ellipse(cx + 18, headY - 14, headRx * 0.95, headRy * 0.94, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clean comic hair swoosh on crown (unless wearing top hat / cap)
    const acc = char.characterVisual?.accessory || (isRich ? 'crown' : 'none');
    if (acc !== 'cap' && !isRich) {
      ctx.fillStyle = hairColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(cx, headY - headRy * 0.72, headRx * 0.96, headRy * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Signature side fringe tuft
      ctx.beginPath();
      ctx.moveTo(cx - 48, headY - headRy * 0.56);
      ctx.quadraticCurveTo(cx - 10, headY - headRy * 0.28, cx + 36, headY - headRy * 0.54);
      ctx.fill();
    }
    ctx.restore();

    // Crisp outer head ink stroke
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.ellipse(cx, headY, headRx, headRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 6. Ultra-Expressive 2D Facial Rig
    draw2DExpressiveFace(ctx, cx, headY + 12, headRx, headRy, expr, ink, {
      blink,
      speakingEmphasis,
      lookX: pose === 'point' ? 0.55 : 0,
      hasMustache: isRich,
      browColor: ink,
    });

    // 7. Crisp 2D Hats, Glasses, Monocle & Accessories
    const accFinal = char.characterVisual?.accessory || (isRich ? 'monocle' : 'none');
    if (isRich) {
      // Iconic tall white/black executive top hat
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      drawRoundedRectPath(ctx, cx - 106, headY - headRy - 110, 212, 128, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(cx - 102, headY - headRy - 18, 204, 24);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, cx - 146, headY - headRy - 4, 292, 26, 12);
      ctx.fill();
      ctx.stroke();
    } else if (accFinal === 'cap') {
      ctx.fillStyle = '#DC2626';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(cx, headY - headRy * 0.42, headRx * 0.92, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, headY - headRy * 0.52, headRx * 0.52, Math.PI, 0);
      ctx.fill();
      // Cap visor brim
      ctx.fillStyle = '#B91C1C';
      drawRoundedRectPath(ctx, cx - 80, headY - headRy * 0.48, 220, 28, 14);
      ctx.fill();
      ctx.stroke();
    } else if (accFinal === 'crown') {
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx - 72, headY - headRy + 12);
      ctx.lineTo(cx - 86, headY - headRy - 64);
      ctx.lineTo(cx - 28, headY - headRy - 22);
      ctx.lineTo(cx, headY - headRy - 78);
      ctx.lineTo(cx + 28, headY - headRy - 22);
      ctx.lineTo(cx + 86, headY - headRy - 64);
      ctx.lineTo(cx + 72, headY - headRy + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (accFinal === 'sweatband' || accFinal === 'headband') {
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      drawRoundedRectPath(ctx, cx - headRx * 0.96, headY - headRy * 0.58, headRx * 1.92, 34, 12);
      ctx.fill();
      ctx.stroke();
    }

    if (accFinal === 'glasses') {
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 8;
      ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + side * headRx * 0.36, headY + 4, headRx * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - headRx * 0.11, headY + 4);
      ctx.lineTo(cx + headRx * 0.11, headY + 4);
      ctx.stroke();
    } else if (accFinal === 'monocle') {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx + headRx * 0.36, headY + 4, headRx * 0.26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx + headRx * 0.62, headY + 12);
      ctx.lineTo(cx + headRx * 0.68, headY + 135);
      ctx.stroke();
    }
  } else {
    // Crisp 2D Illustrated Animal / Robot / Alien / Brain / Mascot Characters (Distinct silhouettes — NEVER plain oval eggs!)
    const isHamster = arch === 'hamster';
    const isCat = arch === 'cat';
    const isDog = arch === 'dog';
    const isMouse = arch === 'mouse';
    const isRobot = arch === 'robot';
    const isAlien = arch === 'alien';
    const isBrain = arch === 'brain_model';
    const isAvian = arch === 'bird' || arch === 'chicken_mascot';

    const primary =
      char.characterVisual?.primaryColor ||
      (isHamster
        ? '#E39D52'
        : isCat
          ? '#F97316'
          : isDog
            ? '#C07D42'
            : isMouse
              ? '#94A3B8'
              : isRobot
                ? '#64748B'
                : isAlien
                  ? '#22C55E'
                  : isBrain
                    ? '#F472B6'
                    : '#38BDF8');
    const primaryDark = shadeHex(primary, 0.78);
    const belly = char.characterVisual?.bellyColor || '#FFF6E5';

    // 1. Expressive Tails / Wings Behind Body
    if (isCat) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 42;
      ctx.beginPath();
      ctx.moveTo(cx + 100, 720);
      ctx.bezierCurveTo(cx + 255, 710, cx + 295, 515, cx + 225, 420);
      ctx.stroke();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 24;
      ctx.stroke();
    } else if (isDog) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 38;
      ctx.beginPath();
      ctx.moveTo(cx + 105, 710);
      ctx.quadraticCurveTo(cx + 245, 650, cx + 230, 540);
      ctx.stroke();
      ctx.strokeStyle = primary;
      ctx.lineWidth = 22;
      ctx.stroke();
    } else if (isHamster) {
      ctx.fillStyle = belly;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(cx + 152, 745, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (isMouse) {
      ctx.strokeStyle = '#FDA4AF';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(cx + 115, 735);
      ctx.bezierCurveTo(cx + 260, 760, cx + 280, 610, cx + 215, 560);
      ctx.stroke();
    } else if (isAvian) {
      // Layered cartoon wings flanking torso
      for (const side of [-1, 1]) {
        ctx.fillStyle = primaryDark;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.ellipse(cx + side * 165, 565, 62, 128, side * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Tail feathers
      ctx.fillStyle = primaryDark;
      ctx.beginPath();
      ctx.moveTo(cx - 48, 720);
      ctx.lineTo(cx, 835);
      ctx.lineTo(cx + 48, 720);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 2. Legs & Distinct Animal Paws / Bird Feet
    if (isAvian) {
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 14;
      for (const side of [-1, 1]) {
        const lx = cx + side * 52;
        ctx.beginPath();
        ctx.moveTo(lx, 735);
        ctx.lineTo(lx, 955);
        ctx.moveTo(lx, 955);
        ctx.lineTo(lx - 34, 976);
        ctx.moveTo(lx, 955);
        ctx.lineTo(lx + 4, 982);
        ctx.moveTo(lx, 955);
        ctx.lineTo(lx + 36, 974);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = '#261D2A';
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.moveTo(cx - 56, 745);
      ctx.lineTo(cx - 64, 952);
      ctx.moveTo(cx + 56, 745);
      ctx.lineTo(cx + 64, 952);
      ctx.stroke();
      // Cute rounded cartoon paws
      ctx.fillStyle = isHamster || isMouse ? '#FDA4AF' : primary;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + side * 68, 962, 36, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Separate Distinct Cartoon Torso (NOT one giant oval egg!)
    ctx.fillStyle = primary;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    if (isRobot) {
      drawRoundedRectPath(ctx, cx - 142, 465, 284, 305, 36);
      ctx.fill();
      ctx.stroke();
      // Chest dial & gauge panel
      ctx.fillStyle = '#0F172A';
      drawRoundedRectPath(ctx, cx - 88, 520, 176, 118, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(cx - 64, 560, 56, 26);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(cx + 42, 574, 20, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const bodyRx = isHamster ? 162 : isAvian ? 132 : 126;
      const bodyRy = isHamster ? 185 : 168;
      ctx.beginPath();
      ctx.ellipse(cx, 622, bodyRx, bodyRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (!isAlien && !isBrain) {
        ctx.fillStyle = belly;
        ctx.beginPath();
        ctx.ellipse(cx, 636, bodyRx * 0.64, bodyRy * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Dog collar with gold tag
      if (isDog) {
        ctx.fillStyle = '#EF4444';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 8;
        drawRoundedRectPath(ctx, cx - 96, 462, 192, 34, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(cx, 512, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 4. Cartoon Arms / Front Paws
    if (!isAvian) {
      ctx.strokeStyle = isHamster || isCat || isDog ? primaryDark : '#261D2A';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(cx - 120, 555);
      ctx.quadraticCurveTo(cx - 210, 610, cx - 178, 675);
      ctx.moveTo(cx + 120, 555);
      ctx.quadraticCurveTo(cx + 210, 600, cx + 188, 650);
      ctx.stroke();
      ctx.fillStyle = isHamster || isMouse ? '#FDA4AF' : primary;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx - 178, 675, 22, 0, Math.PI * 2);
      ctx.arc(cx + 188, 650, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (char.propInHand && char.propInHand !== 'none') {
      draw2DHandProp(ctx, char.propInHand, cx + 195, 645, ink, char.signText);
    }

    // 5. Ears / Crest / Antenna Behind Distinct Head
    const headCy = 325;
    if (isCat) {
      for (const side of [-1, 1]) {
        ctx.fillStyle = primary;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(cx + side * 44, headCy - 95);
        ctx.lineTo(cx + side * 150, headCy - 215);
        ctx.lineTo(cx + side * 158, headCy - 45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Inner pink triangle ear
        ctx.fillStyle = '#FDA4AF';
        ctx.beginPath();
        ctx.moveTo(cx + side * 72, headCy - 95);
        ctx.lineTo(cx + side * 134, headCy - 172);
        ctx.lineTo(cx + side * 136, headCy - 66);
        ctx.closePath();
        ctx.fill();
      }
    } else if (isHamster || isMouse) {
      const er = isMouse ? 78 : 50;
      for (const side of [-1, 1]) {
        ctx.fillStyle = primary;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(cx + side * 134, headCy - 110, er, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FDA4AF';
        ctx.beginPath();
        ctx.arc(cx + side * 134, headCy - 110, er * 0.56, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (isDog) {
      // Iconic floppy folded cartoon hound ears
      for (const side of [-1, 1]) {
        ctx.fillStyle = primaryDark;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.ellipse(cx + side * 172, headCy + 28, 48, 118, side * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (isAvian) {
      // Cute top feather crest
      ctx.fillStyle = arch === 'chicken_mascot' ? '#EF4444' : primary;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.ellipse(cx - 24, headCy - 150, 22, 42, -0.3, 0, Math.PI * 2);
      ctx.ellipse(cx + 12, headCy - 162, 24, 48, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (isRobot) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cx, headCy - 120);
      ctx.lineTo(cx, headCy - 198);
      ctx.stroke();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(cx, headCy - 208, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 6. Distinct Sculpted Cartoon Head Silhouette
    ctx.fillStyle = primary;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 11;
    if (isRobot) {
      drawRoundedRectPath(ctx, cx - 152, headCy - 125, 304, 245, 42);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0F172A';
      drawRoundedRectPath(ctx, cx - 118, headCy - 86, 236, 140, 22);
      ctx.fill();
      ctx.stroke();
    } else if (isHamster) {
      // Classic chubby-cheeked pear/clover hamster head!
      ctx.beginPath();
      ctx.ellipse(cx, headCy - 10, 152, 138, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Puffy cheeks filled with snacks!
      ctx.fillStyle = belly;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + side * 108, headCy + 42, 74, 62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Clean forehead blend so cheek seam stays soft
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.ellipse(cx, headCy - 24, 136, 98, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const headRx = isDog ? 156 : isCat ? 160 : 148;
      const headRy = isAvian ? 142 : 146;
      ctx.beginPath();
      ctx.ellipse(cx, headCy, headRx, headRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Soft lighter muzzle patch for Dog / Cat
      if (isDog) {
        ctx.fillStyle = belly;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(cx, headCy + 58, 92, 62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (isCat) {
        ctx.fillStyle = belly;
        ctx.beginPath();
        ctx.ellipse(cx, headCy + 48, 76, 48, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Expressive Face
    draw2DExpressiveFace(ctx, cx, headCy + 4, 148, 136, expr, ink, {
      blink,
      speakingEmphasis,
      isRobot,
      isAlien,
      browColor: isRobot ? '#FACC15' : ink,
    });

    // 8. Signature Snout / Nose / Whiskers / Beak Details
    if (isAvian) {
      ctx.fillStyle = '#F97316';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cx - 32, headCy + 24);
      ctx.lineTo(cx + 32, headCy + 24);
      ctx.lineTo(cx, headCy + (speakingEmphasis ? 88 : 74));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (isDog) {
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.ellipse(cx, headCy + 24, 30, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(cx - 9, headCy + 18, 7, 4, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (isCat || isHamster || isMouse) {
      // Cute pink triangular nose + crisp whiskers
      ctx.fillStyle = '#FB7185';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 18, headCy + 20);
      ctx.lineTo(cx + 18, headCy + 20);
      ctx.lineTo(cx, headCy + 38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + side * 72, headCy + 24);
        ctx.lineTo(cx + side * 172, headCy + 12);
        ctx.moveTo(cx + side * 74, headCy + 40);
        ctx.lineTo(cx + side * 176, headCy + 42);
        ctx.moveTo(cx + side * 70, headCy + 56);
        ctx.lineTo(cx + side * 166, headCy + 70);
        ctx.stroke();
      }
    }
  }

  return canvas;
}

export function createToonCharacterActor(
  char: ShotCharacter,
  maxAnisotropy: number,
  inkHex = DEFAULT_INK,
): ToonCharacterActor {
  const group = new THREE.Group();
  const rigRoot = new THREE.Group();
  group.add(rigRoot);

  // Build open-eye, blink, and subtle speaking-emphasis 2D high-res comic textures (zero per-frame redraw cost!)
  const openCanvas = render2DCharacterCanvas(char, inkHex, false, false);
  const blinkCanvas = render2DCharacterCanvas(char, inkHex, true, false);
  const speakCanvas = render2DCharacterCanvas(char, inkHex, false, true);

  const openTex = new THREE.CanvasTexture(openCanvas);
  openTex.colorSpace = THREE.SRGBColorSpace;
  openTex.anisotropy = Math.min(16, maxAnisotropy || 8);
  openTex.needsUpdate = true;

  const blinkTex = new THREE.CanvasTexture(blinkCanvas);
  blinkTex.colorSpace = THREE.SRGBColorSpace;
  blinkTex.anisotropy = Math.min(16, maxAnisotropy || 8);
  blinkTex.needsUpdate = true;

  const speakTex = new THREE.CanvasTexture(speakCanvas);
  speakTex.colorSpace = THREE.SRGBColorSpace;
  speakTex.anisotropy = Math.min(16, maxAnisotropy || 8);
  speakTex.needsUpdate = true;

  const isSmallAnimal =
    char.archetype === 'hamster' ||
    char.archetype === 'mouse' ||
    char.archetype === 'cat' ||
    char.archetype === 'dog' ||
    char.archetype === 'bird';

  const cardH = isSmallAnimal ? 1.55 : char.archetype === 'kid' ? 1.62 : 1.98;
  const cardW = cardH * (768 / 1024);

  const mat = new THREE.MeshBasicMaterial({
    map: openTex,
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const geom = new THREE.PlaneGeometry(cardW, cardH);
  // Pivot strictly at bottom-center (feet touch y = 0!)
  geom.translate(0, cardH * 0.5, 0);

  const cardMesh = new THREE.Mesh(geom, mat);
  cardMesh.castShadow = false;
  cardMesh.renderOrder = 3;
  rigRoot.add(cardMesh);

  // Crisp grounded 3D contact shadow disc on the floor directly beneath feet
  const shadowDisc = createSoftContactShadow(isSmallAnimal ? 0.56 : 0.72);
  group.add(shadowDisc);

  const baseScale = char.scale || 1;
  group.position.set(char.position[0], char.position[1], char.position[2]);
  group.scale.setScalar(baseScale);

  const expr = char.expression || 'curious';
  const pose = char.pose || 'idle';
  const isRunning = pose === 'running';
  const isWalking = pose === 'walk';
  let activeTexMode: 'open' | 'blink' | 'speak' = 'open';

  const updateFrame = (
    frameIndex: number,
    fps: number,
    cameraPos: THREE.Vector3,
    localFrame = 0,
    isSpeaking = false,
  ) => {
    const t = frameIndex / Math.max(1, fps);
    const localT = localFrame / Math.max(1, fps);

    // 1. Face camera cleanly on Y-axis so the crisp 2D character never skews paper-thin edge-on!
    const dx = cameraPos.x - group.position.x;
    const dz = cameraPos.z - group.position.z;
    const camYaw = Math.atan2(dx, dz);
    const yawOffset = Math.max(-0.28, Math.min(0.28, (char.facingYaw || 0) * 0.25));
    group.rotation.y = camYaw + yawOffset;

    // 2. Crisp comic spring entrance bounce + lively breathing + subtle speaking squash-and-stretch
    const impactDecay = Math.exp(-7.0 * localT);
    const impactBounce = Math.sin(localT * 24) * impactDecay * 0.14;
    const breath = Math.sin(t * 3.4 + char.position[0] * 1.5) * 0.022;
    const speakPulse = isSpeaking ? Math.sin(t * 15.5) * 0.018 : 0;
    const sy = 1 + breath + impactBounce + speakPulse;
    const sx = 1 / Math.sqrt(Math.max(0.76, sy));
    rigRoot.scale.set(sx, sy, 1);

    // 3. Energetic hop/walk bounce & expressive body lean
    const hop = isRunning
      ? Math.abs(Math.sin(t * 15)) * 0.16
      : isWalking
        ? Math.abs(Math.sin(t * 9.5)) * 0.08
        : expr === 'celebrate' || expr === 'laugh'
          ? Math.abs(Math.sin(t * 10.5)) * 0.18
          : (expr === 'shock' || pose === 'shocked_hands_up') && localFrame < 22
            ? Math.abs(Math.sin(localT * 14)) * 0.18 * Math.exp(-3.2 * localT)
            : 0;
    rigRoot.position.y = hop;

    const tiltZ =
      isRunning
        ? Math.sin(t * 15) * 0.11
        : isWalking
          ? Math.sin(t * 9.5) * 0.055
          : expr === 'curious'
            ? 0.055 + Math.sin(t * 2.5) * 0.02
            : expr === 'skeptical'
              ? -0.05 + Math.sin(t * 2.1) * 0.015
              : expr === 'pained' || expr === 'nervous'
                ? Math.sin(t * 22) * 0.028
                : Math.sin(t * 2.4) * 0.022;
    rigRoot.rotation.z = tiltZ;

    // 4. Crisp realistic blink every ~3.2s + subtle speaking mouth/brow emphasis cadence
    const blinkPhase = (t + Math.abs(char.position[0] * 0.65)) % 3.2;
    const shouldBlink = blinkPhase > 3.06 && blinkPhase < 3.18;
    const speakAccent = isSpeaking && Math.sin(t * 17.0) > 0.12;
    const nextMode: 'open' | 'blink' | 'speak' = shouldBlink
      ? 'blink'
      : speakAccent
        ? 'speak'
        : 'open';

    if (nextMode !== activeTexMode) {
      activeTexMode = nextMode;
      mat.map = nextMode === 'blink' ? blinkTex : nextMode === 'speak' ? speakTex : openTex;
      mat.needsUpdate = true;
    }

    // Contact shadow subtly shrinks as character hops
    const shadowShrink = Math.max(0.65, 1 - hop * 0.9);
    shadowDisc.scale.setScalar(shadowShrink);
  };

  const dispose = () => {
    geom.dispose();
    mat.dispose();
    openTex.dispose();
    blinkTex.dispose();
    speakTex.dispose();
    shadowDisc.geometry.dispose();
    const sm = shadowDisc.material as THREE.MeshBasicMaterial;
    sm.map?.dispose();
    sm.dispose();
  };

  return {
    id: char.id,
    group,
    rigRoot,
    shadowDisc,
    data: char,
    updateFrame,
    dispose,
  };
}
