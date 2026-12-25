/*
 * settings-panel page.js - an "Extensions" group in the claude.ai Settings modal listing the loader's extensions.
 * The nav-finding, row-cloning and selection-borrowing code is copied from claude-desktop-extra
 * (js/extra_settings_page.js, which has fixtures for several layouts); only the panel contents are new.
 * Refit notes: that repo's baseline/SETTINGS_NAV_CAPTURE.md. ponytail: copied helpers still carry unused
 * icon and search code; trim once the anchor logic is proven.
 */
(function () {
  "use strict";
  if (window.__cdxSettingsInstalled) return "already installed";
  window.__cdxSettingsInstalled = true;
  window.__cdxDiag = [];
  var api = { diag: function (m) { window.__cdxDiag.push(String(m).slice(0, 300)); } };

  // Labels of upstream settings nav items, lowercased. Only used to LOCATE the
  // nav - a stale entry costs nothing, and the nav is accepted only when at
  // least MIN_HITS of them resolve to a control.
  var NAV_LABELS = [
    "general", "account", "profile", "appearance", "capabilities", "connectors",
    "data controls", "privacy", "notifications", "desktop app", "desktop",
    "keyboard shortcuts", "shortcuts", "integrations", "extensions", "billing",
    "subscription", "plan", "security", "usage", "language", "models",
    "experimental", "developer", "about", "sessions", "memory", "projects",
    "spaces", "skills", "plugins", "personalization", "behavior", "beta",
    "cowork"
  ];

  // Texts upstream uses as GROUP headers, lowercased and in priority order. The
  // first one found becomes the INSERTION ANCHOR (our header and list go
  // immediately before it) and the group whose header and list we clone, so
  // "desktop app" first keeps Extra where it has always been: after the group
  // that ends with Cowork.
  var GROUP_LABELS = ["desktop app", "customize", "settings"];

  // Upstream tags most of its own settings rows with a data-testid. Unlike every
  // entry in NAV_LABELS these are BUILD HOOKS, not user-visible text, so they
  // read the same in every interface language - which is what lets us find the
  // nav in a Spanish or Japanese session where hardly any label matches. Two
  // things about them decide how they may be used: the attribute sits on the
  // CELL (the <li>), not on the control inside it, and whole groups carry none
  // at all (the desktop-only group has no test ids on any row). So they LOCATE
  // the nav, and the rows are then enumerated structurally off the container -
  // enumerating by test id would silently drop the untagged groups.
  // Verified against live claude.ai on 2026-09-10; note that the data-privacy
  // entry is the one id that does not end in "-settings".
  var ROW_TESTID_SEL = '[data-testid$="-settings"],[data-testid="data-privacy-controls"]';

  var MIN_HITS = 3;
  var MIN_PANE_AREA = 20000;

  // A nav row is a CONTROL, never a class: upstream uses <button> inside <li>
  // for settings rows and a bare <a> for the organization link.
  var CONTROL_SEL = 'button,a,[role="button"],[role="tab"],[role="menuitem"],[role="option"]';

  // Upstream row icons are Anthropicons ICON-FONT spans - a 1em flex box whose
  // text is a private-use ligature character. This attribute is the only stable
  // handle on them, and it is what tells the icon box apart from the label span.
  var ICON_SEL = '[data-cds="Icon"]';

  // Attributes upstream may use to mark the selected row, in addition to
  // classes. aria-current is the one the capture shows.
  var SEL_ATTRS = ["aria-current", "aria-selected", "data-state", "data-active"];

  // Attributes that belong to the row we cloned, not to us.
  var CLONE_DROP = ["id", "href", "data-testid", "aria-controls", "aria-labelledby", "aria-describedby"];

  var logged = {};
  function diag(key, message) {
    if (logged[key]) return;
    logged[key] = 1;
    try { api.diag(message); } catch (e) {}
  }

  // --- tiny DOM helpers ----------------------------------------------------

  // Electron wraps a failed call's message in its own plumbing; show only what went wrong.
  function msg(e) {
    return String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, "");
  }

  var KINDS = { page: "scripts in Claude's pages", main: "code in the app itself", patches: "changes to the app's code",
    preload: "a script that loads before each page", assets: "changes to the app's files", css: "styling" };
  function words(kinds) { return kinds.map(function (k) { return KINDS[k] || k; }).join(", "); }

  function label(x) { return x.title || x.name; }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // A page with a filter opens ready to type into it. Deferred, because the
  // input is usually appended before its panel is in the document; skipped when
  // the panel has gone again, or when the user has already put the caret in
  // another field (async pages build their filter late).
  function focusFilter(search) {
    setTimeout(function () {
      if (!search.isConnected || search.offsetParent === null) return;
      var a = document.activeElement;
      if (a && a !== search && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      try { search.focus({ preventScroll: true }); } catch (e) {}
    }, 0);
  }

  // A `display: contents` box measures 0x0 but renders its children: upstream's
  // grid dialog (v19.28495.1) wraps the content pane in one, next to the header row.
  function area(node) {
    try {
      var r = node.getBoundingClientRect();
      var a = r.width * r.height;
      if (a > 0) return a;
    } catch (e) {}
    var own = node.offsetWidth * node.offsetHeight;
    if (own > 0) return own;
    var style = null;
    try { style = getComputedStyle(node); } catch (e) {}
    if (!style || style.display !== "contents") return own;
    var sum = 0;
    for (var i = 0; i < node.children.length; i++) sum += area(node.children[i]) || 0;
    return sum;
  }

  // --- nav discovery -------------------------------------------------------

  function isControl(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.tagName === "BUTTON" || node.tagName === "A") return true;
    var role = node.getAttribute("role");
    return role === "button" || role === "tab" || role === "menuitem" || role === "option";
  }

  function isList(node) {
    return !!node && (node.tagName === "UL" || node.tagName === "OL");
  }

  function isOurs(node) {
    return node.classList.contains("cdbx-item") ||
      node.classList.contains("cdbx-item-btn") ||
      node.classList.contains("cdbx-group") ||
      !!(node.closest && node.closest(".cdbx-item,.cdbx-group"));
  }

  // The smallest element whose whole text is exactly one known nav label.
  function isLabelLeaf(node) {
    var text = (node.textContent || "").trim();
    if (!text || text.length > 28) return false;
    if (NAV_LABELS.indexOf(text.toLowerCase()) < 0) return false;
    return !hasChildWithSameText(node);
  }

  // The control a label sits in - that IS the nav row. A label leaf that
  // resolves to no control is a GROUP HEADER (upstream's headers are plain text
  // divs), so it drops out here and findAnchor picks it up again.
  function controlFor(node, stop) {
    var n = node;
    var depth = 0;
    while (n && n !== stop && depth++ < 8) {
      if (isControl(n)) return n;
      n = n.parentElement;
    }
    return null;
  }

  // The element a list holds. Upstream wraps every settings row in an <li>; the
  // organization link is its own list-less child. Cloning the CELL rather than
  // the control is what lets us append valid <li> children to a cloned <ul>.
  function cellFor(row) {
    var n = row;
    var depth = 0;
    while (n && depth++ < 4) {
      if (n.tagName === "LI") return n;
      if (isList(n)) break;
      n = n.parentElement;
    }
    return row;
  }

  // Locate the nav WITHOUT reading a single word of the interface: the marked
  // cells say which <ul> is a group list, and the parent of the fullest one is
  // the container where headers and lists alternate. Rows are then taken from
  // the container's own structure so that the groups upstream leaves untagged
  // come along with the rest. Returns the same record findNavByLabels does, or
  // null when there are not enough marks to be sure this is the settings nav.
  function findNavByTestId(dialog) {
    var marked = dialog.querySelectorAll(ROW_TESTID_SEL);
    if (marked.length < MIN_HITS) return null;

    var lists = new Map();
    for (var i = 0; i < marked.length; i++) {
      // The mark can sit on the cell itself or on something inside it; the cell
      // is whatever the group list holds directly.
      var cell = marked[i];
      var hops = 0;
      while (cell && !isList(cell.parentElement) && hops++ < 4) cell = cell.parentElement;
      if (!cell || !isList(cell.parentElement) || isOurs(cell)) continue;
      lists.set(cell.parentElement, (lists.get(cell.parentElement) || 0) + 1);
    }
    var primary = null;
    var primaryN = 0;
    lists.forEach(function (n, list) {
      if (n > primaryN) { primaryN = n; primary = list; }
    });
    var container = primary ? primary.parentElement : null;
    if (!container) return null;

    var rows = [];
    var counts = new Map();
    for (var k = 0; k < container.children.length; k++) {
      var kid = container.children[k];
      if (isOurs(kid)) continue;
      if (isList(kid)) {
        var n = 0;
        for (var c = 0; c < kid.children.length; c++) {
          var cell2 = kid.children[c];
          if (isOurs(cell2)) continue;
          var control = isControl(cell2) ? cell2 : cell2.querySelector(CONTROL_SEL);
          if (!control || isOurs(control) || rows.indexOf(control) >= 0) continue;
          rows.push(control);
          n++;
        }
        counts.set(kid, n);
      } else if (isControl(kid) && rows.indexOf(kid) < 0) {
        // The list-less organization link is a direct child of the container.
        rows.push(kid);
      }
    }
    if (rows.length < MIN_HITS) return null;

    var best = null;
    var bestN = 0;
    counts.forEach(function (n, list) {
      if (n > bestN) { bestN = n; best = list; }
    });
    return {
      ok: true, via: "testid", container: container, rows: rows,
      primaryList: best || primary, leaves: rows.length
    };
  }

  // Locate the nav and the ONE container that holds every group: rows are the
  // controls the known labels sit in, and the container is the parent of the
  // biggest row list - which in the capture is exactly the scroll container
  // where group headers and group lists alternate as siblings.
  //
  // Always returns a record. `leaves` is how settings-like the dialog looked at
  // all, which is what tells "this was not the settings modal" (a confirm dialog,
  // a share sheet - stay quiet) apart from "this WAS the settings modal and we
  // failed" (worth one log line).
  function findNavByLabels(dialog) {
    var leaves = [];
    var all = dialog.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      if (isLabelLeaf(all[i])) leaves.push(all[i]);
    }
    if (leaves.length < MIN_HITS) return { ok: false, leaves: leaves.length, rows: 0 };

    var rows = [];
    for (var j = 0; j < leaves.length; j++) {
      var row = controlFor(leaves[j], dialog);
      if (row && !isOurs(row) && rows.indexOf(row) < 0) rows.push(row);
    }
    if (rows.length < MIN_HITS) return { ok: false, leaves: leaves.length, rows: rows.length };

    var lists = new Map();
    var loose = new Map();
    for (var k = 0; k < rows.length; k++) {
      var parent = cellFor(rows[k]).parentElement;
      if (!parent) continue;
      var bag = isList(parent) ? lists : loose;
      bag.set(parent, (bag.get(parent) || 0) + 1);
    }
    var primary = null;
    var primaryN = 0;
    lists.forEach(function (n, list) {
      if (n > primaryN) { primaryN = n; primary = list; }
    });
    var container = primary ? primary.parentElement : null;
    if (!container) {
      var looseN = 0;
      loose.forEach(function (n, parent) {
        if (n > looseN) { looseN = n; container = parent; }
      });
    }
    if (!container) return { ok: false, leaves: leaves.length, rows: rows.length };
    return {
      ok: true, via: "labels", container: container, rows: rows,
      primaryList: primary, leaves: leaves.length
    };
  }

  // The language-independent path first, because it holds in every locale; the
  // label path stays as the answer for a build that carries no test ids, and it
  // is also the only one that can report how settings-like a dialog looked when
  // nothing was found at all.
  function findNav(dialog) {
    var marked = findNavByTestId(dialog);
    if (marked) return marked;
    return findNavByLabels(dialog);
  }

  function containsAny(node, nodes) {
    for (var i = 0; i < nodes.length; i++) {
      if (node === nodes[i] || node.contains(nodes[i])) return true;
    }
    return false;
  }

  // The content pane: walking up from the nav container, the first large sibling
  // subtree that is no part of the nav itself. Found at click time, when layout
  // is settled. `rows` is what keeps a tall SIBLING GROUP of nav rows from being
  // mistaken for the pane - a pane never contains nav rows.
  function findPane(dialog, container, rows) {
    var node = container;
    var depth = 0;
    while (node && node !== dialog && depth++ < 12) {
      var parent = node.parentElement;
      if (!parent) break;
      var best = null;
      var bestArea = 0;
      for (var i = 0; i < parent.children.length; i++) {
        var kid = parent.children[i];
        if (kid === node || kid.contains(container)) continue;
        if (kid.classList.contains("cdbx-panel") || isOurs(kid)) continue;
        if (containsAny(kid, rows)) continue;
        var a = area(kid);
        if (a > bestArea) { bestArea = a; best = kid; }
      }
      if (best && bestArea >= MIN_PANE_AREA) {
        var box = boxed(best);
        return scrollBody(box) || box;
      }
      node = parent;
    }
    return null;
  }

  // A pane under `display: contents` wrappers (the v19.28495.1 grid dialog): step
  // down to the biggest child that has a box, so the scroller search starts there.
  function boxed(node) {
    while (node && node.children.length) {
      var style = null;
      try { style = getComputedStyle(node); } catch (e) {}
      if (!style || style.display !== "contents") break;
      var next = null, nextArea = 0;
      for (var i = 0; i < node.children.length; i++) {
        var a = area(node.children[i]) || 0;
        if (a > nextArea) { nextArea = a; next = node.children[i]; }
      }
      if (!next) break;
      node = next;
    }
    return node;
  }

  // Take over the pane's SCROLLING BODY rather than the whole pane: up to v2.9939.4 the
  // pane's first child is the header row that carries the modal's close button, and
  // hiding that would trap the user in the dialog. Anchored on computed overflow,
  // not on a class, and only accepted when that element is most of the pane -
  // otherwise the pane itself is the honest answer.
  //
  // The scroller is not always a child of the pane: in a live v2.9939.4 capture it
  // sits under a `display: contents` wrapper and a flex column. Looking only at
  // the pane's children found nothing there, hid the WHOLE pane and mounted our
  // panel straight on the dialog card - no close button, and on a see-through
  // window (windowTransparency) no background either. So the search goes down one
  // level at a time and the shallowest scroller that is big enough wins; a
  // nested code block or table that scrolls is never reached while a wider
  // scroller sits above it.
  var SCROLL_SEARCH_DEPTH = 4;
  function scrollBody(pane) {
    var total = area(pane);
    if (!total) return null;
    var level = [pane];
    for (var depth = 0; depth < SCROLL_SEARCH_DEPTH && level.length; depth++) {
      var next = [];
      var best = null;
      var bestArea = 0;
      for (var n = 0; n < level.length; n++) {
        var kids = level[n].children;
        for (var i = 0; i < kids.length; i++) {
          var kid = kids[i];
          if (kid.classList.contains("cdbx-panel") || isOurs(kid)) continue;
          next.push(kid);
          var style = null;
          try { style = getComputedStyle(kid); } catch (e) {}
          if (!style) continue;
          if (style.overflowY !== "auto" && style.overflowY !== "scroll") continue;
          var a = area(kid);
          if (a > bestArea) { bestArea = a; best = kid; }
        }
      }
      if (best && bestArea >= total * 0.5) return best;
      level = next;
    }
    return null;
  }

  // The row to clone: an UNSELECTED cell of the group we insert next to, so its
  // classes are the plain ones and its icon box is the one we repaint. Cloning
  // the selected row would leave our items looking permanently active. A row
  // that carries an icon is preferred - it is the shape every upstream row has.
  function pickTemplate(list, rows, selected) {
    var cells = [];
    if (list) {
      for (var i = 0; i < list.children.length; i++) {
        var kid = list.children[i];
        if (isOurs(kid)) continue;
        if (isControl(kid) || kid.querySelector(CONTROL_SEL)) cells.push(kid);
      }
    }
    if (!cells.length) {
      for (var j = 0; j < rows.length; j++) {
        var cell = cellFor(rows[j]);
        if (cells.indexOf(cell) < 0) cells.push(cell);
      }
    }
    var plain = null;
    for (var k = cells.length - 1; k >= 0; k--) {
      var candidate = cells[k];
      var control = controlIn(candidate);
      if (!control || control === selected) continue;
      if (isMarkedSelected(control) || isMarkedSelected(candidate)) continue;
      if (control.querySelector(ICON_SEL) || control.querySelector("svg")) return candidate;
      if (!plain) plain = candidate;
    }
    return plain || cells[cells.length - 1] || null;
  }

  // The clickable element of a cell (the cell itself for a list-less row).
  function controlIn(cell) {
    if (isControl(cell)) return cell;
    return cell.querySelector(CONTROL_SEL);
  }

  // The most common control tag among the nav rows. Diffing the selected look
  // only against rows of that tag keeps a differently shaped link (the
  // organization row in the capture) from passing for a second "deviating" row
  // and making the diff ambiguous.
  function majorTag(rows) {
    var counts = {};
    var best = null;
    var bestN = 0;
    for (var i = 0; i < rows.length; i++) {
      var tag = rows[i].tagName;
      counts[tag] = (counts[tag] || 0) + 1;
      if (counts[tag] > bestN) { bestN = counts[tag]; best = tag; }
    }
    return best;
  }

  // Every upstream nav control inside the container, optionally of one tag only.
  function selectionRows(container, tag) {
    var out = [];
    var all = container.querySelectorAll(CONTROL_SEL);
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (isOurs(node)) continue;
      if (tag && node.tagName !== tag) continue;
      out.push(node);
    }
    return out;
  }

  function isMarkedSelected(node) {
    for (var i = 0; i < SEL_ATTRS.length; i++) {
      var v = node.getAttribute(SEL_ATTRS[i]);
      if (v && v !== "false" && v !== "inactive") return true;
    }
    return false;
  }

  function classesOf(node) {
    return Array.prototype.slice.call(node.classList);
  }

  // A clone must carry none of the identity or state of the row it came from:
  // its id and test id would be duplicates, its selection attribute would make
  // our row look active before it is.
  function stripState(root) {
    var nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    for (var i = 0; i < nodes.length; i++) {
      for (var j = 0; j < CLONE_DROP.length; j++) nodes[i].removeAttribute(CLONE_DROP[j]);
      for (var k = 0; k < SEL_ATTRS.length; k++) nodes[i].removeAttribute(SEL_ATTRS[k]);
    }
  }

  // --- icons ---------------------------------------------------------------

  var SVG_NS = "http://www.w3.org/2000/svg";
  var STROKE = {
    fill: "none", stroke: "currentColor", "stroke-width": "1.7",
    "stroke-linecap": "round", "stroke-linejoin": "round"
  };
  var SOLID = { fill: "currentColor", stroke: "none" };

  // Our own glyphs in a 24x24 box, built from primitives rather than one hand
  // written path: every shape carries its own paint attributes, so they render
  // whether the cloned <svg> was fill-based or stroke-based (attributes on a
  // child win over presentation attributes inherited from the svg element).

  var ICON_EXT = [
    ["rect", { x: "4", y: "4", width: "7", height: "7", rx: "1.5" }, {}],
    ["rect", { x: "13", y: "4", width: "7", height: "7", rx: "1.5" }, {}],
    ["rect", { x: "4", y: "13", width: "7", height: "7", rx: "1.5" }, {}],
    ["rect", { x: "13", y: "13", width: "7", height: "7", rx: "1.5" }, {}]
  ];
  var NAV_ITEMS = [{ kind: "extensions", label: "Extensions", icon: ICON_EXT }];

  var GH_PATH = "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z";
  var GL_PATH = "m23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z";
  // ---- updates: the catalog's version against what is installed ----
  var updates = {}, updatesAt = 0, retired = {}; // retired: reasons from the catalog, newer than an installed manifest
  function deprecation(x) { return x.deprecated || retired[x.name]; }
  function cmpVer(a, b) {
    var x = String(a || "0").split(/[.-]/), y = String(b || "0").split(/[.-]/);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var p = parseInt(x[i] || "0", 10) || 0, q = parseInt(y[i] || "0", 10) || 0;
      if (p !== q) return p > q ? 1 : -1;
    }
    return 0;
  }
  function badgeNav() {
    var bad = broken.length, n = bad || Object.keys(updates).length;
    var rows = document.querySelectorAll(".cdbx-item-btn");
    for (var i = 0; i < rows.length; i++) {
      var b = rows[i].querySelector(".cdx-badge");
      if (!n) { if (b) b.remove(); continue; }
      if (!b) { b = document.createElement("span"); b.className = "cdx-badge"; rows[i].appendChild(b); }
      b.className = bad ? "cdx-badge cdx-badge-bad" : "cdx-badge";
      b.textContent = bad ? "!" : String(n);
      b.title = bad ? broken.map(function (x) { return x.name; }).join(", ") + " not working"
        : n + (n === 1 ? " extension update" : " extension updates") + " available";
    }
  }
  function loadUpdates(force, done) { // quiet: a catalog that cannot be reached just means no updates shown
    if (!force && Date.now() - updatesAt < 600000) { badgeNav(); if (done) done(); return; }
    if (!(window.cdx && window.cdx.invoke)) return;
    window.cdx.invoke("settings-panel", "catalog").then(function (list) {
      updates = {}; retired = {};
      list.forEach(function (x) { if (x.installed && !x.bundled && x.deprecated) retired[x.name] = x.deprecated; });
      list.forEach(function (x) { if (x.installed && !x.bundled && cmpVer(x.version, x.installed) > 0) updates[x.name] = x; });
      updatesAt = Date.now(); badgeNav(); if (done) done();
    }, function () { if (done) done(); });
  }

  // ---- health: a badge while something is broken, and one notice per extension, bottom-left ----
  var broken = [], noticeNode = null;
  function bridge(channel) {
    var args = ["settings-panel", channel].concat([].slice.call(arguments, 1));
    return window.cdx.invoke.apply(window.cdx, args);
  }
  function showNotice(b) {
    if (noticeNode && noticeNode.isConnected) return;
    var node = noticeNode = el("div", "cdx-notice");
    node.setAttribute("role", "alert");
    node.appendChild(el("div", "cdx-name", label(b) + " is not working"));
    node.appendChild(el("div", "cdx-desc", b.reason));
    var row = el("div", "cdx-notice-row");
    function button(label, fn) { var x = el("button", "cdx-btn", label); x.addEventListener("click", fn); row.appendChild(x); }
    function done() { node.remove(); bridge("noticeDone", b.name, b.key); }
    if (!b.core) button("Turn off", function () {
      bridge("setEnabled", b.name, false).then(function (r) { done(); if (r && r.restart) toast("Restart Claude to finish turning " + b.name + " off."); },
        function (e) { toast(msg(e), true); });
    });
    button("Copy report", function () {
      bridge("diagnostics").then(function (text) { return navigator.clipboard.writeText(text); })
        .then(function () { toast("Report copied. Nothing was sent."); }, function () { toast("Could not copy the report.", true); });
    });
    button("Dismiss", done);
    node.appendChild(row);
    document.body.appendChild(node);
  }
  function checkHealth() {
    if (!(window.cdx && window.cdx.invoke)) return;
    bridge("notice").then(function (r) {
      broken = (r && r.broken) || []; badgeNav();
      if (r && r.show) showNotice(r.show);
    }, function () {});
  }

  // Material icons, drawn from one path each
  var ICON_GEAR = "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z";
  var ICON_INFO = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z";
  var ICON_CHEVRON = "M7 4l6 6-6 6";
  var ICON_STAR = "M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z";
  var ICON_STAR_FILLED = "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z";
  var ICON_CLOSE = "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";
  var ICON_CODE = "M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z";
  function icon(d, cls, viewBox) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox || "0 0 24 24"); svg.setAttribute("width", "18"); svg.setAttribute("height", "18");
    svg.setAttribute("fill", "currentColor"); svg.setAttribute("aria-hidden", "true");
    if (cls) svg.setAttribute("class", cls);
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    return svg;
  }

  function renderExtensions(panel) {
    var data = null, asking = null, staged = null, removing = null, detail = null, tagFilter = "", confirmAll = false, query = "", filter = "all", busy = false, market = null, marketErr = null, typed = "", more = {}; // more: Browse rows showing their details; asking: the extension whose approval card is open
    function call(channel) {
      var args = ["settings-panel", channel].concat([].slice.call(arguments, 1));
      return window.cdx && window.cdx.invoke ? window.cdx.invoke.apply(window.cdx, args) : Promise.reject(new Error("no cdx bridge"));
    }
    function empty(title, detail, label, fn) { // a centred message with the one thing to do about it
      var box = el("div", "cdx-empty");
      box.appendChild(el("div", "cdx-name", title));
      if (detail) box.appendChild(el("div", "cdx-desc", detail));
      if (label) { var b = el("button", "cdx-btn", label); b.addEventListener("click", fn); box.appendChild(b); }
      return box;
    }
    function fail(e) { clear(panel); panel.appendChild(el("h1", "", "Extensions")); panel.appendChild(empty("Could not load your extensions", msg(e), "Try again", function () { refresh(); })); }
    function loadMarket() {
      market = "loading"; marketErr = null;
      call("catalog").then(function (l) { market = l; draw(); }, function (e) { market = []; marketErr = msg(e); draw(); });
    }
    function refresh() { return call("list").then(function (d) { data = d; draw(); }, fail); }
    function change(promise) { promise.then(refresh, function (e) { toast(msg(e), true); refresh(); }); }

    // The native dropdown list paints its own background; give it the page's colors or it comes out white on white.
    function themed(sel) {
      var bg = "", ink = getComputedStyle(sel).color;
      for (var n = sel; n && n.nodeType === 1; n = n.parentElement) { // first opaque surface behind the select
        var c = getComputedStyle(n).backgroundColor;
        if (c && c !== "transparent" && !/(,|\/)\s*0(\.\d+)?\)$/.test(c)) { bg = c; break; }
      }
      var rgb = (ink.match(/[\d.]+/g) || []).map(Number), light = rgb[0] + rgb[1] + rgb[2] > 384; // light text means a dark page
      if (!bg) bg = light ? "rgb(38,38,36)" : "rgb(255,255,255)";
      sel.style.colorScheme = light ? "dark" : "light";
      [].forEach.call(sel.options, function (o) { o.style.backgroundColor = bg; o.style.color = ink; });
      return sel;
    }
    // Every dropdown on the page, an extension's own included: paint it as it takes focus, before the list opens.
    panel.addEventListener("focusin", function (e) { if (e.target.tagName === "SELECT") themed(e.target); });
    function sw(on, disabled, label, onClick) {
      var b = el("button", "cdx-sw");
      b.setAttribute("role", "switch");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.setAttribute("aria-label", label);
      b.disabled = !!disabled;
      b.addEventListener("click", function () { onClick(!on); });
      return b;
    }
    function control(ext, spec) {
      var v = ext.values[spec.key];
      var commit = function (val) { change(call("setOption", ext.name, spec.key, val)); };
      if (spec.type === "switch") return sw(v === true, false, spec.label, commit);
      if (spec.type === "action") { // a button that calls the extension's own channel; it needs the extension loaded
        var ab = el("button", "cdx-btn", spec.button || spec.label), armed = false, timer = null, idle = spec.button || spec.label;
        ab.type = "button";
        ab.disabled = !(ext.enabled && ext.state === "ok" && !ext.pending);
        if (ab.disabled) ab.title = "Turn the extension on (and restart if asked) first";
        ab.addEventListener("click", function () {
          if (spec.confirm && !armed) { armed = true; ab.textContent = "Click again to confirm"; timer = setTimeout(function () { armed = false; ab.textContent = idle; }, 4000); return; }
          clearTimeout(timer); armed = false; ab.textContent = idle;
          window.cdx.invoke(ext.name, String(spec.channel)).then(function (r) { toast((r && r.message) || "Done"); }, function (e) { toast(msg(e), true); });
        });
        return ab;
      }
      if (spec.type === "choice") {
        var sel = el("select", "cdx-in");
        (spec.choices || []).forEach(function (c) {
          var val = c && typeof c === "object" ? c.value : c, text = c && typeof c === "object" ? (c.label || c.value) : c;
          var o = el("option", "", String(text)); o.value = String(val); o.selected = val === v; sel.appendChild(o);
        });
        sel.addEventListener("change", function () {
          var picked = (spec.choices || []).map(function (c) { return c && typeof c === "object" ? c.value : c; }).filter(function (c) { return String(c) === sel.value; })[0];
          commit(picked);
        });
        return themed(sel);
      }
      if (spec.type === "shortcut") {
        // Click the box and press the combo; Esc, Backspace or Delete clears it.
        var sc = el("input", "cdx-in cdx-sc");
        sc.type = "text"; sc.readOnly = true; sc.placeholder = "Set shortcut";
        sc.value = v == null ? "" : String(v);
        sc.addEventListener("keydown", function (e) {
          if (e.key === "Tab") return;
          e.preventDefault(); e.stopPropagation();
          if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { sc.blur(); return; }
          var k = e.code, name = /^Key[A-Z]$/.test(k) ? k.slice(3) : /^Digit\d$/.test(k) ? k.slice(5) : /^F\d+$/.test(k) ? k
            : /^Arrow/.test(k) ? k.slice(5) : { Space: "Space", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Delete: "Delete", Insert: "Insert", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Minus: "-", Equal: "=", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Backquote: "`" }[k];
          if (!name) return; // a bare modifier: keep waiting for the real key
          if (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d+$/.test(name)) { err.hidden = false; return; } // like the app: a key needs Ctrl, Alt or Super
          err.hidden = true;
          var combo = (e.ctrlKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + (e.metaKey ? "Super+" : "") + name;
          sc.value = combo; commit(combo);
        });
        var box = el("span", "cdx-scbox");
        var err = el("div", "cdx-scerr", "This key can\u2019t be a shortcut on its own. Press it together with a modifier key, like Ctrl.");
        err.hidden = true;
        sc.addEventListener("focus", function () { sc.placeholder = "Press keys\u2026"; });
        sc.addEventListener("blur", function () { err.hidden = true; sc.placeholder = "Set shortcut"; });
        var rowbox = el("span", "cdx-scrow");
        rowbox.appendChild(sc);
        box.appendChild(rowbox);
        box.appendChild(err);
        if (sc.value) {
          var x = el("button", "cdx-scx", "\u2715");
          x.type = "button"; x.title = "Clear shortcut"; x.setAttribute("aria-label", "Clear shortcut");
          x.addEventListener("click", function () { commit(""); });
          rowbox.appendChild(x);
        }
        return box;
      }
      if (spec.type === "textarea") {
        var ta = el("textarea", "cdx-in cdx-ta");
        ta.rows = 8;
        ta.value = v == null ? "" : String(v);
        ta.addEventListener("change", function () { commit(ta.value); });
        return ta;
      }
      var inp = el("input", "cdx-in");
      inp.type = spec.type === "number" ? "number" : "text";
      if (spec.min != null) inp.min = spec.min;
      if (spec.max != null) inp.max = spec.max;
      inp.value = v == null ? "" : String(v);
      inp.addEventListener("change", function () { commit(spec.type === "number" ? Number(inp.value) : inp.value); });
      return inp;
    }
    // ---- full-page layout: a list of extensions, and one page per extension ----
    var tab = "inst";
    function run(sha) {
      if (!typed.trim() || busy) return;
      busy = true; draw();
      call("preview", typed.trim(), sha).then(function (m) { busy = false; staged = m; draw(); }, function (e) { busy = false; draw(); toast(msg(e), true); });
    }
    function toggle(ext) {
      var t = sw(ext.enabled, ext.core, label(ext), function (on) {
        // Turning it on is the consent: say what it can do, with a few seconds to undo.
        if (on && ext.needsApproval) {
          change(call("setEnabled", ext.name, true, true));
          toast(ext.name + " can run code inside Claude: " + words(ext.kinds) + ".", false, { label: "Undo", fn: function () { change(call("setEnabled", ext.name, false)); } });
          return;
        }
        change(call("setEnabled", ext.name, on));
      });
      t.classList.add("cdx-tog");
      t.addEventListener("click", function (e) { e.stopPropagation(); });
      return t;
    }
    function sourceIcon(url) {
      var host = ""; try { host = new URL(url).hostname; } catch (e) {}
      if (host === "github.com") return [icon(GH_PATH, "", "0 0 16 16"), "GitHub"];
      if (host === "gitlab.com" || /^gitlab\./.test(host)) return [icon(GL_PATH, "", "0 0 24 24"), "GitLab"];
      return [icon(ICON_CODE), "source"];
    }
    function roundBtn(svg, tip, onClick) {
      var b = el("button", "cdx-round");
      b.title = tip; b.setAttribute("aria-label", tip);
      b.appendChild(svg);
      b.addEventListener("click", function (e) { e.stopPropagation(); onClick(); });
      return b;
    }
    function banners() {
      if (data.restartPending) {
        var banner = el("div", "cdx-banner");
        banner.appendChild(el("span", "", "Restart Claude to apply these changes."));
        var rb = el("button", "cdx-btn cdx-primary", "Restart now");
        rb.addEventListener("click", function () { call("relaunch"); });
        banner.appendChild(rb);
        panel.appendChild(banner);
      }
      if (data.guard) {
        var gd = el("div", "cdx-banner cdx-guard");
        gd.appendChild(el("span", "", "Claude did not finish starting " + data.guard.failedStarts + " times in a row, so " + data.guard.name + " was turned off. You can turn it on again below."));
        var gb = el("button", "cdx-btn", "Dismiss");
        gb.addEventListener("click", function () { change(call("dismissGuard")); });
        gd.appendChild(gb);
        panel.appendChild(gd);
      }
    }
    function stagedBanner() {
      var pv = el("div", "cdx-banner cdx-pv" + (staged.risky ? "" : " cdx-neutral"));
      var txt = el("div", "cdx-pvtxt");
      txt.appendChild(el("div", "cdx-name", staged.name + (staged.version ? " " + staged.version : "") + (staged.installed ? " (replaces " + staged.installed + ")" : "")));
      if (staged.description) txt.appendChild(el("div", "cdx-desc", staged.description));
      if (staged.notes) txt.appendChild(el("div", "cdx-desc", "What's new: " + staged.notes));
      if (staged.installed && staged.newKinds && staged.newKinds.length) txt.appendChild(el("div", "cdx-desc cdx-newkinds", "New in this version: " + words(staged.newKinds) + (staged.newRisky.length ? ". This version can run code that " + staged.installed + " could not." : ".")));
      txt.appendChild(el("div", "cdx-desc", "Contains: " + (words(staged.kinds) || "nothing runnable") + (staged.risky ? ". It can run code inside Claude: installing approves it, so turning it on needs no second prompt." : ".")));
      txt.appendChild(el("div", "cdx-desc", "From " + staged.source + " (sha256 " + staged.sha256.slice(0, 12) + ")"));
      pv.appendChild(txt);
      var yes2 = el("button", "cdx-btn cdx-primary", "Install"), no2 = el("button", "cdx-btn", "Cancel");
      yes2.addEventListener("click", function () {
        var id = staged.id; staged = null; typed = "";
        call("install", id).then(function () { toast("Installed. Turn it on in the list."); tab = "inst"; loadUpdates(true, function () { if (data) draw(); }); return refresh(); }, function (e) { toast(msg(e), true); refresh(); });
      });
      no2.addEventListener("click", function () { var id = staged.id; staged = null; call("discard", id); draw(); });
      pv.appendChild(yes2); pv.appendChild(no2);
      setTimeout(function () { pv.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 0);
      return pv;
    }
    function shown(ext) {
      var t = (label(ext) + " " + ext.name + " " + (ext.description || "") + " " + ext.tags.join(" ")).toLowerCase();
      if (query && t.indexOf(query.toLowerCase()) < 0) return false;
      if (tagFilter && ext.tags.indexOf(tagFilter) < 0) return false;
      if (filter === "on") return ext.enabled;
      if (filter === "off") return !ext.enabled;
      if (filter === "fav") return ext.favorite;
      if (filter === "user") return ext.origin === "user";
      if (filter === "bad") return ["failed", "blocked", "incompatible"].indexOf(ext.state) >= 0 || !!ext.health;
      return true;
    }
    function rowFor(ext) {
      var r = el("div", "cdx-lrow" + (ext.enabled ? "" : " cdx-off"));
      r.tabIndex = 0;
      r.setAttribute("role", "button");
      var open = function () { detail = ext.name; draw(); };
      r.addEventListener("click", open);
      r.addEventListener("keydown", function (e) { if (e.target === r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); } });
      var mid = el("div", "cdx-lmid");
      var top = el("div", "cdx-ltop");
      top.appendChild(el("span", "cdx-name", label(ext)));
      if (ext.favorite) top.appendChild(icon(ICON_STAR_FILLED, "cdx-favmark"));
      if (ext.state === "incompatible") top.appendChild(el("span", "cdx-tag cdx-st-incompatible", "not compatible"));
      else if (ext.state === "failed" || ext.health === "broken") top.appendChild(el("span", "cdx-tag cdx-st-failed", "not working"));
      else if (ext.health === "degraded") top.appendChild(el("span", "cdx-tag cdx-warn", "partly working"));
      if (ext.state === "blocked" || (ext.needsApproval && ext.enabled)) top.appendChild(el("span", "cdx-tag cdx-warn", "needs approval"));
      if (ext.pending) top.appendChild(el("span", "cdx-tag cdx-warn", "restart to apply"));
      if (updates[ext.name]) top.appendChild(el("span", "cdx-tag cdx-upd", updates[ext.name].version + " available"));
      if (deprecation(ext)) top.appendChild(el("span", "cdx-tag cdx-warn", "deprecated"));
      mid.appendChild(top);
      r.setAttribute("aria-label", [].map.call(top.querySelectorAll("span"), function (n) { return n.textContent; }).join(", ") + ": open settings");
      mid.appendChild(el("div", "cdx-ldesc", ext.description || "No description."));
      r.appendChild(mid);
      r.appendChild(toggle(ext));
      var ch = el("span", "cdx-chev"); ch.appendChild(icon(ICON_CHEVRON, "", "0 0 20 20")); r.appendChild(ch);
      return r;
    }
    function dropZone(on) {
      if (!on) { panel.ondragover = panel.ondragleave = panel.ondrop = null; return; }
      panel.ondragover = function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); panel.classList.add("cdx-drop"); } };
      panel.ondragleave = function (e) { if (e.target === panel) panel.classList.remove("cdx-drop"); };
      panel.ondrop = function (e) {
        e.preventDefault(); panel.classList.remove("cdx-drop");
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!f || busy || staged) return;
        if (!/\.zip$/i.test(f.name)) { toast("Drop a .zip file", true); return; }
        if (f.size > 20 * 1024 * 1024) { toast("zip is over 20 MB", true); return; }
        busy = true; draw();
        f.arrayBuffer().then(function (buf) { return call("previewData", f.name, buf); })
          .then(function (m) { busy = false; staged = m; draw(); }, function (err) { busy = false; draw(); toast(msg(err), true); });
      };
    }
    function listView() {
      dropZone(true);
      var head = el("div", "cdx-lhead");
      var ttl = el("div");
      ttl.appendChild(el("h1", "", "Extensions"));
      ttl.appendChild(el("div", "cdx-sub", "Add features to Claude. Each one can be turned off."));
      head.appendChild(ttl);
      var acts = el("div", "cdx-lacts");
      var zb = el("button", "cdx-btn", "Install from zip");
      zb.disabled = busy || !!staged;
      zb.addEventListener("click", function () { call("pickZip").then(function (f) { if (f) { typed = f; run(); } }, function (e) { toast(msg(e), true); }); });
      var ob = el("button", "cdx-btn", "Open folder");
      ob.addEventListener("click", function () { call("openFolder"); });
      acts.appendChild(zb); acts.appendChild(ob);
      head.appendChild(acts);
      panel.appendChild(head);
      banners();
      if (staged) panel.appendChild(stagedBanner());

      var user = data.extensions.filter(function (x) { return !x.core; });
      var tabs = el("div", "cdx-tabs");
      [["inst", "Installed (" + user.length + ")"], ["browse", "Browse"]].forEach(function (t) {
        var b = el("button", "cdx-tabb" + (tab === t[0] ? " cdx-on" : ""), t[1]);
        b.setAttribute("aria-pressed", String(tab === t[0]));
        b.addEventListener("click", function () { tab = t[0]; draw(); });
        tabs.appendChild(b);
      });
      panel.appendChild(tabs);

      if (tab === "browse") {
        if (market === null) loadMarket();
        var ins = el("div", "cdx-install");
        var inp = el("input", "cdx-in cdx-url");
        inp.placeholder = "GitHub repo URL, https .zip URL or full path of a .zip";
        inp.setAttribute("aria-label", "Extension to install");
        inp.value = typed;
        inp.addEventListener("input", function () { typed = inp.value; });
        var go = el("button", "cdx-btn", busy ? "Working..." : "Preview");
        go.disabled = busy || !!staged;
        go.addEventListener("click", function () { run(); });
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
        ins.appendChild(inp); ins.appendChild(go);
        panel.appendChild(ins);
        var cat = el("div", "cdx-lrows");
        var offered = Array.isArray(market) ? market.filter(function (x) { return !x.deprecated || x.installed; }) : [];
        if (market === "loading") cat.appendChild(empty("Loading the catalog..."));
        else if (marketErr) cat.appendChild(empty("Could not load the catalog", marketErr, "Try again", function () { loadMarket(); draw(); }));
        else if (!offered.length) cat.appendChild(empty("The catalog is empty", "You can still install from a URL or a zip."));
        else offered.forEach(function (x) {
          var r = el("div", "cdx-lrow cdx-static");
          var t = el("div", "cdx-lmid");
          var top = el("div", "cdx-ltop");
          top.appendChild(el("span", "cdx-name", label(x)));
          top.appendChild(el("span", "cdx-ver", (x.version || "") + (x.author ? " by " + x.author : "")));
          if (x.deprecated) top.appendChild(el("span", "cdx-tag cdx-warn", "deprecated"));
          t.appendChild(top);
          if (x.description) t.appendChild(el("div", "cdx-ldesc", x.description));
          var same = x.installed && x.installed === x.version;
          if (x.changelog && x.installed && !same && !x.bundled) t.appendChild(el("div", "cdx-ldesc", "New in " + x.version + ": " + x.changelog));
          if (x.details) {
            var full = el("div", "cdx-ldesc cdx-long", x.details);
            full.hidden = !more[x.name];
            var mb = el("button", "cdx-link", more[x.name] ? "Show less" : "Show more");
            mb.setAttribute("aria-expanded", String(!!more[x.name]));
            mb.setAttribute("aria-label", (more[x.name] ? "Show less about " : "Show more about ") + label(x));
            mb.addEventListener("click", function () { // in place, so focus and scroll stay put
              var open = (more[x.name] = full.hidden);
              full.hidden = !open;
              mb.textContent = open ? "Show less" : "Show more";
              mb.setAttribute("aria-expanded", String(open));
              mb.setAttribute("aria-label", (open ? "Show less about " : "Show more about ") + label(x));
            });
            t.appendChild(full);
            t.appendChild(mb);
          }
          r.appendChild(t);
          var bt = el("button", "cdx-btn", x.bundled ? "Built in" : same ? "Installed" : x.installed ? "Update" : "Install");
          bt.disabled = busy || !!staged || x.bundled || same;
          bt.addEventListener("click", function () { typed = x.url; run(x.sha256); });
          r.appendChild(bt);
          cat.appendChild(r);
        });
        panel.appendChild(cat);
      } else if (!user.length) {
        var none = el("div", "cdx-lrows");
        none.appendChild(empty("No extensions yet", "Add one from the catalog, a URL or a zip.", "Browse extensions", function () { tab = "browse"; draw(); }));
        panel.appendChild(none);
      } else {
        var bar = el("div", "cdx-bar");
        var q = el("input", "cdx-in cdx-search");
        q.placeholder = "Search installed extensions"; q.value = query; q.setAttribute("aria-label", q.placeholder);
        var fsel = el("select", "cdx-in");
        [["all", "All"], ["on", "On"], ["off", "Off"], ["fav", "Favorites"], ["user", "User installed"], ["bad", "Needs attention"]].forEach(function (o) {
          var op = el("option", "", o[1]); op.value = o[0]; op.selected = filter === o[0]; fsel.appendChild(op);
        });
        fsel.setAttribute("aria-label", "Show");
        themed(fsel);
        bar.appendChild(q); bar.appendChild(fsel);
        panel.appendChild(bar);
        var rowsBox = el("div", "cdx-lrows");
        panel.appendChild(rowsBox);
        var fill = function () {
          clear(rowsBox);
          var list = user.filter(shown);
          list.sort(function (a, b) { return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || label(a).localeCompare(label(b)); });
          if (!list.length) rowsBox.appendChild(empty("No extensions match"));
          list.forEach(function (ext) { rowsBox.appendChild(rowFor(ext)); });
        };
        q.addEventListener("input", function () { query = q.value; fill(); });
        fsel.addEventListener("change", function () { filter = fsel.value; fill(); });
        fill();
      }

      // ---- footer ----
      var builtIn = data.extensions.filter(function (x) { return x.core; });
      var tools = el("div", "cdx-meta cdx-tools");
      var lg = el("button", "cdx-link", "Open log");
      lg.addEventListener("click", function () { call("openLog"); });
      var dg = el("button", "cdx-link", "Copy diagnostics");
      dg.addEventListener("click", function () {
        call("diagnostics").then(function (t) { return navigator.clipboard.writeText(t); }).then(function () { toast("Diagnostics copied"); }, function () { toast("Could not copy", true); });
      });
      var anyOn = user.some(function (x) { return x.enabled; });
      var all = el("button", "cdx-link", confirmAll ? "Really turn all off?" : "Turn all off");
      all.disabled = !anyOn;
      all.addEventListener("click", function () {
        if (!confirmAll) { confirmAll = true; draw(); setTimeout(function () { if (confirmAll) { confirmAll = false; draw(); } }, 4000); return; }
        confirmAll = false; change(call("disableAll"));
      });
      tools.appendChild(lg); tools.appendChild(dg); tools.appendChild(all);
      panel.appendChild(tools);
      var tf = el("div", "cdx-meta cdx-tools");
      tf.appendChild(sw(!!data.trustFolder, false, "Trust my extensions folder", function (on) {
        call("setTrustFolder", on).then(function (r) { toast(on ? "Hand-copied extensions are trusted." + (r && r.restart ? " Restart to load blocked ones." : "") : "Approval is required again."); return refresh(); }, function (e) { toast(msg(e), true); refresh(); });
      }));
      tf.appendChild(el("span", "", "Trust my extensions folder: run hand-copied extensions without asking for approval (for development)."));
      panel.appendChild(tf);
      if (builtIn.length) panel.appendChild(el("div", "cdx-desc cdx-builtin", "Built in: " + builtIn.map(function (x) { return x.name + " " + (x.version || ""); }).join(", ") + ". These stay on."));
    }

    // One page per extension: what it is, its state, its settings (and its own settings UI, when it has one).
    function page(ext) {
      dropZone(false);
      var crumb = el("button", "cdx-crumb");
      crumb.appendChild(el("span", "", "Extensions"));
      crumb.appendChild(el("span", "cdx-crumbsep", "/"));
      crumb.appendChild(el("span", "cdx-crumbcur", label(ext)));
      crumb.addEventListener("click", function () { detail = null; removing = null; draw(); });
      panel.appendChild(crumb);
      banners();

      var head = el("div", "cdx-phead");
      var ttl = el("div");
      var hh = el("h1", "", label(ext));
      ttl.appendChild(hh);
      var meta = [];
      if (ext.version) meta.push("v" + ext.version);
      if (ext.origin === "user") meta.push("user installed");
      ext.tags.forEach(function (t) { meta.push(t); });
      ttl.appendChild(el("div", "cdx-sub", meta.join("  \u00b7  ")));
      head.appendChild(ttl);
      var hacts = el("div", "cdx-macts");
      hacts.appendChild(roundBtn(icon(ext.favorite ? ICON_STAR_FILLED : ICON_STAR, ext.favorite ? "cdx-fav-on" : ""), "Favorite - pins it to the top of the list", function () { change(call("setFavorite", ext.name, !ext.favorite)); }));
      if (ext.repository) {
        var si = sourceIcon(ext.repository);
        hacts.appendChild(roundBtn(si[0], "View source code" + (si[1] === "source" ? "" : " on " + si[1]), function () { call("openSource", ext.name).catch(function (e) { toast(msg(e), true); }); }));
      }
      hacts.appendChild(toggle(ext));
      head.appendChild(hacts);
      panel.appendChild(head);
      panel.appendChild(el("div", "cdx-pdesc cdx-long", ext.details || ext.description || "No description."));
      if (ext.authors && ext.authors.length) panel.appendChild(el("div", "cdx-sub", "By " + ext.authors.join(", ")));

      if (deprecation(ext)) {
        var old = el("div", "cdx-banner"), why = el("div", "cdx-pvtxt");
        why.appendChild(el("div", "cdx-st-title", "Deprecated"));
        why.appendChild(el("div", "cdx-desc cdx-long", deprecation(ext)));
        old.appendChild(why);
        panel.appendChild(old);
      }
      if (ext.pending) panel.appendChild(el("div", "cdx-banner", "Restart Claude to apply this change."));
      if (ext.state === "blocked") {
        var ask = el("div", "cdx-banner cdx-inask");
        ask.appendChild(el("span", "", "This version can do more than you approved before. It has " + words(ext.kinds) + ". Only approve it if you trust where it came from."));
        var yes = el("button", "cdx-btn cdx-primary", "Approve"), no = el("button", "cdx-btn", "Turn off");
        yes.addEventListener("click", function () { change(call("setEnabled", ext.name, true, true)); });
        no.addEventListener("click", function () { change(call("setEnabled", ext.name, false)); });
        ask.appendChild(yes); ask.appendChild(no);
        panel.appendChild(ask);
      }
      if (ext.error && ext.state !== "blocked") { // blocked has its own card above
        var soft = ext.health === "degraded" && ext.state !== "failed";
        var bad = el("div", "cdx-banner" + (soft ? "" : " cdx-bad"));
        var said = el("div", "cdx-pvtxt");
        said.appendChild(el("div", "cdx-st-title", ext.state === "incompatible" ? "Not compatible" : soft ? "Partly working" : "Not working"));
        said.appendChild(el("div", "cdx-desc cdx-perr", ext.error));
        bad.appendChild(said);
        var cp = el("button", "cdx-btn", "Copy details");
        cp.addEventListener("click", function () {
          var txt = ext.name + " " + (ext.version || "") + " (" + ext.origin + ") on Claude " + ext.appVersion + "\nstate: " + ext.state + "\n" + ext.error;
          navigator.clipboard.writeText(txt).then(function () { toast("Copied"); }, function () { toast("Could not copy", true); });
        });
        bad.appendChild(cp);
        panel.appendChild(bad);
      }
      if (updates[ext.name]) {
        var u = updates[ext.name], ur = el("div", "cdx-banner cdx-inask");
        var ut = el("div", "cdx-pvtxt");
        ut.appendChild(el("div", "cdx-name", "Update to " + u.version));
        if (u.changelog) ut.appendChild(el("div", "cdx-desc", u.changelog));
        ur.appendChild(ut);
        var ub = el("button", "cdx-btn cdx-primary", "Update");
        ub.disabled = busy || !!staged;
        ub.addEventListener("click", function () { detail = null; tab = "browse"; typed = u.url; run(u.sha256); });
        ur.appendChild(ub);
        panel.appendChild(ur);
      }

      // The extension's own settings UI, when its page script registered one (window.__cdxSettingsPages[name]).
      var custom = window.__cdxSettingsPages && window.__cdxSettingsPages[ext.name];
      if (typeof custom === "function" && ext.enabled && ext.state === "ok" && !ext.pending) {
        var slot = el("div", "cdx-slot");
        try {
          custom(slot, { ext: ext, toast: toast, invoke: function () { return window.cdx.invoke.apply(window.cdx, [ext.name].concat([].slice.call(arguments))); } });
        } catch (e) { slot.appendChild(el("div", "cdx-err", "This extension's settings could not be drawn: " + msg(e))); }
        panel.appendChild(slot);
      }

      panel.appendChild(el("h2", "cdx-h2", "Settings"));
      if (!ext.settings.length && !(typeof custom === "function" && ext.enabled)) panel.appendChild(el("div", "cdx-desc cdx-nosets", "There are no settings for this extension."));
      else if (!ext.enabled && ext.settings.length) panel.appendChild(el("div", "cdx-desc cdx-nosets", "Changes apply when you turn it on."));
      function named(spec) {
        var c = control(ext, spec), field = c.matches("input,select,textarea") ? c : c.querySelector("input");
        if (field) field.setAttribute("aria-label", spec.label || spec.key);
        return c;
      }
      var hosts = ext.settings.filter(function (s) { return !s.with; }).map(function (s) { return s.key; });
      ext.settings.forEach(function (spec) {
        if (hosts.indexOf(spec.with) >= 0) return;
        var r = el("div", spec.type === "textarea" ? "cdx-set cdx-set-wide" : "cdx-set");
        var lab = el("div", "cdx-setlab");
        lab.appendChild(el("div", "cdx-setname", spec.label || spec.key));
        if (spec.help) lab.appendChild(el("div", "cdx-desc", spec.help));
        r.appendChild(lab);
        var ctls = el("div", "cdx-ctls");
        ctls.appendChild(named(spec));
        ext.settings.forEach(function (other) {
          if (other.with !== spec.key) return;
          var c = named(other);
          c.title = other.help || other.label || other.key;
          ctls.appendChild(c);
        });
        r.appendChild(ctls);
        panel.appendChild(r);
      });
      var manage = el("div", "cdx-meta cdx-manage");
      if (ext.settings.length && ext.hasSaved) {
        var rs = el("button", "cdx-link", "Reset to defaults");
        rs.addEventListener("click", function () { change(call("resetOptions", ext.name)); });
        manage.appendChild(rs);
      }
      if (ext.origin === "user") {
        var rv = el("button", "cdx-link", "Show in folder");
        rv.addEventListener("click", function () { call("reveal", ext.name); });
        manage.appendChild(rv);
        var un = el("button", "cdx-link cdx-danger", "Uninstall");
        un.addEventListener("click", function () { removing = ext.name; draw(); });
        manage.appendChild(un);
      }
      if (manage.childNodes.length) panel.appendChild(manage);
      if (removing === ext.name) {
        var rm = el("div", "cdx-banner cdx-inask");
        rm.appendChild(el("span", "", "Remove " + ext.name + " and its saved settings? This deletes its folder."));
        var rmy = el("button", "cdx-btn cdx-danger", "Remove"), rmn = el("button", "cdx-btn", "Cancel");
        rmy.addEventListener("click", function () { removing = null; detail = null; change(call("uninstall", ext.name)); });
        rmn.addEventListener("click", function () { removing = null; draw(); });
        rm.appendChild(rmy); rm.appendChild(rmn);
        panel.appendChild(rm);
      }
    }

    function draw() {
      clear(panel);
      var cur = detail && data.extensions.filter(function (x) { return x.name === detail; })[0];
      if (detail && !cur) detail = null;
      if (cur) page(cur); else listView();
    }
    window.addEventListener("cdx-settings-pages", function () { if (panel.isConnected && data && detail) draw(); });
    clear(panel);
    panel.appendChild(el("h1", "", "Extensions"));
    panel.appendChild(empty("Loading..."));
    refresh();
    loadUpdates(false, function () { if (data) draw(); });
  }


  function applyAttrs(node, map) {
    Object.keys(map).forEach(function (k) { node.setAttribute(k, map[k]); });
  }

  function shapeNode(spec) {
    var node = document.createElementNS(SVG_NS, spec[0]);
    applyAttrs(node, spec[1]);
    applyAttrs(node, spec[2]);
    return node;
  }

  // Our glyph, sized in the box upstream gave the row: 1em square inside the
  // icon font's own 1em flex box, so it comes out at the row's font-size (20px
  // in the capture) and in the row's color, exactly like the ligature character
  // it replaces.
  function iconSvg(shapes) {
    var svg = document.createElementNS(SVG_NS, "svg");
    applyAttrs(svg, {
      width: "1em", height: "1em", viewBox: "0 0 24 24",
      fill: "currentColor", "aria-hidden": "true", focusable: "false"
    });
    for (var i = 0; i < shapes.length; i++) svg.appendChild(shapeNode(shapes[i]));
    return svg;
  }

  // Upstream's icon box is kept and only its CONTENT becomes ours: the box holds
  // the font-size, the color class and the flex centering we want to inherit,
  // and its text is a ligature character that must go or it renders next to our
  // glyph.
  function paintIconBox(box, shapes) {
    clear(box);
    box.appendChild(iconSvg(shapes));
  }

  // Should upstream ever go back to a real <svg> icon, repaint it in place: the
  // element itself is left alone (its class and its rendered size are upstream's,
  // and that is the whole point), only its children are replaced. viewBox is the
  // one exception - our coordinates are 24x24, so a different box has to be
  // corrected or the glyph is cropped.
  function paintSvgIcon(svg, shapes) {
    clear(svg);
    if ((svg.getAttribute("viewBox") || "") !== "0 0 24 24") {
      svg.setAttribute("viewBox", "0 0 24 24");
    }
    for (var i = 0; i < shapes.length; i++) svg.appendChild(shapeNode(shapes[i]));
  }

  // --- item cloning --------------------------------------------------------

  // Reuse a real nav row so our items inherit upstream styling without ever
  // naming one of its classes. cloneNode does not copy React's per-node props,
  // so the clone carries no upstream behavior - which is exactly what we want,
  // our own listener is attached afterwards.
  //
  // Returns both halves of the row: the CELL is what a list holds, the CONTROL
  // is what gets clicked and what carries the selected look.
  function makeItem(template, text, shapes) {
    var cell = template.cloneNode(true);
    stripState(cell);
    cell.classList.add("cdbx-item");

    var control = controlIn(cell) || cell;
    control.classList.add("cdbx-item-btn");

    // The icon: upstream's font box if there is one, else a real svg, else
    // nothing but a logged line - a row without a glyph still works.
    var keep = control.querySelector(ICON_SEL);
    if (keep) {
      paintIconBox(keep, shapes);
    } else {
      keep = control.querySelector("svg");
      if (keep) paintSvgIcon(keep, shapes);
    }
    if (!keep) {
      diag("no-icon", "[ExtraSettings] the upstream nav row carries no " + ICON_SEL +
        " icon box and no <svg> - Extra items render without a glyph");
    }
    // A trailing chevron, a second glyph or a bitmap belongs to the row we
    // copied, not to ours, and none of them can be repainted: they go.
    var extra = control.querySelectorAll(ICON_SEL + ",img,picture,svg");
    for (var i = 0; i < extra.length; i++) {
      if (keep && (extra[i] === keep || keep.contains(extra[i]))) continue;
      extra[i].remove();
    }

    setLabel(control, text, keep);
    if (control.tagName !== "BUTTON") {
      // A cloned <a> has had its href stripped, so it is neither focusable nor
      // keyboard-activatable on its own.
      control.setAttribute("role", "button");
      control.setAttribute("tabindex", "0");
    }
    return { cell: cell, control: control };
  }

  // One clone per NAV_ITEMS entry, each carrying the kind that picks its panel.
  function makeItems(template) {
    return NAV_ITEMS.map(function (spec) {
      var item = makeItem(template, spec.label, spec.icon);
      // Only the rows whose label had to be shortened carry one: a tooltip that
      // repeats the label it is on is noise.
      if (spec.tooltip) item.control.setAttribute("title", spec.tooltip);
      item.kind = spec.kind;
      return item;
    });
  }

  // The label element, found SEMANTICALLY: the element inside the row that is
  // not the icon box and does not contain it. Writing into the "first text node"
  // instead lands the word INSIDE the icon-font span, where it renders through
  // the Anthropicons stack while the real label span stays empty - the exact bug
  // this file was refitted for (see claude-desktop-extra's baseline/SETTINGS_NAV_CAPTURE.md).
  function labelSlot(control, icon) {
    var best = null;
    var bestScore = 0;
    var all = control.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (node.namespaceURI === SVG_NS) continue;
      if (icon && (node === icon || icon.contains(node) || node.contains(icon))) continue;
      if (node.matches(ICON_SEL)) continue;
      if (node.querySelector(ICON_SEL + ",svg,img,picture")) continue;
      // A leaf that already held text is the label; the class hints only break
      // ties, so upstream renaming them costs nothing.
      var score = 1;
      if (!node.children.length) score += 4;
      if ((node.textContent || "").trim()) score += 2;
      if (/(^|\s)(truncate|flex-1|min-w-0)(\s|$)/.test(node.getAttribute("class") || "")) score += 3;
      if (score > bestScore) { bestScore = score; best = node; }
    }
    return best;
  }

  // Our label replaces the cloned one; every other text the row carried (a
  // badge, a description we have no text for) is blanked rather than left to
  // claim it came from us.
  function setLabel(control, text, icon) {
    var slot = labelSlot(control, icon);
    var walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, null);
    var texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (var i = 0; i < texts.length; i++) {
      if (icon && icon.contains(texts[i])) continue;
      texts[i].nodeValue = "";
    }
    if (slot) {
      slot.textContent = text;
      return true;
    }
    control.appendChild(document.createTextNode(text));
    return false;
  }

  // --- group building ------------------------------------------------------

  // A group header is a DIRECT CHILD of the scroll container that carries a
  // short piece of text and no nav row at all - upstream has no per-group
  // wrapper, so headers and lists are plain alternating siblings and a header is
  // recognisable by what it does NOT contain.
  function isGroupHeader(kid) {
    if (!kid || kid.nodeType !== 1) return false;
    if (isList(kid) || isControl(kid) || isOurs(kid)) return false;
    if (kid.querySelector(CONTROL_SEL)) return false;
    var text = (kid.textContent || "").trim();
    return !!text && text.length <= 40;
  }

  // The insertion anchor: the header our own header and list go immediately in
  // front of, and the header we clone. Three tiers, weakest assumption last.
  //
  // The label tier is first because it is exact - it names the group we want
  // rather than deducing it - and it keeps working if upstream ever drops its
  // test ids. It only works in English, so the two structural tiers behind it
  // carry every other locale. Their `label` is a TOKEN, never the header's own
  // text: that text is translated page content and must not reach a log line.
  function findAnchor(container) {
    var kids = container.children;
    var i;

    // Tier 1 - a group header we know by name.
    for (var g = 0; g < GROUP_LABELS.length; g++) {
      for (i = 0; i < kids.length; i++) {
        if (!isGroupHeader(kids[i])) continue;
        if ((kids[i].textContent || "").trim().toLowerCase() !== GROUP_LABELS[g]) continue;
        return { header: kids[i], label: GROUP_LABELS[g], tier: "label" };
      }
    }

    // Tier 2 - the header that follows the first marked group. On the desktop
    // build that is the desktop-only group's header, i.e. the very same place
    // tier 1 puts us, in any language.
    var marked = container.querySelector(ROW_TESTID_SEL);
    if (marked) {
      var kid = marked;
      var depth = 0;
      while (kid && kid.parentElement !== container && depth++ < 8) kid = kid.parentElement;
      if (kid && kid.parentElement === container && isList(kid) &&
          isGroupHeader(kid.nextElementSibling)) {
        return { header: kid.nextElementSibling, label: "#structure", tier: "structure" };
      }
    }

    // Tier 3 - the last header that is actually followed by a list. Skipping the
    // headers with no list of their own is what keeps us out of the organization
    // section, whose header is followed by a bare link.
    var last = null;
    for (i = 0; i < kids.length; i++) {
      if (!isGroupHeader(kids[i])) continue;
      var next = kids[i].nextElementSibling;
      if (!isList(next) || isOurs(next)) continue;
      last = kids[i];
    }
    if (last) return { header: last, label: "#last-group", tier: "last-group" };

    return null;
  }

  function hasChildWithSameText(node) {
    var text = (node.textContent || "").trim();
    for (var i = 0; i < node.children.length; i++) {
      if ((node.children[i].textContent || "").trim() === text) return true;
    }
    return false;
  }

  // Where the header's text lives: the header element itself, or the innermost
  // descendant that carries all of it. Putting our word there keeps whatever
  // classes upstream gave that element.
  function textSlot(header) {
    var text = (header.textContent || "").trim();
    var node = header;
    var depth = 0;
    while (depth++ < 4) {
      var hit = null;
      for (var i = 0; i < node.children.length; i++) {
        if ((node.children[i].textContent || "").trim() === text) { hit = node.children[i]; break; }
      }
      if (!hit) break;
      node = hit;
    }
    return node;
  }

  // Our group is TWO SIBLINGS, mirroring upstream: a clone of a real group header
  // (only its text becomes "Extra", on an inner span so our rainbow gradient does
  // not disturb upstream's own size and spacing) and a clone of a real group list
  // holding our two cloned rows. The list is cloned SHALLOW: it keeps every class
  // and no upstream row comes along.
  function buildGroup(anchor, list, template) {
    var header = anchor.header.cloneNode(true);
    stripState(header);
    var slot = textSlot(header);
    clear(slot);
    if (slot !== header) {
      var walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT, null);
      var texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      for (var t = 0; t < texts.length; t++) texts[t].nodeValue = "";
    }
    slot.appendChild(el("span", "cdbx-navgroup", "Extensions"));
    header.classList.add("cdbx-group", "cdbx-navhdr");

    var ourList = list.cloneNode(false);
    stripState(ourList);
    ourList.classList.add("cdbx-group", "cdbx-navlist");

    var items = makeItems(template);
    for (var i = 0; i < items.length; i++) ourList.appendChild(items[i].cell);

    return {
      header: header, list: ourList, items: items,
      label: anchor.label, fallback: false
    };
  }

  function lastList(container) {
    var found = null;
    for (var i = 0; i < container.children.length; i++) {
      var kid = container.children[i];
      if (isList(kid) && !isOurs(kid)) found = kid;
    }
    return found;
  }

  // Fallback rendering: no group header to anchor on, so the frame is ours -
  // cdbx-navgroup-fb carries the size and spacing upstream would have given it.
  // The rows are still real clones, and whatever the host turns out to be we
  // append a VALID child to it: an <li> divider inside a list, a <div> only
  // inside a non-list. A <div> in a <ul> is what the previous fallback produced,
  // and it is what made the injection misrender.
  function fabricateGroup(container, list, template) {
    var items = makeItems(template);
    var host = list && template.tagName === "LI" ? list : container;
    var header = document.createElement(isList(host) ? "li" : "div");
    header.className = "cdbx-group cdbx-navgroup-fb";
    header.appendChild(el("span", "cdbx-navgroup", "Extensions"));
    host.appendChild(header);
    for (var i = 0; i < items.length; i++) host.appendChild(items[i].cell);
    return {
      header: header, list: null, items: items,
      label: "", fallback: true, host: host
    };
  }

  // --- selection state -----------------------------------------------------

  // Upstream marks the selected row with extra classes and/or an attribute - in
  // the capture, aria-current="page" on the BUTTON plus a swap of colour classes.
  // The difference is discovered at runtime by comparing every row against the
  // class shape most of them share, so our item can borrow the real pill instead
  // of an imitation of it. Returns the node plus the exact two-way diff.
  function findSelected(rows) {
    var counts = {};
    var base = null;
    var bestN = 0;
    var candidates = [];
    for (var i = 0; i < rows.length; i++) {
      if (isOurs(rows[i])) continue;
      candidates.push(rows[i]);
      var key = classesOf(rows[i]).sort().join(" ");
      counts[key] = (counts[key] || 0) + 1;
      if (counts[key] > bestN) { bestN = counts[key]; base = key; }
    }
    if (base === null || candidates.length < 2) return null;
    var baseClasses = base ? base.split(" ") : [];

    var attrHit = null;
    var odd = [];
    for (var j = 0; j < candidates.length; j++) {
      var row = candidates[j];
      var mine = classesOf(row);
      var add = mine.filter(function (c) { return baseClasses.indexOf(c) < 0; });
      var drop = baseClasses.filter(function (c) { return mine.indexOf(c) < 0; });
      var attrs = [];
      for (var a = 0; a < SEL_ATTRS.length; a++) {
        var v = row.getAttribute(SEL_ATTRS[a]);
        if (v && v !== "false" && v !== "inactive") attrs.push({ name: SEL_ATTRS[a], value: v });
      }
      var hit = { node: row, add: add, drop: drop, attrs: attrs };
      if (attrs.length && !attrHit) attrHit = hit;
      if (add.length || drop.length) odd.push(hit);
    }
    // An attribute is unambiguous. A class diff is only trusted when EXACTLY one
    // row deviates from the shared shape: with several deviating rows the diff
    // could just as well be a badge, and borrowing it would be a wrong pill.
    if (attrHit) return attrHit;
    return odd.length === 1 ? odd[0] : null;
  }

  // --- one-time DOM shape diagnostic ---------------------------------------

  // Tag names and class COUNTS only, never a class name and never page text:
  // ground truth for the next refit when the remote SPA changes shape. Compare it
  // against claude-desktop-extra's baseline/SETTINGS_NAV_CAPTURE.md, which is the shape this file fits.
  function shapeOf(node, depth) {
    if (!node || node.nodeType !== 1) return "?";
    var tag = (node.namespaceURI === SVG_NS ? node.nodeName : node.tagName).toLowerCase();
    var out = tag + "." + node.classList.length;
    if (depth > 0 && node.children.length) {
      var parts = [];
      var n = Math.min(node.children.length, 4);
      for (var i = 0; i < n; i++) parts.push(shapeOf(node.children[i], depth - 1));
      if (node.children.length > n) parts.push("+" + (node.children.length - n));
      out += "(" + parts.join(",") + ")";
    }
    return out;
  }

  // --- toast ---------------------------------------------------------------

  var toastNode = null;
  var toastTimer = null;
  function toast(message, bad, action) { // action: {label, fn} adds an Undo-style button
    if (!toastNode) {
      toastNode = el("div", "cdbx-toast");
      toastNode.setAttribute("role", "status");
      document.body.appendChild(toastNode);
    }
    toastNode.textContent = message;
    if (action) {
      var ab = el("button", "cdx-link", action.label);
      ab.style.cssText = "margin-left:10px;font-weight:600";
      ab.addEventListener("click", function () { toastNode.className = "cdbx-toast"; action.fn(); });
      toastNode.appendChild(ab);
    }
    toastNode.className = "cdbx-toast cdbx-toast-on" + (bad ? " cdbx-toast-bad" : "");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastNode.className = "cdbx-toast";
    }, bad ? 6000 : action ? 7000 : 2600);
  }

  function failed(result) {
    return !result || result.ok !== true;
  }

  // --- the modal's own surface color ---------------------------------------
  //
  // Everything else in this panel inherits (text from the modal, surfaces mixed
  // out of currentColor), but a <select> cannot: Chromium paints its DROPDOWN
  // POPUP with the select's own background-color and color, and a popup is not
  // composited over the page. With the translucent background the rest of the
  // panel uses, the popup came out white with our inherited white text on it.
  //
  // So resolve the real surface once per mount and hand it to the stylesheet:
  // the first ancestor with an opaque background is the modal's own layer, and
  // the panel's computed color is the ink. color-scheme then tells Chromium how
  // to paint the popup's own chrome (and the scrollbars, and the number-input
  // spinners) instead of assuming a white page.

  function rgbParts(color) {
    var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/i.exec(color || "");
    if (!m) return null;
    return {
      r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]),
      a: m[4] === undefined ? 1 : parseFloat(m[4])
    };
  }

  // Rec. 601 is plenty for a light/dark decision and needs no gamma work.
  function isDark(color) {
    var p = rgbParts(color);
    if (!p) return true;
    return (p.r * 0.299 + p.g * 0.587 + p.b * 0.114) < 128;
  }

  function paintSurface(panel) {
    var node = panel;
    var surface = "";
    var depth = 0;
    while (node && depth++ < 14) {
      var bg = "";
      try { bg = getComputedStyle(node).backgroundColor; } catch (e) {}
      var p = rgbParts(bg);
      // A nearly-transparent layer is not the surface the popup would sit on.
      if (p && p.a >= 0.95) { surface = "rgb(" + p.r + "," + p.g + "," + p.b + ")"; break; }
      node = node.parentElement;
    }
    var ink = "";
    try { ink = getComputedStyle(panel).color; } catch (e2) {}
    if (surface) panel.style.setProperty("--cdbx-surface", surface);
    if (ink) panel.style.setProperty("--cdbx-ink", ink);
    // With no opaque ancestor to measure, the ink still says which side we are on.
    panel.style.colorScheme = isDark(surface || (ink && !isDark(ink) ? "rgb(0,0,0)" : "rgb(255,255,255)"))
      ? "dark" : "light";
  }

  // --- file links ----------------------------------------------------------
  // Every panel ends in the files it wrote, and those are clickable: the path
  // opens in the desktop's default handler, the folder button shows it in the
  // file manager. The page passes a LOCATION NAME, never a path - the main side
  // owns the mapping, so nothing here can ask the desktop to open something else.
  var mounted = null;

  // Give the borrowed selection state back: our item drops what it took and the
  // upstream row that was selected when the user came to Extra gets it back. Both
  // sides are guarded - React may have replaced either node in the meantime.
  function releaseSelection() {
    var s = mounted && mounted.selection;
    if (!s) return;
    mounted.selection = null;
    if (s.fallback) {
      s.item.classList.remove("cdbx-sel-fb");
      return;
    }
    s.add.forEach(function (c) { s.item.classList.remove(c); });
    s.drop.forEach(function (c) { s.item.classList.add(c); });
    s.attrs.forEach(function (a) { s.item.removeAttribute(a.name); });
    if (s.node && s.node.isConnected) {
      s.add.forEach(function (c) { s.node.classList.add(c); });
      s.drop.forEach(function (c) { s.node.classList.remove(c); });
      s.attrs.forEach(function (a) { s.node.setAttribute(a.name, a.value); });
    }
  }

  // Take the real selected look over to our item. The look lives on the row's
  // CONTROL (the button), which is what `item` is here. Without a computable diff
  // we do NOT invent a pill - a subtle outline of our own says "this one" without
  // pretending to be upstream's.
  function selectOurs(item) {
    releaseSelection();
    if (!mounted) return;
    // Re-scan every group: the row selected right now may well live in a group
    // other than the one findNav measured, and React may have replaced nodes.
    var rows = mounted.rows;
    if (mounted.container && mounted.container.isConnected) {
      var wide = selectionRows(mounted.container, mounted.rowTag);
      if (wide.length < 2) wide = selectionRows(mounted.container, null);
      // The re-scan only replaces what we know if it is no narrower - and the
      // comparison has to be like for like. `wide` holds rows of the major tag
      // only, on purpose: a differently shaped row (the organization link) would
      // otherwise read as a second deviation and make the diff ambiguous. So it
      // is measured against the rows of that same tag, not against every row.
      var sameTag = 0;
      for (var r = 0; r < rows.length; r++) {
        if (rows[r].tagName === mounted.rowTag) sameTag++;
      }
      if (wide.length >= sameTag) rows = wide;
    }
    var hit = findSelected(rows);
    if (!hit || (!hit.add.length && !hit.drop.length && !hit.attrs.length)) {
      diag("no-seldiff", "[ExtraSettings] no selected-row class diff could be computed in this nav - " +
        "Extra marks its active item with its own outline");
      item.classList.add("cdbx-sel-fb");
      mounted.selection = { fallback: true, item: item };
      return;
    }
    hit.add.forEach(function (c) { item.classList.add(c); hit.node.classList.remove(c); });
    hit.drop.forEach(function (c) { item.classList.remove(c); hit.node.classList.add(c); });
    hit.attrs.forEach(function (a) { item.setAttribute(a.name, a.value); hit.node.removeAttribute(a.name); });
    mounted.selection = {
      fallback: false, item: item, node: hit.node,
      add: hit.add, drop: hit.drop, attrs: hit.attrs
    };
  }

  function restoreUpstream() {
    if (!mounted) return;
    if (mounted.panel) mounted.panel.remove();
    if (mounted.pane && mounted.pane.isConnected) {
      mounted.pane.style.display = mounted.paneDisplay;
    }
    mounted.panel = null;
    mounted.pane = null;
    releaseSelection();
  }

  function show(kind, item, target) {
    if (!mounted) return;
    var pane = mounted.panel
      ? mounted.pane
      : findPane(mounted.dialog, mounted.container, mounted.rows);
    if (!pane) {
      diag("no-pane", "[ExtraSettings] found the settings nav but no content pane to take over - Extra is inert in this modal");
      toast("Claude's Settings layout has changed, so the Extensions page cannot open. Check for an update.", true);
      return;
    }
    if (!mounted.panel) {
      mounted.pane = pane;
      mounted.paneDisplay = pane.style.display;
      pane.style.display = "none";
      mounted.panel = el("div", "cdbx-panel");
      // A click on a headline label replays the quick sheen sweep; nothing else.
      mounted.panel.addEventListener("click", function (ev) {
        var t = ev.target;
        var h = t && t.closest ? t.closest(".cdbx-sec-h") : null;
        if (!h || !mounted.panel.contains(h) || (t.closest(".cdbx-sec-n, button, input, select, a"))) return;
        h.classList.remove("cdbx-sheen-play");
        void h.offsetWidth;
        h.classList.add("cdbx-sheen-play");
        h.addEventListener("animationend", function done() {
          h.classList.remove("cdbx-sheen-play");
          h.removeEventListener("animationend", done);
        });
      });
      pane.parentElement.insertBefore(mounted.panel, pane.nextSibling);
      // Only possible once the panel is IN the document: it measures the modal.
      paintSurface(mounted.panel);
    }
    selectOurs(item.control);
    var render = renderExtensions;
    render(mounted.panel, target);
    if (!target) mounted.panel.scrollTop = 0;
  }

  // Layout seen on claude.ai 2026-12-20: the nav container alternates <ul> lists and empty divider <div>s
  // (border-t), with no group header text. Our group is one more divider plus one more list, cloned from them.
  function dividerGroup(container, template) {
    var div = null, last = null;
    for (var i = 0; i < container.children.length; i++) {
      var kid = container.children[i];
      if (isOurs(kid)) continue;
      if (isList(kid)) last = kid;
      else if (kid.tagName === "DIV" && !kid.children.length && !(kid.textContent || "").trim() &&
        last && isList(kid.nextElementSibling)) div = kid;
    }
    if (!div || !last) return null;
    var header = div.cloneNode(true);
    stripState(header);
    header.classList.add("cdbx-group", "cdbx-navhdr");
    var ourList = last.cloneNode(false);
    stripState(ourList);
    ourList.classList.add("cdbx-group", "cdbx-navlist");
    var items = makeItems(template);
    for (var j = 0; j < items.length; j++) ourList.appendChild(items[j].cell);
    container.appendChild(header);
    container.appendChild(ourList);
    return { header: header, list: ourList, items: items, label: "#dividers", fallback: false };
  }

  function install(dialog) {
    var found = findNav(dialog);
    if (!found.ok) {
      // Silent for dialogs that were never the settings modal (confirmations,
      // share sheets); one line only when it did look like settings.
      if (found.leaves > 0) {
        diag("no-nav", "[ExtraSettings] a dialog with " + found.leaves +
          " settings-like nav labels appeared but only " + (found.rows || 0) +
          " of them resolved to a nav row, so no container could be identified - " +
          "Extra not added; refit against claude-desktop-extra's baseline/SETTINGS_NAV_CAPTURE.md");
      }
      return false;
    }
    var container = found.container;

    // A previous mount may have left orphans behind if React recycled the
    // container without our items' listeners.
    var stale = dialog.querySelectorAll(".cdbx-group,.cdbx-item");
    for (var s = 0; s < stale.length; s++) stale[s].remove();

    var rowTag = majorTag(found.rows);
    var selected = findSelected(selectionRows(container, rowTag));
    var anchor = findAnchor(container);
    // The group's own list, so header and rows come from the SAME group; the
    // biggest list is the fallback when that group has none (the bare-link shape).
    var list = anchor && isList(anchor.header.nextElementSibling)
      ? anchor.header.nextElementSibling
      : found.primaryList;
    var template = pickTemplate(list, found.rows, selected && selected.node);
    if (!template) {
      diag("no-template", "[ExtraSettings] the settings nav offers no row to clone - Extra not added");
      return false;
    }
    shapeDiag(container, anchor, list, template, found.rows.length, found.via);

    // PRIMARY: two siblings before the anchor header, exactly as upstream lays
    // its own groups out. Both must live at the container's level or the pair
    // would end up split.
    var built = null;
    if (anchor && list &&
        anchor.header.parentElement === container && list.parentElement === container) {
      built = buildGroup(anchor, list, template);
      container.insertBefore(built.header, anchor.header);
      container.insertBefore(built.list, anchor.header);
    } else if ((built = dividerGroup(container, template))) {
      diag("dividers", "[cdx-settings] nav groups are separated by divider lines with no header: added a divider and a list");
    } else {
      diag("fabricated", "[ExtraSettings] no group header to insert next to (" +
        (anchor ? "its list is not a sibling of the header" :
          "neither a known group header text nor a group header shape in the nav") +
        ") - Extra appends its rows behind a divider instead");
      built = fabricateGroup(container, lastList(container), template);
    }

    var items = built.items;

    mounted = {
      dialog: dialog,
      container: container,
      rowTag: rowTag,
      rows: found.rows,
      header: built.header,
      list: built.list,
      items: items,
      panel: null,
      pane: null,
      paneDisplay: "",
      selection: null
    };

    for (var b = 0; b < items.length; b++) bindItem(items[b], items[b].kind);

    // Any click on an upstream nav row hands the pane and the selected look back.
    // Capture phase, so upstream's own handler still runs and renders into the
    // restored pane. The listener sits on the container - the level our header and
    // list live at - so rows of every group are covered.
    container.addEventListener("click", function (ev) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].cell.contains(ev.target)) return;
      }
      restoreUpstream();
    }, true);

    diag("installed", "[ExtraSettings] Extra nav group added to the settings dialog (" +
      found.rows.length + " upstream nav rows, " +
      (built.fallback ? "appended behind a divider" :
        built.label === "#structure" ? "cloned from the group found by structure, not by label" :
          built.label === "#last-group" ? "cloned from the last group, found by structure" :
            "cloned from the \"" + built.label + "\" group") + ")");
    loadUpdates(false);
    return true;
  }


  function bindItem(item, kind) {
    item.cell.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      show(kind, item);
    });
    if (item.control.tagName === "BUTTON") return;
    item.control.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " " && ev.key !== "Spacebar") return;
      ev.preventDefault();
      ev.stopPropagation();
      show(kind, item);
    });
  }

  // One line, once per page: the structure we anchored on, for the next refit.
  // Which anchors were found matters as much as their shape - "hdr=-" is the
  // signature of upstream having renamed or restructured its group headers.
  //
  // The anchor is named by its LABEL only when that label is one of ours; a
  // structurally found header is named by the tier that found it, because its
  // own text is the user's interface language and page text never goes in here.
  function shapeDiag(container, anchor, list, template, rowCount, via) {
    diag("shape", ("[ExtraSettings] nav shape rows=" + rowCount +
      " box=" + shapeOf(container, 1) +
      " hdr[" + (anchor ? anchor.label : "-") + "]=" + (anchor ? shapeOf(anchor.header, 1) : "-") +
      " list=" + (list ? shapeOf(list, 1) : "-") +
      " item=" + shapeOf(template, 3) +
      " icon=" + (template.querySelector(ICON_SEL) ? "box" :
        template.querySelector("svg") ? "svg" : "none") +
      " via=" + (via || "-")).slice(0, 300));
  }

  function attached() {
    return !!(mounted && mounted.header.isConnected && mounted.items[0].cell.isConnected &&
      (!mounted.list || mounted.list.isConnected));
  }

  function scan() {
    if (attached()) return;
    // Our nav items are gone but a previous mount may still be live: if the SPA
    // re-rendered the nav while our panel was open, hand the pane back before
    // forgetting about it, or it stays display:none with an orphan panel next to
    // it and the modal looks broken.
    if (mounted) {
      restoreUpstream();
      mounted = null;
    }
    var dialogs = document.querySelectorAll('[role="dialog"]');
    for (var i = 0; i < dialogs.length; i++) {
      if (install(dialogs[i])) return;
    }
  }

  // Never swallow a scan error silently - a broken scan is exactly the failure
  // that must show up in the log instead of a mysteriously missing nav item.
  function safeScan() {
    try {
      scan();
    } catch (e) {
      diag("scan-error", "[ExtraSettings] settings-dialog scan failed: " + ((e && e.message) || String(e)));
    }
  }

  // One persistent observer covers modal open/close and SPA route changes; a
  // real reload re-fires dom-ready and re-runs this script from scratch.
  var pending = null;
  var observer = new MutationObserver(function (records) {
    if (pending) return;
    // Element insertions only: chat streaming mutates text constantly and a
    // scan per keystroke would be wasteful.
    var relevant = false;
    for (var i = 0; i < records.length && !relevant; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        if (added[j].nodeType === 1) { relevant = true; break; }
      }
    }
    if (!relevant) return;
    pending = setTimeout(function () { pending = null; safeScan(); }, 80);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  safeScan();
  checkHealth();
  setInterval(checkHealth, 15000);


  return "settings-panel installed";
})();
