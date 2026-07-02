import { normalizePhrase, normalizeText } from "./text.js";

function findStartsWith(text, phrases) {
  return phrases
    .map(normalizePhrase)
    .filter(Boolean)
    .filter((phrase) => text.startsWith(phrase));
}

function findIncludes(text, phrases) {
  return phrases
    .map(normalizePhrase)
    .filter(Boolean)
    .filter((phrase) => text.includes(phrase));
}

export function evaluateMatch(input, filters) {
  const text = normalizeText(input.text).toLowerCase();
  const authorHeadline = normalizeText(input.authorHeadline).toLowerCase();

  const startsWithMatches = findStartsWith(text, filters.startsWithAny);
  const containsMatches = findIncludes(text, filters.containsAny);
  const authorHeadlineMatches = findIncludes(authorHeadline, filters.authorHeadlineContainsAny);
  const excludedMatches = findIncludes(text, filters.excludeIfContainsAny);

  const score =
    startsWithMatches.length * 2 + containsMatches.length + authorHeadlineMatches.length;
  const passes =
    excludedMatches.length === 0 &&
    score >= filters.minimumScore &&
    (startsWithMatches.length > 0 ||
      containsMatches.length > 0 ||
      authorHeadlineMatches.length > 0);

  return {
    passes,
    score,
    matchedTerms: [
      ...new Set([...startsWithMatches, ...containsMatches, ...authorHeadlineMatches])
    ],
    excludedTerms: excludedMatches
  };
}
