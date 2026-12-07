/* Denkvis Tube: a home screen built from your own channel list (the Denkvis TV bridge's feed)
 * instead of YouTube's recommendations, laid over YouTube.
 * The code ships in this bundle because YouTube's CSP admits only nonce-bearing scripts, so a
 * <script> loaded from elsewhere never runs. The feed and the stylesheet are fetched from the bridge
 * in the LAN through this module's service on localhost: the https page may reach http only on
 * 127.0.0.1. Without a reachable bridge the overlay says so; yellow hides it. */
(function () {
  if (window.__dvtube) return;
  window.__dvtube = true;

  var BRIDGE_KEY = "denkvisBridge", DEFAULT_BRIDGE = "192.168.0.49:4950";
  var bridge = DEFAULT_BRIDGE;
  try { bridge = localStorage.getItem(BRIDGE_KEY) || DEFAULT_BRIDGE; } catch (e) { /* storage blocked */ }
  // localhost, not 127.0.0.1: YouTube itself reaches the service under that name (additionalDataUrl)
  var SERVICE = "http://localhost:8085";
  var BASE = SERVICE + "/denkvis/" + bridge + "/";
  var violations = [];
  document.addEventListener("securitypolicyviolation", function (e) { violations.push(e.violatedDirective); });
  var CACHE = "denkvisTubeFeed";
  var STRIP_VISIBLE = 5;        // tiles that fit beside each other before the strip slides
  var TILE_STEP = 336;          // tile width + gap, as in tube.css
  var ROW_STEP = 348;           // row height + gap, as in tube.css
  var TAG_ROWS = 5, TAG_MIN = 3;
  var KEY = { 13: "ok", 37: "left", 38: "up", 39: "right", 40: "down", 10009: "back", 8: "back",
              403: "red", 404: "green", 405: "yellow", 406: "blue" };

  var root, col, heroEl, rowsEl, rows = [], lead = null;
  var focus = { row: -1, col: 0 };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function ageHours(v) { var t = Date.parse(v.created_at); return isNaN(t) ? 0 : (Date.now() - t) / 3600000; }
  function age(v) { var h = ageHours(v); return h < 24 ? Math.max(1, Math.round(h)) + " STD" : Math.round(h / 24) + " TG"; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* ------------------------------------------------------------ data */
  function load() {
    var cached = null;
    try { cached = localStorage.getItem(CACHE); if (cached && !rows.length) render(JSON.parse(cached)); } catch (e) { /* no cache yet */ }
    var x = new XMLHttpRequest();
    x.open("GET", BASE + "feed");
    x.timeout = 15000;
    x.onload = function () {
      // an unchanged feed must not redraw: that would throw sir's place in the rows back to the start
      if (x.status !== 200 || (x.responseText === cached && rows.length)) return;
      try {
        var feed = JSON.parse(x.responseText);
        if (!feed.items || !feed.items.length) return;
        try { localStorage.setItem(CACHE, x.responseText); cached = x.responseText; } catch (e) { /* quota: the next start fetches again */ }
        render(feed);
      } catch (e) { /* a broken answer keeps what is on screen */ }
    };
    x.onerror = x.ontimeout = function () { if (!rows.length) diagnose(); };
    x.send();
  }
  function say(text) { var e = document.getElementById("dvtube-empty"); if (e) e.textContent = text; }

  // On the TV there is no console to read, so a failed load names which hop broke on screen:
  // the page's CSP, the module's service under either loopback name, or the bridge behind it.
  function probe(url, done) {
    var x = new XMLHttpRequest();
    try { x.open("GET", url); } catch (e) { return done("BLOCKIERT"); }
    x.timeout = 5000;
    x.onload = function () { done(String(x.status)); };
    x.onerror = function () { done("FEHLER"); };
    x.ontimeout = function () { done("TIMEOUT"); };
    try { x.send(); } catch (e) { done("BLOCKIERT"); }
  }
  function diagnose() {
    var out = {};
    var checks = [["DIENST localhost", SERVICE + "/dial/apps/YouTube"], ["DIENST 127.0.0.1", "http://127.0.0.1:8085/dial/apps/YouTube"], ["BRIDGE", BASE + "feed"]];
    checks.forEach(function (c) {
      probe(c[1], function (r) {
        out[c[0]] = r;
        if (Object.keys(out).length < checks.length) return;
        say("BRIDGE NICHT ERREICHBAR (" + bridge + ") · " + checks.map(function (k) { return k[0] + ": " + out[k[0]]; }).join(" · ") +
            (violations.length ? " · CSP: " + violations.join(", ") : "") + " · GELB = NORMALES YOUTUBE");
      });
    });
  }

  // fetched as text and inlined: a <link> to another origin may fall under the page's CSP as well
  function loadStyle() {
    var x = new XMLHttpRequest();
    x.open("GET", BASE + "tube.css");
    x.timeout = 15000;
    x.onload = function () {
      if (x.status !== 200) return;
      var style = el("style");
      style.textContent = x.responseText.replace(/url\("fonts\//g, 'url("' + BASE + "fonts/");
      document.head.appendChild(style);
    };
    x.send();
  }

  // The first row is everything by score; then one row per tag that has enough videos to fill a strip.
  function group(items) {
    var count = {}, out = [{ title: "Neu · deine Kanäle", items: items.slice(1) }];
    items.forEach(function (v) { (v.tags || []).forEach(function (t) { count[t] = (count[t] || 0) + 1; }); });
    Object.keys(count).filter(function (t) { return count[t] >= TAG_MIN; })
      .sort(function (a, b) { return count[b] - count[a]; }).slice(0, TAG_ROWS)
      .forEach(function (t) {
        out.push({ title: t, items: items.filter(function (v) { return (v.tags || []).indexOf(t) >= 0; }) });
      });
    return out;
  }

  /* ------------------------------------------------------------ view */
  function build() {
    loadStyle();
    root = el("div"); root.id = "dvtube";
    // until the stylesheet arrives the overlay still covers YouTube, so an unreachable bridge is visible
    root.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483000;background:#04101a;color:#4cd9ff;font:24px monospace;";
    var stage = el("div", "stage");
    stage.appendChild(el("div", "grid"));
    var top = el("div", "plate top");
    var hdr = el("div", "hdr"); hdr.appendChild(el("i")); hdr.appendChild(document.createTextNode("DENKVIS"));
    hdr.appendChild(el("span", null, "//")); hdr.appendChild(document.createTextNode("TUBE"));
    hdr.appendChild(el("b", null, "INTERESSEN STATT ALGORITHMUS"));
    top.appendChild(hdr);
    var clock = el("div", "clock"); clock.id = "dvtube-clock"; top.appendChild(clock);
    stage.appendChild(top);

    var view = el("div", "view");
    col = el("div", "col");
    heroEl = el("div", "plate hero");
    rowsEl = el("div");
    col.appendChild(heroEl); col.appendChild(rowsEl);
    view.appendChild(col); stage.appendChild(view);
    var empty = el("div", "empty", "VERBINDE MIT DER DENKVIS-BRIDGE …");
    empty.id = "dvtube-empty"; rowsEl.appendChild(empty);

    stage.appendChild(el("div", "fade"));
    var keys = el("div", "keys");
    keys.appendChild(el("span", null, "◯ OK  ABSPIELEN"));
    [["#e5484d", "STARTSEITE"], ["#46a758", "ABOS"], ["#f2bf33", "YOUTUBE NORMAL"], ["#3e63dd", "SUCHE"]].forEach(function (k) {
      var s = el("span"); var i = el("i"); i.style.background = k[0]; s.appendChild(i); s.appendChild(document.createTextNode(k[1]));
      keys.appendChild(s);
    });
    var src = el("span", "src"); src.id = "dvtube-src"; keys.appendChild(src);
    stage.appendChild(keys);
    stage.appendChild(el("div", "scan"));
    root.appendChild(stage);
    document.body.appendChild(root);

    fit(); addEventListener("resize", fit);
    tick(); setInterval(tick, 10000);
  }
  function fit() {
    var s = Math.min(innerWidth / 1920, innerHeight / 1080);
    root.firstChild.style.transform = "scale(" + s + ")";
  }
  function tick() {
    var d = new Date(), days = ["SO", "MO", "DI", "MI", "DO", "FR", "SA"];
    var c = document.getElementById("dvtube-clock");
    c.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
    c.appendChild(el("small", null, days[d.getDay()] + " " + pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "."));
  }

  function render(feed) {
    var items = feed.items || [];
    if (!items.length) return;
    lead = items[0];
    rows = group(items);
    rowsEl.innerHTML = "";
    rows.forEach(function (r, i) {
      var row = el("div", "row");
      var h = el("div", "hdr"); h.appendChild(el("i")); h.appendChild(document.createTextNode(r.title.toUpperCase()));
      h.appendChild(el("b", null, r.items.length + " VIDEOS"));
      row.appendChild(h);
      var strip = el("div", "strip");
      r.items.forEach(function (v) {
        var t = el("div", "tile");
        var th = el("div", "th"); var im = el("img"); im.src = v.image; th.appendChild(im);
        th.appendChild(el("span", "age", age(v)));
        t.appendChild(th); t.appendChild(el("div", "t", v.title)); t.appendChild(el("div", "c", v.author));
        strip.appendChild(t);
      });
      row.appendChild(strip);
      r.el = row; r.strip = strip;
      rowsEl.appendChild(row);
    });
    document.getElementById("dvtube-src").textContent = "QUELLE: DENKVIS NEWS · 7 TAGE · " + items.length + " VIDEOS";
    focus.row = Math.min(focus.row, rows.length - 1);
    focus.col = focus.row < 0 ? 0 : Math.min(focus.col, rows[focus.row].items.length - 1);
    paint();
  }

  function chosen() {
    if (focus.row < 0) return lead;
    var r = rows[focus.row];
    return r && r.items[focus.col];
  }
  function paintHero(v) {
    heroEl.innerHTML = "";
    heroEl.className = "plate hero" + (focus.row < 0 ? " focus" : "");
    if (!v) return;
    var shot = el("div", "shot"); var img = el("img");
    img.src = v.image.replace("hqdefault", "maxresdefault");
    img.onerror = function () { this.onerror = null; this.src = v.image; };
    shot.appendChild(img); shot.appendChild(el("div", "play", "▶ ABSPIELEN"));
    var info = el("div", "info");
    info.appendChild(el("div", "kicker", v === lead ? "◣ TOP DER WOCHE" : "◣ AUSGEWÄHLT"));
    info.appendChild(el("h1", null, v.title));
    var meta = el("div", "meta"); meta.textContent = v.author; meta.appendChild(el("em", null, "· vor " + age(v).toLowerCase()));
    info.appendChild(meta);
    var tags = el("div", "tags"); (v.tags || []).forEach(function (t) { tags.appendChild(el("span", "tag", t)); });
    info.appendChild(tags);
    var why = el("div", "why");
    why.appendChild(document.createTextNode("WARUM: Kanal aus deiner Liste"));
    if (v.tags && v.tags.length) {
      why.appendChild(document.createTextNode(", Tags "));
      why.appendChild(el("b", null, v.tags.join(" + ").toUpperCase()));
    }
    info.appendChild(why);
    heroEl.appendChild(shot); heroEl.appendChild(info);
  }
  function paint() {
    paintHero(chosen());
    rows.forEach(function (r, i) {
      r.el.className = "row" + (i === focus.row || (focus.row < 0 && i === 0) ? "" : " dim");
      var tiles = r.strip.children;
      for (var k = 0; k < tiles.length; k++) tiles[k].className = "tile" + (i === focus.row && k === focus.col ? " sel" : "");
      var shift = i === focus.row ? Math.max(0, Math.min(focus.col - 2, tiles.length - STRIP_VISIBLE)) : 0;
      r.strip.style.transform = "translateX(" + (-shift * TILE_STEP) + "px)";
    });
    // the hero stays in view for the first row; further down the column slides up a row at a time
    var up = focus.row > 0 ? focus.row * ROW_STEP + 40 : 0;
    col.style.transform = "translateY(" + (-up) + "px)";
  }

  /* ------------------------------------------------------------ keys */
  // display is set inline, so hiding works even when the stylesheet never arrived
  function visible() { return root && root.style.display !== "none"; }
  function show() {
    if (!root) return;
    root.style.display = "";
    var v = document.querySelector("video");
    if (v && !v.paused) v.pause();
  }
  function hide() { if (root) root.style.display = "none"; }
  function go(hash) { hide(); location.hash = hash; }

  function move(key) {
    if (!rows.length) return;
    if (key === "up") { focus.row = Math.max(-1, focus.row - 1); focus.col = 0; }
    if (key === "down") { focus.row = Math.min(rows.length - 1, focus.row + 1); focus.col = 0; }
    if (key === "left" && focus.row >= 0) focus.col = Math.max(0, focus.col - 1);
    if (key === "right" && focus.row >= 0) focus.col = Math.min(rows[focus.row].items.length - 1, focus.col + 1);
    paint();
  }
  function act(key) {
    if (key === "ok") { var v = chosen(); if (v) go("/watch?v=" + encodeURIComponent(v.id)); return; }
    if (key === "back") { if (focus.row >= 0) { focus.row = -1; focus.col = 0; paint(); } return; }
    if (key === "yellow") return hide();
    if (key === "green") return go("/browse?c=FEsubscriptions");
    if (key === "blue") return go("/search");
    if (key === "red") return;
    move(key);
  }
  // Capture on window runs before YouTube's own handlers, so while the overlay is up the page below
  // never sees a key; while it is down only RED is taken, to bring the overlay back.
  function onKey(e) {
    var key = KEY[e.keyCode];
    if (!visible()) {
      if (key !== "red") return;
      if (e.type === "keydown") show();
    } else if (key && e.type === "keydown") {
      act(key);
    }
    e.preventDefault(); e.stopImmediatePropagation();
  }
  ["keydown", "keyup", "keypress"].forEach(function (t) { window.addEventListener(t, onKey, true); });

  // a cast from the phone starts a video without us; the overlay must not cover it
  window.addEventListener("hashchange", function () {
    if (/^#\/watch/.test(location.hash) && visible()) hide();
  });

  function start() { build(); load(); setInterval(load, 15 * 60000); }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
