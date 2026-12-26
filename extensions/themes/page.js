// The Themes page in Settings. Reuses the cdx-* classes of settings-panel/page.css so it reads like the
// Extensions page. Theme text is data from a download: it only ever goes in as textContent.
(function () {
  "use strict";
  var OFFLINE = "You need an internet connection to download themes";
  var CLAUDE = { id: "", title: "Claude default", description: "Claude\u2019s own look.", tags: [], light: ["#ffffff", "#141413", "#d97757", "#6c5bb9", "#b53333", "#875a08", "#2f7613"], dark: ["#30302e", "#faf9f5", "#d97757", "#9b87f5", "#dd5353", "#d1a041", "#65bb30"] };
  var STAR = "M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z";
  var EYE = "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z";
  var PALETTE = "M12 3a9 9 0 100 18c1.2 0 1.8-.8 1.8-1.7 0-1.4-1.1-1.5-1.1-2.6 0-.9.7-1.5 1.7-1.5H17a4 4 0 004-4C21 6.6 17 3 12 3z";
  var INFO = "M12 3a9 9 0 100 18 9 9 0 000-18zm0 1.8a7.2 7.2 0 110 14.4 7.2 7.2 0 010-14.4zM11 11h2v6h-2zm0-4h2v2h-2z";
  var LINK = "M14 4h6v6h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H14zM5 6h6v2H7v9h9v-4h2v6H5z";
  // only a failed connection reads as offline; any other error is shown as it is
  var NETWORK = /fetch failed|net::|ENOTFOUND|EAI_AGAIN|ECONN|ENET|EHOST|ETIMEDOUT|timeout|timed out/i;
  // set by the preview bar's Cancel: the details page to show when Settings comes back
  var resume = null;
  // themes.d is edited in other apps, so the page asks again when the window comes back
  var back = null;
  window.addEventListener("focus", function () { if (back) back(); });
  // a system light/dark change moves what a backdrop draws, so it is asked again too
  if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { if (back) back(); });
  window.__cdxThemesReopen = function (id) {
    resume = id;
    var tries = 0;
    // claude.ai routes Settings on the hash, which works even when the window is not focused
    if (location.hash.indexOf("#settings") !== 0) location.hash = "settings";
    (function open() {
      var nav = [].filter.call(document.querySelectorAll(".cdbx-item button, .cdbx-item [role=button]"), function (n) { return n.textContent.trim() === "Themes"; })[0];
      if (nav) return nav.click();
      if (++tries < 50) setTimeout(open, 100);
    })();
  };
  function closeSettings() {
    var at = document.activeElement || document.body;
    at.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
  }
  var NO_OVERLAY = "To use your wallpaper's colors, have your tool write a theme with \"hidden\": true into the themes folder.";
  var query = "", show = "all", tag = "", from = "", link = "", toastNode = null, toastTimer = null; // filters last as long as the window

  function el(tag_, cls, text) { var n = document.createElement(tag_); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function button(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", function (e) { e.stopPropagation(); fn(); }); return b; }
  function svg(d, stroke) {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "16"); s.setAttribute("height", "16"); s.setAttribute("aria-hidden", "true");
    s.setAttribute("fill", stroke ? "none" : "currentColor");
    if (stroke) { s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.7"); s.setAttribute("stroke-linejoin", "round"); }
    p.setAttribute("d", d); s.appendChild(p); return s;
  }
  // Claude's own light/dark setting (Settings -> Appearance). claude.ai keeps it under this key as auto, light
  // or dark; the storage event makes its own switcher follow, and the desktop app takes "system" for auto.
  var MODE_KEY = "LSS-userThemeMode";
  var MODES = [["auto", "System", "M4 5h16v11H4zM9 20h6M12 16v4"],
    ["light", "Light", "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"],
    ["dark", "Dark", "M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"]];
  function mode() { try { return JSON.parse(localStorage.getItem(MODE_KEY)).value || "auto"; } catch (e) { return "auto"; } }
  function setMode(value) {
    var old = localStorage.getItem(MODE_KEY), next = JSON.stringify({ value: value, tabId: "", timestamp: Date.now() });
    localStorage.setItem(MODE_KEY, next);
    window.dispatchEvent(new StorageEvent("storage", { key: MODE_KEY, oldValue: old, newValue: next, storageArea: localStorage }));
    return window["claude.web"].WindowControl.setThemeMode(value === "auto" ? "system" : value);
  }
  function call() { var a = ["themes"].concat([].slice.call(arguments)); return window.cdx && window.cdx.invoke ? window.cdx.invoke.apply(window.cdx, a) : Promise.reject(new Error("no cdx bridge")); }
  function msg(e) { return String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, ""); }

  function toast(text, bad, action) {
    if (!toastNode) { toastNode = el("div", "cdbx-toast"); toastNode.setAttribute("role", "status"); document.body.appendChild(toastNode); }
    toastNode.textContent = text;
    var hide = function () { toastNode.className = "cdbx-toast"; };
    if (action) toastNode.appendChild(button("cdx-link cdx-toast-act", action.label, function () { hide(); action.fn(); }));
    toastNode.className = "cdbx-toast cdbx-toast-on" + (bad ? " cdbx-toast-bad" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, bad || action ? 7000 : 2600);
  }

  function render(panel) {
    var state = null, detail = resume, options = false, sources = false, syncing = true, stuck = null, working = {}, confirming = null;
    function refresh() { return call("state").then(function (s) { state = s; draw(); }, function (e) { stuck = msg(e); draw(); }); }
    function sync() {
      syncing = true; stuck = null; draw();
      call("sync").then(function (s) { syncing = false; state = s; draw(); }, function (e) { syncing = false; toast(msg(e), true); refresh(); });
    }
    // Every change goes to the main process and the page is redrawn from its answer.
    function send(args, then, focus) {
      call.apply(null, args).then(refresh, function (e) { toast(msg(e), true); return refresh(); }).then(function () {
        var n = focus && panel.querySelector(focus); if (n) n.focus({ preventScroll: true });
        if (then) then();
      });
    }
    function byId(id) { return id === "" ? CLAUDE : state.themes.filter(function (t) { return t.id === id; })[0]; }
    // your own themes come from two places (the folder; links and zips) and are shown as one group
    var group_ = function (id) { return id === "own" || id === "added" ? "own" : id; };
    var sourceOf = function (t) { return group_(t.id.split("/")[0]); };
    var mine = function (t) { return !!t.id && sourceOf(t) === "own"; };
    function sourceRank(t) { var i = state.sources.map(function (s) { return group_(s.id); }).indexOf(sourceOf(t)); return i < 0 ? state.sources.length : i; }
    function sourceName(t) { var s = state.sources[sourceRank(t)]; return s ? s.title : sourceOf(t); }
    function problem(s) { return s.installed ? "Could not update the themes: " + s.error : NETWORK.test(s.error) ? OFFLINE : "Could not download the themes: " + s.error; }
    function apply(t, focus) {
      if (state.active === t.id && !state.missing) return;
      send(["apply", t.id], function () {
        if (state.active === t.id) toast(t.title + " applied.", false, { label: "Back to previous theme", fn: function () { send(["back"]); } });
      }, focus);
    }
    var isFav = function (t) { return state.favorites.indexOf(t.id) >= 0; };
    function star(t) {
      var on = isFav(t), b = button("cdx-star" + (on ? " cdx-fav-on" : ""), null, function () { send(["favorite", t.id, !on], null, '[data-fav="' + t.id + '"]'); });
      b.appendChild(svg(STAR, !on));
      b.setAttribute("data-fav", t.id);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", "Favorite " + t.title);
      b.title = on ? "Remove from favorites" : "Add to favorites";
      return b;
    }
    // info and source, in the same slot the Extensions page uses; https only
    function links(t) {
      var box = el("span", "cdx-src");
      [["info", INFO, "More info about "], ["repository", LINK, "View source of "]].forEach(function (k) {
        if (!/^https:\/\//i.test(t[k[0]] || "")) return;
        var a = el("a", "cdx-logo");
        a.href = t[k[0]]; a.target = "_blank"; a.rel = "noreferrer";
        a.title = k[2] === "More info about " ? "More info" : "View source";
        a.setAttribute("aria-label", k[2] + t.title);
        a.appendChild(svg(k[1]));
        a.addEventListener("click", function (e) { e.stopPropagation(); });
        box.appendChild(a);
      });
      return box;
    }
    function swatches(t) {
      var b = button("cdx-swatches", null, function () { apply(t); });
      b.tabIndex = -1; // the radio button does the same from the keyboard
      b.setAttribute("aria-label", t.title + " colors, light and dark: apply");
      b.title = "Light and dark";
      [t.light, t.dark].forEach(function (c) {
        var tile = el("span", "cdx-swatch");
        if (c) {
          tile.style.backgroundColor = c[0];
          var line = el("i");
          line.style.backgroundColor = c[1]; tile.appendChild(line);
          c.slice(2).forEach(function (color) { var dot = el("b"); dot.style.backgroundColor = color; tile.appendChild(dot); });
        }
        b.appendChild(tile);
      });
      return b;
    }
    // the whole app takes the theme until the bar's Apply or Cancel; "" is Claude's current light or dark
    function preview(t, mode, from) {
      call("preview", t.id, mode, from).then(closeSettings, function (e) { toast(msg(e), true); });
    }
    function updateButton(t) {
      var b = button("cdx-btn", working[t.id] ? "Updating..." : "Update", function () {
        working[t.id] = 1; draw();
        send(["update", t.id], function () { delete working[t.id]; draw(); });
      });
      b.disabled = !!working[t.id];
      return b;
    }
    function removeButton(t) {
      var b = button("cdx-link", "Remove", function () {
        confirming = t.id; draw();
        var n = panel.querySelector(".cdx-confirm button"); if (n) n.focus();
      });
      b.setAttribute("aria-label", "Remove " + t.title);
      return b;
    }
    function confirmBox(t) {
      var box = el("div", "cdx-banner cdx-inask cdx-confirm");
      box.appendChild(el("span", "", "Remove " + t.title + "?" + (state.active === t.id ? " The app will go back to Claude default." : "")));
      box.appendChild(button("cdx-btn", "Cancel", function () { confirming = null; draw(); }));
      box.appendChild(button("cdx-btn cdx-danger", "Remove", function () {
        confirming = null;
        send(["removeTheme", t.id], function () { if (detail === t.id) { detail = null; draw(); } });
      }));
      return box;
    }
    function row(t, clash) {
      var on = state.active === t.id, real = t.id && !t.gone;
      var r = el("div", "cdx-lrow cdx-trow" + (on ? " cdx-active" : "") + (real ? "" : " cdx-static"));
      var radio = button("cdx-radio", null, function () { apply(t, '[data-theme="' + t.id + '"]'); });
      radio.setAttribute("role", "radio");
      radio.setAttribute("aria-checked", String(on));
      radio.setAttribute("aria-label", t.title);
      radio.setAttribute("data-theme", t.id);
      r.appendChild(radio);
      var mid = el("div", "cdx-lmid"), top = el("div", "cdx-ltop");
      var open = function () { detail = t.id; draw(); var c = panel.querySelector(".cdx-crumb"); if (c) c.focus(); };
      if (real) {
        top.appendChild(button("cdx-tname", t.title, open));
        if (clash) top.appendChild(el("span", "cdx-tsrc cdx-ver", sourceName(t)));
        top.appendChild(star(t));
        r.addEventListener("click", open);
      } else top.appendChild(el("span", "cdx-tname", t.title)); // nothing more to read about Claude's own look, or a gone one
      mid.appendChild(top);
      if (t.description) mid.appendChild(el("div", "cdx-ldesc", t.description));
      if (t.removable) mid.appendChild(removeButton(t));
      r.appendChild(mid);
      if (t.update) r.appendChild(updateButton(t));
      r.appendChild(swatches(t));
      if (real) {
        var eye = button("cdx-eye", null, function () { preview(t, "", "list"); });
        eye.appendChild(svg(EYE, true));
        eye.setAttribute("aria-label", "Preview " + t.title);
        eye.title = "Preview on the whole app";
        r.appendChild(eye);
      } else r.appendChild(el("span", "cdx-eye")); // keeps the columns lined up
      r.appendChild(links(t));
      return r;
    }
    function shown(t) {
      var text = (t.title + " " + t.id + " " + (t.description || "") + " " + (t.tags || []).join(" ")).toLowerCase();
      if (query && text.indexOf(query.toLowerCase()) < 0) return false;
      if (tag && (t.tags || []).indexOf(tag) < 0) return false;
      if (from && (!t.id || sourceOf(t) !== from)) return false;
      return show === "mine" ? mine(t) : show !== "fav" || isFav(t);
    }
    var rank = function (t) { return t.id === state.active ? 0 : !t.id ? 1 : isFav(t) ? 2 : 3; };
    // The active theme may come from a source that is off or removed. It stays applied, so it stays listed.
    function all() {
      var list = [CLAUDE].concat(state.themes);
      if (state.active && !byId(state.active)) list.push({ id: state.active, title: state.active.split("/")[1], description: "Still applied: its source is off or removed.", tags: [], gone: true });
      return list;
    }
    // the active theme, Claude default, favorites, then the rest by source. Themes of one name stay together,
    // in the group of the first source that has it.
    function ordered() {
      var list = all().filter(shown), home = {};
      var key = function (t) { return t.title.toLowerCase(); };
      list.forEach(function (t) { if (rank(t) === 3) home[key(t)] = Math.min(sourceRank(t), key(t) in home ? home[key(t)] : Infinity); });
      var at = function (t) { return rank(t) === 3 ? home[key(t)] : 0; };
      list.sort(function (a, b) { return rank(a) - rank(b) || at(a) - at(b) || a.title.localeCompare(b.title) || sourceRank(a) - sourceRank(b); });
      return { list: list, at: at };
    }
    function group(box) {
      box.textContent = "";
      var sorted = ordered(), list = sorted.list, count = {}, groups = {}, last = -1;
      all().forEach(function (t) { var k = t.title.toLowerCase(); count[k] = (count[k] || 0) + 1; });
      state.themes.forEach(function (t) { groups[sourceOf(t)] = 1; });
      var none = show === "mine" && !state.themes.some(mine); // the add controls take the list's place
      box.hidden = none && !list.length;
      if (!list.length && !none) box.appendChild(el("div", "cdx-empty", "No themes match"));
      list.forEach(function (t) {
        if (rank(t) === 3 && Object.keys(groups).length > 1 && sorted.at(t) !== last) {
          last = sorted.at(t);
          var s = state.sources[last];
          box.appendChild(el("div", "cdx-lgroup", s ? s.title : sourceOf(t)));
        }
        box.appendChild(row(t, t.id && count[t.title.toLowerCase()] > 1));
        if (confirming === t.id && t.removable) box.appendChild(confirmBox(t));
      });
      var radios = [].slice.call(box.querySelectorAll('[role="radio"]'));
      var stop = radios.filter(function (r) { return r.getAttribute("aria-checked") === "true"; })[0] || radios[0];
      radios.forEach(function (r) { r.tabIndex = r === stop ? 0 : -1; });
      // Arrows only move: applying restyles the whole app and reorders the list, so it takes Space or Enter.
      box.onkeydown = function (e) {
        var i = radios.indexOf(e.target), step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (i < 0 || !step) return;
        e.preventDefault();
        var next = radios[(i + step + radios.length) % radios.length];
        radios[i].tabIndex = -1; next.tabIndex = 0; next.focus();
      };
    }
    function pick(value, name, list, set) {
      var s = el("select", "cdx-in");
      var add = function (into, o) {
        if (Array.isArray(o[1])) { // [group label, options]
          var g = el("optgroup"); g.label = o[0]; o[1].forEach(function (x) { add(g, x); }); into.appendChild(g); return;
        }
        var op = el("option", "", o[1]); op.value = o[0]; op.selected = value === o[0]; into.appendChild(op);
      };
      list.forEach(function (o) { add(s, o); });
      s.setAttribute("aria-label", name);
      s.addEventListener("change", function () { set(s.value); });
      return s;
    }
    function banner(text, label, fn) {
      var b = el("div", "cdx-banner");
      b.appendChild(el("span", "", text));
      if (label) b.appendChild(button("cdx-btn", label, fn));
      panel.appendChild(b);
    }
    function modes() {
      var box = el("div", "cdx-modes");
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", "Light or dark mode");
      MODES.forEach(function (m) {
        var b = button("cdx-mode", null, function () {
          setMode(m[0]).catch(function (e) { toast(msg(e), true); });
          draw();
          var n = panel.querySelector('.cdx-mode[aria-label="' + m[1] + '"]'); if (n) n.focus({ preventScroll: true });
        });
        b.appendChild(svg(m[2], true));
        b.setAttribute("aria-label", m[1]);
        b.setAttribute("aria-pressed", String(mode() === m[0]));
        b.title = m[1];
        box.appendChild(b);
      });
      return box;
    }
    function listView() {
      var head = el("div", "cdx-lhead"), ttl = el("div");
      ttl.appendChild(el("h1", "", "Themes"));
      ttl.appendChild(el("div", "cdx-sub", "Restyle the whole app. Claude\u2019s light or dark setting picks the colors."));
      head.appendChild(ttl);
      var acts = el("div", "cdx-macts");
      // absent outside the desktop app's own pages, so there is nothing to flip there
      if (window["claude.web"] && window["claude.web"].WindowControl) acts.appendChild(modes());
      acts.appendChild(button("cdx-btn", "Sources", function () { sources = true; draw(); }));
      acts.appendChild(button("cdx-btn", "Options", function () { options = true; draw(); refresh(); })); // Claude's mode may have changed
      head.appendChild(acts);
      panel.appendChild(head);
      (state.errors || []).forEach(function (e) { banner(e.file + ": " + e.message, "Open themes folder", function () { send(["openFolder"]); }); });
      if (state.missing) banner("The theme " + state.missing + " is no longer available, so Claude default is showing.");
      var broken = state.sources.filter(function (s) { return s.error; })[0];
      if (syncing) { if (!state.themes.length) panel.appendChild(el("div", "cdx-desc", "Downloading themes...")); }
      else if (broken) banner(problem(broken), "Retry", sync);

      var tags = [];
      state.themes.forEach(function (t) { (t.tags || []).forEach(function (x) { if (tags.indexOf(x) < 0) tags.push(x); }); });
      if (tag && tags.indexOf(tag) < 0) tag = "";
      var have = state.sources.filter(function (s) { return group_(s.id) === s.id && state.themes.some(function (t) { return sourceOf(t) === s.id; }); });
      if (!have.some(function (s) { return s.id === "own"; }) && state.themes.some(mine)) have.push({ id: "own", title: "Added by you" });
      if (from && !have.some(function (s) { return s.id === from; })) from = "";
      var bar = el("div", "cdx-bar"), q = el("input", "cdx-in cdx-search"), box = el("div", "cdx-lrows");
      q.placeholder = "Search themes"; q.value = query; q.setAttribute("aria-label", q.placeholder);
      q.addEventListener("input", function () { query = q.value; group(box); });
      var empty = el("div");
      var offer = function () {
        empty.textContent = "";
        if (show === "mine" && !state.themes.some(mine)) addForm(empty);
      };
      bar.appendChild(q);
      bar.appendChild(pick(show, "Show", [["all", "All"], ["fav", "Favorites"], ["mine", "Added by you"]], function (v) { show = v; group(box); offer(); }));
      bar.appendChild(pick(from, "Source", [["", "All sources"]].concat(have.map(function (s) { return [s.id, s.title]; })), function (v) { from = v; group(box); }));
      bar.appendChild(pick(tag, "Tag", [["", "Any tag"]].concat(tags.sort().map(function (x) { return [x, x]; })), function (v) { tag = v; group(box); }));
      panel.appendChild(bar);
      box.setAttribute("role", "radiogroup");
      box.setAttribute("aria-label", "Theme");
      group(box);
      panel.appendChild(box);
      offer();
      panel.appendChild(empty);
    }
    function crumb(current, back) {
      var c = button("cdx-crumb", null, back);
      c.appendChild(el("span", "", "Themes"));
      c.appendChild(el("span", "cdx-crumbsep", "/"));
      c.appendChild(el("span", "cdx-crumbcur", current));
      panel.appendChild(c);
    }
    function mock(t, mode, colors) {
      var box = el("figure", "cdx-mock"), chat = el("div", "cdx-mockchat");
      var tile = button("cdx-mockbtn", null, function () { preview(t, mode.toLowerCase(), "details"); });
      tile.setAttribute("aria-label", "Preview " + mode.toLowerCase());
      tile.title = "Preview " + mode.toLowerCase() + " on the whole app";
      chat.setAttribute("aria-hidden", "true");
      chat.style.backgroundColor = colors[0]; chat.style.color = colors[1];
      chat.appendChild(el("div", "cdx-mockme", "Plan a weekend in Lisbon"));
      chat.appendChild(el("div", "", "Start in Alfama early, then take the tram up to Gra\u00e7a."));
      var input = el("div", "cdx-mockin"), send_ = el("b");
      input.appendChild(el("span", "", "Reply...")); send_.style.backgroundColor = colors[2]; input.appendChild(send_);
      chat.appendChild(input);
      tile.appendChild(chat);
      box.appendChild(tile);
      box.appendChild(el("figcaption", "cdx-sub", mode));
      return box;
    }
    // a twin pair is one entry, so a saved or theme's twin id finds it too
    function scene(id) { return (state.scenes || []).filter(function (x) { return x.id === id || x.twin === id; })[0]; }
    function backdropName(id) { var s = scene(id); return s ? s.title : id === "custom" ? "Its own animated scene" : id; }
    function detailView(t) {
      crumb(t.title, function () { detail = null; draw(); });
      var head = el("div", "cdx-phead"), h = el("h1", "", t.title), acts = el("div", "cdx-macts");
      h.appendChild(star(t));
      head.appendChild(h);
      acts.appendChild(links(t));
      if (t.update) acts.appendChild(updateButton(t));
      if (t.removable) acts.appendChild(removeButton(t));
      var use = button("cdx-btn cdx-primary cdx-apply", state.active === t.id ? "Applied" : "Apply", function () { apply(t, ".cdx-crumb"); });
      use.disabled = state.active === t.id;
      acts.appendChild(use);
      head.appendChild(acts);
      panel.appendChild(head);
      if (confirming === t.id) panel.appendChild(confirmBox(t));
      var pair = el("div", "cdx-mocks");
      pair.appendChild(mock(t, "Light", t.light));
      pair.appendChild(mock(t, "Dark", t.dark));
      panel.appendChild(pair);
      if (t.description) panel.appendChild(el("div", "cdx-pdesc cdx-long", t.description));
      panel.appendChild(el("div", "cdx-sub", [t.version ? "Version " + t.version : "", t.author ? "by " + t.author : ""].join(" ").trim()));
      if (t.backdrop) panel.appendChild(el("div", "cdx-sub", "Backdrop: " + backdropName(t.backdrop)));
      if (t.changelog) {
        panel.appendChild(el("h2", "cdx-h2", "Changelog"));
        panel.appendChild(el("div", "cdx-log cdx-long", t.changelog.replace(/^#\s.*\n+/, "").replace(/^##+\s+/gm, "")));
      }
    }
    function optionsView() {
      crumb("Options", function () { options = false; draw(); });
      panel.appendChild(el("h1", "", "Theme options"));
      var o = state.options;
      var set = function (key, value, focus) { var patch = {}; patch[key] = value; send(["options", patch], null, focus); };
      var line = function (name, help, control) {
        var r = el("div", "cdx-set"), lab = el("div", "cdx-setlab");
        lab.appendChild(el("div", "cdx-setname", name));
        lab.appendChild(el("div", "cdx-desc", help));
        r.appendChild(lab);
        r.appendChild(control);
        panel.appendChild(r);
      };
      var toggle = function (key, name, help) {
        var b = button("cdx-sw", null, function () { set(key, !o[key], '[data-opt="' + key + '"]'); });
        b.setAttribute("role", "switch");
        b.setAttribute("aria-checked", String(!!o[key]));
        b.setAttribute("aria-label", name);
        b.setAttribute("data-opt", key);
        line(name, help, b);
      };
      var scenes = [["", "Theme\u2019s own"], ["off", "Off"]];
      [["both", "Light and dark"], ["dark", "Dark mode only"], ["light", "Light mode only"]].forEach(function (g) {
        var list = (state.scenes || []).filter(function (s) { return (s.mode || "both") === g[0]; });
        if (list.length) scenes.push([g[1], list.map(function (s) { return [s.id, s.title]; })]);
      });
      line("Backdrop", "The animated scene behind the conversation. One drawn only for light or dark is off in the other.", pick((scene(o.backdrop) || { id: o.backdrop }).id, "Backdrop", scenes, function (v) { set("backdrop", v, 'select[aria-label="Backdrop"]'); }));
      var hidden = state.backdropHidden;
      if (hidden) panel.lastChild.firstChild.appendChild(el("div", "cdx-desc cdx-scnote", hidden.title + " shows only in " + hidden.mode + " mode, so nothing is drawn right now."));
      toggle("frostPanel", "Frost the message panel", "Blur what is behind the whole area around the message box.");
      toggle("frostField", "Frost the input field", "Blur only behind the box you type in.");
      toggle("animations", "Animations", "Moving backdrops and loading spinners.");
      var over = state.overlays || [];
      // a chosen overlay that is no longer there matches no option, so the list shows Off
      line("Colors from wallpaper", over.length ? "Lay the colors of another theme over the active one." : NO_OVERLAY,
        pick(o.overlay, "Colors from wallpaper", [["", "Off"]].concat(over.map(function (x) { return [x.id, x.title]; })), function (v) { set("overlay", v, 'select[aria-label="Colors from wallpaper"]'); }));
    }
    function sourcesView() {
      crumb("Sources", function () { sources = false; draw(); });
      panel.appendChild(el("h1", "", "Sources"));
      panel.appendChild(el("div", "cdx-sub", "Turning a source on downloads its themes. They then work offline."));
      var rows = el("div", "cdx-lrows cdx-srcrows");
      // one change at a time per source; the page is redrawn when it answers
      var change = function (id, args, focus) { working[id] = 1; draw(); send(args, function () { delete working[id]; draw(); var n = focus && panel.querySelector(focus); if (n) n.focus({ preventScroll: true }); }); };
      state.sources.filter(function (s) { return !s.local; }).forEach(function (s) {
        var r = el("div", "cdx-lrow cdx-static"), mid = el("div", "cdx-lmid"), at = '[data-source="' + s.id + '"]';
        r.setAttribute("data-source", s.id);
        mid.appendChild(el("div", "cdx-name", s.title));
        if (/^https:\/\//.test(s.url)) {
          var a = el("a", "cdx-ldesc", s.url);
          a.href = s.url; a.target = "_blank"; a.rel = "noreferrer";
          mid.appendChild(a);
        }
        if (working[s.id]) mid.appendChild(el("div", "cdx-ldesc", "Downloading..."));
        else if (s.error) mid.appendChild(el("div", "cdx-ldesc cdx-failed", problem(s)));
        r.appendChild(mid);
        var act = function (label, fn) { var b = button("cdx-btn", label, fn); b.disabled = !!working[s.id]; r.appendChild(b); };
        if (s.error && !s.installed) act("Retry", sync);
        if (s.update) act("Update", function () { change(s.id, ["update", s.id], at + " [role=switch]"); });
        if (s.removable) act("Remove", function () { change(s.id, ["removeRepo", s.id]); });
        var sw = button("cdx-sw", null, function () { change(s.id, ["source", s.id, !s.on], at + " [role=switch]"); });
        sw.setAttribute("role", "switch");
        sw.setAttribute("aria-checked", String(!!s.on));
        sw.setAttribute("aria-label", s.title);
        sw.disabled = !!working[s.id];
        r.appendChild(sw);
        rows.appendChild(r);
      });
      panel.appendChild(rows);
      panel.appendChild(el("h2", "cdx-h2", "Add your own"));
      addForm(panel);
    }
    // one field for a repo or a theme file, then the two ways that need no link
    function addForm(into) {
      into.appendChild(el("div", "cdx-sub", "A GitHub repo (theme index, base16 schemes or Noctalia palettes) or a link to a .json, .jsonc or .zip theme. Neither is reviewed."));
      var form = el("div", "cdx-bar"), input = el("input", "cdx-in cdx-url");
      input.placeholder = "Add a repo or theme link"; input.value = link; input.setAttribute("aria-label", input.placeholder);
      input.addEventListener("input", function () { link = input.value; });
      var add = function () {
        if (working[""] || !link.trim()) return;
        working[""] = 1; draw();
        call("add", link.trim()).then(function () { link = ""; toast("Added."); }, function (e) { toast(msg(e), true); })
          .then(function () { delete working[""]; return refresh(); });
      };
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
      var go = button("cdx-btn", working[""] ? "Adding..." : "Add", add);
      go.disabled = !!working[""];
      form.appendChild(input); form.appendChild(go);
      into.appendChild(form);
      var more = el("div", "cdx-macts");
      more.appendChild(button("cdx-btn", "Add a zip", function () { send(["addZip"]); }));
      more.appendChild(button("cdx-btn", "Open themes folder", function () { send(["openFolder"]); }));
      into.appendChild(more);
    }
    // CSS from an added repo can hide parts of the app, so it is shown and asked about before it applies
    function askView(q) {
      panel.appendChild(el("h1", "", "Allow custom CSS from " + q.title + "?"));
      panel.appendChild(el("div", "cdx-desc", "This theme comes from a repo, link or zip you added. Its CSS can hide or disguise parts of Claude, permission prompts included."));
      var code = el("pre", "cdx-css", q.css);
      code.tabIndex = 0;
      panel.appendChild(code);
      var acts = el("div", "cdx-macts");
      var answer = function (yes) { send(["approveCss", q.id, yes, q.css], function () { if (state.active === q.id && !state.ask) toast(q.title + " applied.", false, { label: "Back to previous theme", fn: function () { send(["back"]); } }); }); };
      var no = button("cdx-btn cdx-primary", "Apply without CSS", function () { answer(false); });
      acts.appendChild(no);
      acts.appendChild(button("cdx-btn", "Allow CSS", function () { answer(true); }));
      if (state.active !== q.id) acts.appendChild(button("cdx-btn", "Cancel", function () { send(["apply", state.active]); }));
      panel.appendChild(acts);
      no.focus({ preventScroll: true });
    }
    function draw() {
      if (!panel.isConnected) return;
      var scroll = panel.scrollTop;
      panel.textContent = "";
      if (!state) {
        panel.appendChild(el("h1", "", "Themes"));
        if (stuck) banner("Could not load your themes: " + stuck, "Try again", sync);
        else panel.appendChild(el("div", "cdx-empty", "Loading..."));
        return;
      }
      if (state.ask) return askView(state.ask);
      var cur = detail && byId(detail);
      if (cur) detailView(cur); else if (options) optionsView(); else if (sources) sourcesView(); else listView();
      panel.scrollTop = scroll;
    }
    resume = null;
    back = function () {
      if (!panel.isConnected || syncing || !state) return;
      // redrawn only for news, so focus and what is half typed stay put
      call("state").then(function (s) { if (JSON.stringify(s) !== JSON.stringify(state)) { state = s; draw(); } }, function () {});
    };
    draw();
    refresh().then(sync); // sync downloads the themes the first time the page is opened
  }

  var pages = (window.__cdxNavPages = window.__cdxNavPages || []);
  if (!pages.some(function (p) { return p.kind === "themes"; })) pages.push({ kind: "themes", label: "Themes", icon: [["path", { d: PALETTE, fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }, {}]], render: render });
  return "themes page installed";
})();
