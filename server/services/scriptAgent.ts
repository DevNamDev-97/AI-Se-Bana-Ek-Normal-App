import { z } from 'zod';
import { ScriptDraftSchema, type ScriptDraft, type TopicCandidate } from '../../shared/schemas.ts';
import { callLlmJson } from './llmBridge.ts';
import { getStyleBlueprint, loadAppState, loadLearningMemory } from './stateStore.ts';

const RawScriptLlmSchema = z.object({
  verbalHook: z.string().min(8),
  visualHook: z.string().min(8),
  visualHookCallout: z.string().max(42),
  scriptWithEmotionTags: z.string().min(120),
  humorBeats: z
    .array(
      z.object({
        line: z.string(),
        visualGag: z.string(),
        hudSticker: z.string().max(36),
        suggestedSfx: z.string(),
      }),
    )
    .min(1)
    .max(3),
  youtubeMetadata: z.object({
    title: z.string().min(10).max(75),
    description: z.string().min(20),
    hashtags: z.array(z.string()).min(5).max(8),
    tags: z.array(z.string()).min(8).max(18),
    categoryId: z.enum(['27', '24']).default('27'),
  }),
});

export function stripEmotionTags(scriptWithTags: string): string {
  return scriptWithTags
    .replace(/\[(?:sighs|curious|gasps|laughs|tense|panicked|warmly|whispers|deadpan|excited)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateScriptGuard(scriptWithTags: string): {
  cleanText: string;
  wordCount: number;
  charCount: number;
  estimatedDurationSec: number;
  valid: boolean;
  issues: string[];
} {
  const cleanText = stripEmotionTags(scriptWithTags);
  const words = cleanText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const charCount = cleanText.length;
  const estimatedDurationSec = Math.round((wordCount / 2.15) * 10) / 10;

  const issues: string[] = [];
  if (wordCount < 80) issues.push(`Too short: ${wordCount} words (min 80 words for >=35s Short).`);
  if (wordCount > 155) issues.push(`Too long: ${wordCount} words (max 155 words to stay <=70s).`);
  if (charCount > 850) issues.push(`Exceeds ElevenLabs credit-saver 850-char hard cap (${charCount} chars).`);
  if (estimatedDurationSec < 35) issues.push(`Estimated duration ${estimatedDurationSec}s is under 35.0s minimum.`);
  if (estimatedDurationSec > 70) issues.push(`Estimated duration ${estimatedDurationSec}s exceeds 70.0s maximum.`);

  return {
    cleanText,
    wordCount,
    charCount,
    estimatedDurationSec,
    valid: issues.length === 0,
    issues,
  };
}

export async function generateGuardedScript(params: {
  candidate: TopicCandidate;
  customNotes?: string;
}): Promise<{ draft: ScriptDraft; providerUsed: string }> {
  const state = loadAppState();
  const memory = loadLearningMemory();
  const blueprint = getStyleBlueprint(state.settings.activeStyleBlueprintId);

  let correctionHint = '';
  let lastProvider = '';

  for (let pass = 1; pass <= 3; pass++) {
    const llmRes = await callLlmJson({
      taskName: `script_agent_pass_${pass}`,
      systemPrompt: `You are a master YouTube Shorts Scriptwriter engineering 100%+ Average View Percentage explainer Shorts (42-50 seconds, 105-130 spoken words, clean text <= 820 chars).

STRICT ANTI-CLONING RULE:
- Write 100% original copy strictly from the user's current topic. NEVER reuse plots, jokes, catchphrases, or props from any reference video or unrelated topic.

MANDATORY 7-BEAT RETENTION ARC (NON-NEGOTIABLE):
1. **Beat 1 — Pattern-Interrupt Hook (0.0–3.2s, 8–14 words):** Immediate visual paradox or curiosity gap. ZERO "Hey guys", "Did you know", or slow intros.
2. **Beat 2 — Common Myth / Assumption (3.2–7.0s):** State what most people wrongly assume happens.
3. **Beat 3 — Sharp Contradiction Snap (7.0–9.0s, 1–4 words):** Punchy standalone negation sentence like "Wrong." or "Not even close." or "Here is why."
4. **Beats 4–7 — 3 to 4 Step-by-Step Visual Mechanisms (9.0–25.0s):** Concrete physical cause-and-effect sentences that translate directly into 3D cutaways, force vectors, gears, layers, or scale comparisons. Every sentence MUST describe something visually drawable in 3D!
5. **Beat 8 — Real-World Escalation / Consequence (25.0–32.0s):** Show the dramatic stakes or real-world impact if this mechanism failed or scaled up.
6. **Beat 9 — Deadpan / Comedic Pattern Break (32.0–35.0s):** One dry, copyright-free dad joke or deadpan punchline for an expressive character reaction beat.
7. **Beat 10 — Payoff & Seamless Loop Outro (35.0–45.0s):** Satisfying final answer whose closing phrase flows smoothly right back into Beat 1 for instant rewatches.

HARD TECHNICAL BOUNDS:
- Target 105–130 spoken words (hard bounds: 85–145 words), clean spoken text <= 820 chars (hard cap 850 chars).
- Keep sentences short, punchy, and visually concrete. Include natural emotion tags where helpful: [curious], [sighs], [gasps], [laughs], [tense], [deadpan], [warmly].
Output STRICT JSON only.`,
      userPrompt: `Topic: ${params.candidate.topic}
Angle: ${params.candidate.angle}
Verbal Hook Seed: ${params.candidate.verbalHook}
Visual Hook Seed: ${params.candidate.visualHook}
Visual Hook Callout: ${params.candidate.visualHookCallout}
Meme/Dad-Joke Seed: ${params.candidate.dadJokePunchline} (${params.candidate.memeBeatIdea})
${params.customNotes ? `Creator Manual Notes: ${params.customNotes}` : ''}

SELF-LEARNING CORRECTIONS TO APPLY:
${memory.nextVideoCorrections.length > 0 ? memory.nextVideoCorrections.join('\n') : 'Keep sentences punchy, visually literal, and fast-paced with a sharp 1-3 word contradiction snap around second 7.'}

STYLE BLUEPRINT NARRATIVE DNA (Pacing & Craft ONLY):
${blueprint ? JSON.stringify(blueprint.hookAndNarrativeDNA) : 'Pattern-interrupt hook -> Myth -> Sharp Contradiction -> 3-4 Visual Mechanism steps -> Escalation -> Deadpan Break -> Seamless Loop Payoff.'}

${correctionHint ? `PREVIOUS DRAFT FAILED CREDIT-SAVER GUARD — FIX IMMEDIATELY:\n${correctionHint}` : ''}

Return STRICT JSON:
{
  "verbalHook": "exact first sentence (8-14 words, immediate visual paradox)",
  "visualHook": "exact opening 3-second concrete 3D visual action description",
  "visualHookCallout": "2-3 UPPERCASE WORDS MAX",
  "scriptWithEmotionTags": "Full spoken script following the 7-beat retention arc with [curious]/[gasps]/[deadpan]/[tense]/[warmly] tags, 105-130 words, <= 820 chars clean.",
  "humorBeats": [
    {
      "line": "exact deadpan or comedic line from the script",
      "visualGag": "tight deadpan blink / skeptical eyebrow raise / zoom punch",
      "hudSticker": "2-3 UPPERCASE WORDS",
      "suggestedSfx": "vine_boom"
    }
  ],
  "youtubeMetadata": {
    "title": "Curiosity title <= 55 chars #Shorts",
    "description": "2-line punchy description with curiosity CTA.",
    "hashtags": ["#Shorts", "#WhatIf", "#Animation", "#Facts", "#Science", "#Explained"],
    "tags": ["shorts", "animation", "what if", "explained", "facts", "science", "comedy", "educational", "curiosity", "3d"],
    "categoryId": "${state.settings.defaultCategoryId}"
  }
}`,
      preprocess: (raw) => {
        if (!raw || typeof raw !== 'object') return raw;
        const obj = raw as Record<string, unknown>;
        const meta = (obj.youtubeMetadata && typeof obj.youtubeMetadata === 'object'
          ? obj.youtubeMetadata
          : {}) as Record<string, unknown>;
        const defaultHashtags = ['#Shorts', '#WhatIf', '#Animation', '#Facts', '#Curiosity', '#Explained'];
        const rawHashtags = Array.isArray(meta.hashtags) ? meta.hashtags.map(String).filter(Boolean) : [];
        const mergedHashtags = Array.from(new Set([...rawHashtags, ...defaultHashtags])).slice(0, 7);
        const defaultTags = ['shorts', 'animation', 'what if', 'explained', 'facts', 'curiosity', 'comedy', 'educational', 'story'];
        const rawTags = Array.isArray(meta.tags) ? meta.tags.map(String).filter(Boolean) : [];
        const mergedTags = Array.from(new Set([...rawTags, ...defaultTags])).slice(0, 15);
        const rawBeats = Array.isArray(obj.humorBeats) ? obj.humorBeats : [];
        const humorBeats = (rawBeats.length > 0
          ? rawBeats.slice(0, 3)
          : [
              {
                line: params.candidate.dadJokePunchline || 'Plot twist: gravity had other plans.',
                visualGag: 'Deadpan zoom on bean-head blinking slowly',
                hudSticker: 'WAIT A SECOND',
                suggestedSfx: 'vine_boom',
              },
            ]
        ).map((b) => {
          const beat = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
          return {
            line: String(beat.line || params.candidate.dadJokePunchline || ''),
            visualGag: String(beat.visualGag || 'Deadpan reaction zoom'),
            hudSticker: String(beat.hudSticker || 'WAIT FOR IT').slice(0, 36),
            suggestedSfx: String(beat.suggestedSfx || 'vine_boom'),
          };
        });
        const cat = String(meta.categoryId || state.settings.defaultCategoryId || '27');
        return {
          ...obj,
          verbalHook: String(obj.verbalHook || params.candidate.verbalHook || '').trim(),
          visualHook: String(obj.visualHook || params.candidate.visualHook || '').trim(),
          visualHookCallout: String(obj.visualHookCallout || params.candidate.visualHookCallout || 'WATCH THIS').trim().slice(0, 42),
          scriptWithEmotionTags: String(obj.scriptWithEmotionTags || '').trim(),
          humorBeats,
          youtubeMetadata: {
            title: String(meta.title || `${params.candidate.topic.slice(0, 55)} #Shorts`).trim().slice(0, 75),
            description: String(meta.description || `${params.candidate.verbalHook} Subscribe for daily animated curiosity Shorts.`).trim(),
            hashtags: mergedHashtags,
            tags: mergedTags,
            categoryId: cat === '24' ? '24' : '27',
          },
        };
      },
      schema: RawScriptLlmSchema,
    });

    lastProvider = `${llmRes.providerUsed}/${llmRes.modelUsed}`;
    const guard = validateScriptGuard(llmRes.data.scriptWithEmotionTags);

    if (guard.valid || pass === 3) {
      let finalScriptTagged = llmRes.data.scriptWithEmotionTags;
      let finalGuard = guard;

      // Hard deterministic trim safety net if LLM still exceeded 850 chars on final pass
      if (finalGuard.charCount > 850) {
        const sentences = finalScriptTagged.match(/[^.!?]+[.!?]+/g) || [finalScriptTagged];
        let trimmed = '';
        for (const s of sentences) {
          if (stripEmotionTags(`${trimmed} ${s}`).length <= 835) {
            trimmed = `${trimmed} ${s}`.trim();
          } else {
            break;
          }
        }
        if (trimmed.length > 200) {
          finalScriptTagged = trimmed;
          finalGuard = validateScriptGuard(finalScriptTagged);
        }
      }

      const titleWithShorts = llmRes.data.youtubeMetadata.title.includes('#Shorts')
        ? llmRes.data.youtubeMetadata.title.slice(0, 72)
        : `${llmRes.data.youtubeMetadata.title.slice(0, 58)} #Shorts`;

      const draft: ScriptDraft = ScriptDraftSchema.parse({
        topic: params.candidate.topic,
        verbalHook: llmRes.data.verbalHook,
        visualHook: llmRes.data.visualHook,
        visualHookCallout: llmRes.data.visualHookCallout,
        scriptWithEmotionTags: finalScriptTagged,
        cleanSpokenScript: finalGuard.cleanText,
        wordCount: finalGuard.wordCount,
        charCount: finalGuard.charCount,
        estimatedDurationSec: finalGuard.estimatedDurationSec,
        humorBeats: llmRes.data.humorBeats,
        youtubeMetadata: {
          ...llmRes.data.youtubeMetadata,
          title: titleWithShorts,
          defaultLanguage: state.settings.defaultLanguage || 'en',
        },
      });

      return { draft, providerUsed: lastProvider };
    }

    correctionHint = guard.issues.join('\n');
  }

  throw new Error('Failed to generate guarded script.');
}
