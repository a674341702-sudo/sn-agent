/**
 * Normalize narration text before deciding whether per-shot TTS can safely
 * replace a full-story voice track. Punctuation and whitespace are editorial;
 * spoken words must still match exactly.
 */
export function normalizeNarrationForAlignment(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\p{P}\s]/gu, '');
}

export function narrationMatchesShotPlan(shotNarrations, fullNarration) {
  const lines = Array.isArray(shotNarrations)
    ? shotNarrations.map(line => String(line || '').trim())
    : [];
  if (!lines.length || lines.some(line => !line)) return false;
  const planned = normalizeNarrationForAlignment(lines.join(''));
  const full = normalizeNarrationForAlignment(fullNarration);
  return Boolean(planned && full && planned === full);
}
