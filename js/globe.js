/* GeoBee Quest — the spinning globe in Learn.
 *
 * An orthographic (looks-like-a-ball) view of the real Earth: the Natural
 * Earth II picture (js/earth.js, WebGL) shows forests, deserts, mountains and
 * ice, and Natural Earth country shapes from js/globe-data.js sit on top as
 * SVG borders and tap targets (d3-geo). Drag to spin (flick it and it keeps
 * turning), pinch or scroll to zoom, tap a country (or a dot, for the tiny
 * ones) to pick it. It spins slowly by itself until he first touches it.
 * Without WebGL it falls back to the flat coloured globe.
 *
 *   const g = Globe.create(el, {
 *     onTap(name),            // a country or dot was tapped
 *     onPoint([lon, lat]),    // any tap on the ball (Landscape hunt); return true to skip onTap
 *     fillClass(name) → str,  // class for that country ("" = plain land)
 *     tappable(name) → bool,  // can it be picked (default: has a class)
 *     hover: true,            // show the name under the mouse (Explore only)
 *     labels: true,           // continent and ocean names
 *     landscapes: false,      // label deserts, rainforests, mountains… (GEO_LANDSCAPES)
 *     onLandscape(region),    // a landscape label was tapped
 *   });
 *   g.refresh()               re-apply classes
 *   g.select(name, cls)       outline one country (cls: "sel" | "good" | "bad")
 *   g.flyTo(name, ms, {spins}) turn (and zoom) to a country; spins = extra whole turns
 *   g.flyToPoint([lon, lat], zoom, ms, {spins})
 *   g.ring(region | null, cls) circle a landscape on the ball ("good" | "hint")
 *   g.lightType(type | null)  make one kind of landscape's labels glow
 *   g.setTints(on)            mastery colours over the real Earth (off = pure landscape)
 *   g.destroy()
 */
