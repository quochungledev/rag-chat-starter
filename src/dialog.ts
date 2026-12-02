import { tokenize } from "./text.ts";

/**
 * Multi-turn dialogue helper.
 *
 * A support copilot is asked follow-ups, not isolated questions: "what about
 * Team?", "and monthly?", "does it include SSO?". Those fragments have no
 * subject of their own, so retrieving on the raw text returns noise.
 *
 * The fix here is deliberately deterministic instead of another model call:
 * detect the follow-up shape, then fuse it with the previous *standalone*
 * question so retrieval sees both the old intent and the new constraint. No
 * extra latency, no API cost, and it is unit-testable. `evaluation.ts` measures
 * naive follow-up retrieval against the fused query on a fixed suite.
 */

export interface DialogueTurn {
  /** What the user typed. */
  question: string;
  /** The self-contained query that was actually retrieved. */
  standalone: string;
}

export interface ResolvedQuery {
  query: string;
  rewritten: boolean;
  reason: string;
}

const FOLLOW_UP_CUE =
  /^(and|also|then|so|but|ok(?:ay)?|what about|how about|what if|same (?:for|with|as)|what else|anything else|does (?:it|that|this)|do (?:they|you)|is (?:it|that|this|there)|are (?:they|there)|can (?:it|i|we|you)|could (?:it|i|we|you)|will (?:it|they)|would (?:it|that)|why|how (?:much|long|many|often)|when|where|who|which one)\b/i;

const ANAPHOR = /\b(it|its|they|them|their|those|these|that|this|same)\b/i;

/** A self-contained yes/no question that opens its own topic ("do you offer X?"). */
const STANDALONE_CUE = /^(is|are) there\b|^do you (offer|have|sell|support|provide)\b|^does .+ (offer|support|have)\b/i;

/** Follow-up scaffolding that should not count as a topic word. */
const SCAFFOLD = new Set(["about", "same", "else", "more", "again", "also", "then", "okay", "ok", "one", "ones"]);

/** Keep the fused query short enough that the earlier turn does not dominate BM25. */
const MAX_QUERY_CHARS = 320;
const MAX_HISTORY_TURNS = 6;

export function fuse(previous: string, followUp: string): string {
  const head = previous.replace(/[?.!\s]+$/, "").trim();
  const tail = followUp.replace(/\s+/g, " ").trim();
  // Join with a period when the older turn lost its punctuation, so the fused
  // query reads as "…refund. And monthly?" in the "interpreted as" chip.
  const merged = head + (/[.!?]$/.test(head) ? " " : ". ") + tail;
  if (merged.length <= MAX_QUERY_CHARS) return merged;
  // Drop words from the front of the older turn, never from the new one.
  const keep = MAX_QUERY_CHARS - tail.length - 2;
  return head.slice(Math.max(0, head.length - keep)).trim() + ". " + tail;
}

/**
 * Resolve `message` against the conversation so far.
 *
 * Rewrites when the message is a follow-up cue ("what about …"), a short
 * fragment (<= 5 words), or an anaphoric question ("does it include SSO?").
 * A long, self-contained question always wins — that is how a user changes
 * topic without saying "new topic".
 */
export function contentTerms(text: string): string[] {
  return tokenize(text).filter((term) => !SCAFFOLD.has(term));
}

/**
 * Post-retrieval check for a rewritten turn: the *new* constraint has to appear
 * somewhere in the evidence, otherwise fusion produced a well-scored answer to
 * the previous question. This is what refuses "what about a mobile app?" after
 * a refund question even though the fused query retrieves refund chunks
 * confidently.
 */
export function followUpSupported(message: string, chunkTexts: string[]): boolean {
  const terms = contentTerms(message);
  if (terms.length === 0) return true;
  const present = new Set(tokenize(chunkTexts.join(" ")));
  return terms.some((term) => present.has(term));
}

/**
 * @param knownTerms optional corpus vocabulary. When provided, a follow-up that
 *   introduces only words the index has never seen is treated as a topic change
 *   instead of being fused with the previous turn — that guard is what stops
 *   "what about a mobile app?" from being answered with the refund policy.
 */
export function resolveFollowUp(
  message: string,
  history: DialogueTurn[],
  knownTerms?: ReadonlySet<string>,
): ResolvedQuery {
  const question = message.replace(/\s+/g, " ").trim();
  if (question.length === 0) return { query: question, rewritten: false, reason: "empty" };

  const recent = history.slice(-MAX_HISTORY_TURNS);
  const previous = recent[recent.length - 1];
  if (!previous || !previous.standalone.trim()) {
    return { query: question, rewritten: false, reason: "first turn" };
  }

  const words = question.split(" ").filter(Boolean);
  const cue = FOLLOW_UP_CUE.test(question);
  const anaphora = words.length <= 14 && ANAPHOR.test(question);
  const short = words.length <= 5;

  if (STANDALONE_CUE.test(question)) {
    return { query: question, rewritten: false, reason: "standalone yes/no question" };
  }
  if (!cue && !anaphora && !short) {
    return { query: question, rewritten: false, reason: "standalone question" };
  }
  if (!anaphora && words.length > 12) {
    // A long question that happens to open with a cue word ("how much … for a
    // team of twenty people") is a fresh question, not a follow-up fragment.
    return { query: question, rewritten: false, reason: "standalone question" };
  }

  const terms = contentTerms(question);
  if (knownTerms && terms.length > 0 && terms.every((term) => !knownTerms.has(term))) {
    return { query: question, rewritten: false, reason: "new topic (no known terms)" };
  }

  const reason = cue ? "follow-up cue" : anaphora ? "pronoun reference" : "short follow-up";
  return { query: fuse(previous.standalone, question), rewritten: true, reason };
}
