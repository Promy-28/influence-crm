const PROVIDER = /\b(OpenAI|Apify|Supabase|FARM)\b\D{0,12}(\d{3})\b/;
const SECRETISH = /sk-|sk_|bearer|token|secret|api[_ -]?key/i;

export function scrub(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_*.-]+/g, "[redacted]").replace(/bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 200);
}

export function shortReason(raw: string, provider: "OpenAI" | "Apify" | "Sheet"): string {
  const text = raw.replace(/^\d{4}-\d{2}-\d{2}:\s*/, "");
  const m = PROVIDER.exec(text);
  if (m) return `${m[1]} ${m[2]}`;
  if (/budget|reserve|limit/i.test(text) && !SECRETISH.test(text)) return `${provider} refused: budget`;
  if (/^[\w ]{1,60}$/.test(text) && !SECRETISH.test(text)) return text;
  return `${provider} unavailable`;
}
