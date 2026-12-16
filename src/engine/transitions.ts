import type { Shot, TransitionType } from '../../shared/schemas.ts';
import { smootherstep, springOut } from './cameraRig.ts';

export interface TransitionFrameEffect {
  panX: number;
  zoomMul: number;
  shakeX: number;
  shakeY: number;
  flashAlpha: number;
  wipeProgress: number;
  dissolveAlpha: number;
  edgeVignetteAlpha: number; // Clean subtle transition vignette (ZERO scanline/VHS bars!)
}

function evaluateTransition(
  type: TransitionType,
  progress: number, // 0 at peak edge of cut, 1 fully settled
  direction: 'in' | 'out',
): TransitionFrameEffect {
  const effect: TransitionFrameEffect = {
    panX: 0,
    zoomMul: 1,
    shakeX: 0,
    shakeY: 0,
    flashAlpha: 0,
    wipeProgress: 0,
    dissolveAlpha: 0,
    edgeVignetteAlpha: 0,
  };

  if (type === 'hard_cut' || progress >= 1) return effect;
  const inv = 1 - smootherstep(0, 1, progress); // 1 at boundary -> 0 settled
  const sign = direction === 'in' ? 1 : -1;

  switch (type) {
    case 'whip_pan_left':
      effect.panX = sign * inv * 4.2;
      effect.edgeVignetteAlpha = inv * 0.24;
      break;
    case 'whip_pan_right':
      effect.panX = -sign * inv * 4.2;
      effect.edgeVignetteAlpha = inv * 0.24;
      break;
    case 'zoom_punch_in':
      effect.zoomMul = 1 - inv * 0.22;
      effect.shakeX = Math.sin(inv * 24) * inv * 0.055;
      break;
    case 'zoom_punch_out':
      effect.zoomMul = 1 + inv * 0.22;
      break;
    case 'flash_impact':
      effect.flashAlpha = inv * 0.72;
      effect.shakeX = Math.sin(inv * 35) * inv * 0.14;
      effect.shakeY = Math.cos(inv * 29) * inv * 0.1;
      break;
    case 'ink_wipe':
      effect.wipeProgress = inv;
      break;
    case 'scale_pop':
      effect.zoomMul = 1 + Math.sin(inv * Math.PI) * 0.12;
      break;
    case 'cross_dissolve':
      effect.dissolveAlpha = inv * 0.5;
      break;
    case 'camera_glide':
    case 'match_cut':
      effect.panX = sign * inv * 1.15;
      break;
  }
  return effect;
}

export function computeShotTransitionEffect(
  shot: Shot,
  localFrame: number,
  shotDurationFrames: number,
): TransitionFrameEffect {
  const tf = Math.max(4, Math.min(16, shot.transitionFrames || 8));
  if (localFrame < tf && shot.transitionIn !== 'hard_cut') {
    return evaluateTransition(shot.transitionIn, localFrame / tf, 'in');
  }
  const framesLeft = shotDurationFrames - 1 - localFrame;
  if (framesLeft < tf && shot.transitionOut !== 'hard_cut') {
    return evaluateTransition(shot.transitionOut, framesLeft / tf, 'out');
  }
  return {
    panX: 0,
    zoomMul: 1,
    shakeX: 0,
    shakeY: 0,
    flashAlpha: 0,
    wipeProgress: 0,
    dissolveAlpha: 0,
    edgeVignetteAlpha: 0,
  };
}

export interface CaptionOverlayInput {
  text: string;
  words?: Array<{ word: string; startSec: number; endSec: number }>;
  currentTimeSec: number;
  shotProgress: number;
}

/**
 * Draws clean broadcast-grade 9:16 overlays:
 * - ZERO horizontal scanline / VHS glitch bars.
 * - Compact upper safe-zone HUD badge (at ~11% height so it never collides with character faces).
 * - Crisp floating bold outlined Shorts captions with spring pop-in on the actively spoken word (no heavy dark box).
 */
