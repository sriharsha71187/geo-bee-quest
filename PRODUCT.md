# Product
<!-- impeccable:product-schema 1 -->

## Platform
web

## Users
- **Primary:** one 7-year-old (2nd grade) explorer training for elementary geography bees. He plays mostly on an iPad, sometimes a laptop, in short daily sessions at home. He reads at an early-reader level and taps fast.
- **Secondary:** his parent, who sets the bee date, picks topics, reads the progress report, prints review sheets and manages family sign-in. Siblings may get their own explorer profiles.

## Product Purpose
Adaptive geography-bee training that teaches rather than drills. Each fact is asked cold first, taught on a miss, and spaced out (Leitner boxes 0–5) until mastered and retired. Success means he walks into the bee knowing the syllabus, comfortable with both written and oral/buzzer formats, and still wanting to play every day.

## Positioning
A private, hand-curated, format-faithful coach for one child: real NSF Junior and IAC/International Geography Bee formats (+1/0, +2/−1/0, oral 3-strikes, buzzer tossups, USGC numbered maps), a per-fact memory model, and a countdown plan to a real bee date. No AI at runtime, no ads, no tracking.

## Operating Context
- Daily rhythm: one ~10-question Adventure round (review + new facts), a daily 20-question quest, a weekly mock bee.
- Countdown coach: the bee date drives the plan (new facts per day, a review-only taper week, polish days).
- Bee formats practised: Buzzer Round, Final Round, Say-it Bee (oral), Quick Written Test (NSF, 25Q/30 min), Championships Test (USGC-style, 40Q/35 min) and the IAC mock (50Q).
- Exploration surfaces: Field Book (chapters of illustrated pages), Spin the Globe and Find it, World Navigator (vintage chart of everything learned), My Atlas (mastery map), sticker book.
- Grown-up surfaces: Progress (coverage, weak spots, mock history, printable review sheet) and Settings (bee date, topics, voice, family sync, backup codes).

## Capabilities and Constraints
- Static site (plain HTML/CSS/vanilla JS, no build step) deployed to GitHub Pages by pushing to `main`; CI runs `node --check` and `tools/validate.js` before every deploy.
- Progress lives in localStorage per profile and syncs through Supabase. Fact ids and state shape must never change in a way that orphans saved progress.
- Works offline. Speech recognition and synthesis come from the browser. Flags load from flagcdn with an emoji fallback.
- The engine (`js/engine.js`), question bank (`js/data.js`, `js/questions.js`), tossups, maps and sync are product truth. UI redesigns sit on top of them.
- The classic UI must stay one tap away (the user asked for a way back to it).

## Brand Commitments
- Name: **GeoBee Quest**. Warm, encouraging, kid-level voice ("You got it!", "Not quite"), never shaming.
- Explorer identity: avatar buddy, ranks (Rookie Explorer → …), XP, day streaks, stickers, badges.

## Evidence on Hand
- About 1,500 curated facts across 22 topics with fun facts (`js/data.js`); real map geometry (`js/maps.js`, `js/globe-data.js`); scene illustrations (`js/scenes.js`).
- The audit artifact "GeoBee Quest Audit" (v19) records pedagogy and accuracy reviews.
- There are no testimonials or usage statistics beyond one family; none may be invented.

## Product Principles
1. One clear next thing. A 7-year-old should never have to choose between eight doors to start learning.
2. Play first, teach on the miss. Rounds must feel like a game he wants, not a worksheet he tolerates.
3. The bee is the destination. Always show how far he is from bee-ready and what today's step is.
4. Never lose progress. Data safety outranks any visual change.
5. Grown-up tools stay out of a fast tapper's path.

## Accessibility & Inclusion
Early reader: large type, short words, read-aloud on every question, big tap targets (48px+), reduced-motion respected, colour never the only signal for right or wrong.
