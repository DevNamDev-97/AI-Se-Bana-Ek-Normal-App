import { google } from 'googleapis';
import { isVerificationChallengeError, triggerVerificationFreeze } from './captchaGuard.ts';
import { loadLearningMemory, saveLearningMemory } from './stateStore.ts';
import { getAuthenticatedYouTubeClient } from './youtubeService.ts';

export interface MinedComment {
  author: string;
  text: string;
  likeCount: number;
  publishedAt: string;
  isQuestion: boolean;
  fromVideoId: string;
}

const SPAM_PATTERNS = [
  /https?:\/\//i,
  /www\./i,
  /bit\.ly|t\.me|whatsapp|telegram/i,
  /check out my channel|sub for sub|sub4sub|subscribe to me/i,
  /free money|crypto|forex|dm me/i,
];

const QUESTION_PATTERNS = [
  /\?/,
  /^(what|how|why|can you|could you|do|does|would|will)\b/i,
  /make a video (about|on)/i,
  /explain (how|why|what)/i,
];

function isCleanComment(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 6 || trimmed.length > 500) return false;
  if (SPAM_PATTERNS.some((re) => re.test(trimmed))) return false;
  return true;
}

/**
 * STRICT READ-ONLY COMMENT INTELLIGENCE AGENT
 * Uses ONLY commentThreads.list (youtube.readonly scope).
 * NEVER calls comments.insert, comments.markAsSpam, or any write/like endpoint.
 */
export async function readVideoCommentsReadOnly(
  videoId: string,
  maxResults = 40,
): Promise<MinedComment[]> {
  try {
    const auth = await getAuthenticatedYouTubeClient();
    const youtube = google.youtube({ version: 'v3', auth });

    const res = await youtube.commentThreads.list({
      part: ['snippet'],
      videoId,
      maxResults,
      order: 'relevance',
      textFormat: 'plainText',
    });

    const items = res.data.items || [];
    const results: MinedComment[] = [];

    for (const item of items) {
      const top = item.snippet?.topLevelComment?.snippet;
      if (!top?.textDisplay) continue;
      const text = top.textDisplay.trim();
      if (!isCleanComment(text)) continue;

      const isQuestion = QUESTION_PATTERNS.some((re) => re.test(text));
      results.push({
        author: top.authorDisplayName || 'Viewer',
        text,
        likeCount: Number(top.likeCount || 0),
        publishedAt: top.publishedAt || new Date().toISOString(),
        isQuestion,
        fromVideoId: videoId,
      });
    }

    // Store mined unanswered questions into learning memory for curiosityTopicAgent
    if (results.length > 0) {
      const memory = loadLearningMemory();
      const existingQuestions = new Set(
        memory.minedViewerQuestions.map((q) => q.question.toLowerCase()),
      );
      for (const c of results) {
        if (c.isQuestion && !existingQuestions.has(c.text.toLowerCase())) {
          memory.minedViewerQuestions.unshift({
            question: c.text,
            fromVideoId: videoId,
            author: c.author,
            used: false,
            minedAt: new Date().toISOString(),
          });
          existingQuestions.add(c.text.toLowerCase());
        }
      }
      memory.minedViewerQuestions = memory.minedViewerQuestions.slice(0, 60);
      saveLearningMemory(memory);
    }

    return results;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Comments disabled on a video is not a fatal error
    if (/commentsDisabled/i.test(msg)) {
      return [];
    }
    if (isVerificationChallengeError(err)) {
      triggerVerificationFreeze({
        provider: 'YouTube Read-Only Comment Reader',
        reason: msg,
        interruptedStage: 'readVideoCommentsReadOnly',
      });
    }
    throw err;
  }
}
