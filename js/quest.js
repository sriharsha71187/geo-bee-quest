/* GeoBee Quest — Quest map UI.
 *
 * A video-game overworld on top of the classic screens: today's training is
 * one path of levels across the islands, ending at a treasure chest, with the
 * Bee Castle (every bee format + the countdown) across the bridge. Everything
 * else (Field Book, Globe, Navigator, Atlas, stickers) lives in one Explore
 * sheet; grown-up tools sit behind a press-and-hold.
 *
 * It owns no learning logic: activities, scoring and saving all go through
 * window.GBQ (js/app.js) and window.Engine. Today's path is device-local
 * (localStorage), so it can never touch synced progress.
 * "Classic" in Settings (or the Explore sheet) turns it off on this device.
 */
(function () {
  const LOOK_KEY = "gbq.look";
  const E = () => window.Engine;
  const G = () => window.GBQ;
  const $ = (s, el) => (el || document).querySelector(s);
  const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function on() {
    try { return localStorage.getItem(LOOK_KEY) !== "classic"; } catch (e) { return true; }
  }
  function applyBody() { document.body.classList.toggle("ui-quest", on()); }
  function setLook(look) {
    try { localStorage.setItem(LOOK_KEY, look === "classic" ? "classic" : "quest"); } catch (e) { /* private mode */ }
    applyBody();
  }
  applyBody();

  // ---------- today's path (device-local) ----------
  const BEE_ROTATION = ["oral", "buzzer", "oral", "nsf", "buzzer", "final", "buzzer"]; // Sun..Sat
  const BEE_META = {
    buzzer: { name: "Buzzer Round", short: "Buzzer", icon: "🛎️", note: "I read clues. Buzz in when you know it! First to 5 right." },
    final: { name: "Final Round", short: "Final", icon: "🏆", note: "Harder clues. Buzz early for big points, but a wrong early buzz loses some." },
    oral: { name: "Say-it Bee", short: "Say-it", icon: "🎤", note: "I ask, you say or type the answer. Three misses and it's over." },
    nsf: { name: "Quick Written Test", short: "Written", icon: "✏️", note: "25 questions in 30 minutes. A point for each right one, so always guess!" },
    exam: { name: "Championships Test", short: "Champs", icon: "📋", note: "40 questions in 35 minutes, with numbered maps and written answers." },
  };
  function dayKey() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
  function storeKey() { return "gbq.questday." + (G().pid() || "x"); }
  function loadDay() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(storeKey()) || "null"); } catch (e) { d = null; }
    if (!d || d.day !== dayKey()) d = { day: dayKey(), done: {}, pending: null, hop: null };
    return d;
  }
  function saveDay(d) { try { localStorage.setItem(storeKey(), JSON.stringify(d)); } catch (e) { /* ignore */ } }

  function todaysBee(S) {
    const c = E().coach(S);
    if (c.mockDue) return { kind: "nsf", mock: true };
    return { kind: BEE_ROTATION[new Date().getDay()] };
  }
  function nodes(S) {
    const bee = todaysBee(S);
    const bm = BEE_META[bee.kind];
    return [
      { id: "n1", label: "Adventure", sub: "10 questions", icon: "1", go: () => G().startPractice() },
      { id: "n2", label: "Adventure", sub: "10 more", icon: "2", go: () => G().startPractice() },
      { id: "n3", label: bee.mock ? "Practice bee" : bm.short, sub: bm.name, icon: "3", bee: bee.kind, go: () => launchBee(bee.kind) },
      { id: "n4", label: "Field Book", sub: "Read a page", icon: "4", read: true, go: openReading },
      { id: "chest", label: "Treasure", sub: "Open it!", icon: "chest", go: openChest },
    ];
  }
  function launchBee(kind) {
    const g = G();
    if (kind === "buzzer" || kind === "final") g.startBuzzer(kind === "final" ? "final" : "regional");
    else if (kind === "exam") g.renderExamHome();
    else g.startBee(kind);
  }
  function openReading() {
    const r = G().resumeAction();
    if (r && /Keep reading/.test(r.label)) return r.go();
    G().renderLearnTopics();
  }
  function openChest() {
    const d = loadDay();
    d.done.chest = 1; saveDay(d);
    G().confetti(40); G().sndLevel();
    home();
  }

  // Settle a level the child launched from the map: practice rounds report
  // through roundEnd(); bee formats count once a new mock lands in the log.
  function settle(S, d) {
    const p = d.pending;
    if (!p) return null;
    let finished = null;
    if (p.mocks != null && (S.mocks || []).length > p.mocks) finished = p.id;
    if (finished) { d.done[finished] = 1; d.pending = null; d.hop = finished; saveDay(d); }
    return finished;
  }
  function launch(n) {
    const S = G().state(), d = loadDay();
    if (n.read) { d.done[n.id] = 1; d.hop = n.id; d.pending = null; }
    else d.pending = { id: n.id, mocks: n.bee ? (S.mocks || []).length : null, at: Date.now() };
    saveDay(d);
    n.go();
  }

  // Called by js/app.js renderSummary() before it draws. Returns the
  // level-clear banner and the label of the way back to the map.
  function roundEnd(act) {
    const S = G().state(), d = loadDay();
    let cleared = null;
    if (d.pending) {
      if (act.kind === "practice" && act.sess && act.sess.i >= E().ROUND_LEN && /^n[12]$/.test(d.pending.id)) cleared = d.pending.id;
      if (act.kind !== "practice" && d.pending.mocks != null && (S.mocks || []).length > d.pending.mocks) cleared = d.pending.id;
      if (cleared) { d.done[cleared] = 1; d.pending = null; d.hop = cleared; saveDay(d); }
    }
    const left = nodes(S).filter((n) => !d.done[n.id]).length;
    return {
      banner: `<div class="lc-ribbon"><span>${cleared ? "Level clear!" : "Round complete!"}</span></div>`,
      next: cleared ? (left ? "Back to the map ▶" : "Open the treasure ▶") : "Back to the map ▶",
    };
  }

  // ---------- map geometry ----------
  const LAYOUTS = {
    tall: { W: 400, H: 640, pts: [[64, 598], [112, 520], [292, 470], [118, 352], [286, 268], [132, 176]], castle: [298, 104] },
    wide: { W: 960, H: 520, pts: [[58, 440], [160, 392], [352, 424], [452, 262], [640, 330], [748, 178]], castle: [872, 116] },
  };
  // Catmull-Rom through the points, as cubic Béziers
  function smooth(pts) {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
    }
    return d;
  }
  // a small deterministic RNG so the scenery doesn't reshuffle every visit
  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  function tree(x, y, s) {
    return `<g class="mt" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s.toFixed(2)})">
      <ellipse cx="0" cy="13" rx="11" ry="3.5" class="mt-shadow"/>
      <rect x="-2.5" y="2" width="5" height="11" rx="2" class="mt-trunk"/>
      <circle cx="0" cy="-4" r="11" class="mt-leaf"/><circle cx="-4" cy="-8" r="4" class="mt-shine"/></g>`;
  }
  function peak(x, y, s) {
    return `<g class="mp" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s.toFixed(2)})">
      <path d="M-22,12 L0,-20 L22,12 Z" class="mp-rock"/><path d="M-7,-10 L0,-20 L7,-10 L3,-7 L0,-11 L-3,-7 Z" class="mp-snow"/></g>`;
  }
  function castleArt(x, y, flag) {
    return `<g class="castle" transform="translate(${x},${y})">
      <ellipse cx="0" cy="42" rx="74" ry="26" class="isle-sand"/><ellipse cx="0" cy="38" rx="62" ry="20" class="isle-grass"/>
      <rect x="-36" y="-6" width="72" height="44" rx="4" class="c-wall"/>
      <rect x="-46" y="-26" width="22" height="64" rx="3" class="c-tower"/><rect x="24" y="-26" width="22" height="64" rx="3" class="c-tower"/>
      <path d="M-49,-26 L-35,-46 L-21,-26 Z M21,-26 L35,-46 L49,-26 Z" class="c-roof"/>
      <rect x="-14" y="-30" width="28" height="30" class="c-tower"/><path d="M-18,-30 L0,-56 L18,-30 Z" class="c-roof"/>
      <path d="M-10,38 L-10,20 A10,10 0 0 1 10,20 L10,38 Z" class="c-door"/>
      <rect x="-40" y="-14" width="10" height="10" rx="5" class="c-window"/><rect x="30" y="-14" width="10" height="10" rx="5" class="c-window"/>
      <line x1="0" y1="-56" x2="0" y2="-84" class="c-pole"/><path d="M0,-84 L28,-77 L0,-70 Z" class="c-flag"/>
      ${flag ? `<g class="c-banner" transform="translate(0,66)"><rect x="-54" y="-13" width="108" height="26" rx="13"/><text x="0" y="5">${flag}</text></g>` : ""}
    </g>`;
  }
  function scenery(L, seed) {
    const r = rng(seed), out = [];
    const pts = L.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      const side = i % 2 ? 1 : -1;
      out.push(tree(mx + nx * 36 * side + (r() - 0.5) * 10, my + ny * 36 * side, 0.9 + r() * 0.3));
      out.push(tree(mx + nx * 40 * -side + (r() - 0.5) * 14, my + ny * 40 * -side + 8, 0.75 + r() * 0.25));
      if (i === 2 || i === 4) out.push(peak(mx + nx * 46 * side, my + ny * 46 * side, 0.9));
    }
    return out.join("");
  }
  function waves(L, seed) {
    const r = rng(seed + 7), out = [];
    const n = Math.round((L.W * L.H) / 9000);
    for (let i = 0; i < n; i++) {
      const x = r() * L.W, y = r() * L.H, w = 10 + r() * 10;
      out.push(`<path d="M${x.toFixed(0)},${y.toFixed(0)} q${(w / 2).toFixed(0)},-6 ${w.toFixed(0)},0 q${(w / 2).toFixed(0)},6 ${w.toFixed(0)},0" class="wave"/>`);
    }
    return out.join("");
  }

  // ---------- shared chrome ----------
  const ICON = {
    map: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>`,
    castle: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V9h3v2h2V9h2v2h2V9h2v2h2V9h3v12z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/><path d="M12 9V3l4 1.5-4 1.5"/></svg>`,
    pack: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9 5V4a3 3 0 0 1 6 0v1"/><path d="M9 14h6v4H9z"/></svg>`,
    gear: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>`,
  };
  function hud(S) {
    const g = G(), esc = g.esc, r = E().rank(S);
    const nextXp = r.next ? r.next[0] : null;
    const pct = nextXp ? Math.min(100, Math.round(((S.xp - r.at) / (nextXp - r.at)) * 100)) : 100;
    const streak = E().dayStreak(S);
    return `<header class="q-hud">
      <button class="q-me" id="q-me" aria-label="Switch explorer (now ${esc(S.name)})">
        <span class="q-avatar" aria-hidden="true">${esc(S.avatar || "🌍")}</span>
        <span class="q-me-text"><b>${esc(S.name)}</b><small>${r.emoji} ${esc(r.name)}</small>
          <span class="q-xp" role="progressbar" aria-label="Points to next rank" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></span></span>
      </button>
      <div class="q-counters">
        <span class="q-count" title="Day streak"><span aria-hidden="true">🔥</span> ${streak}<span class="sr"> day streak</span></span>
        <span class="q-count" title="Points"><span aria-hidden="true">⭐</span> ${S.xp}<span class="sr"> points</span></span>
        <button class="q-grown" id="q-grown" aria-label="For grown-ups (press and hold)">${ICON.gear}<span class="q-hold-tip" role="status"></span></button>
      </div>
    </header>`;
  }
  function dock(active) {
    const b = (k, icon, label) => `<button data-dock="${k}" class="${active === k ? "on" : ""}"${active === k ? ' aria-current="page"' : ""}>${icon}<span>${label}</span></button>`;
    return `<nav class="q-dock" aria-label="Main">${b("map", ICON.map, "Map")}${b("castle", ICON.castle, "Bee Castle")}${b("explore", ICON.pack, "Explore")}</nav>`;
  }
  function wireChrome(root) {
    const g = G();
    const me = $("#q-me", root); if (me) me.onclick = g.profileOverlay;
    root.querySelectorAll("[data-dock]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.dock;
      if (k === "map") home(); else if (k === "castle") castle(); else exploreSheet(b);
    }));
    const gr = $("#q-grown", root);
    if (gr) holdToOpen(gr, () => g.grownupsOverlay());
  }
  // Grown-up tools open on a 1-second press, so a fast tapper can't land in
  // Settings. Keyboard Enter/Space opens directly.
  function holdToOpen(btn, fn) {
    let t = null, start = 0, raf = 0;
    const tip = $(".q-hold-tip", btn);
    const reset = () => { clearTimeout(t); cancelAnimationFrame(raf); btn.style.setProperty("--p", 0); btn.classList.remove("holding"); };
    const tick = () => { btn.style.setProperty("--p", Math.min(1, (performance.now() - start) / 1000)); raf = requestAnimationFrame(tick); };
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      start = performance.now(); btn.classList.add("holding"); tick();
      t = setTimeout(() => { reset(); fn(); }, 1000);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, () => {
      if (btn.classList.contains("holding") && performance.now() - start < 1000) {
        tip.textContent = "Grown-ups: press and hold"; btn.classList.add("tip");
        setTimeout(() => btn.classList.remove("tip"), 1600);
      }
      reset();
    }));
    btn.addEventListener("click", (e) => { if (e.detail === 0) fn(); }); // keyboard activation
    btn.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  // ---------- the map ----------
  function coachLine(S) {
    const c = E().coach(S), name = S.settings.beeName || "the bee";
    const esc = G().esc;
    if (c.days != null && c.days < 0) return `The bee is done. Free exploring time!`;
    if (c.days === 0) return `Bee day is <b>today</b>. You've got this!`;
    if (c.days != null) {
      const plan = c.phase === "polish" ? "Polish days: make them super fast!" : c.phase === "taper" ? "Review week: no new places." : `${c.dueN} to remember today.`;
      return `<b>${c.days} day${c.days === 1 ? "" : "s"}</b> to ${esc(name)} · ${plan}`;
    }
    return c.dueN > 0 ? `<b>${c.dueN}</b> place${c.dueN === 1 ? "" : "s"} to remember today` : `New places are waiting!`;
  }
  let resizeHook = null;
  function home() {
    const g = G(), S = g.state(), esc = g.esc;
    const d = loadDay();
    settle(S, d);
    const ns = nodes(S);
    const hereIdx = ns.findIndex((n) => !d.done[n.id]);
    const allDone = hereIdx === -1;
    const wide = window.innerWidth > window.innerHeight * 1.05 && window.innerWidth >= 700;
    const L = wide ? LAYOUTS.wide : LAYOUTS.tall;
    const pts = L.pts; // [start, n1, n2, n3, n4, chest]
    const trail = smooth(pts);
    const c = E().coach(S);
    const flag = c.days != null && c.days >= 0 ? (c.days === 0 ? "BEE DAY!" : `${c.days} day${c.days === 1 ? "" : "s"}`) : "";
    const seed = [...(S.name || "x")].reduce((a, ch) => a + ch.charCodeAt(0), 11);
    const bridge = `M${pts[5][0]},${pts[5][1]} Q${(pts[5][0] + L.castle[0]) / 2},${Math.min(pts[5][1], L.castle[1]) - 10} ${L.castle[0]},${L.castle[1] + 34}`;

    g.show("#screen-map");
    const el = $("#screen-map");
    el.innerHTML = `
      ${hud(S)}
      <p class="q-coach">${coachLine(S)}</p>
      <div class="q-stage" style="--ar:${L.W / L.H}">
        <svg class="q-world" viewBox="0 0 ${L.W} ${L.H}" aria-hidden="true">
          <defs><radialGradient id="qsea" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#3aa0ec"/><stop offset="1" stop-color="#1d6fc4"/></radialGradient></defs>
          <rect x="-40" y="-40" width="${L.W + 80}" height="${L.H + 80}" fill="url(#qsea)"/>
          ${waves(L, seed)}
          <path d="${bridge}" class="bridge-shadow"/><path d="${bridge}" class="bridge"/>
          <path d="${trail}" class="isle-foam"/><path d="${trail}" class="isle-sand-s"/><path d="${trail}" class="isle-grass-s"/>
          ${scenery(L, seed)}
          <path d="${trail}" class="trail"/>
          ${castleArt(L.castle[0], L.castle[1], flag)}
        </svg>
        ${ns.map((n, i) => {
          const [x, y] = pts[i + 1];
          const st = d.done[n.id] ? "done" : i === hereIdx ? "here" : "later";
          const face = n.icon === "chest" ? (d.done.chest ? "🎉" : "🎁") : st === "done" ? "★" : n.icon;
          return `<button class="q-node ${st}${n.icon === "chest" ? " chest" : ""}${d.hop === n.id ? " just" : ""}" data-node="${i}"
            style="left:${(x / L.W) * 100}%;top:${(y / L.H) * 100}%" ${st === "later" ? 'aria-disabled="true"' : ""}
            aria-label="${esc(n.label)}: ${esc(n.sub)}${st === "done" ? " (done)" : st === "later" ? " (locked)" : ""}">
            <span class="qn-face" aria-hidden="true">${face}</span>
            <span class="qn-label">${esc(n.label)}</span></button>`;
        }).join("")}
        <button class="q-castle-hit" style="left:${(L.castle[0] / L.W) * 100}%;top:${(L.castle[1] / L.H) * 100}%" aria-label="Bee Castle${flag ? ": " + esc(flag) + " to go" : ""}"></button>
        ${!allDone ? `<div class="q-token" aria-hidden="true" style="left:${(pts[hereIdx + 1][0] / L.W) * 100}%;top:${(pts[hereIdx + 1][1] / L.H) * 100}%"><span>${esc(S.avatar || "🌍")}</span></div>` : ""}
        ${(() => {
          const at = allDone ? L.castle : pts[hereIdx + 1];
          const xp = (at[0] / L.W) * 100, yp = (at[1] / L.H) * 100;
          const side = xp < 55 ? "r" : "l";
          const pos = side === "r" ? `left:calc(${xp}% + ${allDone ? 70 : 52}px)` : `right:calc(${100 - xp}% + ${allDone ? 70 : 52}px)`;
          return `<div class="q-bubble ${side}" style="${pos};top:${yp}%">
          ${allDone ? `<p class="q-next-h">Day cleared!</p><p class="q-next-sub">Every level done. Visit the castle!</p>
            <button class="green" id="q-play-next">Bee Castle ▶</button>`
          : `<p class="q-next-h">${hereIdx === 4 ? "Treasure!" : `Level ${hereIdx + 1}: ${esc(ns[hereIdx].label)}`}</p>
            <p class="q-next-sub">${esc(ns[hereIdx].sub)}</p>
            <button class="green" id="q-play-next">${hereIdx === 4 ? "Open it 🎁" : "Play ▶"}</button>`}
          </div>`;
        })()}
      </div>
      ${dock("map")}`;
    wireChrome(el);
    el.querySelectorAll(".q-node").forEach((b) => (b.onclick = () => {
      const i = +b.dataset.node;
      if (b.classList.contains("later")) { nudge(el); return; }
      if (b.classList.contains("done") && ns[i].icon !== "chest") return ns[i].go(); // replay, no re-scoring
      if (b.classList.contains("done")) return;
      launch(ns[i]);
    }));
    $(".q-castle-hit", el).onclick = castle;
    $("#q-play-next", el).onclick = () => (allDone ? castle() : launch(ns[hereIdx]));

    // signature moment: the explorer hops from the level just cleared to the next one
    if (d.hop) {
      const from = ns.findIndex((n) => n.id === d.hop);
      d.hop = null; saveDay(d);
      const tok = $(".q-token", el), stage = $(".q-stage", el);
      if (tok && from >= 0 && !reduced()) {
        const sw = stage.clientWidth / L.W, sh = stage.clientHeight / L.H;
        const to = pts[hereIdx + 1], fr = pts[from + 1];
        const dx = (fr[0] - to[0]) * sw, dy = (fr[1] - to[1]) * sh;
        tok.animate([
          { transform: `translate(${dx}px, ${dy}px)` },
          { transform: `translate(${dx / 2}px, ${dy / 2 - 70}px)`, offset: 0.5 },
          { transform: "translate(0, 0)" },
        ], { duration: 760, delay: 280, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "backwards" });
      }
    }
    if (resizeHook) window.removeEventListener("resize", resizeHook);
    let lastWide = wide;
    resizeHook = () => {
      if (!document.body.classList.contains("ui-quest") || document.body.dataset.screen !== "screen-map") return;
      const w = window.innerWidth > window.innerHeight * 1.05 && window.innerWidth >= 700;
      if (w !== lastWide) { lastWide = w; home(); }
    };
    window.addEventListener("resize", resizeHook);
  }
  function nudge(el) {
    const b = $(".q-bubble", el);
    b.classList.remove("nudge"); void b.offsetWidth; b.classList.add("nudge");
  }

  // ---------- Bee Castle ----------
  function readiness(S) {
    let total = 0, solid = 0;
    for (const t of E().topicSummary(S)) { total += t.total; solid += t.mastered + t.known; }
    return { total, solid, pct: total ? Math.round((solid / total) * 100) : 0 };
  }
  function castle() {
    const g = G(), S = g.state(), esc = g.esc;
    const c = E().coach(S), rd = readiness(S), pick = todaysBee(S).kind;
    const best = S.best || {};
    const room = (k) => {
      const m = BEE_META[k];
      return `<button class="q-room${k === pick ? " pick" : ""}" data-room="${k}">
        ${k === pick ? `<span class="q-room-tag">Today's pick</span>` : ""}
        <span class="q-room-icon" aria-hidden="true">${m.icon}</span>
        <span class="q-room-text"><b>${m.name}</b><small>${m.note}</small></span></button>`;
    };
    const flag = c.days == null ? "" : c.days < 0 ? "The bee is done!" : c.days === 0 ? "Bee day is today!" : `${c.days} day${c.days === 1 ? "" : "s"} to go`;
    g.show("#screen-castle");
    const el = $("#screen-castle");
    el.innerHTML = `
      ${hud(S)}
      <section class="q-keep" aria-labelledby="keep-h">
        <svg class="q-keep-art" viewBox="-90 -100 180 150" aria-hidden="true">${castleArt(0, 0, "")}</svg>
        <div class="q-keep-text">
          <h1 id="keep-h">Bee Castle</h1>
          <p class="q-keep-flag">${flag ? `<b>${esc(flag)}</b>${c.days >= 0 ? ` · ${esc(S.settings.beeName || "the bee")}` : ""}` : "Ask a grown-up to set your bee date."}</p>
          <div class="q-ready">
            <div class="q-ready-top"><span>Bee-ready</span><b>${rd.pct}%</b></div>
            <div class="q-ready-bar" role="progressbar" aria-label="Bee-ready" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${rd.pct}"><i style="width:${Math.max(2, rd.pct)}%"></i></div>
            <small>${rd.solid.toLocaleString()} of ${rd.total.toLocaleString()} places known solidly</small>
          </div>
        </div>
      </section>
      <h2 class="q-h">Say it out loud</h2>
      <div class="q-rooms">${room("buzzer")}${room("final")}${room("oral")}</div>
      <h2 class="q-h">Write it down</h2>
      <div class="q-rooms">${room("nsf")}${room("exam")}</div>
      <p class="q-bests">Best scores · Written <b>${best.nsf != null ? best.nsf + "/25" : "—"}</b> · Say-it <b>${best.oral != null ? best.oral : "—"}</b> · IAC <b>${best.iac != null ? best.iac : "—"}</b></p>
      ${dock("castle")}`;
    wireChrome(el);
    el.querySelectorAll("[data-room]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.room, d = loadDay();
      const n = nodes(S).find((x) => x.bee === k && !d.done[x.id]);
      if (n) launch(n); else launchBee(k);
    }));
  }

  // ---------- Explore sheet ----------
  function exploreSheet(from) {
    const g = G(), S = g.state();
    const back = from || document.activeElement;
    const el = document.createElement("div");
    el.className = "q-sheet-wrap";
    const tile = (k, icon, title, note) => `<button class="q-tile" data-x="${k}"><span class="q-tile-icon" aria-hidden="true">${icon}</span><b>${title}</b><small>${note}</small></button>`;
    el.innerHTML = `<div class="q-sheet" role="dialog" aria-modal="true" aria-labelledby="q-sheet-h">
      <div class="q-sheet-grip" aria-hidden="true"></div>
      <h2 id="q-sheet-h">Explore the world</h2>
      <div class="q-tiles">
        ${tile("book", "📚", "Field Book", "Read about places")}
        ${tile("globe", "🌍", "Spin the Globe", "Tap any country")}
        ${tile("nav", "🧭", "World Navigator", "Every place you've learned")}
        ${tile("atlas", "🗺️", "My Atlas", "Watch your map fill in")}
        ${tile("stickers", "🎒", "Stickers", `${(S.stickers || []).length} collected`)}
      </div>
      <button class="q-classic" data-x="classic">Switch to the classic look</button>
    </div>`;
    const close = () => {
      document.removeEventListener("keydown", onKey);
      el.classList.add("closing");
      setTimeout(() => el.remove(), reduced() ? 0 : 180);
      if (back && back.isConnected) back.focus();
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    el.onclick = (e) => {
      if (e.target === el) return close();
      const b = e.target.closest("[data-x]");
      if (!b) return;
      close();
      const k = b.dataset.x;
      if (k === "book") g.renderLearnTopics();
      else if (k === "globe") g.renderGlobe({ back: home });
      else if (k === "nav") g.renderNavigator({ back: home });
      else if (k === "atlas") g.renderAtlas();
      else if (k === "stickers") g.stickersOverlay();
      else if (k === "classic") { setLook("classic"); g.renderHome(); }
    };
    document.body.appendChild(el);
    $(".q-tile", el).focus();
  }

  window.QuestUI = { on, setLook, home, castle, roundEnd, exploreSheet };
})();
