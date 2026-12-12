# Design

GeoBee Quest has two looks. **Quest map** is the default; **Classic** is the original "Terra Explorer" clay look. Grown-ups switch between them in Settings → App look, or in the Explore sheet. The choice is per device (`localStorage["gbq.look"]`) and never touches saved progress.

## Quest map world (`css/quest.css`, `js/quest.js`)

**Thesis.** The day's training is a video-game overworld: one path of levels across sand-and-grass islands, a treasure chest at the end, and the Bee Castle across the bridge. A 7-year-old always sees one glowing next level, never a menu of eight doors.

**Structure**
- **Map (home):** HUD (explorer, rank and XP, streak, points, grown-ups gear), a one-line coach, the island stage and the dock. Today's path: Adventure → Adventure → today's bee drill (rotates by weekday; the mock when one is due) → Field Book page → treasure. Device-local state lives in `gbq.questday.<profile>`.
- **Bee Castle:** countdown, a Bee-ready meter (share of syllabus facts solidly known), every bee format grouped "Say it out loud" or "Write it down", with today's pick highlighted.
- **Explore sheet:** Field Book (featured), Globe, Navigator, Atlas, Stickers, and the switch to Classic.
- **Grown-ups:** behind a 1-second press-and-hold on the gear (keyboard Enter opens it directly).
- **A round is a level:** a hop-track of stepping stones with the avatar, four game-coloured answer tiles, and a dialog-box feedback card. The verdict is green-and-check or slate-and-cross, never colour alone. Rounds end on "Level clear!" with stars that pop in.
- **Signature moment:** returning to the map after a level, the explorer token hops from the cleared node to the next one, and the cleared node pops gold.

**Palette.** Sea `#3aa0ec`/`#1d6fc4`, sea-light ground `#d6efff`, sand `#f6d68c`, grass `#6cc24a`, navy ink and outline `#13213a`, gold `#ffc928` (done, stars), go green `#2fb24c` (primary action, current level, correct). Answer tiles: sky `#2f86e6`, grape `#8a4fd8`, tangerine `#f08a24`, berry `#e2468a`. Classic tokens (`--terra`, `--sage`, `--paper`…) are remapped under `body.ui-quest` so every reused screen joins the world.

**Type.** Lilita One for game lettering (headings, buttons, labels, counters). Andika for everything he reads (questions, facts, notes); it was designed for early readers.

**Controls.** Thick navy outline (2.5–3.5px), a solid lower edge (`0 5px 0 navy`) that sinks 4px on press, and pill or rounded-22px shapes. Hover effects only on fine pointers.

**Motion.** Strong ease-out (`cubic-bezier(.23,1,.32,1)`). The token hop is 760ms. Stars stagger at 160ms. The sheet uses the iOS drawer curve. The current-node ring pulses. All of it stops under `prefers-reduced-motion`. Map and castle screens animate opacity only, because a transform would capture the fixed dock.

**Art.** All scenery is inline SVG: the island ribbon is the trail path stroked three times (foam, sand, grass), with trees, peaks, waves and a drawn castle. There are no image assets. Emoji appear only as content (avatars, topic icons, rewards).

## Classic world (`css/style.css`)
Warm paper, white tiles, terracotta primary and sage chips, Quicksand, and clay buttons that sink on press. It is unchanged apart from the shared polish (verdict marks, round progress bar, hover gating, motion tokens).

## Real-Earth globes (`js/earth.js`, `js/landscapes.js`)
The Globe and the World Navigator draw the real Earth: Natural Earth II shaded relief (public domain, naturalearthdata.com), shrunk to `img/earth-2k.jpg` (loads first) and `img/earth.jpg` (4096 px, follows), painted by a WebGL shader that uses the same orthographic maths as d3, so the SVG borders, markers and tap targets sit exactly on it. Without WebGL, both fall back to the old flat colours. Lands are see-through with thin white borders. Mastery colours become a "🎨 What I know" switch, so the default view is the landscape itself. Flick to spin: the globe coasts and slows down like a real one on a stand.
- **Explore:** six land-kind chips (Desert, Rainforest, Mountains, Ice sheet, Grassland, Cold forest). Each says how that kind looks from space and lights up every place of that kind. White landscape tags sit on the ball, and **Spin!** whirls it onto a landscape or an unmet country.
- **Landscapes!** (hunt): "Find the Atacama Desert! Look for land that is tan or orange." He taps the land itself. A miss names what he tapped instead, and the second miss flies there and circles it. Stars go 3/2/1. It's play only, so no fact records.
- **Navigator:** the parchment frame stays, but the ball is real. "Fog of war" became light **Clouds** over lands he hasn't met.
