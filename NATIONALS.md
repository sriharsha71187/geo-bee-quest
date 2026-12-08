# Nationals target for the daily quest

Target: IAC National Geography Bee, Orlando, May 2027 (Third Grade & Younger).
The daily quest is the 20 Adventure questions a day (two quest-map levels of 10).
The Nationals mix below is on whenever `js/coach.js` has a `target` (tune it with
`quest: {stretchTier, clueMin}`; `quest: false` restores the backlog-first
default). Never active in the 10-day bee taper. Code: `questNext` in js/engine.js;
clue cards: `ensureClues` in js/questions.js.

## What Nationals-level means (IAC 2026-27 Red Set guide + 2017-2021 Nationals sets)
- **Shape:** every question is a short paragraph about ONE place: 3-4 chained
  facts, hardest first, giveaway last ("For the point, name this...").
  Clues mix physical (river, delta, superlative), human/cultural (landmark,
  people, festival, history) and regional (borders, shared islands, straits).
- **Depth:** past the capital: the river a capital sits on, the island three
  countries share, the landmark in a city, the national park in a state.
- **Spread:** all regions every round; about a quarter US/Canada; recurring
  answers include small countries (Eswatini, Tunisia), peaks (Aconcagua, K2,
  Puncak Jaya), seas/bays, and second cities (Calgary, Detroit, Damascus).
- **Difficulty:** Nationals prelims sit at our tiers 3-5 (regional sets 2-4).

## The quest mix (per 10-question round)
| slot | count | what |
|---|---|---|
| Warm-up | 2 | a fact he already knows (due ones first): confidence builders |
| Nationals clue card | 3 | a buzzer tossup as a 4-choice paragraph question, tier 3-5, weak regions favoured, same-kind/same-region distractors |
| Stretch | 3 | never-seen fact at tier 4+, focus topics favoured, one topic per round (no flags / map ID: not Nationals categories) |
| Fix a past miss | 2 | due facts he has missed, worst first (spaced: they return only when due) |

On-ramp: 2 misses in a row, or under 50% after 4 answers, turns the next
stretch/clue slot into a warm-up. Misses still get the in-round re-ask.
Target accuracy: about 70-80% (down from ~91%), the "stretched but not crushed" band.

## Measured (simulated learner matched to his Dec 2026 progress, 7 days of quests)
| | before | after |
|---|---|---|
| mean question tier | 2.2 | 3.5 |
| tier 4-5 share | 12% | 70% |
| tier 1-2 share | 62% | 25% |
| multi-clue Nationals-style stems | 20% | ~55% |
| reviews of already-known facts | 19% | 13% (now planned warm-ups) |
