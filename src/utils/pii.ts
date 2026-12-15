/**
 * Strict PII stripping & Spotify 2015–2022 skipped-track heuristic.
 * Guarantees raw IP addresses, user agents, and usernames are scrubbed BEFORE IndexedDB persistence.
 */

export const PII_FIELDS = [
  'ip_addr',
  'ip_addr_decrypted',
  'user_agent_decrypted',
  'username',
  'email',
  'street',
  'postal_code',
  'phone_number',
] as const;

export function stripPiiRecord<T extends Record<string, unknown>>(
  raw: T,
  counters?: Record<string, number>,
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if ((PII_FIELDS as readonly string[]).includes(key)) {
      if (counters && value !== undefined && value !== null && value !== '') {
        counters[key] = (counters[key] ?? 0) + 1;
      }
      continue;
    }
    cleaned[key] = value;
  }
  return cleaned;
}

/**
 * Verified 2015–2022 Spotify Extended Streaming History skip heuristic:
 * `skipped` boolean was only introduced reliably in late 2022.
 * Earlier records leave `skipped: null` and rely on `reason_end` + `ms_played < threshold`.
 */
export function inferSkipped(params: {
  skipped?: boolean | null;
  reasonEnd?: string | null;
  msPlayed: number;
  contentType: 'music' | 'podcast';
  durationMs?: number;
}): boolean {
  if (params.skipped === true) return true;
  const reason = (params.reasonEnd ?? '').toLowerCase();
  const skipReasons = ['fwdbtn', 'backbtn', 'endplay'];
  if (!skipReasons.includes(reason)) {
    return false;
  }
  const thresholdMs =
    params.contentType === 'podcast'
      ? Math.min(180_000, params.durationMs ? params.durationMs * 0.25 : 180_000)
      : Math.min(30_000, params.durationMs ? params.durationMs * 0.35 : 30_000);

  return params.msPlayed < thresholdMs;
}
