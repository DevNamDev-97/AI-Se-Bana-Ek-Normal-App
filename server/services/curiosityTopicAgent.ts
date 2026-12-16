import { z } from 'zod';
import { TopicCandidateSchema, type TopicCandidate } from '../../shared/schemas.ts';
import { callLlmJson } from './llmBridge.ts';
import {
  getStyleBlueprint,
  isTopicDuplicate,
  loadAppState,
  loadLearningMemory,
  loadTopicHistory,
} from './stateStore.ts';

const TopicBatchSchema = z.object({
  candidates: z.array(TopicCandidateSchema).min(5).max(12),
});

export async function generateCuriosityTopics(params?: {
  nicheFocus?: string;
  excludeTopics?: string[];
  count?: number;
}): Promise<{ candidates: TopicCandidate[]; providerUsed: string }> {
  const state = loadAppState();
  const memory = loadLearningMemory();
  const blueprint = getStyleBlueprint(state.settings.activeStyleBlueprintId);
  const history = loadTopicHistory().slice(-40).map((h) => h.topic);
  const allExcluded = [...history, ...(params?.excludeTopics || [])];
  const unusedViewerQuestions = memory.minedViewerQuestions
    .filter((q) => !q.used)
    .slice(0, 8)
    .map((q) => q.question);

  const requestedCount = params?.count || 10;

  const llmRes = await callLlmJson({
    taskName: 'curiosity_topic_and_dual_hook_engine',
    systemPrompt: `You are a viral YouTube Shorts Creative Director and Retention Strategist specializing in high-retention animated "What happens if... / How does... / Why do..." curiosity explainer Shorts.
CRITICAL RULE — STYLE ONLY, NEVER COPY SAMPLE CONTENT:
- Clone ONLY the editing rhythm, visual hook punch, pacing, and storytelling style from any reference sample blueprint — NEVER copy its story plot, characters, village setting, or props. Every topic must be 100% original and fresh!
Every candidate MUST feature:
1. A gripping "What / How / Why" curiosity premise that is intensely VISUAL (viewers watching on mute can immediately follow concrete objects, diagrams, and reactions in 3D!).
2. Dual-Layer Hook:
   - verbalHook: Immediate paradox/curiosity in 8-12 words (zero slow intros like "Hey guys" or "Today we will").
   - visualHook: Specific mid-action opening frame (Frames 0-90) centered on a clear literal 3D hero prop/metaphor.
   - visualHookCallout: <= 5 words crisp upper-safe curiosity banner text.
3. Copyright-Free Humor Layer: 1 relatable dad joke or dry self-aware meme punchline that fits naturally.
Output STRICT JSON only.`,
    userPrompt: `Generate ${requestedCount} completely UNIQUE, original, non-duplicate YouTube Shorts storyline candidates across varied real-world topics (everyday psychology, clever engineering, hidden economics, mind-blowing science, "What if" thought experiments).

${params?.nicheFocus ? `User requested niche/angle focus: ${params.nicheFocus}` : 'Blend everyday economics, wild physics "What if" thought experiments, hidden psychology, and clever visual explainers.'}

MANDATORY SELF-LEARNING CORRECTIONS FROM PAST VIDEOS (APPLY ALL):
${memory.nextVideoCorrections.length > 0 ? memory.nextVideoCorrections.map((c, i) => `${i + 1}. ${c}`).join('\n') : 'None yet — enforce crisp 0-3s visual hook, escalating visual storytelling, and high-rewatch twist.'}

PROVEN HOOK LESSONS:
${memory.hookLessons.length > 0 ? memory.hookLessons.join(' | ') : 'Open mid-action with an instant literal visual metaphor and paradox.'}

UNANSWERED VIEWER QUESTIONS MINED FROM COMMENTS (turn strong ones into candidates):
${unusedViewerQuestions.length > 0 ? unusedViewerQuestions.join('\n') : 'None mined yet.'}

ACTIVE SAMPLE STYLE BLUEPRINT (COPY ONLY PACING, HOOK STRUCTURE & VISUAL ENERGY — NEVER THE SAMPLE STORY PLOT):
${blueprint ? JSON.stringify({ hookDNA: blueprint.hookAndNarrativeDNA, atmosphere: blueprint.visualDNA.atmosphere, rhythm: blueprint.editingRhythm }) : 'Fast-cut, high-contrast 2D/3D animated explainer style with crisp visual hooks every 2.5-4s.'}

STRICTLY DO NOT DUPLICATE OR CLOSELY REPEAT ANY OF THESE PREVIOUS/BATCH TOPICS:
${allExcluded.length > 0 ? allExcluded.join('\n') : 'None yet.'}

Return STRICT JSON:
{
  "candidates": [
    {
      "id": "cand_1",
      "topic": "<100% original curiosity question>",
      "angle": "why",
      "verbalHook": "<8-12 word immediate curiosity paradox>",
      "visualHook": "<Exact literal 3D visual object/scene action for frames 0-90>",
      "visualHookCallout": "<MAX 4 WORDS BANNER>",
      "memeBeatIdea": "<Specific visual gag reaction>",
      "dadJokePunchline": "<Short punchy dry humor line>",
      "estimatedRetentionReason": "<Why viewers stay to the twist and rewatch>"
    }
  ]
}`,
    preprocess: (raw) => {
      const list = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).candidates)
          ? ((raw as Record<string, unknown>).candidates as unknown[])
          : null;
      if (!list) return raw;
      const candidates = list.slice(0, 12).map((item, idx) => {
        const c = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const angRaw = String(c.angle || 'why').toLowerCase();
        const angle = angRaw.includes('what') ? 'what' : angRaw.includes('how') ? 'how' : 'why';
        return {
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `cand_${idx + 1}`,
          topic: String(c.topic || '').trim(),
          angle,
          verbalHook: String(c.verbalHook || '').trim(),
          visualHook: String(c.visualHook || '').trim(),
          visualHookCallout: String(c.visualHookCallout || 'WATCH THIS').trim().slice(0, 48),
          memeBeatIdea: String(c.memeBeatIdea || 'Deadpan reaction zoom').trim(),
          dadJokePunchline: String(c.dadJokePunchline || '').trim(),
          ...(typeof c.sourceViewerQuestion === 'string' ? { sourceViewerQuestion: c.sourceViewerQuestion } : {}),
          estimatedRetentionReason: String(c.estimatedRetentionReason || 'High curiosity gap and visual payoff').trim(),
        };
      });
      return { candidates };
    },
    schema: TopicBatchSchema,
  });

  // Strict server-side deduplication filter
  const deduplicated: TopicCandidate[] = [];
  const seenLocal: string[] = [...(params?.excludeTopics || [])];

  for (const cand of llmRes.data.candidates) {
    if (!isTopicDuplicate(cand.topic, seenLocal)) {
      deduplicated.push(cand);
      seenLocal.push(cand.topic);
    }
  }

  return {
    candidates: deduplicated.length > 0 ? deduplicated : llmRes.data.candidates,
    providerUsed: `${llmRes.providerUsed}/${llmRes.modelUsed}`,
  };
}
