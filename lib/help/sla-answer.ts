/** Ollie (owner, 29 Nov 2026): does the question ask for the SLA times? */
export function asksAboutSla(question: string): boolean {
  return /\bslas?\b|\bservice level|\bresponse times?\b|\b(fix|repair|attendance|acknowledge?ment) times?\b|\bhow (fast|quickly|soon) (must|should|do) we\b|\bturn ?around time\b|\bkpi\b/i.test(question);
}