export function renderHudAndTransitionOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  shot: Shot,
  localFrame: number,
  effect: TransitionFrameEffect,
  inkHex = '#1E1424',
  captionInput?: CaptionOverlayInput | string,
  overallProgress = 0,
): void {
  ctx.clearRect(0, 0, width, height);
  const scale = width / 1440;

  // 1. Subtle color-matched radial vignette for cinematic 2.5D depth + whip-pan boost (ZERO scanlines!)
  {
    const baseVignette =
      shot.visualMode === 'blueprint_schematic'
        ? 0.24
        : shot.visualMode === 'macro_cutaway_3d'
          ? 0.28
          : 0.14;
    const totalVignette = Math.min(0.45, baseVignette + effect.edgeVignetteAlpha);
    const vignetteRgb =
      shot.visualMode === 'blueprint_schematic'
        ? '6, 20, 48'
        : shot.visualMode === 'macro_cutaway_3d'
          ? '8, 13, 28'
          : '14, 18, 30';
    ctx.save();
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.46,
      width * 0.3,
      width * 0.5,
      height * 0.5,
      height * 0.66,
    );
    grad.addColorStop(0, `rgba(${vignetteRgb}, 0)`);
    grad.addColorStop(1, `rgba(${vignetteRgb}, ${totalVignette.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 2. Sleek Optional Punchline Callout Badge (ONLY on explicit punchline beats — keeps screen 100% uncluttered like Sample Videos 3–6!)
  if (shot.isMemePunchline && shot.hudCallout && shot.hudCallout.trim().length > 0) {
    const enterT = Math.min(1, localFrame / 9);
    const popScale = 0.85 + 0.15 * springOut(enterT);
    const text = shot.hudCallout.trim().toUpperCase().slice(0, 24);

    ctx.save();
    const bannerY = Math.round(height * 0.11);
    ctx.translate(width * 0.5, bannerY);
    ctx.scale(popScale, popScale);

    const fontSize = Math.round(46 * scale);
    ctx.font = `900 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, 16 * scale);
    ctx.strokeStyle = inkHex;
    ctx.strokeText(text, 0, 0, width * 0.8);
    ctx.fillStyle = '#FFE047';
    ctx.fillText(text, 0, 0, width * 0.8);
    ctx.restore();
  }

  // 3. Sample-Video-Grade Crisp 1–2 Word Bold Outlined Captions (ZERO dark box, zero screen clutter!)
  const capObj: CaptionOverlayInput | null =
    typeof captionInput === 'string'
      ? captionInput.trim().length > 0
        ? { text: captionInput.trim(), currentTimeSec: 0, shotProgress: 0.5 }
        : null
      : captionInput && captionInput.text.trim().length > 0
        ? captionInput
        : null;

  if (capObj) {
    ctx.save();
    const rawTokens =
      capObj.words && capObj.words.length > 0
        ? capObj.words
        : capObj.text
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => ({ word: w, startSec: -1, endSec: -1 }));

    if (rawTokens.length > 0) {
      let activeWordIdx = 0;
      let wordElapsedRatio = 1;
      if (capObj.words && capObj.words.length > 0) {
        const foundIdx = capObj.words.findIndex(
          (w) => capObj.currentTimeSec >= w.startSec - 0.02 && capObj.currentTimeSec <= w.endSec + 0.04,
        );
        if (foundIdx >= 0) {
          activeWordIdx = foundIdx;
          const wSpec = capObj.words[foundIdx];
          wordElapsedRatio = Math.max(
            0,
            Math.min(1, (capObj.currentTimeSec - wSpec.startSec) / Math.max(0.1, wSpec.endSec - wSpec.startSec)),
          );
        } else {
          let lastPassed = 0;
          for (let i = 0; i < capObj.words.length; i++) {
            if (capObj.currentTimeSec >= capObj.words[i].startSec) lastPassed = i;
          }
          activeWordIdx = lastPassed;
        }
      } else {
        const rawPos = capObj.shotProgress * rawTokens.length;
        activeWordIdx = Math.min(rawTokens.length - 1, Math.max(0, Math.floor(rawPos)));
        wordElapsedRatio = rawPos - Math.floor(rawPos);
      }

      // Iconic viral 1–2 word punchy subtitle cadence (zero wall-of-text!)
      const chunkSize = 2;
      const chunkStart = Math.floor(activeWordIdx / chunkSize) * chunkSize;
      const chunkTokens = rawTokens.slice(chunkStart, chunkStart + chunkSize);
      const activeLocalIdx = activeWordIdx - chunkStart;

      const baseFontSize = Math.round(82 * scale);
      const activeFontSize = Math.round(92 * scale);
      const spaceW = 26 * scale;

      const measured = chunkTokens.map((tok, i) => {
        const isAct = i === activeLocalIdx;
        ctx.font = `900 ${isAct ? activeFontSize : baseFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const label = tok.word;
        return { label, isAct, w: ctx.measureText(label).width };
      });

      const totalLineW =
        measured.reduce((acc, it) => acc + it.w, 0) + Math.max(0, measured.length - 1) * spaceW;
      const centerY = height * 0.75;
      const activePop = 0.9 + 0.12 * springOut(Math.min(1, wordElapsedRatio * 3.8));
      const fitScale = totalLineW > width * 0.84 ? (width * 0.84) / totalLineW : 1;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;

      ctx.save();
      ctx.translate(width * 0.5, centerY);
      ctx.scale(fitScale, fitScale);

      let xCursor = -totalLineW * 0.5;
      for (const item of measured) {
        const wordCenterX = xCursor + item.w * 0.5;
        ctx.save();
        ctx.translate(wordCenterX, 0);
        if (item.isAct) {
          ctx.scale(activePop, activePop);
        }

        ctx.font = `900 ${item.isAct ? activeFontSize : baseFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

        // Grounded crisp drop shadow
        ctx.shadowColor = 'rgba(10, 8, 16, 0.76)';
        ctx.shadowBlur = 12 * scale;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 6 * scale;

        // Bold crisp comic ink outline
        ctx.lineWidth = Math.max(6, (item.isAct ? 22 : 19) * scale);
        ctx.strokeStyle = '#140F1A';
        ctx.strokeText(item.label, 0, 0);

        // Pure crisp white fill (subtle warm white tint on active word — ultra-clean Sample 3–6 style)
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = item.isAct ? '#FFF8CC' : '#FFFFFF';
        ctx.fillText(item.label, 0, 0);

        ctx.restore();
        xCursor += item.w + spaceW;
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // 4. Sleek subtle top-edge retention progress bar
  if (overallProgress > 0) {
    ctx.save();
    const barH = Math.max(3, Math.round(8 * scale));
    ctx.fillStyle = 'rgba(15, 20, 34, 0.32)';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillStyle = '#FFE047';
    ctx.fillRect(0, 0, Math.max(0, Math.min(width, width * overallProgress)), barH);
    ctx.restore();
  }

  // 5. Ink Wipe Transition
  if (effect.wipeProgress > 0.01) {
    ctx.save();
    ctx.fillStyle = inkHex;
    const wipeW = width * effect.wipeProgress;
    ctx.fillRect(0, 0, wipeW, height);
    ctx.restore();
  }

  // 6. Cross Dissolve Vignette
  if (effect.dissolveAlpha > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(12, 16, 26, ${effect.dissolveAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 7. Flash Impact Burst
  if (effect.flashAlpha > 0.01) {
    ctx.save();
    ctx.fillStyle = `rgba(255, 252, 235, ${effect.flashAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
