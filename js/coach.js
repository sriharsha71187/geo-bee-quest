/* GeoBee Quest — daily coach plan.
 * Rewritten each day by the coaching agent after it reviews the child's
 * progress (see COACHING.md). Pure data; every field is optional and the
 * app falls back to its own adaptive defaults when a field is absent.
 *
 *   focusTopics  topic ids that new material should favour (about half the time)
 *   tierFloor    {topicId: 1..5} never pick new facts easier than this
 *   tierCap      {topicId: 1..5} never pick new facts harder than this
 *   buzz.targetTier  1..5, the tossup level a buzzer round aims at
 *   buzz.regions     {region: weight}, >1 favours a region (asia, us, europe,
 *                    africa, latam, canada, oceania, world)
 *   target       {date: "YYYY-MM-DD", name}: the next competition. When the
 *                child's own bee date is empty or past, the app rolls it to this.
 *   mockShift    0..2, lifts every mock/exam question this many levels
 *   quest        {stretchTier 2..5, clueMin 1..5}: Nationals daily quest. Adventure
 *                rounds follow a fixed mix (2 warm-ups, 3 clue cards, 3 stretch,
 *                2 miss reviews per 10; see NATIONALS.md). Defaults apply whenever
 *                `target` is set; `quest: false` turns it off.
 *   note         one line for the parent, shown nowhere in the kid's UI
 */
window.GBQ_COACH = {
  updated: "2026-12-12",
  // Seattle regional (Dec 5): 2nd place in Third Grade & Younger, qualified for
  // Nationals and the 2028 International Geography Championships. Nationals:
  // May 27-31, 2027, Hyatt Regency Orlando. IAC's posted schedule puts the
  // National Geography Bee prelim blocks on Fri May 28 and Sat May 29 (block
  // assigned after registration closes), 2nd-grade-and-younger semis and
  // finals Sun May 30; aim at the first possible prelim day.
  target: { date: "2027-05-28", name: "Nationals in Orlando" },
  mockShift: 1,
  quest: { stretchTier: 4, clueMin: 4 },
  focusTopics: ["capitals", "worldphys", "worldmap", "regions", "landmarks"],
  tierFloor: { states: 4, usmap: 4, capitals: 2, worldmap: 2 },
  tierCap: {},
  buzz: { targetTier: 3, regions: { us: 1.4, oceania: 1.6, asia: 1.4, europe: 1.3, canada: 1.4, world: 1.0, africa: 1.5, latam: 1.4 } },
  note: "Great Saturday (12/12): 143 answers at 93%, and two full buzzer rounds reaching 5 in 6 questions each. But all 5 finals he started again stopped right after one wrong buzz (-2), even at the easier level, so it looks like a feeling, not the questions. Could you sit with him for one final and help him keep going past a wrong buzz? A final runs up to 20 questions, so -2 is easy to win back. The buzzer level stays one step easier for now. New tossups: atoll, tundra, Horn of Africa, the Pampas (land words and regions are his weakest buzzer categories).",
};