window.Globe = (function () {
  const NS = "http://www.w3.org/2000/svg";
  const OCEANS = [["Pacific Ocean", -150, 8], ["Pacific Ocean", 170, -25], ["Atlantic Ocean", -38, 22], ["Atlantic Ocean", -18, -28],
    ["Indian Ocean", 78, -22], ["Arctic Ocean", 10, 82], ["Southern Ocean", 40, -62]];
  const CONTINENTS = [["North America", -102, 46], ["South America", -60, -14], ["Europe", 18, 53], ["Africa", 20, 6],
    ["Asia", 92, 46], ["Australia", 134, -24], ["Antarctica", 20, -80]];
  const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function create(el, opts) {
    opts = opts || {};
    const d3 = window.d3, G = window.GEO_GLOBE, LS = window.GEO_LANDSCAPES;
    const feats = window.topojson.feature(G.topo, G.topo.objects.countries).features;
    const byName = {};
    feats.forEach((f) => (byName[f.properties.name] = f));
    // dot positions: tiny countries not in the 110m set, plus tiny shapes
    const dots = Object.entries(G.dots).map(([n, c]) => ({ n, c }))
      .concat(G.small.map((n) => ({ n, c: d3.geoCentroid(byName[n]), shape: true })));
    const tappable = opts.tappable || ((n) => !!fillOf(n));
    const fillOf = (n) => (opts.fillClass ? opts.fillClass(n) : "") || "";

    el.innerHTML = "";
    el.classList.add("globe-wrap");
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "globe-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "A globe of the real Earth. Drag to spin it, tap a country to learn about it.");
    el.appendChild(svg);
    const tip = document.createElement("div");
    tip.className = "globe-tip"; tip.hidden = true;
    el.appendChild(tip);
    const mk = (tag, cls, parent) => { const e = document.createElementNS(NS, tag); if (cls) e.setAttribute("class", cls); (parent || svg).appendChild(e); return e; };

    let size = 0, R0 = 0, zoom = 1, rot = [-15, -18, 0], spinning = !reduced(), raf = 0, anim = null, coast = null;
    const projection = d3.geoOrthographic().clipAngle(90).precision(0.6);
    const path = d3.geoPath(projection);
    const graticule = d3.geoGraticule10();

    const defs = mk("defs");
    defs.innerHTML = `<radialGradient id="globe-sea" cx="38%" cy="32%" r="75%">
        <stop offset="0%" stop-color="#bfe3f2"/><stop offset="70%" stop-color="#7fc0dd"/><stop offset="100%" stop-color="#5aa5c8"/></radialGradient>
      <radialGradient id="globe-air" cx="50%" cy="50%" r="50%">
        <stop offset="88%" stop-color="#9fd8ff" stop-opacity="0"/><stop offset="93%" stop-color="#9fd8ff" stop-opacity=".55"/>
        <stop offset="100%" stop-color="#9fd8ff" stop-opacity="0"/></radialGradient>`;
    const air = mk("circle", "globe-air");
    air.setAttribute("fill", "url(#globe-air)");
    const sea = mk("path", "globe-sea");
    const grid = mk("path", "globe-grid");
    const gLand = mk("g", "globe-land");
    const paths = feats.map((f) => {
      const p = mk("path", "", gLand);
      p.dataset.name = f.properties.name;
      return p;
    });
    const gRing = mk("g", "globe-rings");
    const gDots = mk("g", "globe-dots");
    const circles = dots.map((d) => {
      const c = mk("circle", "", gDots);
      c.dataset.name = d.n;
      return c;
    });
    const gLab = mk("g", "globe-labels");
    const labels = opts.labels === false ? [] : CONTINENTS.map(([t, x, y]) => ({ t, c: [x, y], k: "cont" }))
      .concat(OCEANS.map(([t, x, y]) => ({ t, c: [x, y], k: "ocean" })))
      .map((l) => { const e = mk("text", "globe-lab " + l.k, gLab); e.textContent = l.t; return { ...l, e }; });
    // landscape labels: a coloured tag with the kind's emoji, tappable
    const gScape = mk("g", "globe-scapes");
    const scapes = opts.landscapes && LS ? LS.REGIONS.map((r) => {
      const t = LS.TYPES[r.type];
      const g = mk("g", "scape t-" + r.type, gScape);
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", r.name);
      g.style.setProperty("--tc", t.color);
      const w = r.name.length * 6.6 + 30;
      const bg = mk("rect", "scape-bg", g);
      bg.setAttribute("x", -w / 2); bg.setAttribute("y", -11); bg.setAttribute("width", w); bg.setAttribute("height", 22); bg.setAttribute("rx", 11);
      const ic = mk("text", "scape-ico", g); ic.textContent = t.i; ic.setAttribute("x", -w / 2 + 12); ic.setAttribute("dy", "0.35em");
      const tx = mk("text", "scape-txt", g); tx.textContent = r.name; tx.setAttribute("x", -w / 2 + 23); tx.setAttribute("dy", "0.35em");
      g._r = r;
      return g;
    }) : [];
    const sel = {};   // name → "sel" | "good" | "bad"
    let ringOn = null, lit = null;

    // the real Earth underneath
    const earth = window.Earth && opts.real !== false ? window.Earth.create(el) : null;
    if (earth) earth.onReady(() => { el.classList.add("real"); draw(); });
    const tints = () => !el.classList.contains("real") || el.classList.contains("tints");

    function classes() {
      paths.forEach((p) => {
        const n = p.dataset.name, f = fillOf(n);
        p.setAttribute("class", [f || "g-plain", tappable(n) ? "g-tap" : "", sel[n] ? "g-" + sel[n] : ""].join(" ").trim());
      });
      circles.forEach((c) => {
        const n = c.dataset.name, f = fillOf(n);
        c.setAttribute("class", ["g-dot", f || "g-plain", sel[n] ? "g-" + sel[n] : ""].join(" ").trim());
        c.style.display = tappable(n) || sel[n] ? "" : "none";
      });
      scapes.forEach((g) => g.classList.toggle("lit", !!lit && g._r.type === lit));
    }
    let css = 0;
    let placeEarth = true;
    function layout() {
      placeEarth = true;
      const w = el.clientWidth || 320;
      // leave room for the controls above and below it
      size = Math.max(260, Math.min(w, 600, (window.innerHeight || 800) - 210));
      svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
      svg.style.width = size + "px"; svg.style.height = size + "px";
      css = size;
      R0 = size / 2 - 10;
      draw();
    }
    const visible = (c, center, m) => d3.geoDistance(c, center) < Math.PI / 2 - (m || 0.05);
    function draw() {
      projection.scale(R0 * zoom).translate([size / 2, size / 2]).rotate(rot);
      if (earth) {
        earth.draw(size, css, R0 * zoom, rot);
        const c = earth && el.querySelector(".earth-canvas");
        if (c && placeEarth) { placeEarth = false; const a = svg.getBoundingClientRect(), b = el.getBoundingClientRect(); c.style.left = (a.left - b.left) + "px"; c.style.top = (a.top - b.top) + "px"; }
      }
      const sph = path({ type: "Sphere" });
      sea.setAttribute("d", sph);
      sea.setAttribute("fill", "url(#globe-sea)");
      air.setAttribute("cx", size / 2); air.setAttribute("cy", size / 2); air.setAttribute("r", Math.min(R0 * zoom * 1.09, size));
      grid.setAttribute("d", path(graticule) || "");
      paths.forEach((p, i) => p.setAttribute("d", path(feats[i]) || ""));
      const center = [-rot[0], -rot[1]];
      const r = Math.max(3.2, Math.min(7, 3 * Math.sqrt(zoom)));
      circles.forEach((c, i) => {
        const d = dots[i];
        if (!visible(d.c, center)) { c.setAttribute("r", 0); return; }
        const [x, y] = projection(d.c);
        c.setAttribute("cx", x.toFixed(1)); c.setAttribute("cy", y.toFixed(1)); c.setAttribute("r", r);
      });
      labels.forEach((l) => {
        // landscape tags take over from continent names once they're on
        if (!visible(l.c, center, 0.25) || (scapes.length && l.k === "cont" && zoom > 1.6)) { l.e.setAttribute("display", "none"); return; }
        const [x, y] = projection(l.c);
        l.e.removeAttribute("display"); l.e.setAttribute("x", x.toFixed(1)); l.e.setAttribute("y", y.toFixed(1));
        l.e.setAttribute("font-size", (l.k === "cont" ? 12 : 11) * Math.min(1.6, Math.sqrt(zoom)));
      });
      const placed = [];
      const s = Math.min(1.25, 0.85 + zoom * 0.08) * Math.max(0.8, Math.min(1, size / 560));
      scapes.forEach((g) => {
        const r = g._r, at = [r.at[1], r.at[0]];
        if (!visible(at, center, 0.42)) { g.setAttribute("display", "none"); return; }
        const [x, y] = projection(at);
        const w = (r.name.length * 6.6 + 30) * s, box = [x - w / 2, y - 12 * s, x + w / 2, y + 12 * s];
        // skip a tag that would sit on top of one already drawn (lit ones win)
        if (!g.classList.contains("lit") && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { g.setAttribute("display", "none"); return; }
        placed.push(box);
        g.removeAttribute("display");
        g.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s.toFixed(2)})`);
      });
      drawRing();
    }
    function drawRing() {
      gRing.innerHTML = "";
      if (!ringOn) return;
      const center = [-rot[0], -rot[1]];
      ringOn.r.pts.forEach(([la, lo, rad]) => {
        if (!visible([lo, la], center, 0)) return;
        const c = d3.geoCircle().center([lo, la]).radius(rad)();
        const p = mk("path", "g-ring " + ringOn.cls, gRing);
        p.setAttribute("d", path(c) || "");
      });
    }
    let lastT = 0;
    function frame(now) {
      raf = 0;
      // the screen was replaced: stop for good
      if (!svg.isConnected) { destroy(); return; }
      const dt = Math.min(48, lastT ? now - lastT : 16); lastT = now;
      if (anim) {
        const t = Math.min(1, (now - anim.t0) / anim.ms);
        // spins decelerate like a real globe; short hops ease in and out
        const e = anim.out ? 1 - Math.pow(1 - t, 3) : t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        rot = [anim.r0[0] + (anim.r1[0] - anim.r0[0]) * e, anim.r0[1] + (anim.r1[1] - anim.r0[1]) * e, 0];
        zoom = anim.z0 + (anim.z1 - anim.z0) * (anim.out ? Math.min(1, t * 1.6) : e);
        if (t >= 1) { const done = anim.done; anim = null; if (done) done(); }
      } else if (coast) {
        rot = [rot[0] + coast[0] * dt, Math.max(-85, Math.min(85, rot[1] + coast[1] * dt)), 0];
        const f = Math.pow(0.94, dt / 16);
        coast = [coast[0] * f, coast[1] * f];
        if (Math.abs(coast[0]) + Math.abs(coast[1]) < 0.004) coast = null;
      } else if (spinning) rot = [rot[0] + 0.006 * dt, rot[1], 0];
      draw();
      if (anim || coast || spinning) raf = requestAnimationFrame(frame);
    }
    const kick = () => { if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); } };
    const halt = () => { spinning = false; anim = null; coast = null; };

    // ---- pointers: drag to spin (flick to coast), two fingers to zoom, tap to pick ----
    const pts = new Map();
    let down = null, pinch = null, trail = [];
    const targetAt = (x, y) => {
      const t = document.elementFromPoint(x, y);
      if (!t || !t.closest || !svg.contains(t)) return null;
      const sc = t.closest(".scape");
      if (sc) return { scape: sc._r };
      const c = t.closest("[data-name]");
      return c ? { name: c.dataset.name } : null;
    };
    const lonLatAt = (e) => {
      const b = svg.getBoundingClientRect(), k = size / b.width;
      const p = projection.invert([(e.clientX - b.left) * k, (e.clientY - b.top) * k]);
      if (!p || !isFinite(p[0])) return null;
      return visible(p, [-rot[0], -rot[1]], 0) ? p : null;
    };
    svg.addEventListener("pointerdown", (e) => {
      halt();
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      if (pts.size === 1) { down = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false, rot: rot.slice() }; trail = [[performance.now(), rot[0], rot[1]]]; }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; down = null; }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) {
        if (opts.hover && e.pointerType === "mouse") {
          const t = targetAt(e.clientX, e.clientY), n = t && (t.scape ? t.scape.name : t.name);
          if (n && (t.scape || tappable(n))) {
            const b = el.getBoundingClientRect();
            tip.textContent = n; tip.hidden = false;
            tip.style.left = e.clientX - b.left + 12 + "px"; tip.style.top = e.clientY - b.top + 12 + "px";
          } else tip.hidden = true;
        }
        return;
      }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        zoom = Math.max(1, Math.min(8, pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
        kick(); return;
      }
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) down.moved = true;
      if (!down.moved) return;
      tip.hidden = true;
      const k = 180 / (Math.PI * R0 * zoom) * (size / (svg.clientWidth || size));
      rot = [down.rot[0] + dx * k, Math.max(-85, Math.min(85, down.rot[1] - dy * k)), 0];
      trail.push([performance.now(), rot[0], rot[1]]);
      if (trail.length > 6) trail.shift();
      kick();
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (down && down.moved && e.type === "pointerup" && !reduced()) {
        // a flick keeps the globe turning, then it slows like a real one
        const now = performance.now(), a = trail.find((s) => now - s[0] < 120) || trail[0], b = trail[trail.length - 1];
        const dt = b[0] - a[0];
        if (dt > 8 && now - b[0] < 80) {
          const v = [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt];
          if (Math.abs(v[0]) + Math.abs(v[1]) > 0.03) { coast = [Math.max(-1.2, Math.min(1.2, v[0])), Math.max(-0.5, Math.min(0.5, v[1]))]; kick(); }
        }
      }
      if (down && !down.moved && e.type === "pointerup" && Date.now() - down.t < 700) {
        const ll = lonLatAt(e);
        if (!(ll && opts.onPoint && opts.onPoint(ll))) {
          const t = targetAt(e.clientX, e.clientY);
          if (t && t.scape && opts.onLandscape) opts.onLandscape(t.scape);
          else if (t && t.name && tappable(t.name) && opts.onTap) opts.onTap(t.name);
        }
      }
      down = null;
    };
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
    svg.addEventListener("wheel", (e) => {
      e.preventDefault(); halt();
      zoom = Math.max(1, Math.min(8, zoom * Math.exp(-e.deltaY * 0.0015)));
      kick();
    }, { passive: false });

    const onResize = () => layout();
    window.addEventListener("resize", onResize);
    classes(); layout(); kick();

    function centerOf(n) {
      if (byName[n]) {
        // the biggest piece, so France means France and not French Guiana
        const f = byName[n], g = f.geometry;
        if (g.type === "MultiPolygon") {
          let best = null, area = -1;
          for (const poly of g.coordinates) {
            const a = d3.geoArea({ type: "Polygon", coordinates: poly });
            if (a > area) { area = a; best = poly; }
          }
          return { c: d3.geoCentroid({ type: "Polygon", coordinates: best }), a: d3.geoArea(f) };
        }
        return { c: d3.geoCentroid(f), a: d3.geoArea(f) };
      }
      const d = dots.find((x) => x.n === n);
      return d ? { c: d.c, a: 0 } : null;
    }
    function flyToPoint(c, z1, ms, opt) {
      halt();
      opt = opt || {};
      const spins = reduced() ? 0 : opt.spins || 0;
      const r1 = [-c[0], Math.max(-70, Math.min(70, -c[1])), 0];
      // shortest way round, plus any whole extra turns for a big spin
      let dl = r1[0] - rot[0]; dl = ((dl + 540) % 360) - 180;
      dl += 360 * spins;
      anim = { t0: performance.now(), ms: reduced() ? 1 : ms == null ? 900 : ms, r0: rot.slice(), r1: [rot[0] + dl, r1[1], 0], z0: zoom,
        z1: z1 == null ? zoom : z1, out: spins > 0, done: opt.done };
      kick();
    }
    function destroy() {
      if (raf) cancelAnimationFrame(raf); raf = 0; spinning = false; anim = null; coast = null;
      window.removeEventListener("resize", onResize);
      if (earth) earth.destroy();
    }
    return {
      refresh: classes,
      select(n, cls) {
        if (n == null) Object.keys(sel).forEach((k) => delete sel[k]);
        else if (cls) sel[n] = cls; else delete sel[n];
        // drawn last, so neighbours don't cover its outline
        if (n != null && cls) { const p = paths.find((x) => x.dataset.name === n); if (p) gLand.appendChild(p); }
        classes();
      },
      flyTo(n, ms, opt) {
        const m = centerOf(n); if (!m) return;
        const z1 = opt && opt.keepZoom ? zoom : m.a === 0 || m.a < 0.0006 ? 3.2 : m.a < 0.004 ? 2.2 : m.a < 0.02 ? 1.5 : 1;
        flyToPoint(m.c, z1, ms, opt);
      },
      flyToPoint,
      ring(r, cls) { ringOn = r ? { r, cls: cls || "good" } : null; drawRing(); },
      lightType(t) { lit = t || null; classes(); draw(); },
      setTints(on) { el.classList.toggle("tints", !!on); },
      tinted: tints,
      zoomBy(f) { halt(); zoom = Math.max(1, Math.min(8, zoom * f)); kick(); },
      reset() { halt(); anim = { t0: performance.now(), ms: 700, r0: rot.slice(), r1: rot.slice(), z0: zoom, z1: 1 }; kick(); },
      destroy,
      has: (n) => !!byName[n] || dots.some((d) => d.n === n),
      names: () => feats.map((f) => f.properties.name).concat(Object.keys(G.dots)),
      zoom: () => zoom,
    };
  }
  return { create };
})();
