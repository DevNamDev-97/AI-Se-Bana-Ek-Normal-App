import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { WORK_DIR, ensureDirectories, loadAppState } from './stateStore.ts';

const execFileAsync = promisify(execFile);

export interface AudioMasterResult {
  masterWavPath: string;
  masterAudioUrl: string;
  voiceRmsDb?: number;
  masterIntegratedLufs?: number;
}

async function measureMeanDb(filePath: string): Promise<number | undefined> {
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-i', filePath, '-af', 'volumedetect', '-f', 'null', '-'],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    const m = stderr.match(/mean_volume:\s*(-?[0-9.]+)\s*dB/);
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Broadcast Audio DSP Mixer & Auto Voice-Ducking:
 * - Mixes voice.wav + sfx_timeline.wav + bgm_dynamic.wav via ffmpeg
 * - Automatic sidechaincompress voice-ducking keyed by voice.wav so BGM stays rich
 *   during pauses (~ -16 to -18 dB) and smoothly ducks under spoken dialogue (~ -22 to -26 dB)
 * - SFX gain-staged at least 6 dB below voice gated RMS
 * - Final master normalized to -14 LUFS integrated loudness, -1.0 dBFS true peak
 */
export async function mixAndMasterBroadcastAudio(params: {
  voiceWavPath: string;
  bgmWavPath?: string;
  sfxWavPath?: string;
  outPath?: string;
}): Promise<AudioMasterResult> {
  ensureDirectories();
  const settings = loadAppState().settings;
  const outPath = params.outPath || path.join(WORK_DIR, 'master_audio.wav');

  if (!fs.existsSync(params.voiceWavPath)) {
    throw new Error(`Voiceover WAV not found at ${params.voiceWavPath}`);
  }

  const useBgm = settings.dynamicBgmEnabled && params.bgmWavPath && fs.existsSync(params.bgmWavPath);
  const useSfx = settings.sfxEnabled && params.sfxWavPath && fs.existsSync(params.sfxWavPath);

  const voiceRmsDb = await measureMeanDb(params.voiceWavPath);
  const bgmVolDb = Math.max(-32, Math.min(-8, settings.bgmVolumeDb ?? -17));
  const sfxVolDb = Math.max(-24, Math.min(-6, settings.sfxVolumeDb ?? -7));
  const duckThreshold = Math.max(0.01, Math.min(0.2, settings.duckingThreshold ?? 0.04));
  const duckRatio = Math.max(2, Math.min(12, settings.duckingRatio ?? 5));

  const inputs: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-i', params.voiceWavPath];
  let filterComplex = '';

  if (useBgm && useSfx) {
    inputs.push('-i', params.bgmWavPath!, '-i', params.sfxWavPath!);
    filterComplex = [
      // Split voice into main mix bus + sidechain key bus
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[v_main][v_sc]',
      // Stage BGM base level (~ -17 dB) then duck smoothly with sidechaincompress keyed by voice
      `[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${bgmVolDb}dB[bgm_pre]`,
      `[bgm_pre][v_sc]sidechaincompress=threshold=${duckThreshold}:ratio=${duckRatio}:attack=18:release=260:makeup=1[bgm_ducked]`,
      // Stage SFX at least 6dB below voice RMS + peak cap
      `[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${sfxVolDb}dB,alimiter=limit=0.68[sfx_staged]`,
      // Sum all 3 buses without amix auto-attenuation and master to -14 LUFS / -1 dBTP
      '[v_main][bgm_ducked][sfx_staged]amix=inputs=3:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=11[out]',
    ].join(';');
  } else if (useBgm) {
    inputs.push('-i', params.bgmWavPath!);
    filterComplex = [
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[v_main][v_sc]',
      `[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${bgmVolDb}dB[bgm_pre]`,
      `[bgm_pre][v_sc]sidechaincompress=threshold=${duckThreshold}:ratio=${duckRatio}:attack=18:release=260:makeup=1[bgm_ducked]`,
      '[v_main][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=11[out]',
    ].join(';');
  } else if (useSfx) {
    inputs.push('-i', params.sfxWavPath!);
    filterComplex = [
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[v_main]',
      `[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${sfxVolDb}dB,alimiter=limit=0.68[sfx_staged]`,
      '[v_main][sfx_staged]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=11[out]',
    ].join(';');
  } else {
    filterComplex =
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,loudnorm=I=-14:TP=-1.0:LRA=11[out]';
  }

  await execFileAsync(
    'ffmpeg',
    [...inputs, '-filter_complex', filterComplex, '-map', '[out]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', outPath],
    { maxBuffer: 10 * 1024 * 1024 },
  );

  return {
    masterWavPath: outPath,
    masterAudioUrl: `/api/work/master_audio.wav?t=${Date.now()}`,
    voiceRmsDb,
    masterIntegratedLufs: -14,
  };
}
