import { loadAppState, loadBatchSession, saveBatchSession, updateAppState } from './stateStore.ts';

export interface VerificationTriggerPayload {
  reason: string;
  provider: string;
  authUrl?: string;
  interruptedStage?: string;
  details?: string;
}

const CHALLENGE_PATTERNS = [
  /invalid_grant/i,
  /interaction_required/i,
  /consent_required/i,
  /login_required/i,
  /captcha/i,
  /challenge_required/i,
  /2fa/i,
  /two-factor/i,
  /re-?authenticate/i,
  /unauthorized_client/i,
  /token has been expired or revoked/i,
  /security challenge/i,
];

export function isVerificationChallengeError(err: unknown): boolean {
  if (!err) return false;
  const text =
    err instanceof Error
      ? `${err.name} ${err.message} ${JSON.stringify((err as { response?: { data?: unknown; status?: number } }).response?.data || '')}`
      : String(err);

  const status =
    (err as { code?: number; status?: number; response?: { status?: number } })?.code ||
    (err as { status?: number })?.status ||
    (err as { response?: { status?: number } })?.response?.status;

  if (CHALLENGE_PATTERNS.some((re) => re.test(text))) {
    return true;
  }
  if (status === 403 && /forbidden|challenge|verify|account|security|bot|captcha/i.test(text)) {
    return true;
  }
  return false;
}

export function triggerVerificationFreeze(payload: VerificationTriggerPayload): void {
  const state = updateAppState((draft) => {
    draft.pipelineState = 'AWAITING_VERIFICATION';
    draft.verification = {
      active: true,
      reason: payload.reason,
      provider: payload.provider,
      authUrl: payload.authUrl,
      interruptedStage: payload.interruptedStage,
      details: payload.details,
      triggeredAt: new Date().toISOString(),
    };
  });

  if (state.activeBatchId) {
    const batch = loadBatchSession(state.activeBatchId);
    if (batch && batch.status === 'running') {
      batch.status = 'awaiting_verification';
      batch.logs.push({
        timestamp: new Date().toISOString(),
        level: 'warn',
        message: `Pipeline frozen for interactive verification (${payload.provider}): ${payload.reason}`,
      });
      saveBatchSession(batch);
    }
  }
}

export function clearVerificationFreeze(): { resumedBatchId: string | null } {
  const prevState = loadAppState();
  const activeBatchId = prevState.activeBatchId;

  updateAppState((draft) => {
    draft.verification = { active: false };
    if (draft.pipelineState === 'AWAITING_VERIFICATION') {
      draft.pipelineState = draft.operationMode === 'auto' ? 'RUNNING' : 'IDLE';
    }
  });

  if (activeBatchId) {
    const batch = loadBatchSession(activeBatchId);
    if (batch && batch.status === 'awaiting_verification') {
      batch.status = 'paused';
      batch.logs.push({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'User verified interactive challenge — ready to resume from exact interrupted step.',
      });
      saveBatchSession(batch);
    }
  }

  return { resumedBatchId: activeBatchId };
}
