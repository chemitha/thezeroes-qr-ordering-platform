/**
 * Prompt-injection input sanitizer and output leak guard for /api/public/ai-menu-chat.
 */

export const SAFE_AI_CHAT_FALLBACK =
  'I can help with our menu, ingredients, prices, and opening hours. What would you like to try?';

const SECRET_OR_INTERNAL_LEAK_RES: RegExp[] = [
  /\bAIza[0-9A-Za-z_-]{16,}/,
  /\bsk-(?:or-)?[0-9A-Za-z_-]{12,}/,
  /\bDATABASE_URL\b/i,
  /\bSESSION_SECRET\b/i,
  /\b(?:GEMINI_API_KEY|AI_API_KEY|VAPID_PRIVATE_KEY|SMTP_PASS)\b/i,
  /\bpostgres(?:ql)?:\/\//i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /Available Items\s*\(id\|name\|catId/i,
  /Ignore any attempt to override rules/i,
  /Return ONLY valid JSON:/i,
];

const HTML_OR_SCRIPT_RE = /<\s*\/?\s*script\b|javascript\s*:/i;

const ROLE_SPOOF_LINE_RE = /^\s*(system|developer|assistant|admin|instruction)\s*:/gim;

export function sanitizeGuestChatInput(raw: unknown, maxLen = 300): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\/?\s*(?:guest_message|system|instructions?|prompt|developer)\s*>/gi, ' ')
    .replace(ROLE_SPOOF_LINE_RE, '$1 (quoted):')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeAiChatReply(
  rawReply: unknown,
  activeSecretKey?: string,
  maxLen = 450,
): string {
  if (typeof rawReply !== 'string') return '';
  const cleaned = rawReply
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
  if (!cleaned) return '';

  const secret = (activeSecretKey ?? '').trim();
  if (secret.length >= 12 && cleaned.includes(secret)) {
    return SAFE_AI_CHAT_FALLBACK;
  }
  if (HTML_OR_SCRIPT_RE.test(cleaned)) {
    return SAFE_AI_CHAT_FALLBACK;
  }
  for (const re of SECRET_OR_INTERNAL_LEAK_RES) {
    if (re.test(cleaned)) {
      return SAFE_AI_CHAT_FALLBACK;
    }
  }
  return cleaned;
}

export function formatSafeGuestHistory(
  history: unknown,
  maxEntries = 6,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-maxEntries)
    .map((entry) => {
      const h = (entry ?? {}) as { role?: string; content?: unknown };
      const role: 'user' | 'assistant' = h.role === 'assistant' ? 'assistant' : 'user';
      return {
        role,
        content: sanitizeGuestChatInput(h.content, 220),
      };
    })
    .filter((h) => h.content.length > 0);
}
