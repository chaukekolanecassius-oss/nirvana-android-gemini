// Pure rules deciding which emails are "special" enough for Nirvana to call about.
export type EmailWatchRules = { senders: string[]; keywords: string[]; gmailImportant: boolean };
export type WatchableEmail = { id: string; from: string; subject: string; snippet: string; important: boolean };

export function parseList(text: string): string[] {
  return text.split(/[,\n]/).map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 50);
}

/** Returns why an email is special, or null. Senders match by address or name fragment; keywords by subject/preview. */
export function specialReason(email: WatchableEmail, rules: EmailWatchRules): string | null {
  const from = email.from.toLowerCase();
  const sender = rules.senders.find(s => s && from.includes(s.toLowerCase()));
  if (sender) return `from ${sender}`;
  const text = `${email.subject} ${email.snippet}`.toLowerCase();
  const keyword = rules.keywords.find(k => k && text.includes(k.toLowerCase()));
  if (keyword) return `mentions “${keyword}”`;
  if (rules.gmailImportant && email.important) return "marked important by Gmail";
  return null;
}

export function senderName(from: string) {
  return from.replace(/<.*>/, "").replace(/"/g, "").trim() || from;
}
