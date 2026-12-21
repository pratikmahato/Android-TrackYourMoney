/** A bank SMS read on the phone, before it goes into the inbox. */
export type PhoneSms = { body: string; sender: string; receivedAt: number };

/**
 * Messages worth adding from the phone's history: not already in the inbox, and each text once.
 * Oldest first, so the inbox keeps the order they arrived in.
 */
export function newMessages(found: PhoneSms[], known: Set<string>): PhoneSms[] {
  const seen = new Set(known);
  const fresh: PhoneSms[] = [];
  for (const sms of [...found].sort((a, b) => a.receivedAt - b.receivedAt)) {
    const body = sms.body.trim();
    if (!body || seen.has(body)) continue;
    seen.add(body);
    fresh.push({ ...sms, body });
  }
  return fresh;
}
