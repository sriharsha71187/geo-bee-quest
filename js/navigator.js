/* GeoBee Quest — the World Navigator.
 *
 * A war-room globe in an old-map frame around the real Earth (js/earth.js:
 * forests, deserts, mountains and ice; parchment tints when WebGL is missing), gold medallion markers for ~400 places the Learn section
 * teaches, fog of war over lands he hasn't met, a clickable minimap and a
 * resource bar of layers. Hover (or tap) anything for a scroll card with the
 * Learn facts about it and a button that opens the Learn page.
 *
 *   Navigator.create(el, api)  →  { flyToPlace(name), destroy() }
 *   api: {
 *     country(name) → {n,c,k,f,big,x} | null
 *     countryLevel(name) → 0..3
 *     placeInfo(place) → { level, facts:[{q,a,x}], pages:[{text, topic, page, chapter}] }
 *     flagHTML(country) → html
 *     onRead(topic, page)     open a Learn page
 *     speak(text)
 *     fill            true: the globe fills .nav-stage, whatever its shape (the
 *                     full-screen Navigator); otherwise a square up to 720px
 *   }
 */
window.Navigator = (function () {
  const NS = "http://www.w3.org/2000/svg";
  const KINDS = {
    home: { i: "🏰", label: "Home Base", layer: "home" },
    capital: { i: "⭐", label: "Capital city", layer: "capital" },
    city: { i: "🏘️", label: "City", layer: "city" },
    landmark: { i: "🏛️", label: "Landmark", layer: "city" },
    mountain: { i: "⛰️", label: "Mountain", layer: "mount" },
    volcano: { i: "🌋", label: "Volcano", layer: "mount" },
    range: { i: "🏔️", label: "Mountain range or pass", layer: "mount" },
    river: { i: "🏞️", label: "River", layer: "water" },
    falls: { i: "💦", label: "Waterfall", layer: "water" },
    lake: { i: "💧", label: "Lake", layer: "water" },
    water: { i: "⚓", label: "Sea, strait or canal", layer: "water" },
    reef: { i: "🐠", label: "Coral reef", layer: "water" },
    island: { i: "🏝️", label: "Island", layer: "land" },
    land: { i: "🗺️", label: "Peninsula or region", layer: "land" },
    desert: { i: "🐪", label: "Desert", layer: "land" },
    park: { i: "🌲", label: "Park or natural wonder", layer: "park" },
    people: { i: "👥", label: "People", layer: "people" },
    festival: { i: "🎉", label: "Festival", layer: "people" },
    ice: { i: "🧊", label: "Polar place", layer: "ice" },
  };
  const LAYERS = [
    ["capital", "⭐", "Capitals"], ["city", "🏛️", "Cities & Landmarks"], ["mount", "⛰️", "Mountains"],
    ["water", "🌊", "Waters"], ["land", "🏝️", "Islands & Lands"], ["park", "🌲", "Parks"],
    ["people", "👥", "Peoples"], ["ice", "🧊", "Poles"],
  ];
  const TINT = {
    "North America": "#d9b46a", "South America": "#a9bd72", "Europe": "#cf9c8e", "Africa": "#e3a55a",
    "Asia": "#9fbaa5", "Oceania": "#c9b27c", "Australia": "#c9b27c", "Antarctica": "#eef1ee",
  };
  const EXTRA_CONT = {
    "W. Sahara": "Africa", "Falkland Is.": "South America", "Greenland": "North America", "Fr. S. Antarctic Lands": "Antarctica",
    "Puerto Rico": "North America", "Palestine": "Asia", "New Caledonia": "Oceania", "Antarctica": "Antarctica",
    "N. Cyprus": "Asia", "Somaliland": "Africa",
  };
  const OCEANS = [["Pacific Ocean", -150, 8], ["Pacific Ocean", 170, -25], ["Atlantic Ocean", -38, 22], ["Atlantic Ocean", -18, -28],
    ["Indian Ocean", 78, -22], ["Arctic Ocean", 10, 82], ["Southern Ocean", 40, -62]];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const LS = "gbq-nav-layers";

  function create(el, api) {
    const d3 = window.d3, G = window.GEO_GLOBE, GP = window.GEO_PLACES;
    const feats = window.topojson.feature(G.topo, G.topo.objects.countries).features;
    const contOf = (n) => { const c = api.country(n); return (c && c.k) || EXTRA_CONT[n] || ""; };

    // every marker: featured places + capitals
    const places = GP.PLACES.slice();
    for (const [cn, ll] of Object.entries(GP.CAPITALS)) {
      const c = api.country(cn);
      if (c) places.push({ n: c.c, k: "capital", c: [ll[1], ll[0]], al: [], country: cn });
    }
    let on;
    try { on = JSON.parse(localStorage.getItem(LS)) || null; } catch (e) { on = null; }
    if (!on) on = { capital: true, city: true, mount: true, water: true, land: true, park: true, people: true, ice: true, fog: true };
    const saveLayers = () => { try { localStorage.setItem(LS, JSON.stringify(on)); } catch (e) {} };
    const info = new Map();
    const infoOf = (p) => { if (!info.has(p)) info.set(p, api.placeInfo(p)); return info.get(p); };

    // ---------- DOM ----------
    el.innerHTML = `
      <div class="nav-frame">
        <div class="nav-banner"><span class="nav-orn">⚜</span><h2>World Navigator</h2><span class="nav-orn">⚜</span></div>
        <div class="nav-res" role="toolbar" aria-label="Map layers"></div>
        <div class="nav-stage">
          <div class="nav-globe"></div>
          <div class="nav-mini" title="Click to sail there"></div>
          <svg class="nav-compass" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="44" fill="none" stroke="#c9a24a" stroke-width="2"/>
            <circle cx="50" cy="50" r="36" fill="none" stroke="#c9a24a" stroke-width="0.8" stroke-dasharray="2 3"/>
            <path d="M50 6 L57 50 L50 94 L43 50 Z" fill="#c9a24a"/><path d="M50 6 L57 50 L50 50 Z" fill="#7a5420"/>
            <path d="M6 50 L50 43 L94 50 L50 57 Z" fill="#e6cf8f"/><path d="M50 43 L94 50 L50 50 Z" fill="#a07a35"/>
            <text x="50" y="5" text-anchor="middle" font-size="9" fill="#f4e3b5" dy="-1">N</text>
          </svg>
          <div class="nav-tools">
            <button class="nav-btn" data-z="in" aria-label="Zoom in">＋</button>
            <button class="nav-btn" data-z="out" aria-label="Zoom out">－</button>
            <button class="nav-btn" data-z="home" aria-label="Fly home">🏰</button>
            <button class="nav-btn" data-z="all" aria-label="Whole world">🌍</button>
            <button class="nav-btn nav-fs" data-fs aria-label="Full screen" aria-pressed="false" hidden>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
          </div>
          <div class="nav-card" hidden></div>
        </div>
        <div class="nav-foot">
          <label class="nav-search">🔎 <input list="nav-list" placeholder="Sail to a place…" aria-label="Find a place"></label>
          <datalist id="nav-list"></datalist>
          <span class="nav-score"></span>
        </div>
      </div>`;
    const frame = el.querySelector(".nav-frame"), stage = el.querySelector(".nav-stage"), host = el.querySelector(".nav-globe");
    const card = el.querySelector(".nav-card"), res = el.querySelector(".nav-res"), mini = el.querySelector(".nav-mini");
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "nav-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "World Navigator globe. Drag to spin, hover or tap places to learn about them.");
    host.appendChild(svg);
    // the real Earth (forests, deserts, mountains, ice) under the borders and markers
    const earth = window.Earth ? window.Earth.create(host) : null;
    if (earth) earth.onReady(() => { host.classList.add("real"); draw(); });
    const mk = (tag, cls, parent, attrs) => {
      const e = document.createElementNS(NS, tag);
      if (cls) e.setAttribute("class", cls);
      if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
      (parent || svg).appendChild(e); return e;
    };
    const defs = mk("defs");
    defs.innerHTML = `
      <radialGradient id="nv-sea" cx="40%" cy="34%" r="72%">
        <stop offset="0%" stop-color="#3f7f8c"/><stop offset="55%" stop-color="#21505e"/><stop offset="100%" stop-color="#0f2c36"/></radialGradient>
      <radialGradient id="nv-glow" cx="50%" cy="50%" r="50%">
        <stop offset="86%" stop-color="#f3d98b" stop-opacity="0"/><stop offset="93%" stop-color="#f3d98b" stop-opacity=".35"/>
        <stop offset="100%" stop-color="#f3d98b" stop-opacity="0"/></radialGradient>
      <radialGradient id="nv-shade" cx="38%" cy="30%" r="75%">
        <stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".45"/></radialGradient>
      <radialGradient id="nv-gold" cx="35%" cy="30%" r="80%">
        <stop offset="0%" stop-color="#fff2c2"/><stop offset="45%" stop-color="#d8ad4f"/><stop offset="100%" stop-color="#7a5420"/></radialGradient>
      <filter id="nv-grain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7"/>
        <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.24  0 0 0 0 0.1  0 0 0 0.55 -0.12"/></filter>
      <pattern id="nv-paper" width="220" height="220" patternUnits="userSpaceOnUse">
        <rect width="220" height="220" filter="url(#nv-grain)"/></pattern>
      <pattern id="nv-waves" width="26" height="14" patternUnits="userSpaceOnUse">
        <path d="M0 10 q6.5 -6 13 0 t13 0" fill="none" stroke="#9fd0d6" stroke-opacity=".16" stroke-width="1"/></pattern>
      <pattern id="nv-fog" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <rect width="8" height="8" fill="#8f877a"/><line x1="0" y1="0" x2="0" y2="8" stroke="#6f685d" stroke-width="3"/></pattern>
      <filter id="nv-lift" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#1a0e04" flood-opacity=".7"/></filter>`;
    const gGlow = mk("circle", "", svg, { fill: "url(#nv-glow)" });
    const sea = mk("path", "nv-sea", svg, { fill: "url(#nv-sea)" });
    const waves = mk("path", "nv-waves", svg, { fill: "url(#nv-waves)", "pointer-events": "none" });
    const grid = mk("path", "nv-grid");
    const gLand = mk("g", "nv-land");
    const paths = feats.map((f) => {
      const p = mk("path", "", gLand);
      p.dataset.name = f.properties.name;
      p.style.setProperty("--tint", TINT[contOf(f.properties.name)] || "#d8c79c");
      return p;
    });
    const paper = mk("path", "nv-paper", svg, { fill: "url(#nv-paper)", "pointer-events": "none", opacity: ".55", style: "mix-blend-mode:multiply" });
    const shade = mk("path", "nv-shade", svg, { fill: "url(#nv-shade)", "pointer-events": "none" });
    const gLab = mk("g", "nv-labels");
    const labels = OCEANS.map(([t, x, y]) => { const e = mk("text", "nv-ocean", gLab); e.textContent = t; return { t, c: [x, y], e }; });
    const gPins = mk("g", "nv-pins");
    const pins = places.map((p) => {
      const kd = KINDS[p.k];
      const g = mk("g", "nv-pin k-" + p.k, gPins);
      const body = mk("g", "nv-pin-body", g);
      if (p.k === "capital") {
        mk("circle", "nv-cap", body, { r: 4.2 });
      } else {
        mk("circle", "nv-pulse", body, { r: 11 });
        mk("circle", "nv-ring", body, { r: 10 });
        mk("circle", "nv-core", body, { r: 7.6 });
        const t = mk("text", "nv-ico", body, { "text-anchor": "middle", dy: "0.36em" });
        t.textContent = kd.i;
      }
      const lab = mk("text", "nv-lab", g, { "text-anchor": "middle" });
      lab.textContent = p.n;
      g._p = p; g._lab = lab;
      return g;
    });

    // ---------- resource bar ----------
    const count = (layer) => places.filter((p) => KINDS[p.k].layer === layer).length;
    res.innerHTML = LAYERS.map(([id, i, name]) =>
      `<button class="nav-chip ${on[id] ? "on" : ""}" data-l="${id}" title="${name}" aria-pressed="${!!on[id]}"><span>${i}</span><b>${count(id)}</b><small>${name}</small></button>`).join("") +
      `<button class="nav-chip fog ${on.fog ? "on" : ""}" data-l="fog" title="Clouds over lands not met yet" aria-pressed="${!!on.fog}"><span>☁️</span><small>Clouds</small></button>`;
    res.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => {
      const l = b.dataset.l; on[l] = !on[l]; b.classList.toggle("on", on[l]); b.setAttribute("aria-pressed", on[l]);
      saveLayers(); classes(); draw();
    }));

    // ---------- search ----------
    const dl = el.querySelector("#nav-list");
    const allNames = [...new Set(places.map((p) => p.n).concat(feats.map((f) => f.properties.name)))].sort();
    dl.innerHTML = allNames.map((n) => `<option value="${esc(n)}">`).join("");
    const search = el.querySelector(".nav-search input");
    search.addEventListener("change", () => {
      const v = search.value.trim().toLowerCase(); if (!v) return;
      const p = places.find((x) => x.n.toLowerCase() === v) || places.find((x) => x.al.some((a) => a.toLowerCase() === v));
      if (p) { flyToPlace(p); pinCard({ type: "place", p }); }
      else { const f = feats.find((x) => x.properties.name.toLowerCase() === v); if (f) { flyTo(d3.geoCentroid(f), zoomFor(f)); pinCard({ type: "country", n: f.properties.name }); } }
      search.value = ""; search.blur();
    });

    // ---------- score ----------
    function score() {
      const met = feats.filter((f) => api.country(f.properties.name) && api.countryLevel(f.properties.name) > 0).length;
      const tot = feats.filter((f) => api.country(f.properties.name)).length;
      const fp = GP.PLACES.filter((p) => p.k !== "home");
      const found = fp.filter((p) => infoOf(p).level > 0).length;
      el.querySelector(".nav-score").innerHTML = `🗺️ Lands met <b>${met}</b>/${tot} &nbsp;·&nbsp; 🏛️ Places discovered <b>${found}</b>/${fp.length}`;
    }

    // ---------- projection & drawing ----------
    const fill = !!api.fill;
    if (fill) frame.classList.add("fill");
    let W = 0, H = 0, R0 = 0, zoom = 1, rot = [100, -20, 0], spinning = true, raf = 0, anim = null;
    const projection = d3.geoOrthographic().clipAngle(90).precision(0.5);
    const path = d3.geoPath(projection);
    const graticule = d3.geoGraticule10();
    const hot = { country: null, pin: null };

    function classes() {
      paths.forEach((p) => {
        const n = p.dataset.name, c = api.country(n);
        const fog = on.fog && n !== "Antarctica" && n !== "Fr. S. Antarctic Lands" && (!c || api.countryLevel(n) === 0);
        p.setAttribute("class", ["nv-c", fog ? "fog" : "", c ? "tap" : "", hot.country === n ? "hot" : "", sel.country === n ? "sel" : ""].join(" "));
      });
      pins.forEach((g) => {
        const p = g._p, kd = KINDS[p.k];
        const vis = p.k === "home" || on[kd.layer];
        g.style.display = vis ? "" : "none";
        const lvl = p.k === "capital" ? api.countryLevel(p.country) : infoOf(p).level;
        g.setAttribute("class", `nv-pin k-${p.k} lv${lvl}` + (sel.pin === p ? " sel" : "") + (hot.pin === p ? " hot" : ""));
      });
    }
    let placeEarth = true;
    function layout() {
      placeEarth = true;
      if (fill) {
        // the whole stage is sea and sky: the ball as big as its short side
        W = Math.max(200, Math.floor(stage.clientWidth)); H = Math.max(200, Math.floor(stage.clientHeight));
        R0 = Math.min(W, H) / 2 - 10;
      } else {
        const w = host.clientWidth || 340;
        W = H = Math.max(280, Math.min(w, 720, (window.innerHeight || 820) - 120));
        R0 = W / 2 - 14;
      }
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.style.width = W + "px"; svg.style.height = H + "px";
      draw();
    }
    function draw() {
      projection.scale(R0 * zoom).translate([W / 2, H / 2]).rotate(rot);
      if (earth) {
        earth.draw(W, W, R0 * zoom, rot, H, H);
        const cv = host.querySelector(".earth-canvas");
        if (cv && placeEarth) { placeEarth = false; const a = svg.getBoundingClientRect(), b = host.getBoundingClientRect(); cv.style.left = (a.left - b.left) + "px"; cv.style.top = (a.top - b.top) + "px"; }
      }
      const sph = path({ type: "Sphere" });
      sea.setAttribute("d", sph); waves.setAttribute("d", sph); paper.setAttribute("d", sph); shade.setAttribute("d", sph);
      gGlow.setAttribute("cx", W / 2); gGlow.setAttribute("cy", H / 2); gGlow.setAttribute("r", Math.min(R0 * zoom + 14, Math.max(W, H)));
      grid.setAttribute("d", path(graticule) || "");
      paths.forEach((p, i) => p.setAttribute("d", path(feats[i]) || ""));
      const center = [-rot[0], -rot[1]];
      const showCapLab = zoom >= 2.6, showLab = zoom >= 1.9;
      const fit = Math.max(0.62, Math.min(1, Math.min(W, H) / 620));
      const s = Math.min(1.25, 0.8 + zoom * 0.12) * fit;
      const cand = [];
      pins.forEach((g) => {
        if (g.style.display === "none") return;
        const p = g._p;
        if (p.k === "capital" && zoom < 1.7 && hot.country !== p.country && sel.country !== p.country && sel.pin !== p) { g.setAttribute("visibility", "hidden"); return; }
        const vis = d3.geoDistance(p.c, center) < Math.PI / 2 - 0.1;
        if (!vis) { g.setAttribute("visibility", "hidden"); return; }
        g.removeAttribute("visibility");
        const [x, y] = projection(p.c);
        g.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${(p.k === "capital" ? Math.min(1.5, 0.7 + zoom * 0.15) * fit : s).toFixed(2)})`);
        const want = p === sel.pin || p === hot.pin ? 3 : p.k === "home" ? 2 : (p.k === "capital" ? showCapLab : showLab) ? 1 : 0;
        g._lab.setAttribute("y", p.k === "capital" ? 13 : 22);
        if (want) cand.push({ g, x, y: y + (p.k === "capital" ? 10 : 18), w: p.n.length * 6.2 + 6, want });
        else g._lab.setAttribute("display", "none");
      });
      // labels: most important first, skip any that would overlap one already placed
      cand.sort((a, b) => b.want - a.want);
      const placed = [];
      for (const c of cand) {
        const box = [c.x - c.w / 2, c.y - 6, c.x + c.w / 2, c.y + 6];
        const clash = c.want < 3 && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
        c.g._lab.setAttribute("display", clash ? "none" : "inline");
        if (!clash) placed.push(box);
      }
      labels.forEach((l) => {
        const vis = d3.geoDistance(l.c, center) < Math.PI / 2 - 0.3;
        if (!vis) { l.e.setAttribute("display", "none"); return; }
        const [x, y] = projection(l.c);
        l.e.removeAttribute("display"); l.e.setAttribute("x", x.toFixed(1)); l.e.setAttribute("y", y.toFixed(1));
        l.e.setAttribute("font-size", 12 * Math.min(1.7, Math.sqrt(zoom)));
      });
      drawMiniView();
      if (sel.pin || sel.country) placeCard();
    }
    let lastT = 0, coast = null, trail = [];
    function tick(now) {
      raf = 0;
      if (!svg.isConnected) { destroy(); return; }
      const dt = Math.min(48, lastT ? now - lastT : 16); lastT = now;
      if (anim) {
        const t = Math.min(1, (performance.now() - anim.t0) / anim.ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        rot = [anim.r0[0] + (anim.r1[0] - anim.r0[0]) * e, anim.r0[1] + (anim.r1[1] - anim.r0[1]) * e, 0];
        zoom = anim.z0 + (anim.z1 - anim.z0) * e;
        if (t >= 1) anim = null;
      } else if (coast) {
        // a flick keeps it turning, slowing like a real globe on its stand
        rot = [rot[0] + coast[0] * dt, Math.max(-85, Math.min(85, rot[1] + coast[1] * dt)), 0];
        const f = Math.pow(0.94, dt / 16);
        coast = [coast[0] * f, coast[1] * f];
        if (Math.abs(coast[0]) + Math.abs(coast[1]) < 0.004) coast = null;
      } else if (spinning) rot = [rot[0] + 0.005 * dt, rot[1], 0];
      draw();
      if (anim || coast || spinning) raf = requestAnimationFrame(tick);
    }
    const kick = () => { if (!raf) { lastT = 0; raf = requestAnimationFrame(tick); } };
    const halt = () => { spinning = false; anim = null; coast = null; };
    function flyTo(c, z, ms) {
      halt();
      let dl = -c[0] - rot[0]; dl = ((dl + 540) % 360) - 180;
      anim = { t0: performance.now(), ms: ms || 1100, r0: rot.slice(), r1: [rot[0] + dl, Math.max(-75, Math.min(75, -c[1])), 0], z0: zoom, z1: z || zoom };
      kick();
    }
    const zoomFor = (f) => { const a = d3.geoArea(f); return a < 0.0006 ? 4 : a < 0.004 ? 2.8 : a < 0.02 ? 1.8 : 1.2; };
    function flyToPlace(p) {
      if (typeof p === "string") p = places.find((x) => x.n === p);
      if (p) flyTo(p.c, Math.max(zoom, p.k === "capital" || p.k === "landmark" || p.k === "city" ? 3 : 2.2));
    }

    // ---------- minimap ----------
    const mW = 168, mH = 86;
    const mproj = d3.geoEquirectangular().scale(mW / (2 * Math.PI)).translate([mW / 2, mH / 2]);
    const mpath = d3.geoPath(mproj);
    mini.innerHTML = `<svg viewBox="0 0 ${mW} ${mH}" width="${mW}" height="${mH}"><rect width="${mW}" height="${mH}" fill="#1d4250"/>` +
      feats.map((f) => `<path d="${mpath(f) || ""}" fill="${TINT[contOf(f.properties.name)] || "#d8c79c"}" stroke="#5a3e1b" stroke-width=".3"/>`).join("") +
      `<circle class="nv-mini-view" r="9" fill="none" stroke="#fff3c4" stroke-width="1.6"/><circle class="nv-mini-dot" r="1.8" fill="#fff3c4"/></svg>`;
    const mView = mini.querySelector(".nv-mini-view"), mDot = mini.querySelector(".nv-mini-dot");
    function drawMiniView() {
      const [x, y] = mproj([-rot[0], -rot[1]]);
      mView.setAttribute("cx", x); mView.setAttribute("cy", y); mView.setAttribute("r", Math.max(3, 26 / zoom));
      mDot.setAttribute("cx", x); mDot.setAttribute("cy", y);
    }
    mini.addEventListener("click", (e) => {
      const r = mini.querySelector("svg").getBoundingClientRect();
      const ll = mproj.invert([(e.clientX - r.left) * mW / r.width, (e.clientY - r.top) * mH / r.height]);
      if (ll) flyTo(ll, Math.max(zoom, 1.6), 900);
    });

    // ---------- cards ----------
    const sel = { pin: null, country: null };
    let pinned = false, lastXY = [0, 0];
    const stars = (lvl) => `<span class="nv-seals" title="${["Not met yet", "Learning", "Known", "Mastered"][lvl]}">${[1, 2, 3].map((i) => `<i class="${i <= lvl ? "on" : ""}">✦</i>`).join("")}</span>`;
    function cardHTML(t) {
      if (t.type === "country") {
        const c = api.country(t.n);
        if (!c) return `<div class="nv-card-h"><h3>${esc(t.n)}</h3></div><p class="nv-k">Unclaimed land</p>`;
        const lvl = api.countryLevel(t.n);
        const inside = GP.PLACES.filter((p) => p.k !== "home" && d3.geoContains(feats.find((f) => f.properties.name === t.n), p.c)).slice(0, 6);
        return `<div class="nv-card-h"><span class="nv-flag">${api.flagHTML(c)}</span><div><h3>${esc(c.n)}</h3><p class="nv-k">${esc(c.k)} ${stars(lvl)}</p></div></div>
          <dl class="nv-dl"><dt>Capital</dt><dd>⭐ ${esc(c.c)}</dd>${c.big && c.big !== c.c ? `<dt>Biggest city</dt><dd>${esc(c.big)}</dd>` : ""}</dl>
          ${c.x ? `<p class="nv-fact">📜 ${esc(c.x)}</p>` : ""}
          ${inside.length ? `<p class="nv-inside">Inside: ${inside.map((p) => `<button class="nv-link" data-go="${esc(p.n)}">${KINDS[p.k].i} ${esc(p.n)}</button>`).join(" ")}</p>` : ""}
          <div class="nv-acts"><button class="nv-act" data-say="1">🔊 Read it</button>${t.page != null ? "" : ""}<button class="nv-act" data-learn="worldmap">📖 Field Book</button></div>`;
      }
      const p = t.p, kd = KINDS[p.k];
      if (p.k === "capital") {
        const c = api.country(p.country);
        return `<div class="nv-card-h"><span class="nv-flag">${api.flagHTML(c)}</span><div><h3>⭐ ${esc(p.n)}</h3><p class="nv-k">Capital of ${esc(c.n)} ${stars(api.countryLevel(c.n))}</p></div></div>
          ${c.x ? `<p class="nv-fact">📜 ${esc(c.x)}</p>` : ""}
          <div class="nv-acts"><button class="nv-act" data-say="1">🔊 Read it</button><button class="nv-act" data-go-country="${esc(c.n)}">🗺️ ${esc(c.n)}</button></div>`;
      }
      const inf = infoOf(p);
      const pg = inf.pages[0];
      const facts = inf.facts.filter((f) => !pg || !pg.text.includes(f.a)).slice(0, 2);
      return `<div class="nv-card-h"><span class="nv-medal">${kd.i}</span><div><h3>${esc(p.n)}</h3><p class="nv-k">${kd.label}${p.k === "home" ? "" : " " + stars(inf.level)}</p></div></div>
        ${p.k === "home" ? `<p class="nv-fact">🏰 Your home base, between Puget Sound and the Cascades. Mount Rainier watches over it.</p>` : ""}
        ${pg ? `<p class="nv-fact">📜 ${esc(pg.text)}</p>` : ""}
        ${facts.map((f) => `<p class="nv-clue">🐝 <span>${esc(f.q)}</span> <b>${esc(f.a)}</b></p>`).join("")}
        ${!pg && !facts.length && p.k !== "home" ? `<p class="nv-fact muted">Uncharted! No Learn page tells its story yet.</p>` : ""}
        <div class="nv-acts">${pg ? `<button class="nv-act" data-say="1">🔊 Read it</button>` : ""}${pg && pg.page != null ? `<button class="nv-act gold" data-learn="${esc(pg.topic)}" data-page="${pg.page}">📖 Read in ${esc(pg.chapter)}</button>` : pg ? `<span class="nv-adv">🚀 In ${esc(pg.chapter)} (Advanced mode)</span>` : ""}</div>`;
    }
    let cur = null;
    function showCard(t, x, y) {
      cur = t; card.innerHTML = cardHTML(t) + (pinned ? `<button class="nv-x" aria-label="Close">✕</button>` : "");
      card.hidden = false;
      card.classList.toggle("pinned", pinned);
      lastXY = [x, y];
      placeCard();
      wireCard();
    }
    function placeCard() {
      if (card.hidden) return;
      const sb = stage.getBoundingClientRect();
      if (window.innerWidth < 700 && pinned) {
        card.style.left = ""; card.style.top = "";
        if (!card.classList.contains("dock")) {
          card.classList.add("dock");
          if (fill) stage.appendChild(card);   // a sheet over the bottom of the globe
          else {
            frame.insertBefore(card, el.querySelector(".nav-foot"));
            setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
          }
        }
        return;
      }
      if (card.classList.contains("dock")) { card.classList.remove("dock"); stage.appendChild(card); }
      let x = lastXY[0], y = lastXY[1];
      if (pinned && (sel.pin)) {
        const sr = svg.getBoundingClientRect(), k = sr.width / W;
        const pt = projection(sel.pin.c);
        if (pt) { x = sr.left - sb.left + pt[0] * k; y = sr.top - sb.top + pt[1] * k; }
      }
      const w = card.offsetWidth, h = card.offsetHeight;
      let L = x + 18, T = y - 20;
      if (L + w > sb.width - 6) L = x - w - 18;
      if (L < 6) L = 6;
      if (T + h > sb.height - 6) T = sb.height - h - 6;
      if (T < 6) T = 6;
      card.style.left = L + "px"; card.style.top = T + "px";
    }
    function sayText(t) {
      if (t.type === "country") { const c = api.country(t.n); return c ? `${c.n}. Its capital is ${c.c}. ${c.x || ""}` : t.n; }
      if (t.p.k === "capital") { const c = api.country(t.p.country); return `${t.p.n} is the capital of ${c.n}.`; }
      const pg = infoOf(t.p).pages[0];
      return pg ? pg.text : t.p.n;
    }
    function wireCard() {
      card.querySelectorAll("[data-say]").forEach((b) => (b.onclick = () => api.speak(sayText(cur))));
      card.querySelectorAll("[data-learn]").forEach((b) => (b.onclick = () => {
        const page = b.dataset.page != null ? +b.dataset.page : (cur.type === "country" ? api.countryPage(cur.n) : 0);
        api.onRead(b.dataset.learn, page);
      }));
      card.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { const p = places.find((x) => x.n === b.dataset.go); flyToPlace(p); pinCard({ type: "place", p }); }));
      card.querySelectorAll("[data-go-country]").forEach((b) => (b.onclick = () => pinCard({ type: "country", n: b.dataset.goCountry })));
      const x = card.querySelector(".nv-x"); if (x) x.onclick = unpin;
    }
    function pinCard(t, x, y) {
      pinned = true;
      sel.pin = t.type === "place" ? t.p : null; sel.country = t.type === "country" ? t.n : null;
      classes();
      showCard(t, x == null ? lastXY[0] : x, y == null ? lastXY[1] : y);
      if (t.type === "place" && t.p.k !== "capital" && t.p.k !== "home" && api.notePlace) api.notePlace(infoOf(t.p));
    }
    function unpin() { pinned = false; sel.pin = null; sel.country = null; card.hidden = true; classes(); }

    // ---------- pointers ----------
    const pts = new Map();
    let down = null, pinch = null;
    const targetAt = (e) => {
      const t = e.target;
      const g = t.closest && t.closest(".nv-pin");
      if (g && g._p) return { type: "place", p: g._p };
      const c = t.closest && t.closest("[data-name]");
      if (c) return { type: "country", n: c.dataset.name };
      return null;
    };
    const local = (e) => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    svg.addEventListener("pointerdown", (e) => {
      halt();
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { down = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false, rot: rot.slice(), tgt: targetAt(e) }; trail = [[performance.now(), rot[0], rot[1]]]; }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; down = null; }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) {
        if (e.pointerType !== "mouse") return;
        const t = targetAt(e);
        const [x, y] = local(e);
        const hp = t && t.type === "place" ? t.p : null, hc = t && t.type === "country" ? t.n : null;
        if (hp !== hot.pin || hc !== hot.country) { hot.pin = hp; hot.country = hc; classes(); if (!raf) draw(); }
        if (pinned) return;
        if (t) showCard(t, x, y); else card.hidden = true;
        return;
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        zoom = Math.max(1, Math.min(10, pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)); kick(); return;
      }
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.abs(dx) + Math.abs(dy) > 6) { down.moved = true; try { svg.setPointerCapture(e.pointerId); } catch (err) {} if (!pinned) card.hidden = true; }
      if (!down.moved) return;
      const k = 180 / (Math.PI * R0 * zoom) * (W / (svg.getBoundingClientRect().width || W));
      rot = [down.rot[0] + dx * k, Math.max(-85, Math.min(85, down.rot[1] - dy * k)), 0];
      trail.push([performance.now(), rot[0], rot[1]]); if (trail.length > 6) trail.shift();
      kick();
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (down && down.moved && e.type === "pointerup" && !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
        const now = performance.now(), a = trail.find((s) => now - s[0] < 120) || trail[0], b = trail[trail.length - 1], dt = b[0] - a[0];
        if (dt > 8 && now - b[0] < 80) {
          const v = [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
          if (Math.abs(v[0]) + Math.abs(v[1]) > 0.03) { coast = [Math.max(-1.2, Math.min(1.2, v[0])), Math.max(-0.5, Math.min(0.5, v[1]))]; kick(); }
        }
      }
      if (down && !down.moved && e.type === "pointerup" && Date.now() - down.t < 700) {
        const t = down.tgt, [x, y] = local(e);
        if (t) {
          pinCard(t, x, y);
          if (t.type === "place") flyToPlace(t.p);
          if (e.pointerType !== "mouse") { /* touch: card is the hover */ }
        } else unpin();
      }
      down = null;
    };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", () => { if (!pinned) card.hidden = true; if (hot.pin || hot.country) { hot.pin = hot.country = null; classes(); } });
    svg.addEventListener("wheel", (e) => { e.preventDefault(); halt(); zoom = Math.max(1, Math.min(10, zoom * Math.exp(-e.deltaY * 0.0015))); kick(); }, { passive: false });
    el.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => {
      const z = b.dataset.z;
      if (z === "in") flyTo([-rot[0], -rot[1]], Math.min(10, zoom * 1.7), 450);
      else if (z === "out") flyTo([-rot[0], -rot[1]], Math.max(1, zoom / 1.7), 450);
      else if (z === "home") { const h = places.find((p) => p.k === "home"); flyTo(h.c, 4.5); pinCard({ type: "place", p: h }); }
      else flyTo([-rot[0], -rot[1]], 1, 700);
    }));
    // ---------- full screen (the browser's own, where it has one) ----------
    const fsBtn = el.querySelector("[data-fs]"), de = document.documentElement;
    const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
    const exitFs = () => { const r = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (r && r.catch) r.catch(() => {}); };
    if (fill && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
      fsBtn.hidden = false;
      fsBtn.onclick = () => {
        if (fsEl()) exitFs();
        else { const r = (de.requestFullscreen || de.webkitRequestFullscreen).call(de); if (r && r.catch) r.catch(() => {}); }
      };
    }
    const onFs = () => { const f = !!fsEl(); fsBtn.setAttribute("aria-pressed", f); fsBtn.setAttribute("aria-label", f ? "Leave full screen" : "Full screen"); };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);

    let resizeRaf = 0;
    const onResize = () => { if (!resizeRaf) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; layout(); placeCard(); }); };
    window.addEventListener("resize", onResize);
    const ro = fill && window.ResizeObserver ? new ResizeObserver(onResize) : null;
    if (ro) ro.observe(stage);
    function destroy() {
      if (raf) cancelAnimationFrame(raf); raf = 0; spinning = false; anim = null; coast = null;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      window.removeEventListener("resize", onResize); if (ro) ro.disconnect();
      document.removeEventListener("fullscreenchange", onFs); document.removeEventListener("webkitfullscreenchange", onFs);
      if (fsEl()) exitFs();
      if (earth) earth.destroy();
    }

    classes(); layout(); score(); kick();
    return { flyToPlace: (n) => { const p = places.find((x) => x.n === n); if (p) { flyToPlace(p); pinCard({ type: "place", p }); } }, destroy, refresh: () => { info.clear(); classes(); score(); } };
  }
  return { create, KINDS };
})();
