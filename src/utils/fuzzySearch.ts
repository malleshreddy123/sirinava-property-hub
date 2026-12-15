export function normalizeSearchText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function tokenizeSearchWords(value: string): string[] {
  return normalizeSearchText(value).match(/[a-z0-9]+/g) || [];
}

function collapseRepeatedChars(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

function charOverlapRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of a) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let shared = 0;
  for (const ch of b) {
    const c = counts.get(ch) || 0;
    if (c > 0) {
      shared += 1;
      counts.set(ch, c - 1);
    }
  }
  return shared / maxLen;
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance.
 * Treats adjacent character transpositions as distance 1.
 */
export function damerauLevenshteinDistance(a: string, b: string): number {
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0)
  );

  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }

  return dp[lenA][lenB];
}

/**
 * Returns a match score in [0, 1] between a single normalized query token and a target word.
 * Supports prefixes ("kokap" -> "kokapet"), single/double typos ("kokapat" -> "kokapet"),
 * and repeated/miskeyed letters ("lokaapet" -> "kokapet").
 */
export function fuzzyWordMatchScore(queryTokenRaw: string, targetWordRaw: string): number {
  const q = normalizeSearchText(queryTokenRaw).replace(/[^a-z0-9]/g, '');
  const t = normalizeSearchText(targetWordRaw).replace(/[^a-z0-9]/g, '');
  if (!q || !t) return 0;

  if (q === t) return 1.0;
  if (t.startsWith(q)) return 0.94;
  if (t.includes(q)) return 0.86;

  // Keep numeric tokens, BHK tags, and alphanumeric IDs (like RERA IDs) strict
  if (/\d/.test(q)) return 0;

  // Very short words (<=3 chars) require exact substring match to avoid noise
  if (q.length < 4 || t.length < 3) return 0;

  // Guard excessive length mismatch
  if (Math.abs(q.length - t.length) > 3 && !(t.length > q.length && q.length >= 5)) {
    return 0;
  }

  const collapsedQ = collapseRepeatedChars(q);
  const collapsedT = collapseRepeatedChars(t);

  // Full word comparison
  const rawDist = damerauLevenshteinDistance(q, t);
  const maxRawDist = q.length >= 9 ? 3 : q.length >= 6 ? 2 : 1;

  if (rawDist <= maxRawDist) {
    const overlap = charOverlapRatio(q, t);
    if (rawDist <= 1 || overlap >= 0.55) {
      const penalty = rawDist * 0.11;
      return Math.max(0.55, 0.84 - penalty);
    }
  }

  // Collapsed repeated-letter comparison (e.g. "lokaapet" -> "lokapet" vs "kokapet")
  const collapsedDist = damerauLevenshteinDistance(collapsedQ, collapsedT);
  const maxCollapsedDist = collapsedQ.length >= 8 ? 2 : 1;
  if (collapsedDist <= maxCollapsedDist) {
    const overlap = charOverlapRatio(collapsedQ, collapsedT);
    if (collapsedDist <= 1 || overlap >= 0.6) {
      const penalty = collapsedDist * 0.12;
      return Math.max(0.52, 0.82 - penalty);
    }
  }

  // Fuzzy prefix comparison for partial typed words with typos (e.g. "kokpa" -> "kokapet", "lokaap" -> "kokapet")
  if (q.length >= 5 && t.length > q.length) {
    const prefix = t.slice(0, q.length);
    const prefixDist = damerauLevenshteinDistance(q, prefix);
    if (prefixDist <= 1 && charOverlapRatio(q, prefix) >= 0.6) {
      return 0.72;
    }

    if (collapsedQ.length >= 5 && collapsedT.length > collapsedQ.length) {
      const cPrefix = collapsedT.slice(0, collapsedQ.length);
      const cPrefixDist = damerauLevenshteinDistance(collapsedQ, cPrefix);
      if (cPrefixDist <= 1 && charOverlapRatio(collapsedQ, cPrefix) >= 0.6) {
        return 0.68;
      }
    }
  }

  return 0;
}

/**
 * Extracts single words + adjacent joined word bigrams from arbitrary text
 * so multi-word names like "My Home" or "Financial District" also match joined queries.
 */
function buildTargetCandidates(haystackText: string): string[] {
  const words = tokenizeSearchWords(haystackText);
  if (words.length <= 1) return words;
  const candidates = [...words];
  for (let i = 0; i < words.length - 1; i += 1) {
    candidates.push(`${words[i]}${words[i + 1]}`);
  }
  return candidates;
}

/**
 * Returns the best fuzzy score [0, 1] for a single query token against a searchable text string.
 */
export function scoreFuzzyTokenInText(
  queryToken: string,
  haystackText: string,
  precomputedCandidates?: string[]
): number {
  const q = normalizeSearchText(queryToken);
  if (!q) return 1;

  const normalizedHay = normalizeSearchText(haystackText);
  if (normalizedHay.includes(q)) {
    // Check if it matches as a word start for slightly higher relevance
    const wordStartRe = new RegExp(`(?:^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    return wordStartRe.test(normalizedHay) ? 1.0 : 0.9;
  }

  const cleanToken = q.replace(/[^a-z0-9]/g, '');
  if (!cleanToken) return 0;

  const candidates = precomputedCandidates || buildTargetCandidates(normalizedHay);
  let best = 0;
  for (const cand of candidates) {
    const score = fuzzyWordMatchScore(cleanToken, cand);
    if (score > best) {
      best = score;
      if (best >= 0.99) break;
    }
  }
  return best;
}

/**
 * Checks if ALL whitespace-separated tokens in `query` match `haystackText`
 * (either directly or with typo tolerance), returning an aggregate relevance score [0, 1]
 * or `0` if any token fails to match.
 */
export function scoreFuzzyQueryAgainstText(query: string, haystackText: string): number {
  const tokens = tokenizeSearchWords(query);
  if (tokens.length === 0) return 1;

  const normalizedHay = normalizeSearchText(haystackText);
  if (!normalizedHay) return 0;

  // Fast exact full-query substring shortcut
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery && normalizedHay.includes(normalizedQuery)) {
    return normalizedHay.startsWith(normalizedQuery) ? 1.0 : 0.96;
  }

  const candidates = buildTargetCandidates(normalizedHay);
  let totalScore = 0;

  for (const token of tokens) {
    const tokenScore = scoreFuzzyTokenInText(token, normalizedHay, candidates);
    if (tokenScore <= 0) return 0;
    totalScore += tokenScore;
  }

  return totalScore / tokens.length;
}

export function fuzzyMatchesQuery(query: string, haystackText: string): boolean {
  return scoreFuzzyQueryAgainstText(query, haystackText) > 0;
}

/**
 * Finds the best fuzzy match for a single word/phrase token inside a list of known catalog labels
 * (such as localities, cities, or developer names). Useful for typo-tolerant query parsing.
 */
export function findBestFuzzyCatalogMatch(
  queryToken: string,
  catalogValues: string[],
  minScore = 0.6
): { value: string; score: number } | null {
  const clean = normalizeSearchText(queryToken).replace(/[^a-z0-9]/g, '');
  if (!clean || clean.length < 4 || /\d/.test(clean)) return null;

  let bestValue = '';
  let bestScore = 0;

  for (const candidate of catalogValues) {
    const score = scoreFuzzyQueryAgainstText(clean, candidate);
    if (score >= minScore && score > bestScore) {
      bestScore = score;
      bestValue = candidate;
    }
  }

  return bestValue ? { value: bestValue, score: bestScore } : null;
}
