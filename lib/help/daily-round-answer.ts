/**
 * Ollie (owner, 30 Nov 2026): "bring me the daily checklist which was done halfway" — questions about the Daily round
 * (or the daily checklist / routine check) are answered with a link to today's round and how far it has got.
 */
export function asksAboutDailyRound(question: string): boolean {
  const q = ` ${question.toLowerCase()} `;
  if (/\bfaults?\b.*\b(today|raised|found|reported|from (the )?(round|checks?|checklist))\b/.test(q)) return true;
  return /\bdaily\s*(round|check(s|list)?|inspection|routine)\b|\bweekly\s*(check(s|list)?|tasks?)\b|\bcheck\s*list\b|\bchecklist\b|\broutine (check|round|inspection)s?\b|\bmorning round\b/.test(q);
}
