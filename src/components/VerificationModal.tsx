import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import type { CaptchaVerificationState } from '../../shared/schemas.ts';
import { apiJson } from '../lib/studioApi.ts';

function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const notes = [660, 880, 1100];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.26);
    });
  } catch {
    // Ignore autoplay restriction
  }
}

export function VerificationModal({
  verification,
  onResumed,
}: {
  verification: CaptchaVerificationState;
  onResumed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!verification.active) return;
    playAlertChime();
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('ShortsForge 2K Studio — Action Required', {
        body: verification.reason || 'Interactive OAuth or CAPTCHA verification required.',
      });
    }
  }, [verification.active, verification.reason]);

  if (!verification.active) return null;

  const handleOpenVerification = async () => {
    setErrMsg(null);
    try {
      let targetUrl = verification.authUrl;
      if (!targetUrl) {
        const out = await apiJson<{ url: string }>('/api/auth/url');
        targetUrl = out.url;
      }
      const popup = window.open(targetUrl, 'yt_oauth_verify', 'width=600,height=720');
      if (!popup) {
        setErrMsg('Popup was blocked by the browser. Please allow popups for this site.');
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not open verification URL');
    }
  };

  const handleResume = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await apiJson('/api/verification/resume', { method: 'POST' });
      onResumed();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to resume pipeline');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-amber-500/40 bg-[#121826] p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-amber-500/15 p-2.5 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="verify-modal-title" className="text-lg font-semibold text-white">
              Interactive Verification Required
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Pipeline cleanly frozen in <span className="font-mono text-amber-300">AWAITING_VERIFICATION</span>. All batch and stage progress is preserved.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-2 rounded-lg border border-slate-800 bg-[#0B0F17] p-4 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Provider</span>
            <span className="font-medium text-slate-100">{verification.provider || 'External Service'}</span>
          </div>
          {verification.interruptedStage && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-400">Paused Step</span>
              <span className="font-mono text-xs text-slate-200">{verification.interruptedStage}</span>
            </div>
          )}
          <div className="border-t border-slate-800 pt-2 text-xs text-amber-200/90">
            {verification.reason || 'Google OAuth2 re-authentication, 2FA, or CAPTCHA challenge detected.'}
          </div>
        </div>

        {errMsg && (
          <p className="mt-3 text-xs text-red-400" role="alert">
            {errMsg}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleOpenVerification}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-4 w-4" />
            Open Verification Window
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResume}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-4 w-4" />
            {busy ? 'Resuming...' : 'Verified — Resume Pipeline'}
          </button>
        </div>
      </div>
    </div>
  );
}
