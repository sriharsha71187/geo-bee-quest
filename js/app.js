/* GeoBee Quest — UI layer. */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const E = window.Engine, Q = window.QBank;
  const AVATARS = ["🦁", "🐯", "🐸", "🦊", "🐼", "🦄", "🐵", "🐧", "🦖", "🐙", "🚀", "🌍"];
  let S = null;          // learner state
  let PID = null;        // active profile id
  let act = null;        // current activity {kind, sess|plan, q, answered}
  let navView = null;    // the open World Navigator, if any
  // The Quest map UI (js/quest.js) sits on top of these screens; "classic"
  // in Settings turns it off on this device.
  const QUEST = () => !!(window.QuestUI && window.QuestUI.on());

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function show(id) {
    // Clear inactive screens so ids never collide across screens.
    // Re-rendering the screen already showing (every quiz question) gets a
    // short settle instead of the full entrance, and doesn't replay it.
    const again = document.body.dataset.screen === id.slice(1);
    if (navView) { navView.destroy(); navView = null; }
    document.body.classList.remove("nav-full");
    document.querySelectorAll(".screen").forEach((el) => {
      el.classList.remove("active", "again");
      if ("#" + el.id !== id) el.innerHTML = "";
    });
    if (again) void $(id).offsetWidth; // restart the settle animation
    $(id).classList.add("active");
    if (again) $(id).classList.add("again");
    document.body.dataset.screen = id.slice(1);
    renderSidebar();
    window.scrollTo(0, 0);
  }

  // ---------- desktop sidebar (TollyPlay shell pattern) ----------
  const NAV_FOR_SCREEN = {
    "screen-home": "home", "screen-learn": "learn",
    "screen-progress": "grownups", "screen-settings": "grownups", "screen-exam": "bee",
  };
  function renderSidebar() {
    const sb = $("#sidebar");
    if (!sb || !S) return;
    const r = E.rank(S);
    const active = NAV_FOR_SCREEN[document.body.dataset.screen] || "";
    const nav = (key, label) => `<button data-nav="${key}" class="${active === key ? "active" : ""}"${active === key ? ' aria-current="page"' : ""}>${label}</button>`;
    sb.innerHTML = `
      <div class="sb-logo"><span class="brand-title">GeoBee Quest</span>
        <div class="sb-sub">Geography bee practice</div></div>
      <button class="sb-play big green">▶ Play Adventure</button>
      <nav class="sb-nav" aria-label="Main">
        ${nav("home", "🏠 Home")}
        ${nav("bee", "🐝 Practice the Bee")}
        ${nav("learn", "📚 Field Book")}
        ${nav("navigator", "🧭 Navigator")}
        ${nav("globe", "🌍 Globe")}
        ${nav("atlas", "🗺️ My Atlas")}
        ${nav("stickers", `🎒 Stickers (${(S.stickers || []).length})`)}
        <div class="sb-divider">For grown-ups</div>
        ${nav("progress", "📊 Progress")}
        ${nav("settings", "⚙️ Settings")}
      </nav>
      <button class="sb-profile" aria-label="Switch explorer (now ${esc(S.name || "Explorer")})">
        <span class="sb-avatar" aria-hidden="true">${esc(S.avatar || "🌍")}</span>
        <span><b>${esc(S.name || "Explorer")}</b><br><small>${r.emoji} ${r.name}</small></span>
      </button>`;
    // A sidebar tap mid-mock must confirm first (same rule as Quit), and must
    // always kill the mock's timers before leaving.
    const inMock = () => act && act.plan && (act.plan.kind || act.kind === "exam");
    const navTo = (fn) => () => {
      if (inMock() && !confirm("Leave this bee? Your score for this bee won't count.")) return;
      abortActivity(); fn();
    };
    const routes = {
      home: renderHome, learn: renderLearnTopics, bee: beePicker,
      stickers: stickersOverlay, atlas: renderAtlas, globe: () => renderGlobe(), navigator: () => renderNavigator(),
      progress: renderProgress, settings: renderSettings,
    };
    sb.querySelectorAll("[data-nav]").forEach((b) => (b.onclick = navTo(routes[b.dataset.nav])));
    sb.querySelector(".sb-play").onclick = navTo(() => startPractice());
    sb.querySelector(".sb-profile").onclick = navTo(profileOverlay);
  }

  // ---------- dialogs ----------
  // One accessible overlay for every picker: role=dialog, a visible ✕,
  // Esc to close, focus moves in and returns to where it came from.
  function openDialog(label, inner, onPick) {
    const back = document.activeElement;
    const el = document.createElement("div");
    el.className = "celebrate-overlay";
    el.innerHTML = `<div class="celebrate-box" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <button class="dlg-close" aria-label="Close">✕</button>${inner}</div>`;
    const close = () => {
      el.remove(); document.removeEventListener("keydown", onKey);
      if (back && back.isConnected) back.focus();
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    el.onclick = (e) => {
      if (e.target.closest(".dlg-close") || e.target === el) return close();
      const b = e.target.closest("[data-pick]");
      if (b) { close(); onPick && onPick(b.dataset.pick); }
    };
    document.body.appendChild(el);
    const first = el.querySelector("[data-pick]") || el.querySelector(".dlg-close");
    first.focus();
    return el;
  }
  function save() { if (S && PID) window.Sync.save(S, PID); }
  function flush() { if (S && PID) window.Sync.flush(S, PID); }
  // Stop any running mock/oral timers and drop the activity, so nothing can
  // fire later into a different screen or a different child's profile.
  function abortActivity() {
    stopBeeTimer(); stopOralTimer(); stopExamTimer();
    window.Voice.stop();
    if (window.Buzzer) window.Buzzer.stop();
    act = null;
  }
  // Regional buzzer round (js/buzzer.js). It owns its screen and timers; the
  // app hands it the child's state, saving, sound and the way home.
  // mode: "regional" (race to 5 right) or "final" (playoff points for early buzzes)
  function startBuzzer(mode) {
    if (!window.Buzzer || !window.GEO_TOSSUPS) return;
    abortActivity();
    show("#screen-quiz");
    const kind = mode === "final" ? "final" : "buzzer";
    notePlay(kind);
    act = { kind, plan: { kind } };
    window.Buzzer.start({
      el: $("#screen-quiz"),
      getState: () => S,
      speechOn: () => !!(S && S.settings.speech),
      setSpeech: (on) => { if (S) { S.settings.speech = !!on; S.settingsUpdated = Date.now(); S.metaUpdated = Date.now(); save(); } },
      answerSecs: (S && S.settings.buzzSecs) || 5,
      record: (id, outcome, bp) => { if (S) { E.buzzRecord(S, id, outcome, bp); save(); } },
      finish: (m) => { if (S) { E.logMock(S, m); S.xp += m.correct * 10; save(); } },
      sound: (ok) => (ok ? sndGood() : sndBad()),
      exit: () => { act = null; renderHome(); },
    }, mode);
  }

  function topicMeta(id) {
    return window.GEO_DATA.TOPICS.find((t) => t.id === id) || { name: id, emoji: "🌍" };
  }
  function tierStars(t) { return "★".repeat(t) + "☆".repeat(5 - t); }

  // ---------- audio ----------
  let actx = null;
  function beep(seq) {
    if (!S || !S.settings.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      for (const [freq, dur] of seq) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = freq;
        g.gain.setValueAtTime(0.12, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g); g.connect(actx.destination);
        o.start(t); o.stop(t + dur);
        t += dur * 0.85;
      }
    } catch (e) {}
  }
  const sndGood = () => beep([[523, 0.12], [659, 0.12], [784, 0.2]]);
  const sndBad = () => beep([[220, 0.2], [185, 0.3]]);
  const sndLevel = () => beep([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.3]]);

  function speak(text) {
    if (!S || !S.settings.speech || !window.speechSynthesis) return;
    forceSpeak(text);
  }
  function forceSpeak(text) {
    try { window.Voice.speak(text); } catch (e) {}
  }

  function confetti(n) {
    const emo = ["🎉", "⭐", "🌟", "🎈", "✨", "🏆"];
    for (let i = 0; i < (n || 20); i++) {
      const el = document.createElement("div");
      el.className = "confetti";
      el.textContent = emo[Math.floor(Math.random() * emo.length)];
      el.style.left = Math.random() * 100 + "vw";
      el.style.animationDuration = 1.6 + Math.random() * 1.6 + "s";
      el.style.animationDelay = Math.random() * 0.4 + "s";
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 3800);
    }
  }
  // Full-screen celebration (rank-ups)
  function celebrate(emoji, title, sub) {
    confetti(40); sndLevel();
    const el = document.createElement("div");
    el.className = "celebrate-overlay";
    el.innerHTML = `<div class="celebrate-box"><div class="c-emoji">${emoji}</div><h1>${esc(title)}</h1><p>${esc(sub)}</p><p class="muted">tap to continue</p></div>`;
    el.onclick = () => el.remove();
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  // ---------- media (flags + maps) ----------
  function mediaHTML(m, big) {
    if (!m) return "";
    if (m.type === "map") return mapHTML(m);
    const size = big ? "w320" : "w160";
    if (m.type === "flag" && m.code) {
      return `<img class="flag" src="https://flagcdn.com/${size}/${m.code}.png" alt="${esc(m.alt || "flag")}" data-emoji="${esc(m.emoji)}">`;
    }
    return `<div class="flag-emoji">${esc(m.emoji)}</div>`;
  }
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.dataset && t.dataset.emoji) {
      const span = document.createElement("div");
      span.className = "flag-emoji";
      span.textContent = t.dataset.emoji;
      t.replaceWith(span);
    }
  }, true);

  function mapHTML(m) {
    const M = window.GEO_MAPS;
    if (!M) return "";
    const src = m.kind === "us" ? M.us.states : M.world.countries;
    const viewBox = m.kind === "us" ? M.us.viewBox : M.world.viewBox;
    const paths = Object.entries(src).map(([n, v]) =>
      `<path d="${v.d}" data-name="${esc(n)}" class="${m.highlight === n ? "hl" : ""}"></path>`).join("");
    return `<svg class="map-svg ${m.kind} ${m.clickable ? "clickable" : ""}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${paths}</svg>`;
  }
  // Add a pulsing ring around tiny highlighted places so they're findable.
  function decorateMap(container) {
    const svg = container.querySelector(".map-svg");
    if (!svg) return;
    const hl = svg.querySelector("path.hl");
    if (!hl) return;
    try {
      const b = hl.getBBox();
      if (b.width * b.height < 900) {
        const ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        ring.setAttribute("cx", b.x + b.width / 2);
        ring.setAttribute("cy", b.y + b.height / 2);
        ring.setAttribute("r", 22);
        ring.setAttribute("class", "pulse-ring");
        svg.appendChild(ring);
      }
    } catch (e) {}
  }

  // ---------- profiles ----------
  function activeProfile() {
    const m = window.Sync.meta();
    return m.profiles.find((p) => p.id === m.active) || m.profiles[0] || null;
  }
  async function switchProfile(id) {
    // never carry a running exam (or its 30-min timer) into another child's
    // profile — the expiring timer would write the mock into the wrong state
    abortActivity();
    if (S) flush();
    // Detach the old child BEFORE awaiting the load: while the load is in
    // flight, any save()/visibilitychange flush must not write the previous
    // child's state under the new child's id (it did, locally and to cloud).
    S = null; PID = null;
    const m = window.Sync.meta();
    m.active = id;
    window.Sync.saveMeta(m);
    let loaded = null;
    try { loaded = await window.Sync.load(id); } catch (e) { loaded = window.Sync.readState(id); }
    const next = E.migrate(loaded || E.defaultState());
    const p = m.profiles.find((x) => x.id === id);
    if (p) { next.name = next.name || p.name; next.avatar = next.avatar || p.avatar; }
    PID = id; S = next;
    if (!S.placementDone && S.totals.answered < 5) renderPlacementIntro();
    else renderHome();
  }
  function profileOverlay() {
    const m = window.Sync.meta();
    openDialog("Who's playing?", `
      <h2>Who's playing? 👋</h2>
      <div class="profile-list">
        <button class="green profile-btn" data-pick="__stay">Keep playing as ${esc(S.avatar || "")} ${esc(S.name || "me")}</button>
        ${m.profiles.filter((p) => p.id !== m.active).map((p) => `<button class="ghost profile-btn" data-pick="${esc(p.id)}">Switch to ${esc(p.avatar)} ${esc(p.name)}</button>`).join("")}
        <button class="ghost profile-btn" data-pick="__new">➕ New explorer</button>
      </div>`, (id) => {
      if (id === "__stay") return;
      if (id === "__new") renderWelcome(true);
      else switchProfile(id);
    });
  }

  // ---------- family login ----------
  // A fresh device opens here: a grown-up signs in (or creates the family
  // account) so every explorer's progress lives in that family's own cloud
  // rows. "Play without an account" keeps everything on this device only.
  function renderLogin(fromSettings) {
    show("#screen-welcome");
    const hasLocal = window.Sync.meta().profiles.length > 0;
    $("#screen-welcome").innerHTML = `
      <div class="card hero login-card">
        <div class="mascot bounce">🌍</div>
        <h1 class="brand-title">GeoBee Quest</h1>
        <p class="muted">Grown-ups: sign in to your family account. Each family's explorers and progress are private to that account and follow you to every device.</p>
        <form id="login-form" class="login-form" autocomplete="on">
          <div class="field"><label for="login-email">Parent email</label>
            <input id="login-email" type="email" autocomplete="username" required /></div>
          <div class="field"><label for="login-pass">Password</label>
            <input id="login-pass" type="password" autocomplete="current-password" minlength="6" required /></div>
          <button class="big green" id="btn-login" type="submit">Sign in</button>
          <button class="big ghost" id="btn-login-new" type="button">Create a family account</button>
        </form>
        <p class="note" id="login-msg" aria-live="polite">${hasLocal ? "Explorers already on this device will be saved into the account." : "New here? Create the account once, then sign in with it on each device."}</p>
        <button class="link-btn" id="btn-login-skip" type="button">${fromSettings ? "← Back" : hasLocal ? "Keep playing without an account" : "Play on this device without an account"}</button>
      </div>`;
    const msg = (t, warn) => { $("#login-msg").innerHTML = `<span class="${warn ? "sync-warn" : "sync-ok"}">${esc(t)}</span>`; };
    const creds = () => {
      const email = $("#login-email").value.trim(), pass = $("#login-pass").value;
      if (!email || !/@/.test(email)) { $("#login-email").focus(); msg("Type the parent email.", true); return null; }
      if (pass.length < 6) { $("#login-pass").focus(); msg("The password needs at least 6 characters.", true); return null; }
      return [email, pass];
    };
    const busy = (on) => { $("#btn-login").disabled = on; $("#btn-login-new").disabled = on; };
    $("#login-form").onsubmit = async (e) => {
      e.preventDefault();
      const c = creds(); if (!c) return;
      busy(true); msg("Signing in…");
      try { await window.Sync.signIn(c[0], c[1]); await afterSignIn(); }
      catch (err) { busy(false); msg(/invalid/i.test(err.message) ? "That email and password don't match an account." : err.message, true); }
    };
    $("#btn-login-new").onclick = async () => {
      const c = creds(); if (!c) return;
      busy(true); msg("Creating your family account…");
      try {
        const d = await window.Sync.signUp(c[0], c[1]);
        if (d.access_token) await afterSignIn();
        else { busy(false); msg("Account created. Check that email for a confirmation link, then come back and sign in."); }
      } catch (err) { busy(false); msg(err.message, true); }
    };
    $("#btn-login-skip").onclick = () => {
      if (S) return fromSettings ? renderSettings() : renderHome();
      const m = window.Sync.meta();
      if (m.profiles.length) return switchProfile(m.active || m.profiles[0].id);
      renderWelcome(false);
    };
  }
  async function afterSignIn() {
    // bring down this family's explorers that this device doesn't have yet
    const cloud = await window.Sync.fetchCloudProfiles().catch(() => []);
    const m = window.Sync.meta();
    for (const cp of cloud) if (!m.profiles.some((p) => p.id === cp.id)) m.profiles.push(cp);
    if (!m.profiles.some((p) => p.id === m.active)) m.active = m.profiles.length ? m.profiles[0].id : null;
    window.Sync.saveMeta(m);
    if (!m.profiles.length) return renderWelcome(false);
    // loads + merges the active explorer with its cloud row, then pushes it
    // (this is also what uploads explorers that were device-only until now)
    const others = m.profiles.filter((p) => p.id !== m.active).map((p) => p.id);
    for (const id of others) {
      const local = window.Sync.readState(id);
      if (local) window.Sync.load(id).catch(() => {});
    }
    await switchProfile(m.active);
    if (m.profiles.length > 1 && S) profileOverlay();
  }
  function signOutFlow() {
    openDialog("Sign out?", `
      <h2>Sign out? 👋</h2>
      <p>Everyone's progress stays saved in the family account. This device forgets it until someone signs in again.</p>
      <div class="profile-list">
        <button class="berry profile-btn" data-pick="out">Sign out of this device</button>
        <button class="ghost profile-btn" data-pick="stay">Cancel</button>
      </div>`, async (pick) => {
      if (pick !== "out") return;
      abortActivity();
      try { if (S && PID) await window.Sync.flush(S, PID); }
      catch (e) {
        return openDialog("Offline", `<h2>Can't reach the cloud 📡</h2><p>The latest answers haven't been saved to the account yet, so this device can't sign out right now. Try again when you're online.</p>`);
      }
      S = null; PID = null;
      window.Sync.signOut();
      window.Sync.clearLocal();
      renderLogin(false);
    });
  }

  // ---------- welcome ----------
  function renderWelcome(addingProfile) {
    show("#screen-welcome");
    $("#screen-welcome").innerHTML = `
      <div class="card hero">
        <div class="mascot bounce">🌍</div>
        <h1 class="brand-title">GeoBee Quest</h1>
        <p class="muted">Your geography adventure — get ready for the bee!</p>
        <div class="field" style="text-align:left;margin-top:16px">
          <label for="name-input">What's your explorer name?</label>
          <input id="name-input" type="text" maxlength="20" placeholder="Type your name" autocomplete="off" />
        </div>
        <div class="field" style="text-align:left">
          <label>Pick your explorer buddy!</label>
          <div class="avatar-grid" id="avatar-grid">
            ${AVATARS.map((a, i) => `<button class="avatar-pick ${i === 0 ? "sel" : ""}" data-a="${a}">${a}</button>`).join("")}
          </div>
        </div>
        <button class="big green" id="btn-welcome-go">Let's go! 🚀</button>
        ${addingProfile ? `<button class="big ghost" id="btn-welcome-cancel">Cancel</button>` : ""}
        ${!addingProfile && window.Sync.getStatus().configured && !window.Sync.isSignedIn() ? `<button class="link-btn" id="btn-welcome-login" type="button">Grown-ups: sign in to your family account</button>` : ""}
      </div>`;
    const wl = $("#btn-welcome-login");
    if (wl) wl.onclick = () => renderLogin(false);
    let avatar = AVATARS[0];
    $("#avatar-grid").onclick = (e) => {
      const b = e.target.closest(".avatar-pick");
      if (!b) return;
      avatar = b.dataset.a;
      document.querySelectorAll(".avatar-pick").forEach((x) => x.classList.remove("sel"));
      b.classList.add("sel");
    };
    $("#btn-welcome-go").onclick = async () => {
      const name = $("#name-input").value.trim();
      if (!name) { $("#name-input").focus(); return; }
      const m = window.Sync.meta();
      // every profile gets a globally unique id — a shared "default" id would
      // silently fuse two different kids' first profiles at cloud sign-in
      // (existing installs keep their legacy "default" via the sync.js migration)
      const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      m.profiles.push({ id, name, avatar });
      m.active = id;
      window.Sync.saveMeta(m);
      PID = id;
      S = E.defaultState();
      S.name = name; S.avatar = avatar; S.metaUpdated = Date.now();
      save();
      renderPlacementIntro();
    };
    const cancel = $("#btn-welcome-cancel");
    if (cancel) cancel.onclick = renderHome;
  }

  function renderPlacementIntro() {
    show("#screen-welcome");
    $("#screen-welcome").innerHTML = `
      <div class="card hero">
        <div class="mascot bounce">🧭</div>
        <h1>Hi, ${esc(S.name)}!</h1>
        <p style="margin:10px 0">First, a quick <b>treasure hunt of 12 questions</b> so I can find the perfect starting level for you. Some will be easy, some tricky — just do your best!</p>
        <button class="big green" id="btn-place-go">Start the hunt 🗺️</button>
        <button class="big ghost" id="btn-place-skip">Skip — start easy</button>
      </div>`;
    $("#btn-place-go").onclick = startPlacement;
    $("#btn-place-skip").onclick = () => { S.placementDone = true; save(); renderHome(); };
  }

  // ---------- home ----------
  // One clear job for today (the mission card), then two grouped doors:
  // Practice the Bee and Explore the World. Grown-up tools sit in their own
  // corner so a fast tapper can't land in Settings by accident.
  const LAST_PLAY = {
    buzzer: ["🛎️", "Buzzer Round", () => startBuzzer("regional")],
    final: ["🏆", "Final Round", () => startBuzzer("final")],
    oral: ["🎤", "Say-it Bee", () => startBee("oral")],
    nsf: ["✏️", "Quick Written Test", () => startBee("nsf")],
    exam: ["📋", "Championships Test", () => renderExamHome()],
  };
  function notePlay(k, t) { if (S) { S.lastPlay = { k, t: t || null, at: Date.now() }; save(); } }
  function resumeAction() {
    const lp = S.lastPlay;
    if (!lp || Date.now() - lp.at > 7 * 86400000) return null;
    if (lp.k === "learn") {
      const t = window.GEO_DATA.TOPICS.find((x) => x.id === lp.t);
      if (!t) return null;
      const total = learnBook(t.id).pages.length;
      if ((S.learnPos[t.id] || 0) >= total) return null;
      return { label: `📖 Keep reading: ${esc(t.name)}`, go: () => renderLearnCover(t.id) };
    }
    const m = LAST_PLAY[lp.k];
    return m ? { label: `${m[0]} ${m[1]} again`, go: m[2] } : null;
  }
  function renderHome() {
    if (QUEST()) return window.QuestUI.home();
    const r = E.rank(S);
    const nextXp = r.next ? r.next[0] : null;
    const pct = nextXp ? Math.min(100, Math.round(((S.xp - r.at) / (nextXp - r.at)) * 100)) : 100;
    const streak = E.dayStreak(S);
    const qp = E.questProgress(S);
    const c = E.coach(S);
    const places = (n) => `<b>${n}</b> place${n === 1 ? "" : "s"}`;
    const lines = [];
    if (c.days != null && c.days < 0) {
      lines.push(`🏁 <b>The bee is done — you did it!</b>`);
      lines.push(`Now it's free exploring: new places, new flags, no countdown.`);
    } else if (c.days === 0) {
      lines.push(`🏆 <b>Bee day is TODAY — you've got this!</b>`);
    } else if (c.days != null) {
      lines.push(`🗓️ <b>${c.days} day${c.days > 1 ? "s" : ""}</b> until ${esc(S.settings.beeName || "the bee")}!`);
      // the plan line must tell the truth about what the engine will serve
      if (c.phase === "polish") lines.push(`✨ Polish days: only questions you already know. Make them super fast!`);
      else if (c.phase === "taper") lines.push(`🎯 Review week: ${places(c.dueN)} to remember and practice bees. New facts come back after the bee.`);
      else lines.push(`Today: ${places(c.dueN)} to remember, and about <b>${c.perDay}</b> new ones.`);
    } else {
      lines.push(c.dueN > 0 ? `🌟 ${places(c.dueN)} to remember today` : `🌟 New places are waiting for you!`);
    }
    const resume = resumeAction();
    const qpct = Math.round((qp.done / qp.target) * 100);
    show("#screen-home");
    $("#screen-home").innerHTML = `
      <div class="card hero home-hero">
        <button class="mascot-btn" id="btn-profile" aria-label="Switch explorer (now ${esc(S.name)})">
          <span class="mascot bounce" aria-hidden="true">${esc(S.avatar || "🌍")}</span>
        </button>
        <div class="hero-text">
          <h1>Hi, ${esc(S.name)}!</h1>
          <div class="xp-bar" role="progressbar" aria-label="Points to next rank" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div>
          <div class="muted xp-cap">${S.xp} points${nextXp ? ` · ${nextXp - S.xp} more to ${r.next[2]} ${r.next[1]}` : " · top rank!"}</div>
        </div>
        <div class="chip-row">
          <span class="rank-chip">${r.emoji} ${r.name}</span>
          ${streak > 1 ? `<span class="rank-chip streak-chip">🔥 ${streak}-day streak</span>` : ""}
          <button class="rank-chip sticker-chip" id="btn-stickers">🎒 ${(S.stickers || []).length} stickers</button>
        </div>
      </div>
      <section class="card coach" aria-label="Today's mission">
        ${lines.map((l) => `<p class="coach-line">${l}</p>`).join("")}
        <button class="big green" id="btn-play">▶ Play Adventure</button>
        ${c.mockDue ? `<button class="big amber" id="btn-mock">🐝 Time for a practice bee →</button>` : ""}
        ${resume ? `<button class="big ghost" id="btn-resume">${resume.label}</button>` : ""}
        <div class="quest-bar">
          <span>🎯 Answer <b>${qp.target}</b> questions today · <b>${qp.done}</b> so far${qp.claimed ? " ✅" : ""}</span>
          <div class="bar" role="progressbar" aria-label="Daily quest" aria-valuemin="0" aria-valuemax="${qp.target}" aria-valuenow="${qp.done}"><div class="seg-mastered" style="width:${qpct}%"></div></div>
        </div>
      </section>
      <button class="home-tile bee-tile" id="btn-bee">
        <span class="ht-emoji" aria-hidden="true">🐝</span>
        <span><b>Practice the Bee</b><small>Buzz in out loud, or try a written test</small></span>
      </button>
      <section class="explore" aria-labelledby="explore-h">
        <h2 id="explore-h">Explore the world</h2>
        <div class="explore-grid">
          <button class="home-tile" id="btn-learn"><span class="ht-emoji" aria-hidden="true">📚</span><span><b>Field Book</b><small>Read about places</small></span></button>
          <button class="home-tile nav-tile" id="btn-home-nav"><span class="ht-emoji" aria-hidden="true">🧭</span><span><b>World Navigator</b><small>See every place you've learned</small></span></button>
          <button class="home-tile" id="btn-home-globe"><span class="ht-emoji" aria-hidden="true">🌍</span><span><b>Spin the Globe</b><small>Tap any country</small></span></button>
          <button class="home-tile" id="btn-atlas"><span class="ht-emoji" aria-hidden="true">🗺️</span><span><b>My Atlas</b><small>Watch your map fill in</small></span></button>
        </div>
      </section>
      <button class="grownups-btn" id="btn-grownups">👪 For grown-ups: progress &amp; settings</button>`;
    $("#btn-play").onclick = () => startPractice();
    if (c.mockDue) $("#btn-mock").onclick = beePicker;
    if (resume) $("#btn-resume").onclick = resume.go;
    $("#btn-bee").onclick = beePicker;
    $("#btn-learn").onclick = renderLearnTopics;
    $("#btn-home-globe").onclick = () => renderGlobe({ back: renderHome });
    $("#btn-home-nav").onclick = () => renderNavigator({ back: renderHome });
    $("#btn-atlas").onclick = renderAtlas;
    $("#btn-profile").onclick = profileOverlay;
    $("#btn-stickers").onclick = stickersOverlay;
    $("#btn-grownups").onclick = grownupsOverlay;
  }
  function grownupsOverlay() {
    const d = E.coach(S).days;
    const beeHint = d == null ? "Set the bee date to get a countdown plan"
      : d < 0 ? "The bee date has passed: set the next one" : "Bee date, topics, voice, sync";
    openDialog("For grown-ups", `
      <h2>👪 For grown-ups</h2>
      <div class="profile-list">
        <button class="ghost profile-btn" data-pick="progress">📊 Progress<br><span class="note">What's mastered, what needs work, past mock bees</span></button>
        <button class="ghost profile-btn" data-pick="settings">⚙️ Settings<br><span class="note">${beeHint}</span></button>
      </div>`, (k) => (k === "progress" ? renderProgress() : renderSettings()));
  }

  // ---------- My Atlas: the mastery map ----------
  // set when a Field Book page was opened by tapping the Atlas, so the page's
  // back button returns to the Atlas instead of the chapter cover
  let atlasReturn = false;
  function learnBack(topicId) {
    if (atlasReturn === "nav") { atlasReturn = false; return renderNavigator(); }
    if (atlasReturn) { atlasReturn = false; return renderAtlas(); }
    renderLearnCover(topicId);
  }
  // The child SEES the US and the world fill in with color as places become
  // known: grey = not met yet, yellow = learning, light green = known,
  // deep green = mastered. Tap a place → its Field Book page.
  function atlasLevel(ids) {
    // strongest evidence across the place's facts (map + capital)
    let best = 0;
    for (const id of ids) {
      const r = S.facts[id];
      if (!r || r.b === 0) continue;
      const solid = E.solidKnown(r);
      const lvl = r.b >= 4 && solid ? 3 : r.b >= 3 && solid ? 2 : 1;
      if (lvl > best) best = lvl;
    }
    return best; // 0 unseen · 1 learning · 2 known · 3 mastered
  }
  const ATLAS_CLASS = ["atl-unseen", "atl-learning", "atl-known", "atl-mastered"];
  function paintAtlas(container, kind, prefixes) {
    const counts = [0, 0, 0, 0];
    container.querySelectorAll("path[data-name]").forEach((p) => {
      const n = p.getAttribute("data-name");
      const ids = prefixes.map((pre) => pre + n).filter((id) => Q.byId[id]);
      if (!ids.length) { p.classList.add("atl-off"); return; } // not in the book (yet)
      const lvl = atlasLevel(ids);
      counts[lvl]++;
      p.classList.add(ATLAS_CLASS[lvl]);
      p.classList.add("atl");
    });
    container.addEventListener("click", (e) => {
      const p = e.target.closest("path[data-name]");
      if (!p) return;
      const name = p.getAttribute("data-name");
      const topic = kind === "us" ? "usmap" : "worldmap";
      const idx = learnBook(topic).pages.findIndex(
        (pg) => pg.fact && pg.fact.id === (kind === "us" ? "um:" : "wm:") + name);
      if (idx >= 0) { atlasReturn = true; renderLearnDeck(topic, idx); }
    });
    return counts;
  }
  function renderAtlas() {
    show("#screen-progress");
    $("#screen-progress").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">🗺️ My Atlas</span>
      </div>
      <div class="card">
        <p class="muted" style="margin-bottom:8px">Watch your world fill in with color! Tap any place to read its page.</p>
        <div class="atlas-legend">
          <span><i class="atl-chip atl-unseen"></i> not met yet</span>
          <span><i class="atl-chip atl-learning"></i> learning</span>
          <span><i class="atl-chip atl-known"></i> known</span>
          <span><i class="atl-chip atl-mastered"></i> mastered</span>
        </div>
        <h2 style="margin-top:10px">🇺🇸 United States</h2>
        <div class="atlas-map" id="atlas-us">${mapHTML({ kind: "us" })}</div>
        <p class="summary-line" id="atlas-us-line"></p>
        <h2>🌍 The World <button class="icon-btn small" id="btn-atlas-globe" style="margin-left:8px">Spin it on the globe</button></h2>
        <div class="atlas-map" id="atlas-world">${mapHTML({ kind: "world" })}</div>
        <p class="summary-line" id="atlas-world-line"></p>
      </div>`;
    const us = paintAtlas($("#atlas-us"), "us", ["um:", "st:"]);
    const wd = paintAtlas($("#atlas-world"), "world", ["wm:", "cc:"]);
    $("#atlas-us-line").textContent = `${us[2] + us[3]} of ${us.reduce((a, b) => a + b, 0)} states known · ${us[3]} mastered`;
    $("#atlas-world-line").textContent = `${wd[2] + wd[3]} of ${wd.reduce((a, b) => a + b, 0)} countries known · ${wd[3]} mastered`;
    $("#btn-back").onclick = renderHome;
    $("#btn-atlas-globe").onclick = () => renderGlobe({ back: renderAtlas });
  }

  // ---------- World Navigator: an old-map war room over everything Learn teaches ----------
  let NAV_INDEX = null;
  function navIndex() {
    if (NAV_INDEX) return NAV_INDEX;
    const factOf = new Map();
    for (const f of Q.facts) if (f.item) factOf.set(f.item, f);
    const items = [], prose = [];
    for (const t of window.GEO_DATA.TOPICS) {
      if (t.kind !== "items") continue;
      for (const it of t.items) if (factOf.has(it)) items.push({ t, it, f: factOf.get(it) });
      for (const sec of t.secs || []) for (const pg of sec.read || []) {
        const o = typeof pg === "string" ? { p: pg } : pg;
        prose.push({ t, sec, text: o.p, adv: !!o.adv });
      }
    }
    return (NAV_INDEX = { items, prose });
  }
  const navRe = (term) => new RegExp("(^|[^\\p{L}])" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}])", "iu");
  function navPlaceInfo(p) {
    const X = navIndex();
    const terms = [p.n, ...(p.al || [])].filter((x) => x && x.length >= 2);
    const strip = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
    const res = terms.map((t) => navRe(strip(t)));
    const hit = (s) => res.some((r) => r.test(strip(s)));
    const keys = new Set(terms.map((t) => Q.normalize(t)));
    const strong = [], weak = [];
    for (const x of X.items) {
      if (keys.has(Q.normalize(x.it.a))) strong.push(x);
      else if (hit(x.it.q)) weak.push(x);
    }
    const facts = strong.concat(weak);
    const adv = S.settings && S.settings.advanced;
    const pages = [];
    for (const pr of X.prose) {
      const prot = pr.text.replace(/\b(St|Mt|Ft|Dr|D\.C|U\.S)\./g, "$1§");
      const sents = (prot.match(/[^.!]+[.!]+(\s|$)/g) || [prot]).map((x) => x.replace(/§/g, "."));
      const i = sents.findIndex((s) => hit(s));
      if (i < 0) continue;
      const st = i > 0 && /^\s*(It|Its|It's|They|Their|This|These|He|She|There)\b/.test(sents[i]) ? i - 1 : i;
      const text = sents.slice(st, st + 2).join("").trim();
      const own = navRe(strip(p.n)).test(strip(sents[i]));
      pages.push({ pr, text, own, first: i === 0, ok: !pr.adv || adv });
    }
    pages.sort((a, b) => (b.own - a.own) || (b.ok - a.ok) || (b.first - a.first));
    const out = pages.slice(0, 2).map((x) => {
      const pi = learnBook(x.pr.t.id).pages.findIndex((pg) => pg.prose === x.pr.text);
      return { text: x.text, topic: x.pr.t.id, page: pi >= 0 ? pi : null, chapter: x.pr.t.name };
    });
    const ids = facts.map((x) => x.f.id);
    return {
      level: atlasLevel(ids), ids,
      facts: facts.slice(0, 4).map((x) => ({ q: x.it.q, a: x.it.a, x: x.it.x })),
      pages: out,
    };
  }
  function renderNavigator(o) {
    o = o || {};
    if (!window.Navigator || !window.GEO_PLACES) return renderGlobe(o);
    show("#screen-learn");
    document.body.classList.add("nav-full");   // the Navigator takes the whole screen
    $("#screen-learn").innerHTML = `
      <div class="quiz-top nav-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">🧭 World Navigator</span>
        <button class="icon-btn small" id="btn-nav-globe">🌍 Simple globe</button>
      </div>
      <div id="navigator"></div>`;
    $("#btn-back").onclick = o.back || renderHome;
    $("#btn-nav-globe").onclick = () => renderGlobe({ back: () => renderNavigator(o) });
    navView = window.Navigator.create($("#navigator"), {
      country: countryOf,
      countryLevel: (n) => (countryOf(n) ? globeLevel(n) : 0),
      countryPage: (n) => Math.max(0, learnBook("worldmap").pages.findIndex((pg) => pg.fact && pg.fact.id === "wm:" + n)),
      placeInfo: navPlaceInfo,
      flagHTML: (c) => (c ? mediaHTML({ type: "flag", code: Q.flagCode(c.f), emoji: c.f }, false) : ""),
      onRead: (topic, page) => { atlasReturn = "nav"; renderLearnDeck(topic, page); },
      speak: (t) => forceSpeak(t),
      notePlace: (inf) => { inf.ids.slice(0, 3).forEach((id) => E.noteSeen(S, id)); save(); },
      fill: true,
    });
    // the layer chips ride in the top bar, so the globe gets every other pixel
    $(".nav-top").insertBefore($("#navigator .nav-res"), $("#btn-nav-globe"));
    if (o.focus) navView.flyToPlace(o.focus);
  }

  // ---------- the Globe: spin it, tap a country, play Find it ----------
  // A country fact that has a place on the globe (map, capital and flag pages).
  function globeName(f) {
    if (!f || !f.src || !f.src.n || !/^(wm|cc|fl):/.test(f.id)) return null;
    return window.Globe && window.GEO_GLOBE && f.id.slice(3) === f.src.n ? f.src.n : null;
  }
  const COUNTRY = {};
  function countryOf(n) {
    if (!Object.keys(COUNTRY).length) window.GEO_DATA.COUNTRIES.forEach((c) => (COUNTRY[c.n] = c));
    return COUNTRY[n] || null;
  }
  function globeLevel(n) { return atlasLevel(["wm:" + n, "cc:" + n].filter((id) => Q.byId[id])); }
  let globeView = null;
  function renderGlobe(o) {
    o = o || {};
    const back = o.back || renderHome;
    const mode = o.mode || "explore";
    if (globeView) { globeView.destroy(); globeView = null; }
    show("#screen-learn");
    const tab = (id, label) => `<button class="${mode === id ? "on" : ""}" id="gt-${id}" role="tab" aria-selected="${mode === id}">${label}</button>`;
    $("#screen-learn").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">🌍 Globe</span>
        <span class="globe-tabs" role="tablist">${tab("explore", "Explore")}${tab("hunt", "Landscapes!")}${tab("find", "Find it!")}</span>
      </div>
      <div class="card globe-card">
        <div id="globe-top"></div>
        <div class="globe-body">
          <div>
            <div id="globe"></div>
            <div class="globe-tools">
              <button class="icon-btn small" id="g-zoom-in" aria-label="Zoom in">➕</button>
              <button class="icon-btn small" id="g-zoom-out" aria-label="Zoom out">➖</button>
              <button class="icon-btn small" id="g-reset">Whole Earth</button>
            </div>
          </div>
          <div id="globe-info" aria-live="polite"></div>
        </div>
      </div>`;
    $("#btn-back").onclick = () => { if (globeView) globeView.destroy(); back(); };
    ["explore", "hunt", "find"].forEach((m) => ($("#gt-" + m).onclick = () => renderGlobe({ ...o, mode: m, focus: null })));
    if (mode === "find") return globeFind(o);
    if (mode === "hunt") return globeHunt(o);
    globeExplore(o);
  }
  function globeTools(g) {
    $("#g-zoom-in").onclick = () => g.zoomBy(1.6);
    $("#g-zoom-out").onclick = () => g.zoomBy(1 / 1.6);
    $("#g-reset").onclick = () => g.reset();
  }
  // on a narrow screen the card sits under the globe: bring it into view
  function infoIntoView() {
    const el = $("#globe-info");
    if (!el || window.innerWidth >= 1000) return;
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight - 120) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  const GLOBE_CLASS = ["g-unseen", "g-learning", "g-known", "g-mastered"];
  const GLOBE_TINTS = "gbq.globe.tints";
  // Explore: the real Earth with its landscapes named. Tap a landscape tag
  // to learn how that kind of land looks from space, a country to meet it,
  // a kind in the legend to light up every place of that kind, or Spin!
  function globeExplore(o) {
    const LS = window.GEO_LANDSCAPES;
    let tintsOn = false;
    try { tintsOn = localStorage.getItem(GLOBE_TINTS) === "1"; } catch (e) {}
    $("#globe-top").innerHTML = `
      ${LS ? `<div class="scape-legend" role="group" aria-label="Kinds of land">${Object.entries(LS.TYPES).map(([id, t]) =>
        `<button class="scape-chip" data-t="${id}" aria-pressed="false" style="--tc:${t.color}"><i>${t.i}</i>${esc(t.name)}</button>`).join("")}</div>` : ""}
      <div class="globe-actions">
        <button class="big green spin-btn" id="g-spin"><span>🌀</span> Spin!</button>
        <button class="globe-switch" id="g-tints" aria-pressed="${tintsOn}">🎨 What I know</button>
      </div>
      <div class="atlas-legend" id="g-legend" ${tintsOn ? "" : "hidden"}>
        <span><i class="atl-chip atl-unseen"></i> not met yet</span>
        <span><i class="atl-chip atl-learning"></i> learning</span>
        <span><i class="atl-chip atl-known"></i> known</span>
        <span><i class="atl-chip atl-mastered"></i> mastered</span>
      </div>`;
    const g = (globeView = window.Globe.create($("#globe"), {
      hover: true,
      landscapes: !!LS,
      fillClass: (n) => (countryOf(n) ? GLOBE_CLASS[globeLevel(n)] : ""),
      onTap: (n) => globeCard(g, n, true),
      onLandscape: (r) => scapeCard(g, r, true),
    }));
    g.setTints(tintsOn);
    globeTools(g);
    $("#g-tints").onclick = (e) => {
      tintsOn = !tintsOn; g.setTints(tintsOn);
      e.currentTarget.setAttribute("aria-pressed", tintsOn);
      $("#g-legend").hidden = !tintsOn;
      try { localStorage.setItem(GLOBE_TINTS, tintsOn ? "1" : "0"); } catch (err) {}
    };
    let litType = null;
    document.querySelectorAll(".scape-chip").forEach((b) => (b.onclick = () => {
      const t = b.dataset.t;
      litType = litType === t ? null : t;
      document.querySelectorAll(".scape-chip").forEach((x) => x.setAttribute("aria-pressed", x.dataset.t === litType));
      g.lightType(litType);
      if (!litType) { g.ring(null); return; }
      // visit the biggest one of that kind and tell him how to spot it
      const r = LS.REGIONS.find((x) => x.type === t);
      g.flyToPoint([r.at[1], r.at[0]], 1.3, 1000);
      g.ring(null);
      typeCard(t);
      speak(LS.TYPES[t].about);
    }));
    // Spin! whirls the globe and lands on a landscape or a country he hasn't met
    const spinBtn = $("#g-spin");
    spinBtn.onclick = () => {
      spinBtn.classList.remove("whirl"); void spinBtn.offsetWidth; spinBtn.classList.add("whirl");
      const fresh = window.GEO_DATA.COUNTRIES.filter((c) => Q.byId["wm:" + c.n] && globeLevel(c.n) === 0 && g.has(c.n));
      const pickScape = LS && Math.random() < 0.45;
      if (pickScape) {
        const r = LS.REGIONS[Math.floor(Math.random() * LS.REGIONS.length)];
        g.ring(null); g.select(null);
        g.flyToPoint([r.at[1], r.at[0]], 1.4, 2200, { spins: 1, done: () => scapeCard(g, r, true) });
      } else {
        const pool = fresh.length ? fresh : window.GEO_DATA.COUNTRIES.filter((c) => g.has(c.n));
        const c = pool[Math.floor(Math.random() * pool.length)];
        g.ring(null); g.select(null);
        g.flyTo(c.n, 2200, { spins: 1, done: () => globeCard(g, c.n, true) });
      }
    };
    $("#globe-info").innerHTML = `<p class="muted globe-hint">👆 Tap a land tag like <b>🏜️ Sahara Desert</b> to see what it is, or tap a country to meet it. Flick the globe to make it spin!</p>`;
    if (o.focus && countryOf(o.focus)) { g.flyTo(o.focus, 1200); globeCard(g, o.focus, false); }
  }
  function typeCard(t) {
    const T = window.GEO_LANDSCAPES.TYPES[t];
    const regs = window.GEO_LANDSCAPES.REGIONS.filter((r) => r.type === t);
    $("#globe-info").innerHTML = `
      <div class="globe-info-card scape-card" style="--tc:${T.color}">
        <div class="gi-emoji">${T.i}</div>
        <div class="gi-body">
          <h2>${esc(T.name)}</h2>
          <span class="looks">From space: ${esc(T.looks)}</span>
          <p>${esc(T.about)}</p>
          <p class="muted">Lit up on the globe: ${regs.map((r) => esc(r.name)).join(", ")}.</p>
          <button class="icon-btn small" id="gi-say">🔊 Read it</button>
        </div>
      </div>`;
    $("#gi-say").onclick = () => forceSpeak(T.about);
    infoIntoView();
  }
  function scapeCard(g, r, say) {
    const T = window.GEO_LANDSCAPES.TYPES[r.type];
    g.select(null); g.ring(r, "hint");
    const said = `${r.name}. ${T.name}. ${r.note}`;
    $("#globe-info").innerHTML = `
      <div class="globe-info-card scape-card" style="--tc:${T.color}">
        <div class="gi-emoji">${T.i}</div>
        <div class="gi-body">
          <h2>${esc(r.name)}</h2>
          <span class="looks">${esc(T.name)} · looks ${esc(T.looks)}</span>
          <p>${esc(r.note)}</p>
          <p class="muted">${esc(T.about)}</p>
          <button class="icon-btn small" id="gi-say">🔊 Read it</button>
        </div>
      </div>`;
    $("#gi-say").onclick = () => forceSpeak(said + " " + T.about);
    if (say) speak(said);
    infoIntoView();
  }

  // Landscape hunt: "Tap the biggest rainforest!" He spins the real Earth and
  // taps the land itself, so he learns what each kind of land looks like.
  // A miss names what he tapped instead; after two misses the globe turns to
  // show it. Stars: 3 first try, 2 second, 1 shown. Play only: no fact records.
  const HUNT_LEN = 8;
  function globeHunt() {
    const LS = window.GEO_LANDSCAPES;
    if (!LS) return globeExplore({});
    const order = LS.REGIONS.slice().sort(() => Math.random() - 0.5).slice(0, HUNT_LEN);
    const run = { i: -1, stars: 0, cur: null, tries: 0, done: false };
    const near = (ll, r) => r.pts.some(([la, lo, rad]) => window.d3.geoDistance(ll, [lo, la]) * 180 / Math.PI <= rad + 1.5);
    const g = (globeView = window.Globe.create($("#globe"), {
      landscapes: false,
      fillClass: () => "",
      tappable: () => false,
      onPoint: (ll) => { tap(ll); return true; },
    }));
    globeTools(g);
    function clue(r) {
      const T = LS.TYPES[r.type];
      return `Find the <b>${esc(r.name)}</b>! It's ${T.i} ${esc(T.name.toLowerCase())}, so look for land that is <b>${esc(T.looks)}</b>.`;
    }
    function ask() {
      run.i++;
      if (run.i >= order.length) return end();
      const r = (run.cur = order[run.i]); run.tries = 0; run.done = false;
      g.ring(null); g.reset();
      $("#globe-top").innerHTML = `
        <div class="find-ask"><span class="stat">${run.i + 1} / ${order.length}</span>
          <span class="find-name">${LS.TYPES[r.type].i} Find the <b>${esc(r.name)}</b>!</span>
          <button class="icon-btn small" id="find-say" aria-label="Say it again">🔊</button>
          <span class="stat hunt-stars">⭐ ${run.stars}</span></div>`;
      $("#find-say").onclick = () => forceSpeak("Find the " + r.name);
      $("#globe-info").innerHTML = `<p class="globe-hint">${clue(r)} Spin the globe and tap right on it.</p>`;
      speak("Find the " + r.name + "!");
    }
    function whatIsAt(ll) {
      const hit = LS.REGIONS.find((x) => x !== run.cur && near(ll, x));
      return hit ? hit.name : null;
    }
    function tap(ll) {
      const r = run.cur;
      if (!r || run.done) return;
      if (near(ll, r)) {
        run.done = true;
        const s = run.tries === 0 ? 3 : 2;
        run.stars += s;
        g.ring(r, "good");
        sndGood();
        if (run.tries === 0) confetti(14);
        $("#globe-info").innerHTML = `<div class="feedback good"><b>${run.tries === 0 ? "🎉 You found it!" : "✅ There it is!"}</b> ${"⭐".repeat(s)}<br>${esc(r.note)}
          <div class="row" style="margin-top:8px"><button class="big green" id="find-next">${run.i + 1 >= order.length ? "See my stars 🏁" : "Next ▶"}</button></div></div>`;
        $("#find-next").onclick = ask;
        speak((run.tries === 0 ? "You found it! " : "There it is! ") + r.note);
        infoIntoView();
        return;
      }
      run.tries++;
      sndBad();
      const other = whatIsAt(ll), T = LS.TYPES[r.type];
      if (run.tries === 1) {
        $("#globe-info").innerHTML = `<div class="feedback"><b>${other ? "That's the " + esc(other) + "." : "Not quite."}</b> Try again! Look for land that is <b>${esc(T.looks)}</b>.</div>`;
        speak((other ? "That's the " + other + ". " : "Not quite. ") + "Try again! Look for land that is " + T.looks + ".");
        return;
      }
      run.done = true;
      run.stars += 1;
      g.ring(r, "good");
      g.flyToPoint([r.at[1], r.at[0]], 1.4, 1100);
      $("#globe-info").innerHTML = `<div class="feedback"><b>Here's the ${esc(r.name)}.</b> ⭐ See how it looks ${esc(T.looks)}? ${esc(r.note)}
        <div class="row" style="margin-top:8px"><button class="big green" id="find-next">${run.i + 1 >= order.length ? "See my stars 🏁" : "Next ▶"}</button></div></div>`;
      $("#find-next").onclick = ask;
      speak("Here's the " + r.name + ".");
      infoIntoView();
    }
    function end() {
      g.ring(null); g.reset();
      const max = order.length * 3;
      if (run.stars >= max * 0.75) { confetti(26); sndLevel(); }
      $("#globe-top").innerHTML = "";
      $("#globe-info").innerHTML = `<div class="globe-info-card" style="display:block;text-align:center">
        <h2>⭐ ${run.stars} of ${max} stars!</h2>
        <p class="muted">${run.stars >= max * 0.75 ? "You can read the land like a real explorer." : "Every landscape you find makes the next one easier to spot."}</p>
        <div class="row" style="gap:10px;justify-content:center">
          <button class="big green" id="find-again">Play again ▶</button>
          <button class="big ghost" id="find-explore">Explore 🌍</button>
        </div></div>`;
      $("#find-again").onclick = () => renderGlobe({ mode: "hunt", back: $("#btn-back").onclick });
      $("#find-explore").onclick = () => renderGlobe({ mode: "explore", back: $("#btn-back").onclick });
      speak("You got " + run.stars + " stars!");
    }
    ask();
  }
  function globeCard(g, n, tapped) {
    const c = countryOf(n);
    if (!c) return;
    if (g.ring) g.ring(null);
    g.select(null); g.select(n, "sel");
    if (Q.byId["wm:" + n]) { E.noteSeen(S, "wm:" + n); save(); }
    const page = learnBook("worldmap").pages.findIndex((pg) => pg.fact && pg.fact.id === "wm:" + n);
    const said = `${c.n}. Its capital is ${c.c}.` + (c.x ? " " + c.x : "");
    $("#globe-info").innerHTML = `
      <div class="globe-info-card">
        <div class="gi-flag">${mediaHTML({ type: "flag", code: Q.flagCode(c.f), emoji: c.f }, false)}</div>
        <div class="gi-body">
          <h2>${esc(c.n)}</h2>
          <p><b>Capital:</b> ${esc(c.c)}${c.big && c.big !== c.c ? ` &nbsp;·&nbsp; <b>Biggest city:</b> ${esc(c.big)}` : ""}</p>
          <p><b>Continent:</b> ${esc(c.k)}</p>
          ${c.x ? `<p class="muted">💡 ${esc(c.x)}</p>` : ""}
          <div class="row" style="gap:8px">
            <button class="icon-btn small" id="gi-say">🔊 Read it</button>
            ${page >= 0 ? `<button class="icon-btn small" id="gi-page">📖 Field Book page</button>` : ""}
          </div>
        </div>
      </div>`;
    $("#gi-say").onclick = () => forceSpeak(said);
    const pg = $("#gi-page");
    if (pg) pg.onclick = () => { atlasReturn = false; renderLearnDeck("worldmap", page); };
    if (tapped) speak(said);
    infoIntoView();
  }

  // Find it: name a country, he taps it. First try counts as right; a miss
  // gets one more try, then the globe turns to show where it is. Answers
  // count toward the world-map facts like any other question.
  const FIND_LEN = 10;
  function findPool() {
    const tier = (S.topics.worldmap && S.topics.worldmap.tier) || 1;
    return window.GEO_DATA.COUNTRIES.filter((c) => Q.byId["wm:" + c.n] && Q.byId["wm:" + c.n].tier <= tier + 1);
  }
  function findPick(used) {
    const now = Date.now();
    const pool = findPool().filter((c) => !used.has(c.n));
    if (!pool.length) return null;
    const w = pool.map((c) => {
      const r = S.facts["wm:" + c.n];
      if (!r || r.b === 0) return 2;          // not met yet
      if (r.b <= 2) return 3;                 // shaky
      if (r.due && r.due <= now) return 3;    // due for review
      return r.b >= 4 ? 0.3 : 1;
    });
    let x = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x <= 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  function globeFind() {
    const run = { i: 0, right: 0, used: new Set(), cur: null, tries: 0, done: false };
    const g = (globeView = window.Globe.create($("#globe"), {
      fillClass: (n) => (countryOf(n) ? "g-land" : ""),
      onTap: (n) => tap(n),
    }));
    globeTools(g);
    function ask() {
      const c = findPick(run.used);
      if (!c || run.i >= FIND_LEN) return end();
      run.used.add(c.n); run.cur = c; run.tries = 0; run.done = false; run.i++;
      g.select(null); g.reset();
      $("#globe-top").innerHTML = `
        <div class="find-ask"><span class="stat">${run.i} / ${FIND_LEN}</span>
          <span class="find-name">Find <b>${esc(c.n)}</b>!</span>
          <button class="icon-btn small" id="find-say" aria-label="Say it again">🔊</button>
          <span class="stat">✅ ${run.right}</span></div>`;
      $("#find-say").onclick = () => forceSpeak("Find " + c.n);
      $("#globe-info").innerHTML = `<p class="muted globe-hint">Spin the globe and tap ${esc(c.n)}. ${c.k === "Oceania" ? "Tiny island countries are dots." : ""}</p>`;
      speak("Find " + c.n + "!");
    }
    function tap(n) {
      const c = run.cur;
      if (!c || run.done) return;
      if (n === c.n) {
        run.done = true;
        g.select(n, "good");
        if (run.tries === 0) run.right++;
        record(run.tries === 0);
        $("#globe-info").innerHTML = `<div class="feedback good"><b>${run.tries === 0 ? "🎉 Yes! That's" : "✅ There it is:"} ${esc(c.n)}!</b> Its capital is ${esc(c.c)}.
          <div class="row" style="margin-top:8px"><button class="big green" id="find-next">${run.i >= FIND_LEN ? "See my score 🏁" : "Next ▶"}</button></div></div>`;
        $("#find-next").onclick = ask;
        infoIntoView();
        if (run.tries === 0) sndGood();
        speak(run.tries === 0 ? "Yes! " + c.n : c.n);
        return;
      }
      run.tries++;
      g.select(n, "bad");
      sndBad();
      if (run.tries === 1) {
        $("#globe-info").innerHTML = `<div class="feedback"><b>That's ${esc(n)}.</b> Try again! Hint: ${esc(c.n)} is in <b>${esc(c.k)}</b>.</div>`;
        speak("That's " + n + ". Try again! It's in " + c.k + ".");
        return;
      }
      run.done = true;
      record(false);
      g.select(c.n, "good");
      g.flyTo(c.n, 1100);
      $("#globe-info").innerHTML = `<div class="feedback"><b>Here's ${esc(c.n)}</b>, in ${esc(c.k)}. Its capital is ${esc(c.c)}.
        <div class="row" style="margin-top:8px"><button class="big green" id="find-next">${run.i >= FIND_LEN ? "See my score 🏁" : "Next ▶"}</button></div></div>`;
      $("#find-next").onclick = ask;
      infoIntoView();
      speak("Here's " + c.n + ".");
    }
    function record(correct) {
      const id = "wm:" + run.cur.n, f = Q.byId[id];
      if (!f) return;
      const events = E.record(S, null, { factId: id, form: "which", kind: "mapclick", tier: f.tier, flags: {}, answerText: run.cur.n }, correct);
      if (correct) S.xp += 10 * f.tier;
      save();
      if (events.some((e) => e.type === "levelup" || e.type === "badge" || e.type === "quest")) { confetti(26); sndLevel(); }
    }
    function end() {
      g.select(null); g.reset();
      if (run.right >= 7) confetti(24);
      $("#globe-top").innerHTML = "";
      $("#globe-info").innerHTML = `<div class="globe-info-card" style="display:block;text-align:center">
        <h2>${run.right} of ${run.i} on the first try!</h2>
        <p class="muted">${run.right >= 8 ? "You really know your way around the world." : "Every country you find makes the next one easier."}</p>
        <div class="row" style="gap:10px;justify-content:center">
          <button class="big green" id="find-again">Play again ▶</button>
          <button class="big ghost" id="find-explore">Explore 🌍</button>
        </div></div>`;
      $("#find-again").onclick = () => renderGlobe({ mode: "find", back: $("#btn-back").onclick });
      $("#find-explore").onclick = () => renderGlobe({ mode: "explore", back: $("#btn-back").onclick });
      speak(run.right + " of " + run.i + " on the first try!");
    }
    ask();
  }

  function stickersOverlay() {
    const owned = S.stickers || [];
    const total = E.STICKERS.length;
    openDialog("Sticker book", `
      <h2>🎒 Sticker book</h2>
      <p class="muted">${owned.length} of ${total} collected. Win rounds and daily quests to earn more!</p>
      <div class="sticker-grid">
        ${E.STICKERS.map((s) => `<span class="sticker ${owned.includes(s) ? "" : "locked"}" ${owned.includes(s) ? "" : 'aria-label="not earned yet"'}>${owned.includes(s) ? s : "❔"}</span>`).join("")}
      </div>`);
  }

  // ---------- learn mode (curriculum browser) ----------
  // Teaching diagrams on specific textbook pages: "topic|section|pageIndex"
  // → scene key in js/scenes.js (labeled concept art, not decoration).
  const PAGE_ART = {
    "maps|The Big Picture|1": "poles",
    "maps|Finding Your Way|1": "compass8",
    "maps|Lines Around the Globe|0": "hemispheres",
    "maps|Lines Around the Globe|1": "latlon",
    "continents|How the World Fits Together|0": "hemispheres",
    "usphys|Lakes & Coasts|0": "greatlakes",
    "worldphys|Mountains & High Places|0": "plates",
    "worldphys|Straits, Capes & Currents|0": "strait",
    "concepts|Shapes of the Land|0": "landforms",
    "concepts|River & Water Words|0": "riverparts",
    "concepts|River & Water Words|1": "strait",
    "concepts|Biomes: Hot, Cold & Wet|1": "biomestrip",
    "concepts|Fire & Ice: A Restless Earth|0": "volcanocut",
    "india|Mountains, Rivers & Monsoon|2": "monsoon",
    "animals|Poles & Oceans|0": "poles",
  };
  // A chapter is a "book": section divider pages followed by that section's
  // fact pages. Grouped chapters section by region/continent; item chapters
  // use authored index ranges; chapters without sections are plain decks.
  function learnBook(topicId) {
    const t = window.GEO_DATA.TOPICS.find((x) => x.id === topicId) || {};
    const all = E.topicFacts(S, topicId);
    const byTier = (arr) => arr.slice().sort((a, b) => a.tier - b.tier);
    const pages = [], toc = [];
    const pushSec = (sec, facts) => {
      if (!facts.length) return;
      toc.push({ name: sec.n, page: pages.length, count: facts.length });
      pages.push({ sec, part: toc.length });
      facts.forEach((f) => pages.push({ fact: f, sec }));
    };
    // prose sections: divider page + written textbook pages (advanced pages
    // only in advanced mode); facts stay in the quiz bank, reading marks them seen
    const pushProseSec = (sec, facts) => {
      const adv = S.settings && S.settings.advanced;
      const reads = (sec.read || [])
        .map((pg) => (typeof pg === "string" ? { p: pg } : pg))
        .filter((pg) => !pg.adv || adv);
      if (!reads.length) return false;
      toc.push({ name: sec.n, page: pages.length, count: reads.length });
      pages.push({ sec, part: toc.length });
      reads.forEach((pg, pi) =>
        pages.push({ sec, prose: pg.p, art: pg.art || PAGE_ART[`${t.id}|${sec.n}|${pi}`], facts }));
      return true;
    };
    if (t.secBy && t.secMeta) {
      const used = new Set();
      for (const sec of t.secMeta) {
        const facts = byTier(all.filter((f) => f.src && f.src[t.secBy] === sec.key));
        facts.forEach((f) => used.add(f.id));
        pushSec(sec, facts);
      }
      const rest = all.filter((f) => !used.has(f.id));
      pushSec({ n: "More to Explore", scene: t.scene, intro: "A few more treasures that deserve a page of their own." }, byTier(rest));
    } else if (t.secs && t.items) {
      for (let i = 0; i < t.secs.length; i++) {
        const from = t.secs[i].from;
        const to = i + 1 < t.secs.length ? t.secs[i + 1].from : Infinity;
        // curated narrative order within a section — no tier sort
        const facts = all.filter((f) => {
          const ix = t.items.indexOf(f.src);
          return ix >= from && ix < to;
        });
        if (!facts.length) continue; // e.g. all-advanced section with advanced off
        if (!pushProseSec(t.secs[i], facts)) pushSec(t.secs[i], facts);
      }
    } else {
      byTier(all).forEach((f) => pages.push({ fact: f }));
    }
    return { pages, toc };
  }
  // Declarative atlas text for structured chapters — a book entry, not a quiz.
  function atlasEntry(topicId, f) {
    const s = f.src || {};
    if (topicId === "states") {
      const big = s.big ? ` Its largest city is ${s.big}.` : " The capital is also its largest city.";
      return { title: `${s.n} — “${s.nick}”`,
        prose: `${s.c} is the capital of ${s.n}, in the ${s.r} region.${big}`,
        note: s.feat || null };
    }
    if (topicId === "usmap" || topicId === "worldmap") {
      return { title: s.n + (topicId === "worldmap" && s.f ? " " + s.f : ""), prose: f.fact, note: null };
    }
    if (topicId === "capitals") {
      const big = s.big ? ` Its largest city is ${s.big}.` : "";
      return { title: `${s.n} ${s.f || ""}`,
        prose: `${s.c} is the capital of ${s.n}, a country in ${s.k}.${big}`,
        note: s.x || null };
    }
    if (topicId === "flags") {
      return { title: `The flag of ${s.n}`,
        prose: `This flag belongs to ${s.n}, a country in ${s.k}. Its capital is ${s.c}.`,
        note: s.x || null };
    }
    return null;
  }
  // Section illustration, falling back to the chapter's art.
  function secSceneHTML(sec, topicId) {
    if (sec && sec.scene && window.GEO_SCENES && window.GEO_SCENES[sec.scene]) return window.GEO_SCENES[sec.scene];
    return sceneHTML(topicId);
  }
  function renderLearnTopics() {
    const topics = E.enabledTopics(S).filter((t) => !t.quizOnly);
    show("#screen-learn");
    $("#screen-learn").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">📚 Field Book</span>
      </div>
      <div class="card">
        <button class="globe-banner" id="btn-globe">
          <span class="gb-emoji">🌍</span>
          <span><b>Spin the Globe</b><br><small>Tap any country to learn it, or play Find it!</small></span>
        </button>
        <h2>Pick a chapter</h2>
        <p class="muted" style="margin-bottom:12px">Read the Field Book at your own pace — no scores, no timers. Quiz yourself whenever you're ready!</p>
        <div class="learn-grid">
          ${topics.map((t, i) => {
            const total = learnBook(t.id).pages.length;
            const seen = Math.min(S.learnPos[t.id] || 0, total);
            return `<button class="learn-tile" data-id="${t.id}">
              <span class="lt-emoji">${t.emoji}</span>
              <span class="lt-name">Ch. ${i + 1} · ${esc(t.name)}</span>
              <span class="lt-count">${seen}/${total} pages</span>
            </button>`;
          }).join("")}
        </div>
      </div>`;
    $("#btn-back").onclick = renderHome;
    $("#btn-globe").onclick = () => renderGlobe({ back: renderLearnTopics });
    document.querySelectorAll(".learn-tile").forEach((b) => {
      b.onclick = () => renderLearnCover(b.dataset.id);
    });
  }
  // Chapter illustration: real map for the map chapters, SVG scene otherwise.
  function sceneHTML(topicId) {
    const t = window.GEO_DATA.TOPICS.find((x) => x.id === topicId) || {};
    if (t.scene === "usmap") return mapHTML({ kind: "us" });
    if (t.scene === "worldmap") return mapHTML({ kind: "world" });
    return (window.GEO_SCENES && window.GEO_SCENES[t.scene]) || "";
  }
  // Chapter cover: illustration, explanation, and a table of contents.
  function renderLearnCover(topicId) {
    const t = window.GEO_DATA.TOPICS.find((x) => x.id === topicId);
    notePlay("learn", topicId);
    const book = learnBook(topicId);
    const total = book.pages.length;
    const chapterNo = E.enabledTopics(S).filter((x) => !x.quizOnly).findIndex((x) => x.id === topicId) + 1;
    const pos = Math.min(S.learnPos[topicId] || 0, total);
    show("#screen-learn");
    $("#screen-learn").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Field Book</button>
        <span class="stat">${t.emoji} Chapter ${chapterNo}</span>
        <button class="icon-btn" id="btn-quiz-topic" title="Quiz this whole chapter">🎯 Quiz</button>
      </div>
      <div class="card book-cover">
        <div class="bc-scene">${sceneHTML(topicId)}</div>
        <div class="bc-kicker">Chapter ${chapterNo}</div>
        <h1>${esc(t.name)}</h1>
        <p class="bc-intro">${esc(t.intro || "")}</p>
        ${book.toc.length ? `<div class="bc-toc">
          <div class="bc-toc-title">In this chapter</div>
          ${book.toc.map((s, i) => `<button class="toc-row" data-page="${s.page}">
            <span class="toc-name">${i + 1}. ${esc(s.name)}</span>
            <span class="toc-dots"></span>
            <span class="toc-page">p. ${s.page + 1}</span>
          </button>`).join("")}
        </div>` : ""}
        <div class="bc-progress">
          <div class="bar"><div class="seg-mastered" style="width:${total ? (pos / total) * 100 : 0}%"></div></div>
          <span class="counts">${pos} of ${total} pages read</span>
        </div>
        <button class="big green" id="btn-start-reading">${pos > 0 && pos < total ? `Continue reading — page ${pos + 1} ▶` : pos >= total ? "Read it again 📖" : "Start reading ▶"}</button>
      </div>`;
    $("#btn-back").onclick = renderLearnTopics;
    $("#btn-quiz-topic").onclick = () => startPractice(topicId, true);
    $("#btn-start-reading").onclick = () =>
      renderLearnDeck(topicId, pos >= total ? 0 : pos);
    document.querySelectorAll(".toc-row").forEach((b) => {
      b.onclick = () => renderLearnDeck(topicId, parseInt(b.dataset.page, 10));
    });
    speak(t.intro);
  }
  function renderLearnDeck(topicId, idx, dir) {
    const book = learnBook(topicId);
    const pages = book.pages;
    if (!pages.length) return renderLearnTopics();
    idx = Math.max(0, Math.min(idx, pages.length - 1));
    S.learnPos[topicId] = Math.max(S.learnPos[topicId] || 0, idx + 1);
    const page = pages[idx];
    const f = page.fact;
    if (f) E.noteSeen(S, f.id);
    save();
    const m = topicMeta(topicId);
    const turn = dir === "back" ? "turn-back" : "turn-fwd";
    show("#screen-learn");

    if (!f && !page.prose) {
      // section divider page
      const sec = page.sec;
      $("#screen-learn").innerHTML = `
        <div class="quiz-top">
          <button class="icon-btn" id="btn-back">← Chapter</button>
          <span class="stat">${m.emoji} ${idx + 1} / ${pages.length}</span>
          <button class="icon-btn" id="btn-quiz-topic" title="Quiz this whole chapter">🎯 Quiz</button>
        </div>
        <div class="card book-page sec-page ${turn}">
          <div class="bp-ribbon">${m.emoji} ${esc(m.name)}</div>
          <div class="bp-scene">${secSceneHTML(sec, topicId)}</div>
          <div class="bc-kicker">Part ${page.part}</div>
          <h2 class="sec-title">${esc(sec.n)}</h2>
          <p class="bc-intro">${esc(sec.intro || "")}</p>
          <button class="icon-btn small" id="btn-say" aria-label="read aloud">🔊 Read to me</button>
          <div class="bp-footer">— Page ${idx + 1} of ${pages.length} —</div>
        </div>
        <div class="row learn-nav">
          <button class="big ghost" id="btn-prev" ${idx === 0 ? "disabled" : ""}>◀ Back</button>
          <button class="big green" id="btn-next-card">Turn the page ▶</button>
        </div>`;
      $("#btn-back").onclick = () => learnBack(topicId);
      $("#btn-say").onclick = () => forceSpeak(sec.n + ". " + (sec.intro || ""));
      $("#btn-prev").onclick = () => renderLearnDeck(topicId, idx - 1, "back");
      $("#btn-next-card").onclick = () => renderLearnDeck(topicId, idx + 1);
      $("#btn-quiz-topic").onclick = () => startPractice(topicId, true);
      speak(sec.n + ". " + (sec.intro || ""));
      return;
    }

    if (page.prose) {
      // textbook page: written paragraphs, no Q&A
      (page.facts || []).forEach((pf) => E.noteSeen(S, pf.id));
      save();
      const hasDiagram = !!(page.art && window.GEO_SCENES && window.GEO_SCENES[page.art]);
      const art = hasDiagram ? window.GEO_SCENES[page.art] : secSceneHTML(page.sec, topicId);
      $("#screen-learn").innerHTML = `
        <div class="quiz-top">
          <button class="icon-btn" id="btn-back">← Chapter</button>
          <span class="stat">${m.emoji} ${idx + 1} / ${pages.length}</span>
          <button class="icon-btn" id="btn-quiz-topic" title="Quiz this whole chapter">🎯 Quiz</button>
        </div>
        <div class="card book-page ${turn}">
          <div class="bp-ribbon">${m.emoji} ${esc(page.sec.n)}</div>
          <div class="bp-scene ${hasDiagram ? "bp-diagram" : ""}">${art}</div>
          <div class="bp-prose teach-main">${esc(page.prose)}</div>
          <button class="icon-btn small" id="btn-say" aria-label="read aloud">🔊 Read to me</button>
          <div class="bp-footer">— Page ${idx + 1} of ${pages.length} —</div>
        </div>
        <div class="row learn-nav">
          <button class="big ghost" id="btn-prev" ${idx === 0 ? "disabled" : ""}>◀ Back</button>
          <button class="big green" id="btn-next-card">${idx === pages.length - 1 ? "Finish chapter 🎉" : "Turn the page ▶"}</button>
        </div>`;
      $("#btn-back").onclick = () => learnBack(topicId);
      $("#btn-say").onclick = () => forceSpeak(page.prose);
      $("#btn-prev").onclick = () => renderLearnDeck(topicId, idx - 1, "back");
      $("#btn-next-card").onclick = () =>
        idx === pages.length - 1 ? renderLearnDone(topicId, pages.length) : renderLearnDeck(topicId, idx + 1);
      $("#btn-quiz-topic").onclick = () => startPractice(topicId, true);
      speak(page.prose);
      return;
    }

    // atlas page (states, maps, capitals, flags): declarative entry, not Q&A
    const entry = atlasEntry(topicId, f);
    let media;
    if (topicId === "flags") {
      media = `<div class="qmedia">${mediaHTML({ type: "flag", code: Q.flagCode(f.src.f), emoji: f.src.f }, true)}</div>`;
    } else if (f.teachMap) {
      media = `<div class="qmedia">${mapHTML(f.teachMap)}</div>`;
    } else {
      media = `<div class="bp-scene">${secSceneHTML(page.sec, topicId)}</div>`;
    }
    const body = entry
      ? `<h2 class="bp-title">${esc(entry.title)}</h2>
         ${media}
         <div class="bp-prose teach-main">${esc(entry.prose || "")}</div>
         ${entry.note ? `<div class="bp-note"><span class="bp-note-tag">🖋️ Field note</span>${esc(entry.note)}</div>` : ""}`
      : `${media}
         <div class="teach-main">${esc(f.teachText)}</div>
         ${f.fact ? `<div class="bp-note"><span class="bp-note-tag">🖋️ Field note</span>${esc(f.fact)}</div>` : ""}`;
    const sayText = entry
      ? entry.title + ". " + (entry.prose || "") + (entry.note ? " " + entry.note : "")
      : f.teachText + (f.fact ? ". " + f.fact : "");
    $("#screen-learn").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Chapter</button>
        <span class="stat">${m.emoji} ${idx + 1} / ${pages.length}</span>
        <span class="stat">${tierStars(f.tier).slice(0, 5)}</span>
        <button class="icon-btn" id="btn-quiz-topic" title="Quiz this whole chapter">🎯 Quiz</button>
      </div>
      <div class="card book-page ${turn}">
        <div class="bp-ribbon">${m.emoji} ${esc(page.sec ? page.sec.n : m.name)}</div>
        ${body}
        <div class="row" style="gap:8px;justify-content:center">
          <button class="icon-btn small" id="btn-say" aria-label="read aloud">🔊 Read to me</button>
          ${globeName(f) ? `<button class="icon-btn small" id="btn-on-globe">🌍 Show on globe</button>` : ""}
        </div>
        <div class="bp-footer">— Page ${idx + 1} of ${pages.length} —</div>
      </div>
      <div class="row learn-nav">
        <button class="big ghost" id="btn-prev" ${idx === 0 ? "disabled" : ""}>◀ Back</button>
        <button class="big green" id="btn-next-card">${idx === pages.length - 1 ? "Finish chapter 🎉" : "Turn the page ▶"}</button>
      </div>`;
    decorateMap($("#screen-learn"));
    const onGlobe = $("#btn-on-globe");
    if (onGlobe) onGlobe.onclick = () => renderGlobe({ focus: globeName(f), back: () => renderLearnDeck(topicId, idx) });
    $("#btn-back").onclick = () => learnBack(topicId);
    $("#btn-say").onclick = () => forceSpeak(sayText);
    $("#btn-prev").onclick = () => renderLearnDeck(topicId, idx - 1, "back");
    $("#btn-next-card").onclick = () =>
      idx === pages.length - 1 ? renderLearnDone(topicId, pages.length) : renderLearnDeck(topicId, idx + 1);
    $("#btn-quiz-topic").onclick = () => startPractice(topicId, true);
    speak(f.teachText);
  }
  // End of a deck: celebrate, then offer the topic-level quiz.
  function renderLearnDone(topicId, count) {
    const m = topicMeta(topicId);
    confetti(20);
    show("#screen-learn");
    $("#screen-learn").innerHTML = `
      <div class="card hero">
        <div class="mascot">🎓</div>
        <h1>Chapter complete!</h1>
        <p class="summary-line">${m.emoji} You read all ${count} pages of ${esc(m.name)}.</p>
        <p class="muted">Ready to prove it? The quiz mixes the whole chapter — no page order to lean on.</p>
        <button class="big green" id="btn-quiz-done">🎯 Quiz me on ${esc(m.name)}!</button>
        <button class="big ghost" id="btn-back-topics">📖 Back to the Field Book</button>
      </div>`;
    $("#btn-quiz-done").onclick = () => startPractice(topicId, true);
    $("#btn-back-topics").onclick = renderLearnTopics;
  }

  // Practice the Bee: every bee format in one place, grouped by what the
  // child actually does: say answers out loud, or write them down.
  function beePicker() {
    if (QUEST()) return window.QuestUI.castle();
    const opt = (k, cls, title, note) =>
      `<button class="${cls} profile-btn" data-pick="${k}">${title}<br><span class="note">${note}</span></button>`;
    openDialog("Practice the Bee", `
      <h2>🐝 Practice the Bee</h2>
      <h3 class="pick-h">🎤 Say it out loud</h3>
      <div class="profile-list">
        ${opt("buzzer", "amber", "🛎️ Buzzer Round", "I read clues. Buzz in when you know it! First to 5 right.")}
        ${opt("final", "amber", "🏆 Final Round", "Harder clues. Buzz early for big points, but a wrong early buzz loses some.")}
        ${opt("oral", "amber", "🎤 Say-it Bee", "I ask, you say or type the answer. Three misses and it's over.")}
      </div>
      <h3 class="pick-h">✏️ Write it down</h3>
      <div class="profile-list">
        ${opt("nsf", "violet", "✏️ Quick Written Test", "25 questions in 30 minutes. A point for each right one, so always guess!")}
        ${opt("exam", "violet", "📋 Championships Test", "40 questions in 35 minutes, with numbered maps and written answers.")}
      </div>`, (k) => {
      if (k === "buzzer" || k === "final") startBuzzer(k === "final" ? "final" : "regional");
      else if (k === "exam") renderExamHome();
      else startBee(k);
    });
  }

  // ---------- Geography Championships written exam (USGC style) ----------
  // IAC's US Geography Championships written exam, 4th Grade and Under:
  // 40 multiple-choice questions in 35 minutes (+2 right, -1 wrong, 0 blank),
  // in themed sets of five plus sets on a numbered map, and a free-response
  // paper worth 75% of the score (iacompetitions.com/emsusgc, past exams).
  // Question bank and map sets: js/usgc.js.
  const usgcHistory = () => (S.mocks || []).filter((m) => /^usgc\d+$/.test(m.kind));
  function usgcSeen() { S.usgc = S.usgc || { seen: {} }; S.usgc.seen = S.usgc.seen || {}; return S.usgc.seen; }
  function usgcRecord(id, correct) {
    if (!id || !/^u:/.test(id)) return;
    const seen = usgcSeen(), r = seen[id] || (seen[id] = { c: 0, w: 0, last: 0 });
    if (correct) r.c++; else r.w++;
    r.last = Date.now();
    S.metaUpdated = Date.now();
  }
  // a numbered map, like the exam's resource-section images
  function numMapHTML(b, small) {
    const W = window.GEO_MAPS.world.countries, [x, y, w, h] = b.view;
    const r = Math.max(w, h) * 0.021, pinned = new Set(b.pins.map((p) => p.name));
    const paths = Object.entries(W).map(([n, v]) => `<path d="${v.d}" class="${pinned.has(n) ? "pin" : ""}"></path>`).join("");
    const pins = b.pins.filter((p) => p.at).map((p) => `<g><circle cx="${p.at.x.toFixed(1)}" cy="${p.at.y.toFixed(1)}" r="${r.toFixed(2)}"></circle>
      <text x="${p.at.x.toFixed(1)}" y="${p.at.y.toFixed(1)}" font-size="${(r * 1.2).toFixed(2)}" dy="0.36em">${p.n}</text></g>`).join("");
    return `<svg class="map-svg world num-map ${small ? "small" : ""}" viewBox="${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" preserveAspectRatio="xMidYMid meet">${paths}<g class="num-pins">${pins}</g></svg>`;
  }
  const usgcQ = (it, bi, b) => ({
    usgcId: it.id, block: bi, prompt: it.q, speak: it.q, options: it.opts.map((l) => ({ label: l })),
    answerIdx: it.opts.indexOf(it.a), answerText: it.a, fact: it.x, topic: b.setId || "map", visual: b.kind === "map",
  });

  function renderExamHome() {
    abortActivity();
    notePlay("exam");
    show("#screen-exam");
    const U = window.GEO_USGC, seen = usgcSeen();
    const hist = usgcHistory().slice(-6).reverse();
    const histRows = hist.map((m) => {
      const when = new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `<tr><td>${esc(when)}</td><td>${esc(m.n)} questions</td>
        <td><b>${esc(m.score)}</b> / ${esc(m.max)} pts · ${esc(m.correct)} right, ${esc(m.wrong || 0)} wrong, ${esc(m.blank || 0)} blank</td></tr>`;
    }).join("");
    const setPct = (s) => {
      let c = 0, n = 0;
      s.qs.forEach((_, i) => { const r = seen[U.qid(s.id, i)]; if (r) { n++; if (r.c > 0 && r.c >= r.w) c++; } });
      return { c, n, total: s.qs.length };
    };
    const tiles = U.SETS.map((s) => {
      const p = setPct(s);
      return `<button class="usgc-tile" data-set="${esc(s.id)}"><span class="ut-emoji">${s.emoji}</span>
        <span><b>${esc(s.name)}</b><br><small>${p.n ? `${p.c} of ${p.total} solid` : "not tried yet"}</small></span></button>`;
    }).join("");
    $("#screen-exam").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-exam-back">← Home</button>
        <span class="stat">📋 Championships Test</span><span></span>
      </div>
      <div class="card hero">
        <div class="mascot">📋</div>
        <h1>Geography Championships Written Exam</h1>
        <p class="muted">Practice for IAC's written exam, 4th Grade and Under.</p>
        <ul class="exam-facts">
          <li>📋 <b>40 multiple-choice questions</b> in <b>35 minutes</b>, in sets of 5 on one theme</li>
          <li>🗺️ Some sets use a <b>numbered map</b>: "Which country is at number 4?"</li>
          <li>⚖️ <b>+2</b> right · <b>−1</b> wrong · <b>0</b> blank. Only guess if you can rule out 2 choices!</li>
          <li>✍️ Plus a <b>written-answer part</b> (worth most of the score): explain, calculate, draw</li>
        </ul>
        <button class="big green" id="btn-usgc-full">▶️ Full exam: 40 questions · 35 min</button>
        <button class="big violet" id="btn-usgc-half">⚡ Half exam: 20 questions · 18 min</button>
        <button class="big amber" id="btn-usgc-fr">✍️ Written-answer practice</button>
      </div>
      <div class="card">
        <h2>Study a theme</h2>
        <p class="muted">Each theme is a set like the real exam's. You see the answer and why after each one.</p>
        <div class="usgc-tiles">
          <button class="usgc-tile" data-set="__map"><span class="ut-emoji">🔢</span><span><b>Numbered maps</b><br><small>a new map every time</small></span></button>
          ${tiles}
        </div>
      </div>
      <div class="card">
        <h2>Your exams</h2>
        ${hist.length ? `<table class="mock-table"><thead><tr><th>Date</th><th>Exam</th><th>Score</th></tr></thead><tbody>${histRows}</tbody></table>`
          : `<p class="muted">No exams yet. Study two or three themes, then try the half exam.</p>`}
        <button class="big ghost" id="btn-orqe" style="margin-top:12px">🌎 ORQE-style quick exam (50 questions · 20 min)</button>
      </div>`;
    $("#btn-exam-back").onclick = renderHome;
    $("#btn-usgc-full").onclick = () => startUsgc(8);
    $("#btn-usgc-half").onclick = () => startUsgc(4);
    $("#btn-usgc-fr").onclick = () => renderFR(Math.floor(Math.random() * window.GEO_USGC.FR.length));
    $("#btn-orqe").onclick = renderOrqeHome;
    document.querySelectorAll(".usgc-tile").forEach((b) => (b.onclick = () => startUsgcStudy(b.dataset.set)));
  }

  function startExamClock() {
    stopExamTimer();
    examTimerId = setInterval(() => {
      if (!act || act.kind !== "exam") return stopExamTimer();
      const left = Math.max(0, (act.deadline - Date.now()) / 1000);
      const t = $("#exam-timer");
      if (t) { t.textContent = `⏱ ${fmtTime(left)}`; if (left < 120) t.classList.add("exam-low"); }
      if (left <= 0) { stopExamTimer(); finishExam(true); }
    }, 1000);
  }

  function startUsgc(nSets) {
    abortActivity();
    const U = window.GEO_USGC;
    const blocks = U.buildExam(window.GEO_DATA.COUNTRIES, window.GEO_MAPS, nSets, usgcSeen());
    const qs = [];
    blocks.forEach((b, bi) => {
      const from = qs.length + 1, to = qs.length + b.qs.length;
      b.label = b.kind === "map" ? `Questions ${from}–${to} use the numbered map of ${b.region}.` : `Questions ${from}–${to} are about ${b.name.toLowerCase()}.`;
      b.qs.forEach((it) => qs.push(usgcQ(it, bi, b)));
    });
    const secs = nSets >= 8 ? 35 * 60 : 18 * 60;
    act = { kind: "exam", usgc: true, blocks, plan: { kind: "usgc", timeLimit: secs }, qs, ans: qs.map(() => null),
      marked: new Set(), cur: 0, started: Date.now(), deadline: Date.now() + secs * 1000 };
    show("#screen-exam");
    renderExamQ();
    startExamClock();
  }

  // Study mode: one theme (or a fresh numbered map), answer shown after each.
  function startUsgcStudy(setId, items) {
    abortActivity();
    const U = window.GEO_USGC;
    let qs, title, block = null;
    if (items) { qs = items; title = "🎯 Your misses"; }
    else if (setId === "__map") {
      block = U.mapSet(window.GEO_DATA.COUNTRIES, window.GEO_MAPS);
      if (!block) return renderExamHome();
      qs = block.qs.map((it) => usgcQ(it, 0, block));
      title = `🔢 Numbered map: ${block.region}`;
    } else {
      const s = U.SETS.find((x) => x.id === setId);
      if (!s) return renderExamHome();
      const order = s.qs.map((_, i) => i).sort(() => Math.random() - 0.5);
      qs = order.map((i) => {
        const it = s.qs[i], opts = [it.a, ...it.d].sort(() => Math.random() - 0.5);
        return usgcQ({ id: U.qid(s.id, i), q: it.q, a: it.a, opts, x: it.x }, 0, { setId: s.id });
      });
      title = `${s.emoji} ${s.name}`;
    }
    act = { kind: "usgcstudy", qs, i: 0, right: 0, title, block, misses: [] };
    show("#screen-exam");
    renderStudyQ();
  }
  function renderStudyQ() {
    const x = act, q = x.qs[x.i], L = "ABCD";
    const map = q.visual ? (q.blockRef || x.block) : null;
    $("#screen-exam").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-study-quit">✖ Stop</button>
        <span class="stat">${esc(x.title)} · ${x.i + 1}/${x.qs.length}</span><span class="stat">✅ ${x.right}</span>
      </div>
      <div class="card exam-card">
        <div class="prompt">${esc(q.prompt)}
          <button class="icon-btn small" id="btn-study-say" aria-label="read aloud" style="box-shadow:none">🔊</button></div>
        ${map ? `<div class="qmedia">${numMapHTML(map)}</div>` : ""}
        <div class="options exam-opts">${q.options.map((o, i) => `<button class="opt" data-i="${i}"><span class="exam-letter">${L[i]}</span> ${esc(o.label)}</button>`).join("")}</div>
        <div id="study-fb"></div>
      </div>`;
    $("#btn-study-quit").onclick = renderExamHome;
    $("#btn-study-say").onclick = () => forceSpeak(q.speak);
    document.querySelectorAll(".exam-opts .opt").forEach((b) => (b.onclick = () => {
      if (x.done) return;
      x.done = true;
      const i = +b.dataset.i, ok = i === q.answerIdx;
      document.querySelectorAll(".exam-opts .opt").forEach((o, oi) => {
        o.disabled = true;
        if (oi === q.answerIdx) o.classList.add(ok ? "correct" : "reveal");
        if (oi === i && !ok) o.classList.add("wrong");
      });
      if (ok) { x.right++; sndGood(); } else { sndBad(); x.misses.push(q); }
      usgcRecord(q.usgcId, ok);
      save();
      const last = x.i >= x.qs.length - 1;
      $("#study-fb").innerHTML = `<div class="feedback"><div class="headline">${ok ? "✅ Right!" : `❌ It's <b>${esc(q.answerText)}</b>`}</div>
        ${q.fact ? `<div class="muted">${esc(q.fact)}</div>` : ""}
        <button class="big green" id="btn-study-next" style="margin-top:10px">${last ? "Finish" : "Next ▶"}</button></div>`;
      $("#btn-study-next").onclick = () => { x.done = false; if (last) return studyDone(); x.i++; renderStudyQ(); };
    }));
  }
  function studyDone() {
    const x = act;
    act = null;
    $("#screen-exam").innerHTML = `
      <div class="card hero">
        <div class="mascot">${x.right === x.qs.length ? "🏅" : "📘"}</div>
        <h1>${x.right} / ${x.qs.length} right</h1>
        <p class="summary-line">${esc(x.title)}</p>
        ${x.misses.length ? `<button class="big amber" id="btn-study-again">🔁 Try my ${x.misses.length} misses again</button>` : ""}
        <button class="big green" id="btn-study-back">📋 Back to the Championships Test</button>
      </div>`;
    if (x.right === x.qs.length) confetti(16);
    const again = $("#btn-study-again");
    if (again) again.onclick = () => startUsgcStudy(null, x.misses.map((q) => ({ ...q, blockRef: q.blockRef || (q.visual ? x.block : null) })));
    $("#btn-study-back").onclick = renderExamHome;
  }

  // Free-response practice: the child answers aloud or on paper, then a
  // parent ticks the model points he covered.
  function renderFR(i) {
    abortActivity();
    show("#screen-exam");
    const FR = window.GEO_USGC.FR, f = FR[i % FR.length];
    $("#screen-exam").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-fr-back">← Written Exam</button>
        <span class="stat">✍️ Written answers · ${esc(f.topic)}</span><span class="stat">${f.pts} pts</span>
      </div>
      <div class="card exam-card">
        <div class="prompt">${esc(f.q)}
          <button class="icon-btn small" id="btn-fr-say" aria-label="read aloud" style="box-shadow:none">🔊</button></div>
        <p class="muted">Answer in full sentences, out loud or on paper. Give exactly as many reasons as the question asks for. Then show the answer key.</p>
        <button class="big violet" id="btn-fr-show">👀 Show the answer key</button>
        <div id="fr-key"></div>
      </div>`;
    $("#btn-fr-back").onclick = renderExamHome;
    $("#btn-fr-say").onclick = () => forceSpeak(f.q);
    $("#btn-fr-show").onclick = () => {
      $("#btn-fr-show").remove();
      $("#fr-key").innerHTML = `<p class="note">Parent: tick each point he made.</p>
        ${f.model.map((m, k) => `<label class="fr-point"><input type="checkbox" data-k="${k}"> ${esc(m)}</label>`).join("")}
        <div class="counts" id="fr-score">Points he made: 0</div>
        <div class="row"><button class="big green" id="btn-fr-next">Next question ▶</button></div>`;
      document.querySelectorAll(".fr-point input").forEach((c) => (c.onchange = () => {
        $("#fr-score").textContent = `Points he made: ${document.querySelectorAll(".fr-point input:checked").length}`;
      }));
      $("#btn-fr-next").onclick = () => renderFR(i + 1 + Math.floor(Math.random() * (FR.length - 1)));
    };
  }

  function finishUsgc(x, timeUp) {
    const rows = [], areas = [];
    let c = 0, w = 0, blank = 0;
    x.qs.forEach((q, i) => {
      const a = x.ans[i];
      const res = a == null ? "skip" : a === q.answerIdx ? "correct" : "wrong";
      if (res === "correct") c++; else if (res === "wrong") w++; else blank++;
      if (res !== "skip") usgcRecord(q.usgcId, res === "correct");
      const b = x.blocks[q.block];
      const ar = areas[q.block] || (areas[q.block] = { name: b.kind === "map" ? `🔢 Map of ${b.region}` : `${b.emoji} ${b.name}`, c: 0, t: 0 });
      ar.t++; if (res === "correct") ar.c++;
      rows.push({ i, q, a, res, b });
    });
    const n = x.qs.length, pts = 2 * c - w, max = 2 * n;
    const secs = Math.round(Math.min(x.plan.timeLimit, (Date.now() - x.started) / 1000));
    E.logMock(S, { kind: "usgc" + n, at: Date.now(), n, correct: c, wrong: w, blank, score: pts, max, secs,
      areas: Object.fromEntries(areas.filter(Boolean).map((a) => [a.name, [a.c, a.t]])) });
    save();
    act = null;
    if (pts >= max * 0.6) { confetti(pts >= max * 0.8 ? 30 : 14); sndLevel(); }
    const L = "ABCD";
    const guessTip = w
      ? `Your ${w} wrong answer${w > 1 ? "s" : ""} cost ${w} point${w > 1 ? "s" : ""}. If you can't rule out at least 2 choices, leave it blank.`
      : blank ? `No wrong answers. Nice care! Learn the ${blank} blank one${blank > 1 ? "s" : ""} below.` : `Every question right!`;
    const areaRows = areas.filter(Boolean).slice().sort((p, q) => p.c / p.t - q.c / q.t)
      .map((a) => `<div class="exam-area"><span>${esc(a.name)}</span><span class="exam-bar"><i style="width:${Math.round((100 * a.c) / a.t)}%"></i></span><b>${a.c}/${a.t}</b></div>`).join("");
    const reviewRow = (r) => `<div class="exam-rev ${r.res}">
        <div><b>${r.i + 1}.</b> ${esc(r.q.prompt)}</div>
        <div>${r.res === "correct" ? "✅ +2" : r.res === "skip" ? "⬜ Blank, 0" : `❌ −1 · You chose ${L[r.a]}: ${esc(r.q.options[r.a].label)}`}
          ${r.res !== "correct" ? ` · <b>Answer: ${esc(r.q.answerText)}</b>` : ""}</div>
        ${r.res !== "correct" && r.q.fact ? `<div class="muted">${esc(r.q.fact)}</div>` : ""}
      </div>`;
    const missed = rows.filter((r) => r.res !== "correct");
    const maps = x.blocks.filter((b) => b.kind === "map");
    show("#screen-exam");
    $("#screen-exam").innerHTML = `
      <div class="card hero">
        <div class="mascot">${pts >= max * 0.6 ? "🏅" : "📋"}</div>
        <h1>${pts} / ${max} points</h1>
        ${timeUp ? `<p class="muted">⏱ Time ran out. Unanswered questions count as blank.</p>` : ""}
        <div class="counts">${c} right (+${2 * c}) · ${w} wrong (−${w}) · ${blank} blank · time ${fmtTime(secs)} of ${fmtTime(x.plan.timeLimit)}</div>
        <p class="summary-line">${guessTip}</p>
      </div>
      <div class="card">
        <h2>How each set went</h2>
        ${areaRows}
      </div>
      <div class="card">
        <div class="row">
          ${missed.length ? `<button class="big amber" id="btn-usgc-drill">🎯 Study my ${missed.length} misses</button>` : ""}
          <button class="big green" id="btn-exam-again">📋 Championships Test</button>
          <button class="big ghost" id="btn-exam-home">🏠 Home</button>
        </div>
      </div>
      <div class="card">
        <h2>${missed.length ? "Questions to learn from" : "Perfect, every one right!"}</h2>
        ${maps.map((b) => `<details><summary>🔢 Show the map of ${esc(b.region)}</summary><div class="qmedia small-map">${numMapHTML(b, true)}</div></details>`).join("")}
        ${missed.map(reviewRow).join("")}
        <details><summary>Show all ${n} questions</summary>${rows.map(reviewRow).join("")}</details>
      </div>`;
    const dr = $("#btn-usgc-drill");
    if (dr) dr.onclick = () => startUsgcStudy(null, missed.map((r) => ({ ...r.q, blockRef: r.q.visual ? r.b : null })));
    $("#btn-exam-again").onclick = renderExamHome;
    $("#btn-exam-home").onclick = renderHome;
  }

  // ---------- ORQE-style quick exam ----------
  // The written test that gets a child into the IAC regional is the ORQE:
  // 50 four-choice questions, 20 minutes, no penalty for wrong answers, about
  // half of them with a map or picture, roughly half right usually qualifies
  // (orqe.iac-exams.com/faq, iacompetitions.com/emsgeographybee). Like the
  // real exam, answers can be changed, questions skipped and marked, and
  // nothing is graded until he submits.
  const EXAM_AREAS = [
    { id: "cities", name: "Capitals & cities", emoji: "🏛️", topics: ["capitals"] },
    { id: "countries", name: "Countries & regions", emoji: "🌐", topics: ["worldmap", "relate", "regions", "continents", "india"] },
    { id: "physical", name: "Rivers, mountains & lakes", emoji: "🏔️", topics: ["worldphys", "usphys"] },
    { id: "us", name: "United States", emoji: "🗽", topics: ["states", "usmap", "uslandmarks"] },
    { id: "culture", name: "Landmarks, culture & animals", emoji: "🗿", topics: ["landmarks", "culture", "animals", "trade", "explorers"] },
    { id: "skills", name: "Map skills & geography words", emoji: "🧭", topics: ["maps", "concepts"] },
  ];
  const areaOf = (topic) => (EXAM_AREAS.find((a) => a.topics.includes(topic)) || EXAM_AREAS[5]).id;
  const QUALIFY_FRAC = 0.5;
  let examTimerId = null;
  function stopExamTimer() { if (examTimerId) { clearInterval(examTimerId); examTimerId = null; } }
  const examHistory = () => (S.mocks || []).filter((m) => m.kind === "iac" || /^exam\d+$/.test(m.kind));
  const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

  function renderOrqeHome() {
    abortActivity();
    show("#screen-exam");
    const hist = examHistory().slice(-6).reverse();
    const last = hist[0];
    const histRows = hist.map((m) => {
      const n = m.max ? m.max / 2 : m.n;
      const line = Math.ceil(n * QUALIFY_FRAC);
      const when = new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `<tr><td>${esc(when)}</td><td>${n === 50 ? "Full exam" : `${esc(n)}-question exam`}</td>
        <td><b>${esc(m.correct)}</b> / ${esc(n)} ${m.correct >= line ? "✅" : "⚠️"}</td></tr>`;
    }).join("");
    let weakLine = "";
    if (last && last.areas) {
      const rows = Object.entries(last.areas).filter(([, v]) => v[1] >= 2).map(([id, v]) => ({ id, c: v[0], n: v[1] }))
        .sort((a, b) => a.c / a.n - b.c / b.n);
      if (rows.length && rows[0].c < rows[0].n) {
        const a = EXAM_AREAS.find((x) => x.id === rows[0].id);
        if (a) weakLine = `<p>Weakest area last time: <b>${a.emoji} ${esc(a.name)}</b> (${rows[0].c} of ${rows[0].n}).</p>
          <button class="big amber" id="btn-exam-weak">🎯 Practice ${esc(a.name)}</button>`;
      }
    }
    $("#screen-exam").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-exam-back">← Written Exam</button>
        <span class="stat">🌎 ORQE-style exam</span><span></span>
      </div>
      <div class="card hero">
        <div class="mascot">📝</div>
        <h1>ORQE-style Quick Exam</h1>
        <p class="muted">Like IAC's online qualifying exam (ORQE): quick capitals, maps and landforms.</p>
        <ul class="exam-facts">
          <li>📋 <b>50 questions</b>, 4 choices each</li>
          <li>⏱ <b>20 minutes</b>, so about 24 seconds a question</li>
          <li>🎯 <b>No penalty</b> for a wrong answer. Never leave one blank!</li>
          <li>🗺️ Many questions show a <b>map</b></li>
          <li>✅ About <b>half right</b> usually qualifies</li>
        </ul>
        <button class="big green" id="btn-exam-full">▶️ Full exam: 50 questions · 20 min</button>
        <button class="big violet" id="btn-exam-half">⚡ Half exam: 25 questions · 10 min</button>
      </div>
      <div class="card">
        <h2>Your exams</h2>
        ${hist.length ? `<table class="mock-table"><thead><tr><th>Date</th><th>Exam</th><th>Right</th></tr></thead><tbody>${histRows}</tbody></table>
          <p class="note">✅ = at or above the usual qualifying line (half right)</p>`
          : `<p class="muted">No exams yet. Try the half exam first!</p>`}
        ${weakLine}
      </div>`;
    $("#btn-exam-back").onclick = renderExamHome;
    $("#btn-exam-full").onclick = () => startExam(50);
    $("#btn-exam-half").onclick = () => startExam(25);
    const wk = $("#btn-exam-weak");
    if (wk) wk.onclick = () => {
      const a = EXAM_AREAS.find((x) => x.id === Object.entries(last.areas).filter(([, v]) => v[1] >= 2)
        .sort((p, q) => p[1][0] / p[1][1] - q[1][0] / q[1][1])[0][0]);
      const on = E.enabledTopics(S).map((t) => t.id);
      const tid = a.topics.find((t) => on.includes(t));
      startPractice(tid || null);
    };
  }

  function startExam(n) {
    abortActivity();
    const plan = E.beePlan("iac", S, { exam: true, n });
    const qs = [];
    for (let i = 0; i < n; i++) {
      plan.i = i;
      const q = E.beeNext(S, plan);
      if (q && q.kind === "mcq" && q.options && q.options.length === 4) qs.push(q);
    }
    plan.i = 0;
    if (qs.length < Math.min(10, n)) { alert("Not enough questions are turned on for an exam. Check Settings → topics."); return renderExamHome(); }
    plan.tiers = plan.tiers.slice(0, qs.length);
    act = { kind: "exam", plan, qs, ans: qs.map(() => null), marked: new Set(), cur: 0,
      started: Date.now(), deadline: Date.now() + plan.timeLimit * 1000 };
    show("#screen-exam");
    renderExamQ();
    startExamClock();
  }

  function renderExamQ() {
    const x = act, q = x.qs[x.cur], n = x.qs.length;
    const left = Math.max(0, (x.deadline - Date.now()) / 1000);
    const answered = x.ans.filter((a) => a != null).length;
    const L = "ABCD";
    $("#screen-exam").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-exam-quit">✖ Quit</button>
        <span class="stat">Question ${x.cur + 1} of ${n}</span>
        <span class="stat" id="exam-timer">⏱ ${fmtTime(left)}</span>
      </div>
      <div class="exam-wrap">
        <div class="card exam-card">
          ${x.usgc ? `<div class="exam-set">${esc(x.blocks[q.block].label)}</div>` : ""}
          ${x.marked.has(x.cur) ? `<span class="mode-chip mode-review">⚑ Marked to check</span>` : ""}
          <div class="prompt"><span class="exam-num">${x.cur + 1}.</span> ${esc(q.prompt)}
            <button class="icon-btn small" id="btn-exam-say" aria-label="read aloud" style="box-shadow:none">🔊</button></div>
          ${q.media ? `<div class="qmedia">${mediaHTML(q.media, true)}</div>` : ""}
          ${x.usgc && q.visual ? `<div class="qmedia">${numMapHTML(x.blocks[q.block])}</div>` : ""}
          <div class="options exam-opts">
            ${q.options.map((o, i) => `<button class="opt ${x.ans[x.cur] === i ? "picked" : ""}" data-i="${i}">
              <span class="exam-letter">${L[i]}</span> ${o.media ? mediaHTML(o.media, false) : esc(o.label)}</button>`).join("")}
          </div>
          ${x.usgc ? `<p class="note">+2 right · −1 wrong · 0 blank. Not sure? Leave it blank. Tap your answer again to clear it.</p>` : ""}
          <div class="exam-nav">
            <button class="ghost" id="btn-exam-prev" ${x.cur === 0 ? "disabled" : ""}>◀ Back</button>
            <button class="ghost" id="btn-exam-mark">${x.marked.has(x.cur) ? "⚑ Unmark" : "⚑ Mark"}</button>
            ${x.cur < n - 1 ? `<button class="green" id="btn-exam-next">Next ▶</button>`
              : `<button class="violet" id="btn-exam-submit2">Submit ✔</button>`}
          </div>
        </div>
        <div class="card exam-side">
          <div class="exam-grid">${x.qs.map((_, i) => `<button class="${[
            i === x.cur ? "cur" : "", x.ans[i] != null ? "done" : "", x.marked.has(i) ? "mark" : ""].join(" ")}" data-j="${i}">${i + 1}</button>`).join("")}</div>
          <p class="note">✔ ${answered} answered · ⚑ ${x.marked.size} marked · ${n - answered} blank</p>
          <button class="big violet" id="btn-exam-submit">Submit exam</button>
        </div>
      </div>`;
    decorateMap($("#screen-exam"));
    $("#btn-exam-quit").onclick = () => {
      if (!confirm("Quit this exam? It won't be scored.")) return;
      abortActivity(); renderExamHome();
    };
    $("#btn-exam-say").onclick = () => forceSpeak(q.speak);
    document.querySelectorAll(".exam-opts .opt").forEach((b) => (b.onclick = () => {
      // with a penalty for wrong answers, un-picking (leaving it blank) matters
      if (x.usgc && x.ans[x.cur] === +b.dataset.i) { x.ans[x.cur] = null; return renderExamQ(); }
      x.ans[x.cur] = +b.dataset.i;
      document.querySelectorAll(".exam-opts .opt").forEach((o) => o.classList.toggle("picked", o === b));
      // move on by itself, like turning the page; Back still works
      const at = x.cur;
      setTimeout(() => { if (act === x && x.cur === at) { if (at < n - 1) x.cur++; renderExamQ(); } }, 350);
    }));
    $("#btn-exam-prev").onclick = () => { if (x.cur > 0) { x.cur--; renderExamQ(); } };
    $("#btn-exam-mark").onclick = () => { x.marked.has(x.cur) ? x.marked.delete(x.cur) : x.marked.add(x.cur); renderExamQ(); };
    const nx = $("#btn-exam-next");
    if (nx) nx.onclick = () => { x.cur++; renderExamQ(); };
    document.querySelectorAll(".exam-grid button").forEach((b) => (b.onclick = () => { x.cur = +b.dataset.j; renderExamQ(); }));
    const sub = () => confirmSubmit();
    $("#btn-exam-submit").onclick = sub;
    const s2 = $("#btn-exam-submit2");
    if (s2) s2.onclick = sub;
  }

  function confirmSubmit() {
    const x = act;
    const blanks = x.ans.map((a, i) => (a == null ? i : -1)).filter((i) => i >= 0);
    if (!blanks.length && !x.marked.size) return finishExam(false);
    const el = document.createElement("div");
    el.className = "celebrate-overlay";
    el.innerHTML = `<div class="celebrate-box">
      <h2>Ready to submit?</h2>
      ${blanks.length ? (x.usgc
        ? `<p>You left <b>${blanks.length}</b> blank. A wrong answer costs 1 point, so only guess where you can rule out 2 choices.</p>`
        : `<p>You left <b>${blanks.length}</b> blank. There's no penalty for guessing, so a guess can only help!</p>`) : ""}
      ${x.marked.size ? `<p>You marked <b>${x.marked.size}</b> to check again.</p>` : ""}
      <div class="profile-list">
        ${blanks.length ? `<button class="green profile-btn" data-go="blank">↩ Go to blank #${blanks[0] + 1}</button>` : ""}
        ${x.marked.size ? `<button class="amber profile-btn" data-go="mark">⚑ Check marked ones</button>` : ""}
        <button class="violet profile-btn" data-go="submit">Submit now</button>
      </div></div>`;
    el.onclick = (e) => {
      const b = e.target.closest("[data-go]");
      if (!b && e.target !== el) return;
      el.remove();
      if (!b || act !== x) return;
      if (b.dataset.go === "submit") return finishExam(false);
      x.cur = b.dataset.go === "blank" ? blanks[0] : Math.min(...x.marked);
      renderExamQ();
    };
    document.body.appendChild(el);
  }

  function finishExam(timeUp) {
    const x = act;
    if (!x || x.kind !== "exam") return;
    stopExamTimer();
    window.Voice.stop();
    document.querySelectorAll(".celebrate-overlay").forEach((o) => o.remove());
    if (x.usgc) return finishUsgc(x, timeUp);
    const plan = x.plan, areas = {}, rows = [];
    let pic = [0, 0], blank = 0;
    x.qs.forEach((q, i) => {
      const a = x.ans[i];
      const res = a == null ? "skip" : a === q.answerIdx ? "correct" : "wrong";
      if (a == null) blank++;
      E.beeRecord(S, plan, q, res);
      const ar = areaOf(q.topic);
      areas[ar] = areas[ar] || [0, 0];
      areas[ar][1]++;
      if (res === "correct") areas[ar][0]++;
      if (q.visual) { pic[1]++; if (res === "correct") pic[0]++; }
      rows.push({ i, q, a, res });
    });
    plan.areas = areas; plan.blank = blank;
    plan.secs = Math.round(Math.min(plan.timeLimit, (Date.now() - x.started) / 1000));
    const events = E.beeFinish(S, plan);
    save();
    act = null;
    const n = x.qs.length, right = plan.correct, line = Math.ceil(n * QUALIFY_FRAC);
    const verdict = right >= line + Math.ceil(n * 0.1)
      ? `✅ Comfortably above the usual qualifying line (about ${line} right).`
      : right >= line ? `✅ Above the usual qualifying line (about ${line} right). A few more would make it safe.`
      : `⚠️ Below the usual qualifying line (about ${line} right). Let's fix the misses!`;
    if (right >= line) { confetti(right >= line + 5 ? 30 : 14); sndLevel(); }
    const L = "ABCD";
    const areaRows = EXAM_AREAS.filter((a) => areas[a.id]).map((a) => ({ a, c: areas[a.id][0], t: areas[a.id][1] }))
      .sort((p, q) => p.c / p.t - q.c / q.t)
      .map(({ a, c, t }) => `<div class="exam-area"><span>${a.emoji} ${esc(a.name)}</span>
        <span class="exam-bar"><i style="width:${Math.round((100 * c) / t)}%"></i></span><b>${c}/${t}</b></div>`).join("");
    const reviewRow = (r) => `<div class="exam-rev ${r.res}">
        <div><b>${r.i + 1}.</b> ${esc(r.q.prompt)}</div>
        ${r.q.media && r.q.media.type === "map" ? `<div class="qmedia small-map">${mediaHTML(r.q.media, false)}</div>` : ""}
        <div>${r.res === "correct" ? "✅" : r.res === "skip" ? "⬜ Blank" : `❌ You chose ${L[r.a]}: ${esc(r.q.options[r.a].label)}`}
          ${r.res !== "correct" ? ` · <b>Answer: ${esc(r.q.answerText)}</b>` : ""}</div>
        ${r.res !== "correct" && r.q.fact ? `<div class="muted">${esc(r.q.fact)}</div>` : ""}
      </div>`;
    const missed = rows.filter((r) => r.res !== "correct");
    show("#screen-exam");
    $("#screen-exam").innerHTML = `
      <div class="card hero">
        <div class="mascot">${right >= line ? "🏅" : "📝"}</div>
        <h1>${right} / ${n} right</h1>
        ${timeUp ? `<p class="muted">⏱ Time ran out. Unanswered questions counted as blank.</p>` : ""}
        <p class="summary-line">${verdict}</p>
        <div class="counts">${right * 2} IAC points · ${missed.length - blank} wrong · ${blank} blank · time ${fmtTime(plan.secs)} of ${fmtTime(plan.timeLimit)}</div>
        ${blank ? `<p class="note">On the real exam, guess on every blank: no penalty, and each guess has a 1-in-4 chance.</p>` : ""}
        ${events.some((e) => e.type === "best") ? `<p class="summary-line">🏆 New best exam score!</p>` : ""}
      </div>
      <div class="card">
        <h2>How each area went</h2>
        ${areaRows}
        ${pic[1] ? `<div class="exam-area"><span>🗺️ Map questions</span><span class="exam-bar"><i style="width:${Math.round((100 * pic[0]) / pic[1])}%"></i></span><b>${pic[0]}/${pic[1]}</b></div>` : ""}
      </div>
      <div class="card">
        <div class="row">
          ${missed.length ? `<button class="big amber" id="btn-exam-drill">🎯 Practice my ${missed.length} misses</button>` : ""}
          <button class="big green" id="btn-exam-again">📝 Exams</button>
          <button class="big ghost" id="btn-exam-home">🏠 Home</button>
        </div>
      </div>
      <div class="card">
        <h2>${missed.length ? "Questions to learn from" : "Perfect, every one right!"}</h2>
        ${missed.map(reviewRow).join("")}
        <details><summary>Show all ${n} questions</summary>${rows.map(reviewRow).join("")}</details>
      </div>`;
    decorateMap($("#screen-exam"));
    const dr = $("#btn-exam-drill");
    if (dr) dr.onclick = () => startDrill(missed.map((r) => r.q.factId).filter(Boolean));
    $("#btn-exam-again").onclick = renderExamHome;
    $("#btn-exam-home").onclick = renderHome;
  }

  // ---------- bee timer (IAC mock) ----------
  let beeTimerId = null;
  function stopBeeTimer() { if (beeTimerId) { clearInterval(beeTimerId); beeTimerId = null; } }
  function startBeeTimer() {
    stopBeeTimer();
    beeTimerId = setInterval(() => {
      if (!act || !act.deadline) return stopBeeTimer();
      const left = Math.max(0, act.deadline - Date.now());
      const el = $("#bee-timer");
      if (el) {
        const m = Math.floor(left / 60000), s2 = Math.floor((left % 60000) / 1000);
        el.textContent = `⏱ ${m}:${String(s2).padStart(2, "0")}`;
        if (left < 5 * 60000) el.style.color = "var(--error)";
      }
      // time up ends ANY timed exam (NSF and IAC both have 30-minute limits)
      if (left <= 0) { stopBeeTimer(); if (act && act.plan && act.plan.timeLimit) renderSummary(); }
    }, 1000);
  }

  // ---------- activities ----------
  function startPractice(topicId, noTeach) {
    // guard: raw event-handler wiring must never smuggle a click event in as
    // a topic filter (that made first-run rounds end instantly at 0/0)
    if (typeof topicId !== "string") topicId = null;
    act = {
      kind: "practice",
      sess: E.newSession("practice", topicId, { noTeach }),
      topicFilter: topicId || null, noTeach: !!noTeach,
    };
    nextStep();
  }
  // Coach's debrief drill: re-quiz exactly the facts missed in a mock.
  function startDrill(factIds) {
    act = {
      kind: "practice",
      sess: E.newSession("practice", null, { noTeach: true, factIds }),
      topicFilter: null, noTeach: true,
    };
    nextStep();
  }
  function startPlacement() {
    act = { kind: "placement", plan: E.placementPlan(S) };
    nextStep();
  }
  function startBee(kind) {
    if (LAST_PLAY[kind]) notePlay(kind);
    act = { kind, plan: E.beePlan(kind, S) };
    if (act.plan.timeLimit) {
      act.deadline = Date.now() + act.plan.timeLimit * 1000;
      startBeeTimer();
    }
    nextStep();
  }

  function nextStep() {
    if (act.kind === "practice") {
      // a round is "10 + fix your misses": overtime (max +3) re-asks any
      // miss that never got its in-session retry, so no round ends on an
      // uncorrected error. Drill sessions run until their list is done.
      const sess = act.sess;
      const done = sess.drill
        ? sess.drill.every((id) => sess.asked.includes(id)) && !sess.misses.length
        : sess.i >= E.ROUND_LEN && (!sess.misses.length || sess.i >= E.ROUND_LEN + 3);
      if (done) return renderSummary();
      const item = E.nextQuestion(S, act.sess);
      if (!item) return renderSummary();
      if (item.teach) return renderTeach(item.fact);
      return renderQuestion(item);
    }
    if (act.kind === "placement") {
      const q = E.placementNext(S, act.plan);
      if (!q) return finishPlacement();
      return renderQuestion(q);
    }
    const q = E.beeNext(S, act.plan);
    if (!q) return renderSummary();
    return renderQuestion(q);
  }

  function finishPlacement() {
    const start = E.placementFinish(S, act.plan);
    save();
    confetti(24); sndLevel();
    show("#screen-summary");
    $("#screen-summary").innerHTML = `
      <div class="card hero">
        <div class="mascot">🎯</div>
        <h1>Level found!</h1>
        <p class="summary-line">You're starting at Tier ${start} ${tierStars(start).slice(0, 5)}</p>
        <p class="muted">The game will get harder as you get stronger — and it always remembers what you know.</p>
        <button class="big green" id="btn-sum-play">Start playing! ▶️</button>
      </div>`;
    $("#btn-sum-play").onclick = () => startPractice();
  }

  // ---------- teach card ----------
  function renderTeach(fact) {
    const m = topicMeta(fact.topic);
    let media = "";
    if (fact.topic === "flags") {
      media = `<div class="qmedia">${mediaHTML({ type: "flag", code: Q.flagCode(fact.src.f), emoji: fact.src.f }, true)}</div>`;
    } else if (fact.teachMap) {
      media = `<div class="qmedia">${mapHTML(fact.teachMap)}</div>`;
    }
    show("#screen-quiz");
    $("#screen-quiz").innerHTML = `
      ${quizTopBar()}
      <div class="card teach">
        <span class="new-tag">🆕 New fact!</span>
        <span class="topic-chip">${m.emoji} ${esc(m.name)}</span>
        ${media}
        ${fact.teachQ
          ? `<div class="fact" style="font-size:1.05rem;margin-bottom:6px">${esc(fact.teachQ)}</div><div class="teach-main">${esc(fact.teachA)}</div>`
          : `<div class="teach-main">${esc(fact.teachText)}</div>`}
        ${fact.fact ? `<div class="fact">💡 ${esc(fact.fact)}</div>` : ""}
        <button class="big green" id="btn-gotit">Got it! ➜</button>
      </div>`;
    decorateMap($("#screen-quiz"));
    $("#btn-gotit").onclick = nextStep;
    $("#btn-quit").onclick = quitActivity;
    speak(fact.teachText);
  }

  function quizTopBar() {
    let progress = "", extra = "", done = 0, of = 1;
    if (act.kind === "practice") {
      const total = act.sess.drill
        ? Math.max(act.sess.drill.length, act.sess.i + 1)
        : Math.max(E.ROUND_LEN, act.sess.i + 1);
      progress = `${act.sess.drill ? "🎯 " : ""}${act.sess.i + 1}/${total}`;
      done = act.sess.i; of = total;
      extra = `<span class="stat">🔥 ${act.sess.streak}</span><span class="stat">⭐ ${act.sess.xp}</span>`;
    } else if (act.kind === "placement") {
      progress = `${act.plan.i + 1}/${act.plan.n}`;
      done = act.plan.i; of = act.plan.n;
    } else {
      progress = `${act.plan.i + 1}/${act.plan.tiers.length}`;
      done = act.plan.i; of = act.plan.tiers.length;
      if (act.kind === "oral") {
        extra = `<span class="stat">${"❤️".repeat(Math.max(0, 3 - act.plan.strikes)) || "💔"}</span>`;
      } else {
        extra = `<span class="stat">🏅 ${act.plan.score}</span>` +
          (act.plan.timeLimit ? `<span class="stat" id="bee-timer">⏱ --:--</span>` : "");
      }
    }
    return `<div class="quiz-top">
      <button class="icon-btn" id="btn-quit" aria-label="quit">✖</button>
      ${QUEST() && of <= 15 ? `<div class="hop-track" role="progressbar" aria-label="Round progress" aria-valuemin="0" aria-valuemax="${of}" aria-valuenow="${done}">${
        Array.from({ length: of }, (_, k) => `<i class="${k < done ? "past" : k === done ? "here" : ""}">${k === done ? `<b aria-hidden="true">${esc(S.avatar || "🌍")}</b>` : ""}</i>`).join("")}</div>` : ""}
      <div class="round-bar" role="progressbar" aria-label="Round progress" aria-valuemin="0" aria-valuemax="${of}" aria-valuenow="${done}"><div style="width:${Math.round((done / Math.max(1, of)) * 100)}%"></div></div>
      <span class="stat">${progress}</span>${extra}
    </div>`;
  }

  // ---------- question ----------
  function renderQuestion(q) {
    window.Voice.stop();
    act.q = q; act.answered = false; act.prompted = false; act.close = false; act.reheard = false;
    const m = topicMeta(q.topic);
    let modeChip = "";
    if (q.flags) {
      if (q.flags.reask) modeChip = `<span class="mode-chip mode-reask">🔁 Try again!</span>`;
      // Nationals daily quest slots (engine questNext)
      else if (q.flags.quest === "clue") modeChip = `<span class="mode-chip mode-challenge">🔎 Nationals clue card${q.flags.challenge ? " — 2× XP" : ""}</span>`;
      else if (q.flags.quest === "stretch") modeChip = `<span class="mode-chip mode-challenge">💪 Stretch question — 2× XP</span>`;
      else if (q.flags.quest === "warm") modeChip = `<span class="mode-chip mode-review">⭐ Warm-up</span>`;
      else if (q.flags.quest === "miss") modeChip = `<span class="mode-chip mode-reask">🔁 Fix a past miss</span>`;
      else if (q.flags.review) modeChip = `<span class="mode-chip mode-review">🔔 Review</span>`;
      else if (q.flags.challenge) modeChip = `<span class="mode-chip mode-challenge">⚡ Challenge — 2× XP</span>`;
      else if (q.flags.fresh) modeChip = `<span class="mode-chip mode-reask">🆕 New one — take a shot!</span>`;
    }
    const media = q.media ? `<div class="qmedia">${mediaHTML(q.media, true)}</div>` : "";
    let body;
    if (q.kind === "clues") {
      act.cluesShown = 1;
      const hasMic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      body = `
        <ol class="clue-list" id="clue-list">
          ${q.clues.map((c, i) => `<li class="clue ${i === 0 ? "" : "hidden-clue"}" data-i="${i}">${esc(c)}</li>`).join("")}
        </ol>
        <button class="ghost small" id="btn-more-clue">🔍 Next clue (worth less!)</button>
        <div class="typed-row" style="margin-top:10px">
          <input id="typed-input" type="text" autocomplete="off" autocapitalize="off" placeholder="${hasMic ? "Say or type your answer" : "Type your answer"}" />
          ${hasMic ? `<button class="amber" id="btn-mic" aria-label="answer by voice">🎙️</button>` : ""}
          <button class="green" id="btn-typed-go">Go</button>
        </div>
        <button class="ghost small" id="btn-dontknow" style="margin-top:10px">I don't know 🤷</button>`;
    } else if (q.kind === "mapclick") {
      body = `<div class="qmedia">${mapHTML({ ...q.map, clickable: true })}</div>`;
    } else if (q.kind === "typed") {
      const hasMic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      body = `
        <div class="typed-row">
          <input id="typed-input" type="text" autocomplete="off" autocapitalize="off" placeholder="${hasMic ? "Say or type your answer" : "Type your answer"}" />
          ${hasMic ? `<button class="amber" id="btn-mic" aria-label="answer by voice">🎙️</button>` : ""}
          <button class="green" id="btn-typed-go">Go</button>
        </div>
        ${act.kind === "oral" ? `<div class="note" id="oral-timer" style="font-weight:800">⏳ 30s — just like the real bee!</div>` : ""}
        ${act.kind === "oral" && !hasMic ? `<p class="muted">⌨️ This browser can't hear answers, so type them. Safari or Chrome can.</p>` : ""}
        <button class="ghost small" id="btn-dontknow" style="margin-top:10px">I don't know 🤷</button>`;
    } else {
      const flagOpts = q.options.some((o) => o.media);
      body = `<div class="options ${flagOpts ? "flags" : ""}">
        ${q.options.map((o, i) => `
          <button class="opt" data-i="${i}" aria-label="${esc(o.media ? `${o.media.alt || "Option"} ${i + 1}` : o.label)}">
            ${o.media ? mediaHTML(o.media, false) : esc(o.label)}
          </button>`).join("")}
      </div>
      ${act.kind === "iac" ? `<button class="ghost small" id="btn-skip" style="margin-top:10px">Skip (0 points) ⏭️</button>` : ""}
      ${act.kind === "nsf" ? `<p class="note">No penalty for wrong answers — always pick something!</p>` : ""}`;
    }
    show("#screen-quiz");
    $("#screen-quiz").innerHTML = `
      ${quizTopBar()}
      <div class="card">
        <span class="topic-chip">${m.emoji} ${esc(m.name)}</span>${modeChip}
        <div class="prompt" id="prompt">${esc(q.prompt)}
          <button class="icon-btn small" id="btn-say" aria-label="read aloud" style="box-shadow:none">🔊</button>
        </div>
        ${media}
        ${body}
        <div id="feedback"></div>
      </div>`;
    decorateMap($("#screen-quiz"));
    $("#btn-quit").onclick = quitActivity;
    $("#btn-say").onclick = () => forceSpeak(q.speak);
    if (q.kind === "clues") {
      const input = $("#typed-input");
      input.focus();
      $("#btn-typed-go").onclick = () => submitTyped(input.value);
      input.onkeydown = (e) => { if (e.key === "Enter") submitTyped(input.value); };
      $("#btn-dontknow").onclick = () => submitTyped(null);
      const mic = $("#btn-mic");
      if (mic) mic.onclick = () => listen(input, mic);
      $("#btn-more-clue").onclick = () => {
        if (act.answered || act.cluesShown >= q.clues.length) return;
        const next = document.querySelector(`.clue[data-i="${act.cluesShown}"]`);
        if (next) next.classList.remove("hidden-clue");
        act.cluesShown++;
        forceSpeak(q.clues[act.cluesShown - 1]);
        if (act.cluesShown >= q.clues.length) $("#btn-more-clue").disabled = true;
      };
      forceSpeak(q.clues[0]);
    } else if (q.kind === "mapclick") {
      const svg = $(".map-svg");
      svg.addEventListener("click", (e) => {
        if (act.answered) return;
        const p = e.target.closest("path[data-name]");
        if (!p) return;
        const clicked = p.getAttribute("data-name");
        const correct = clicked === q.map.target;
        svg.classList.remove("clickable");
        svg.querySelectorAll("path").forEach((el) => {
          const n = el.getAttribute("data-name");
          if (n === q.map.target) el.classList.add("good");
          else if (n === clicked && !correct) el.classList.add("bad");
        });
        resolveAnswer(correct ? "correct" : "wrong");
      });
    } else if (q.kind === "typed") {
      const input = $("#typed-input");
      input.focus();
      $("#btn-typed-go").onclick = () => submitTyped(input.value);
      input.onkeydown = (e) => { if (e.key === "Enter") submitTyped(input.value); };
      $("#btn-dontknow").onclick = () => submitTyped(null);
      const mic = $("#btn-mic");
      if (mic) mic.onclick = () => listen(input, mic);
    } else {
      document.querySelectorAll(".opt").forEach((b) => (b.onclick = () => submitMcq(+b.dataset.i)));
      const skip = $("#btn-skip");
      if (skip) skip.onclick = () => resolveAnswer("skip");
    }
    // oral rounds are moderator-read in a real bee — always speak the question
    if (q.kind !== "clues") {
      if (act.kind === "oral") forceSpeak(q.speak);
      else speak(q.prompt);
    }
    // NSF oral rule: 30 seconds to answer
    stopOralTimer();
    if (act.kind === "oral" && q.kind === "typed") {
      let left = 30;
      oralTimerId = setInterval(() => {
        left--;
        const el = $("#oral-timer");
        if (el) el.textContent = `⏳ ${left}s`;
        if (left <= 0) { stopOralTimer(); if (!act.answered) submitTyped(null); }
      }, 1000);
    }
  }
  let oralTimerId = null;
  function stopOralTimer() { if (oralTimerId) { clearInterval(oralTimerId); oralTimerId = null; } }

  // Voice answers (js/voice.js). Read-aloud stops first, or the mic hears it.
  function listen(input, mic) {
    if (!act || act.answered) return;
    const q = act.q;
    const live = () => act && act.q === q && !act.answered;
    const icon = (on) => { mic.classList.toggle("listening", on); mic.textContent = on ? "👂" : "🎙️"; };
    const say = (msg) => { $("#feedback").innerHTML = `<div class="feedback"><div class="muted">${esc(msg)}</div></div>`; };
    window.Voice.hush();
    const started = window.Voice.listen({
      onState: (on) => { if (live()) icon(on); },
      onInterim: (t) => { if (live()) input.value = t; },
      onFinal: (alts) => {
        if (!live()) return;
        const m = Q.matchSpoken(alts, q.accept || []);
        input.value = m.text;
        if (m.v !== "unclear") return submitTyped(m.text, m.v);
        // a mis-hearing shouldn't cost him the question: show it, ask once more
        if (act.reheard) return say(`I heard “${m.text}”. Fix it and tap the check button.`);
        act.reheard = true;
        say(`I heard “${m.text}”. Say it again, or fix it.`);
        listen(input, mic);
      },
      onSilence: () => { if (live()) say("I didn't hear anything. Tap 🎙️ to try again, or type it."); },
      onError: (msg) => { if (live()) { icon(false); say(msg); } },
    });
    if (!started) say("Voice answers don't work in this browser. Please type your answer.");
  }

  function submitMcq(i) {
    if (act.answered) return;
    const q = act.q;
    const correct = i === q.answerIdx;
    document.querySelectorAll(".opt").forEach((b, bi) => {
      b.disabled = true;
      if (bi === q.answerIdx) b.classList.add(correct ? "correct" : "reveal");
      if (bi === i && !correct) b.classList.add("wrong");
    });
    resolveAnswer(correct ? "correct" : "wrong");
  }
  // verdict: already judged (a spoken answer); otherwise the typed text is judged
  function submitTyped(value, verdict) {
    if (act.answered) return;
    const q = act.q;
    let correct = false;
    act.close = false;
    if (value != null) {
      const m = verdict ? { v: verdict } : Q.match(value, q.accept);
      // a short name that is also another place: one "be more specific" try,
      // as a bee moderator would prompt (no prompt when time ran out)
      if (m.v === "prompt" && !act.prompted && String(value).trim()) {
        act.prompted = true;
        const inp = $("#typed-input");
        if (inp) { inp.value = ""; inp.focus(); }
        const mic = $("#btn-mic");
        $("#feedback").innerHTML = `<div class="feedback"><div class="headline">🤔 Can you be more specific?</div><div class="muted">“${esc(value)}” could mean more than one place.</div></div>`;
        if (verdict && inp && mic) listen(inp, mic);
        return;
      }
      correct = m.v === "yes" || m.v === "close";
      act.close = m.v === "close";
    }
    const input = $("#typed-input");
    if (input) { input.disabled = true; input.style.borderColor = correct ? "#66bb6a" : "#ef5350"; }
    resolveAnswer(correct ? "correct" : "wrong");
  }

  function resolveAnswer(result) {
    act.answered = true;
    window.Voice.stop();
    stopOralTimer();
    const q = act.q;
    const rankBefore = E.rank(S).name;
    let events = [], xpGain = 0;
    if (act.kind === "practice") {
      const before = act.sess.xp;
      events = E.record(S, act.sess, q, result === "correct");
      xpGain = act.sess.xp - before;
    } else if (act.kind === "placement") {
      E.placementRecord(S, act.plan, q, result === "correct");
    } else {
      E.beeRecord(S, act.plan, q, result);
      // pyramid bonus: answering on earlier clues is worth more
      if (q.kind === "clues" && result === "correct") {
        const bonus = (5 - Math.min(4, act.cluesShown || 4)) * 5;
        act.plan.clueBonus = (act.plan.clueBonus || 0) + bonus;
        xpGain = bonus;
      }
    }
    save();
    if (result === "correct") sndGood(); else if (result === "wrong") sndBad();
    if (events.some((e) => e.type === "levelup" || e.type === "badge" || e.type === "quest")) { confetti(26); sndLevel(); }
    if (E.rank(S).name !== rankBefore) {
      const r = E.rank(S);
      celebrate(r.emoji, "RANK UP!", `${S.name} is now a ${r.name}!`);
    }

    const good = result === "correct";
    const headline = good
      ? ["Awesome! ✅", "You got it! 🎉", "Brilliant! 🌟", "Nailed it! 💪"][Math.floor(Math.random() * 4)]
      : result === "skip" ? "Skipped ⏭️" : "Not quite ❌";
    const answerLine = good
      ? act.close ? `<div style="margin-top:4px">We'll count it — the full name is <b>${esc(q.answerText)}</b>.</div>` : ""
      : `<div style="margin-top:4px">The answer is <b>${esc(q.answerText)}</b>.</div>`;
    const factLine = q.fact && act.kind !== "placement" ? `<div class="fact">💡 ${esc(q.fact)}</div>` : "";
    const xpLine = xpGain ? `<span class="xp-gain">+${xpGain} XP</span>` : "";
    const eventChips = events.map((e) =>
      e.type === "levelup" ? `<span class="event-chip">🎉 Level up! ${esc(topicMeta(e.topic).name)} → Tier ${e.tier}</span>`
      : e.type === "badge" ? `<span class="event-chip">${e.badge.emoji} Badge: ${esc(e.badge.name)}</span>`
      : e.type === "quest" ? `<span class="event-chip">🎯 Daily quest done! +30 XP ${e.sticker ? "· new sticker " + e.sticker : ""}</span>` : ""
    ).join("");
    // corrective retrieval: after a practice miss, the child re-produces the
    // answer (types it) before moving on — recognition isn't learning
    const retype = act.kind === "practice" && result === "wrong" && q.accept && q.accept.length
      ? `<div class="retype-row" style="margin-top:8px">
           <div class="fact" style="margin-bottom:4px">✏️ Your turn — type the answer to lock it in:</div>
           <div class="typed-row">
             <input id="retype-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="type it here…" />
             <button class="ghost small" id="btn-retype-go">Check</button>
           </div>
           <div class="muted" id="retype-msg" style="min-height:1.2em"></div>
         </div>`
      : "";
    $("#feedback").innerHTML = `
      <div class="feedback ${good ? "good" : "bad"}">
        <div class="headline">${headline} ${xpLine}</div>
        ${answerLine}${factLine}
        ${retype}
        <div>${eventChips}</div>
        <button class="big ${good ? "green" : "ghost"}" id="btn-next" style="margin-top:10px" ${retype ? "disabled" : ""}>Next ➜</button>
      </div>`;
    const btn = $("#btn-next");
    btn.onclick = nextStep;
    if (retype) {
      const inp = $("#retype-input");
      const msg = $("#retype-msg");
      let tries = 0;
      const check = () => {
        const rm = Q.match(inp.value, q.accept).v;
        if (rm === "yes" || rm === "close") {
          inp.disabled = true;
          inp.style.borderColor = "var(--sage, #56642b)";
          msg.textContent = "✅ Locked in!";
          btn.disabled = false;
          sndGood();
          btn.focus();
          return;
        }
        tries++;
        // mercy rule: hard names (Ouagadougou!) unlock copy-typing after two
        // honest tries — the production step still happens, frustration doesn't
        if (tries >= 2) {
          inp.value = q.answerText;
          inp.select();
          msg.textContent = "Copy it letter by letter, then Check — that still counts!";
        } else {
          msg.textContent = inp.value.trim() ? "Not quite — check the spelling above and try again." : "Type the answer shown above.";
          inp.select();
        }
      };
      $("#btn-retype-go").onclick = check;
      inp.onkeydown = (e) => { if (e.key === "Enter") check(); };
      inp.focus();
    } else {
      btn.focus();
    }
    if (!good && q.answerText) speak("The answer is " + q.answerText);
  }

  function quitActivity() {
    // a mock exam in progress is real work — don't discard it on a stray tap
    if (act && (act.kind === "nsf" || act.kind === "iac") && act.plan.i > 0 && act.plan.i < act.plan.tiers.length) {
      if (!confirm(`Quit this mock exam? You're ${act.plan.i} question${act.plan.i > 1 ? "s" : ""} in. This bee's score won't count, but the answers you gave still count as practice.`)) return;
    }
    const practiceDone = act && act.kind === "practice" && act.sess.i > 0;
    stopBeeTimer();
    stopOralTimer();
    if (practiceDone) return renderSummary();
    act = null;
    renderHome();
  }

  // ---------- summary ----------
  function renderSummary() {
    let html = "";
    if (act.kind === "practice") {
      const s = act.sess;
      const acc = s.i ? s.correct / s.i : 0;
      const stars = acc >= 0.9 ? 3 : acc >= 0.7 ? 2 : 1;
      let stickerLine = "";
      if (acc >= 0.7 && s.i >= E.ROUND_LEN) {
        const st = E.awardSticker(S);
        if (st) { save(); stickerLine = `<p class="summary-line">New sticker: <span style="font-size:2rem">${st}</span></p>`; }
      }
      if (stars === 3) { confetti(30); sndLevel(); }
      html = `
        <div class="mascot">${stars === 3 ? "🏆" : stars === 2 ? "🌟" : "🌱"}</div>
        <h1>Round complete!</h1>
        <div class="stars"${QUEST() ? ` role="img" aria-label="${stars} of 3 stars"` : ""}>${QUEST()
          ? [0, 1, 2].map((k) => `<span class="lc-star${k < stars ? " on" : ""}" style="--k:${k}" aria-hidden="true">★</span>`).join("")
          : "⭐".repeat(stars) + "▫️".repeat(3 - stars)}</div>
        <p class="summary-line">${s.correct} / ${s.i} correct &nbsp;·&nbsp; +${s.xp} XP</p>
        ${stickerLine}`;
    } else if (act.kind === "nsf") {
      stopBeeTimer();
      const p = act.plan;
      const bonus = p.score * 2;
      S.xp += bonus;
      const events = E.beeFinish(S, p); save();
      if (p.score >= 22) { confetti(30); sndLevel(); }
      html = `
        <div class="mascot">🏫</div>
        <h1>NSF Mock done!</h1>
        <p class="summary-line">Score: ${p.score} / 25</p>
        <p class="muted">Real NSF Phase I scoring: +1 per correct, no penalty for wrong answers — never leave a blank!</p>
        <p class="summary-line">🏅 Best: ${S.best.nsf} &nbsp;·&nbsp; +${bonus} XP</p>
        ${events.some((e) => e.type === "badge") ? `<span class="event-chip">🎖️ New badge earned!</span>` : ""}`;
    } else if (act.kind === "iac") {
      stopBeeTimer();
      const p = act.plan;
      const bonus = Math.max(0, p.score);
      S.xp += bonus;
      const events = E.beeFinish(S, p); save();
      if (p.score >= 70) { confetti(30); sndLevel(); }
      html = `
        <div class="mascot">🌎</div>
        <h1>IAC Mock done!</h1>
        <p class="summary-line">Score: ${p.score} / 100</p>
        <p class="muted">Real IAC qualifying-exam (ORQE) scoring: +2 per correct, nothing taken off for wrong or blank, 20-minute limit. Always guess!</p>
        <p class="summary-line">🏅 Best: ${S.best.iac} &nbsp;·&nbsp; +${bonus} XP</p>
        ${events.some((e) => e.type === "badge") ? `<span class="event-chip">🎖️ New badge earned!</span>` : ""}`;
    } else if (act.kind === "oral") {
      const p = act.plan;
      const bonus = p.correct * 8 + (p.clueBonus || 0);
      S.xp += bonus;
      const events = E.beeFinish(S, p); save();
      if (p.correct >= 12) { confetti(30); sndLevel(); }
      html = `
        <div class="mascot">🎤</div>
        <h1>${p.strikes >= 3 ? "Three strikes — good try!" : "Say-it Bee done!"}</h1>
        <p class="summary-line">${p.correct} correct answer${p.correct === 1 ? "" : "s"}${p.clueBonus ? ` &nbsp;·&nbsp; 🕵️ +${p.clueBonus} mystery bonus` : ""}</p>
        <p class="muted">Spoken answers with a 30-second clock, plus mystery-clue questions — answer early for bigger bonuses, just like the buzzer rounds.</p>
        <p class="summary-line">🏅 Best: ${S.best.oral} &nbsp;·&nbsp; +${bonus} XP</p>
        ${events.some((e) => e.type === "badge") ? `<span class="event-chip">🎖️ New badge earned!</span>` : ""}`;
    }
    // Coach's debrief: a mock never ends with just a score — review every
    // miss, then drill exactly those facts.
    let debrief = "";
    const missed = act.plan && act.plan.review ? act.plan.review : [];
    if ((act.kind === "nsf" || act.kind === "iac" || act.kind === "oral") && missed.length) {
      debrief = `
        <div class="card debrief">
          <h2>🧑‍🏫 Coach's debrief — ${missed.length} to fix</h2>
          ${missed.slice(0, 12).map((r) => `
            <div class="debrief-row">
              <div class="debrief-q">${esc(r.prompt)}</div>
              <div class="debrief-a">✅ ${esc(r.answer)}</div>
              ${r.fact ? `<div class="fact">💡 ${esc(r.fact)}</div>` : ""}
            </div>`).join("")}
          ${missed.length > 12 ? `<p class="muted">…and ${missed.length - 12} more.</p>` : ""}
          <button class="big green" id="btn-drill">🎯 Drill ${Math.min(8, missed.length)} of these now ▶</button>
          ${missed.length > 8 ? `<p class="muted">Bite-sized on purpose — the rest are scheduled for your next Adventure rounds.</p>` : ""}
        </div>`;
    }
    const q = QUEST() && window.QuestUI.roundEnd(act);
    show("#screen-summary");
    $("#screen-summary").innerHTML = `
      <div class="card hero${q ? " level-clear" : ""}">
        ${q && q.banner ? q.banner : ""}
        ${html}
        ${q ? `<button class="big green" id="btn-home">${q.next}</button>
        <button class="big ghost" id="btn-again">Play again</button>` : `
        <button class="big green" id="btn-again">Play again ▶️</button>
        <button class="big ghost" id="btn-home">Home 🏠</button>`}
      </div>${debrief}`;
    if (debrief) $("#btn-drill").onclick = () => startDrill(missed.map((r) => r.factId).filter(Boolean).slice(0, 8));
    const kind = act.kind, tf = act.topicFilter, nt = act.noTeach;
    $("#btn-again").onclick = () => (kind === "practice" ? startPractice(tf, nt) : startBee(kind));
    $("#btn-home").onclick = renderHome;
    act = null;
  }

  // ---------- progress (parent view) ----------
  function renderProgress() {
    const topics = E.topicSummary(S);
    const r = E.rank(S);
    const acc = S.totals.answered ? Math.round((S.totals.correct / S.totals.answered) * 100) : 0;
    const st = window.Sync.getStatus();
    const syncLine = !st.configured
      ? `<span class="muted">Device-only (set up Supabase in js/config.js to sync)</span>`
      : st.signedIn
        ? `<span class="sync-ok">✔ Syncing as ${esc(st.email)}${st.error ? " — offline, will retry" : ""}</span>`
        : `<span class="sync-warn">⚠ Not signed in — progress is only on this device</span>`;
    // escaped: log entries can arrive from a pasted backup or the cloud
    const recent = S.log.slice(-7).map((e) =>
      `<div class="counts">${esc(e.d)}: ${esc(e.c)}/${esc(e.a)} correct</div>`).join("") || `<div class="counts">No sessions yet.</div>`;
    // every mock attempt, newest first (s.mocks), so a parent sees a trend
    const KIND = { buzzer: "🛎️ Buzzer round", final: "🏆 Final round", iac: "🌎 ORQE-style exam", exam25: "🌎 Half ORQE-style exam", usgc40: "📋 Championships written exam", usgc20: "📋 Half Championships exam", nsf: "✏️ Quick written test", oral: "🎤 Say-it bee" };
    const mockRow = (m) => {
      const when = new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const res = m.kind === "final"
        ? `${esc(m.points)} pts in ${esc(m.n)} · ${esc(m.correct)} right · ${esc(m.powers)} power buzz${m.powers === 1 ? "" : "es"}${m.wrong ? ` · ${esc(m.wrong)} wrong` : ""}`
        : m.kind === "buzzer"
        ? `${esc(m.correct)} right in ${esc(m.n)}${m.reached5 ? " (reached 5)" : ""}${m.avgBuzzPct != null ? ` · buzzed at ${esc(m.avgBuzzPct)}% on average` : ""}`
        : m.max ? `${esc(m.score)} / ${esc(m.max)}` : `${esc(m.correct)} right of ${esc(m.n)}`;
      return `<tr><td>${esc(when)}</td><td>${esc(KIND[m.kind] || m.kind)}</td><td>${res}</td></tr>`;
    };
    const mocks = (S.mocks || []).slice(-15).reverse();
    const bz = Object.values((S.buzz && S.buzz.seen) || {});
    const bzLine = bz.length
      ? `${bz.length} of ${(window.GEO_TOSSUPS || []).length} buzzer questions tried · ${bz.filter((r) => r.c > 0).length} answered right at least once`
      : "No buzzer rounds yet.";
    show("#screen-progress");
    $("#screen-progress").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">📊 Parent view</span>
        <button class="icon-btn" id="btn-print">🖨️ Review sheet</button>
      </div>
      <div class="card">
        <h2>${esc(S.name || "Explorer")} — ${r.emoji} ${r.name}</h2>
        <div class="counts">${S.xp} XP · ${S.totals.answered} question${S.totals.answered === 1 ? "" : "s"} answered · ${acc}% correct overall · best streak ${S.totals.bestStreak}</div>
        <div class="counts">Bee bests: NSF ${S.best.nsf == null ? "—" : S.best.nsf + "/25"} · IAC ${S.best.iac == null ? "—" : S.best.iac + "/100"} · oral ${S.best.oral == null ? "—" : S.best.oral}</div>
        <div style="margin-top:6px">${syncLine}</div>
      </div>
      <div class="card">
        <h2>Mock history</h2>
        <div class="counts">${esc(bzLine)}</div>
        ${mocks.length ? `<table class="mock-table"><thead><tr><th>Date</th><th>Mock</th><th>Result</th></tr></thead>
          <tbody>${mocks.map(mockRow).join("")}</tbody></table>`
          : `<p class="muted">No mocks recorded yet. Every mock and buzzer round from now on is saved here (earlier versions kept only best scores).</p>`}
      </div>
      <div class="card">
        <h2>Topic coverage</h2>
        <div class="coverage-grid">
        ${topics.map((t) => `
          <div class="topic-row">
            <div class="topic-head">
              <span>${t.emoji} ${esc(t.name)}</span>
              <span class="tier-stars" title="current difficulty tier">${tierStars(t.tier)}</span>
            </div>
            <div class="bar">
              <div class="seg-mastered" style="width:${(t.mastered / t.total) * 100}%"></div>
              <div class="seg-known" style="width:${(t.known / t.total) * 100}%"></div>
              <div class="seg-learning" style="width:${(t.learning / t.total) * 100}%"></div>
            </div>
            <div class="counts">${t.pct}% known · ${t.mastered} mastered · ${t.known} solid · ${t.learning} learning · ${t.unseen} not yet covered</div>
            ${t.weakest.length ? `<ul class="weak-list">${t.weakest.map((w) =>
              `<li>${esc(w.label)} <span style="opacity:.7">(${w.c}✓ ${w.w}✗)</span></li>`).join("")}</ul>` : ""}
          </div>`).join("")}
        </div>
        <p class="note">Green = mastered (long-term memory) · light green = solid · yellow = still learning. "Weak spots" list what the app is currently re-teaching. Use 🖨️ Review sheet for a printable miss list.</p>
      </div>
      <div class="card">
        <h2>Badges</h2>
        <div class="badge-grid">
          ${E.BADGES.map((b) => `
            <div class="badge-tile ${S.badges.includes(b.id) ? "" : "locked"}" title="${esc(b.desc)}">
              <div class="b-emoji">${b.emoji}</div><div class="b-name">${esc(b.name)}</div>
            </div>`).join("")}
        </div>
      </div>
      <div class="card"><h2>Last 7 active days</h2>${recent}</div>`;
    $("#btn-back").onclick = renderHome;
    $("#btn-print").onclick = printReviewSheet;
  }

  // Printable miss list — what a coach would drill next.
  function printReviewSheet() {
    const groups = [];
    for (const t of E.enabledTopics(S)) {
      const rows = [];
      for (const f of Q.byTopic[t.id] || []) {
        const r = S.facts[f.id];
        if (!r || r.b === 0) continue;
        if (r.w > 0 && r.b <= 3) {
          rows.push({ label: E.factLabel(f), stats: `${r.c}✓ ${r.w}✗` });
        }
      }
      if (rows.length) groups.push({ name: `${t.emoji} ${t.name}`, rows });
    }
    let sheet = $("#print-sheet");
    if (!sheet) {
      sheet = document.createElement("div");
      sheet.id = "print-sheet";
      document.body.appendChild(sheet);
    }
    sheet.innerHTML = `
      <h1>GeoBee Quest — Review Sheet</h1>
      <p>${esc(S.name)} · ${new Date().toLocaleDateString()} · facts to practice (missed at least once, not yet solid)</p>
      ${groups.length ? groups.map((g) => `
        <h2>${esc(g.name)}</h2>
        <ul>${g.rows.map((r) => `<li>${esc(r.label)} <em>(${r.stats})</em></li>`).join("")}</ul>`).join("")
      : "<p><b>Nothing to review — everything practiced is solid! 🎉</b></p>"}`;
    window.print();
  }

  // ---------- settings ----------
  // Read-aloud voice chooser. Kept per device (Voice.setPref): every device
  // has different voices.
  const VOICE_SAMPLE = "Hi! Let's explore the world. The Nile flows through Egypt, past the great city of Cairo.";
  function voiceField() {
    const list = window.Voice.voices();
    if (!list.length) return "";
    const pref = window.Voice.getPref(), best = list[0];
    const opts = list.slice(0, 12).map((v) =>
      `<option value="${esc(v.name)}" ${v.name === pref ? "selected" : ""}>${esc(v.name)}</option>`).join("");
    return `<div class="field"><label for="set-voice">🗣️ Reading voice</label>
      <div class="typed-row">
        <select id="set-voice"><option value="">Best on this device (${esc(best.name)})</option>${opts}</select>
        <button class="ghost small" id="btn-voice-try">▶ Try</button>
      </div>
      <p class="note">Sounds robotic? Add a better voice, then pick it here. iPhone, iPad and Mac: Accessibility → Spoken Content → Voices → English, and download an Enhanced or Premium voice. Windows: open this site in Edge for its Natural voices.</p></div>`;
  }
  function wireVoiceField() {
    const sel = $("#set-voice");
    if (!sel) return;
    const pick = () => { window.Voice.setPref(sel.value); forceSpeak(VOICE_SAMPLE); };
    sel.onchange = pick;
    $("#btn-voice-try").onclick = pick;
  }

  function renderSettings() {
    const st = window.Sync.getStatus();
    const topics = window.GEO_DATA.TOPICS;
    let syncBody;
    if (!st.configured) {
      syncBody = `<p class="note">To sync between devices: create a free Supabase project, run <b>supabase/schema.sql</b>, and paste your project URL + anon key into <b>js/config.js</b>. Until then, progress stays on this device (use Backup below to move it by hand).</p>`;
    } else if (window.Sync.isSignedIn()) {
      syncBody = `
        <p class="sync-ok">✔ Signed in as ${esc(st.email)}</p>
        <p class="note">${st.lastSync ? "Last sync: " + new Date(st.lastSync).toLocaleTimeString() : "Will sync after the next answer."} Every explorer in this family account is saved to the cloud and only this account can see them.</p>
        <button class="berry" id="btn-signout">Sign out</button>`;
    } else {
      syncBody = `
        <p class="sync-warn">⚠ Not signed in: progress is only on this device.</p>
        <p class="note">Sign in (or create the family account) to save every explorer's progress and use it on other devices.</p>
        <button class="green" id="btn-goto-login">☁️ Sign in or create a family account</button>`;
    }
    show("#screen-settings");
    $("#screen-settings").innerHTML = `
      <div class="quiz-top">
        <button class="icon-btn" id="btn-back">← Back</button>
        <span class="stat">⚙️ Settings</span>
      </div>
      <div class="card look-card">
        <h2>App look</h2>
        <div class="look-pick" role="group" aria-label="App look">
          <button type="button" data-look="quest" class="${QUEST() ? "sel" : ""}" aria-pressed="${QUEST()}">🗺️ Quest map<br><span class="note">Today's levels on an island map</span></button>
          <button type="button" data-look="classic" class="${QUEST() ? "" : "sel"}" aria-pressed="${!QUEST()}">📚 Classic<br><span class="note">The original GeoBee Quest look</span></button>
        </div>
      </div>
      <div class="card">
        <div class="field"><label>Explorer name</label><input id="set-name" type="text" maxlength="20" value="${esc(S.name)}" /></div>
        <div class="field"><label>Explorer buddy</label>
          <div class="avatar-grid" id="set-avatar-grid">
            ${AVATARS.map((a) => `<button class="avatar-pick ${S.avatar === a ? "sel" : ""}" data-a="${a}">${a}</button>`).join("")}
          </div>
        </div>
        <div class="toggle-row"><span class="t-label">🔊 Sounds</span><label class="switch"><input type="checkbox" id="tg-sound" ${S.settings.sound ? "checked" : ""}/><span></span></label></div>
        <div class="toggle-row"><span class="t-label">🗣️ Read questions aloud</span><label class="switch"><input type="checkbox" id="tg-speech" ${S.settings.speech ? "checked" : ""}/><span></span></label></div>
        ${voiceField()}
        <div class="toggle-row"><span class="t-label">⌨️ Spelling mode (type answers you know well)</span><label class="switch"><input type="checkbox" id="tg-typed" ${S.settings.typed ? "checked" : ""}/><span></span></label></div>
        <div class="toggle-row"><span class="t-label">🚀 Advanced mode (senior-bee level)</span><label class="switch"><input type="checkbox" id="tg-advanced" ${S.settings.advanced ? "checked" : ""}/><span></span></label></div>
        <p class="note">Advanced mode unlocks the next competition levels: straits, ocean currents, peninsulas & capes, plus two whole topics — 🌾 Products & Trade and ⛵ Explorers & Journeys.</p>
      </div>
      <div class="card">
        <h2>My competition 🐝</h2>
        <div class="field"><label>Bee name (optional)</label><input id="set-beename" type="text" maxlength="40" placeholder="e.g. NSF Junior Geography Bee" value="${esc(S.settings.beeName || "")}" /></div>
        <div class="field"><label>Bee date</label><input id="set-beedate" type="date" value="${esc(S.settings.beeDate || "")}" /></div>
        <p class="muted">📅 NSF regional bees run in late March–April (2026: Week 1 March 28–29, register by March 16; Week 2 from April 25, register by April 13). Registration opens each January at northsouth.org.</p>
        <p class="note">Setting a date turns on the countdown coach: a daily plan that paces new material to finish ~10 days before the bee, leaving pure review time.</p>
        <div class="toggle-row"><span class="t-label">🧑‍🏫 Follow the nightly coach plan</span><label class="switch"><input type="checkbox" id="tg-coachplan" ${S.settings.coachPlan ? "checked" : ""}/><span></span></label></div>
        <p class="note">The nightly coach plan is written for one child (it can set the bee date and make mocks harder). Leave it off for other explorers.</p>
      </div>
      <div class="card">
        <h2>Topics</h2>
        ${topics.filter((t) => !t.advOnly || S.settings.advanced).map((t) => `
          <div class="toggle-row"><span class="t-label">${t.emoji} ${esc(t.name)}${t.advOnly ? " 🚀" : ""}</span>
          <label class="switch"><input type="checkbox" class="tg-topic" data-id="${t.id}" ${S.settings.topics[t.id] !== false ? "checked" : ""}/><span></span></label></div>`).join("")}
      </div>
      <div class="card"><h2>Family Sync ☁️</h2>${syncBody}</div>
      <div class="card">
        <h2>Backup</h2>
        <div class="row">
          <button class="ghost" id="btn-export">📤 Copy backup code</button>
          <button class="ghost" id="btn-import">📥 Paste backup code</button>
        </div>
        <textarea id="backup-box" rows="3" style="width:100%;margin-top:8px" placeholder="Backup code appears here / paste one here"></textarea>
      </div>
      <div class="card">
        <h2>Danger zone</h2>
        <button class="berry" id="btn-reset">Reset this explorer's progress</button>
      </div>`;
    document.querySelectorAll("[data-look]").forEach((b) => (b.onclick = () => {
      if (window.QuestUI) window.QuestUI.setLook(b.dataset.look);
      renderSettings();
    }));
    $("#btn-back").onclick = () => { applySettings(); renderHome(); };
    $("#set-avatar-grid").onclick = (e) => {
      const b = e.target.closest(".avatar-pick");
      if (!b) return;
      S.avatar = b.dataset.a;
      document.querySelectorAll("#set-avatar-grid .avatar-pick").forEach((x) => x.classList.remove("sel"));
      b.classList.add("sel");
      const m = window.Sync.meta();
      const p = m.profiles.find((x) => x.id === PID);
      if (p) { p.avatar = S.avatar; window.Sync.saveMeta(m); }
      save();
    };
    // every deliberate settings change stamps settingsUpdated so cross-device
    // merges keep it over a device that merely answered questions later
    const touchSettings = () => { S.settingsUpdated = Date.now(); S.metaUpdated = Date.now(); save(); };
    $("#tg-sound").onchange = (e) => { S.settings.sound = e.target.checked; touchSettings(); };
    $("#tg-speech").onchange = (e) => { S.settings.speech = e.target.checked; touchSettings(); };
    wireVoiceField();
    $("#tg-typed").onchange = (e) => { S.settings.typed = e.target.checked; touchSettings(); };
    $("#tg-coachplan").onchange = (e) => { S.settings.coachPlan = e.target.checked; touchSettings(); };
    $("#tg-advanced").onchange = (e) => {
      S.settings.advanced = e.target.checked;
      touchSettings();
      renderSettings(); // reveal/hide the advanced-only topic rows
    };
    document.querySelectorAll(".tg-topic").forEach((el) => {
      el.onchange = () => {
        const on = document.querySelectorAll(".tg-topic:checked").length;
        if (!on) { el.checked = true; return; }
        S.settings.topics[el.dataset.id] = el.checked; touchSettings();
      };
    });
    const so = $("#btn-signout");
    if (so) so.onclick = signOutFlow;
    const gl = $("#btn-goto-login");
    if (gl) gl.onclick = () => { applySettings(); renderLogin(true); };
    $("#btn-export").onclick = () => {
      const code = window.Sync.exportCode(S);
      $("#backup-box").value = code;
      $("#backup-box").select();
      try { document.execCommand("copy"); } catch (e) {}
      if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    };
    $("#btn-import").onclick = () => {
      try {
        const incoming = window.Sync.importCode($("#backup-box").value);
        if (!incoming || incoming.v !== 1) throw new Error("bad");
        S = E.migrate(E.mergeState(S, incoming));
        flush();
        alert("Backup restored and merged! ✅");
        renderHome();
      } catch (e) { alert("That code doesn't look right — paste the whole backup code."); }
    };
    $("#btn-reset").onclick = () => {
      if (!confirm("Really erase ALL progress for " + S.name + "? This cannot be undone.")) return;
      if (!confirm("Last chance — erase everything?")) return;
      const name = S.name, avatar = S.avatar;
      S = E.defaultState();
      S.name = name; S.avatar = avatar;
      // tombstone: prevents other devices from resurrecting the old progress
      S.resetAt = Date.now();
      S.metaUpdated = S.resetAt;
      S.settingsUpdated = S.resetAt;
      flush();
      renderPlacementIntro();
    };
  }
  function applySettings() {
    const name = $("#set-name");
    if (name && name.value.trim()) {
      S.name = name.value.trim();
      const m = window.Sync.meta();
      const p = m.profiles.find((x) => x.id === PID);
      if (p) { p.name = S.name; window.Sync.saveMeta(m); }
    }
    const bn = $("#set-beename"), bd = $("#set-beedate");
    if (bn) S.settings.beeName = bn.value.trim();
    if (bd) S.settings.beeDate = bd.value || null;
    S.metaUpdated = Date.now();
    // settings carry their own clock so a device that merely answered a
    // question later can't clobber a deliberate settings change
    S.settingsUpdated = Date.now();
    save();
  }

  // ---------- keyboard ----------
  document.addEventListener("keydown", (e) => {
    if (!$("#screen-quiz").classList.contains("active")) return;
    if (e.key >= "1" && e.key <= "4") {
      const opts = document.querySelectorAll(".opt");
      const b = opts[+e.key - 1];
      if (b && !b.disabled) b.click();
    }
  });

  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && S && PID) window.Sync.flush(S, PID);
  });

  // What js/quest.js (the Quest map UI) may call. It reuses these screens
  // and activities rather than duplicating them.
  window.GBQ = {
    state: () => S, pid: () => PID, save, esc, show, act: () => act,
    startPractice, startBee, startBuzzer, renderExamHome, renderLearnTopics,
    renderLearnCover, resumeAction, renderGlobe, renderNavigator, renderAtlas, stickersOverlay,
    profileOverlay, grownupsOverlay, renderProgress, renderSettings, renderHome,
    confetti, sndLevel: () => sndLevel(), abortActivity,
  };

  // ---------- boot ----------
  (async function boot() {
    const m = window.Sync.meta();
    if (!m.profiles.length) {
      if (window.Sync.getStatus().configured && !window.Sync.isSignedIn()) return renderLogin(false);
      return afterSignIn().catch(() => renderWelcome(false));
    }
    PID = m.active || m.profiles[0].id;
    let loaded = null;
    try { loaded = await window.Sync.load(PID); } catch (e) { loaded = window.Sync.readState(PID); }
    S = E.migrate(loaded || E.defaultState());
    const p = m.profiles.find((x) => x.id === PID);
    if (p) { S.name = S.name || p.name; S.avatar = S.avatar || p.avatar; }
    if (!S.name) renderWelcome(false);
    else if (!S.placementDone && S.totals.answered < 5) renderPlacementIntro();
    else renderHome();
  })();
})();
