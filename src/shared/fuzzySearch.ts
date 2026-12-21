/**
 * Lightweight zero-dependency fuzzy search helper for menu items (browser + server).
 * Handles typos ("koth", "kotu", "burgr", "coffe"), double-letter variants,
 * and ranks exact/prefix matches above fuzzy matches.
 */

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'what',
  'are',
  'any',
  'have',
  'show',
  'give',
  'find',
  'get',
  'items',
  'item',
  'food',
  'foods',
  'dish',
  'dishes',
  'menu',
  'under',
  'below',
  'less',
  'than',
  'lkr',
  'please',
  'can',
  'you',
  'want',
  'like',
  'some',
  'cheap',
  'cheaper',
  'best',
  'good',
  'something',
  'every',
  'many',
  'here',
  'there',
  'options',
  'option',
  'meant',
  'mean',
  'how',
  'all',
  'does',
  'your',
  'our',
  'little',
  'bit',
  'very',
  'really',
  'about',
  'available',
  'types',
  'type',
  'kinds',
  'kind',
]);

function collapseRepeats(s: string): string {
  return s.replace(/(.)\1+/g, '$1');
}

function normalizeToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

export function extractSearchTokens(rawQuery: string, dropStopWords = false): string[] {
  const norm = normalizeToken(rawQuery);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((t) => t.length > 0 && (!dropStopWords || (t.length >= 2 && !/^\d+$/.test(t) && !STOP_WORDS.has(t))));
}

function scoreSingleToken(token: string, fieldText: string, fieldTokens: string[]): number {
  if (!fieldText || !token) return 0;

  // Exact word or substring match
  if (fieldText.includes(token)) {
    if (fieldTokens.some((ft) => ft === token)) return 10;
    if (fieldTokens.some((ft) => ft.startsWith(token))) return 8;
    return token.length >= 3 ? 6 : 0;
  }

  // Only apply fuzzy matching on tokens of at least 3 characters
  if (token.length < 3) return 0;

  const collapsedToken = collapseRepeats(token);
  const maxDist = token.length <= 5 ? 1 : 2;

  let best = 0;
  for (const ft of fieldTokens) {
    if (ft.length < 3) continue;
    const collapsedFt = collapseRepeats(ft);

    // Double-letter tolerant substring match (e.g. "kotu" -> "kottu", "koth" -> "koththu")
    if (collapsedToken.length >= 3 && collapsedFt.includes(collapsedToken)) {
      best = Math.max(best, 8);
      continue;
    }

    // Require comparable word lengths so "koththu" never matches "hot" or "the"
    const maxLen = Math.max(token.length, ft.length);
    const minLen = Math.min(token.length, ft.length);
    if (minLen / maxLen < 0.55) continue;

    // Full word edit distance (e.g. "koththu" vs "kottu" = 2 / 7 = 0.28 <= 0.4)
    const distCollapsed = levenshteinDistance(collapsedToken, collapsedFt, maxDist);
    const distFull = levenshteinDistance(token, ft, maxDist);
    const bestDist = Math.min(distFull, distCollapsed);
    if (bestDist <= maxDist && bestDist / Math.max(collapsedToken.length, collapsedFt.length) <= 0.4) {
      best = Math.max(best, bestDist === 0 ? 8 : bestDist === 1 ? 6 : 4);
      continue;
    }

    // Prefix typo match for partial typing (e.g. "koth" vs "kottu" prefix "kott")
    if (token.length >= 4 && ft.length >= token.length) {
      const prefix = ft.slice(0, token.length);
      const distPrefix = levenshteinDistance(token, prefix, 1);
      if (distPrefix <= 1) {
        best = Math.max(best, 5);
      }
    }
  }
  return best;
}

export interface SearchableMenuItem {
  name: string;
  nameSi?: string;
  description?: string;
  ingredients?: string[];
  dietaryTags?: string[];
}

export function fuzzyScoreMenuItem(
  item: SearchableMenuItem,
  tokens: string[],
): number {
  if (tokens.length === 0) return 0;
  const nameText = normalizeToken(item.name);
  const nameSiText = normalizeToken(item.nameSi ?? '');
  const descText = normalizeToken(item.description ?? '');
  const extraText = normalizeToken(
    [...(item.ingredients ?? []), ...(item.dietaryTags ?? [])].join(' '),
  );

  const nameTokens = nameText ? nameText.split(' ') : [];
  const nameSiTokens = nameSiText ? nameSiText.split(' ') : [];
  const descTokens = descText ? descText.split(' ') : [];
  const extraTokens = extraText ? extraText.split(' ') : [];

  let total = 0;
  for (const token of tokens) {
    const scoreName = scoreSingleToken(token, nameText, nameTokens) * 2.5;
    const scoreSi = scoreSingleToken(token, nameSiText, nameSiTokens) * 2.2;
    const scoreExtra = scoreSingleToken(token, extraText, extraTokens) * 1.5;
    const scoreDesc = scoreSingleToken(token, descText, descTokens);
    const bestForToken = Math.max(scoreName, scoreSi, scoreExtra, scoreDesc);
    if (bestForToken > 0) {
      total += bestForToken;
    }
  }
  return total;
}

export function fuzzyFilterMenuItems<T extends SearchableMenuItem>(
  items: T[],
  rawQuery: string,
  options?: { dropStopWords?: boolean },
): T[] {
  const tokens = extractSearchTokens(rawQuery, options?.dropStopWords ?? false);
  if (tokens.length === 0) return items;

  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    const score = fuzzyScoreMenuItem(item, tokens);
    if (score > 0) {
      scored.push({ item, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
