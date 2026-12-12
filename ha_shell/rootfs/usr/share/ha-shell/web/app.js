/* HA Shell – browser side. */
(async function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var base = location.pathname.replace(/\/+$/, '') + '/';
  var enc = new TextEncoder();
  var dec = new TextDecoder();
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  var TERMUX_KEYS = [
    ['ESC', '/', '-', 'HOME', 'UP', 'END', 'PGUP'],
    ['TAB', 'CTRL', 'ALT', 'LEFT', 'DOWN', 'RIGHT', 'PGDN']
  ];

  // ---------- Settings from the server ----------
  var settings = { layout: 'auto', keys: TERMUX_KEYS, theme: {}, connections: [], public_key: '' };
  try {
    var res = await fetch(base + 'api/settings', { cache: 'no-store' });
    if (res.ok) settings = await res.json();
  } catch (e) { /* keep defaults */ }

  // ---------- Terminal ----------
  var termEl = $('hs-term');
  var term = new Terminal({ cursorBlink: true, scrollback: 5000, allowProposedApi: true });
  var fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(termEl);
  window.hsTerm = term;
  var screenEl = termEl.querySelector('.xterm-screen');

  function fitNow() { try { fit.fit(); } catch (e) { /* hidden */ } }

  // ---------- Look: CSS variables, settings override them inline ----------
  var LOOK = [
    { k: 'term-background', label: 'Terminal background', type: 'color' },
    { k: 'term-foreground', label: 'Text', type: 'color' },
    { k: 'term-cursor', label: 'Cursor', type: 'color' },
    { k: 'term-selection-background', label: 'Selection', type: 'color', alpha: '66' },
    { k: 'term-font-size', label: 'Font size', type: 'number', min: 8, max: 32 },
    { k: 'term-font-family', label: 'Font', type: 'text' },
    { k: 'hs-bar-background', label: 'Bar background', type: 'color' },
    { k: 'hs-bar-foreground', label: 'Bar and key text', type: 'color' },
    { k: 'hs-key-background', label: 'Key background', type: 'color' },
    { k: 'hs-key-active', label: 'Ctrl/Alt armed', type: 'color' },
    { k: 'hs-key-locked', label: 'Ctrl/Alt locked', type: 'color' },
    { k: 'hs-key-height', label: 'Key height (px)', type: 'number', min: 24, max: 80, px: true },
    { k: 'hs-key-font-size', label: 'Key text size (px)', type: 'number', min: 8, max: 28, px: true }
  ];
  var LOOK_BY_KEY = {};
  LOOK.forEach(function (f) { LOOK_BY_KEY[f.k] = f; });

  var THEME_KEYS = ['background', 'foreground', 'cursor', 'cursorAccent', 'selectionBackground',
    'selectionForeground', 'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
    'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta',
    'brightCyan', 'brightWhite'];

  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  function applyTheme(theme) {
    var st = document.documentElement.style;
    LOOK.forEach(function (f) { st.removeProperty('--' + f.k); });
    Object.keys(theme || {}).forEach(function (k) {
      var f = LOOK_BY_KEY[k];
      if (!f) return;
      var v = String(theme[k]);
      st.setProperty('--' + k, f.px && /^\d+(\.\d+)?$/.test(v) ? v + 'px' : v);
    });
    var t = {};
    THEME_KEYS.forEach(function (k) {
      var v = cssVar('--term-' + k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }));
      if (v) t[k] = v;
    });
    term.options.theme = t;
    term.options.fontSize = parseFloat(cssVar('--term-font-size')) || 14;
    term.options.fontFamily = cssVar('--term-font-family') || 'monospace';
    fitNow();
  }

  // ---------- Layout ----------
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  function applyLayout(layout) {
    var mobile = layout === 'mobile' || (layout !== 'desktop' && coarse);
    document.body.classList.toggle('hs-mobile', mobile);
    document.body.classList.toggle('hs-desktop', !mobile);
    fitNow();
  }

  // ---------- Connection (ttyd-style protocol) ----------
  var ws = null;
  var connected = false;
  var connIdx = '';
  try {
    var saved = localStorage.getItem('hs-conn');
    if (saved !== null && (saved === '' || Number(saved) < settings.connections.length)) connIdx = saved;
  } catch (e) { /* storage unavailable */ }

  var select = $('hs-conn');
  function rebuildConnSelect() {
    select.innerHTML = '';
    var add = function (value, label) {
      var o = document.createElement('option');
      o.value = value; o.textContent = label; select.appendChild(o);
    };
    add('', 'Local shell');
    settings.connections.forEach(function (c, i) { add(String(i), c.name); });
    if (connIdx !== '' && Number(connIdx) >= settings.connections.length) connIdx = '';
    select.value = connIdx;
  }
  select.addEventListener('change', function () {
    connIdx = select.value;
    try { localStorage.setItem('hs-conn', connIdx); } catch (e) { /* ignore */ }
    connect();
    term.focus();
  });

  function send(data) { if (connected && ws) ws.send(enc.encode('0' + data)); }
  function sendResize() {
    if (connected && ws) ws.send(enc.encode('1' + JSON.stringify({ columns: term.cols, rows: term.rows })));
  }

  function connect() {
    if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* ignore */ } }
    connected = false;
    clearSelection();
    term.reset();
    var url = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + base + 'ws' +
      (connIdx !== '' ? '?arg=' + encodeURIComponent(connIdx) : '');
    ws = new WebSocket(url, ['tty']);
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      connected = true;
      fitNow();
      ws.send(enc.encode(JSON.stringify({ AuthToken: '', columns: term.cols, rows: term.rows })));
    };
    ws.onmessage = function (ev) {
      var d = new Uint8Array(ev.data);
      if (!d.length) return;
      var cmd = String.fromCharCode(d[0]);
      if (cmd === '0') term.write(d.subarray(1));
      else if (cmd === '1') document.title = dec.decode(d.subarray(1));
    };
    ws.onclose = function () {
      connected = false;
      term.write('\r\n\x1b[33m[Session closed – press Enter or ⟳ to reconnect]\x1b[0m\r\n');
    };
  }

  // ---------- Sticky modifiers ----------
  var mods = { ctrl: 'off', alt: 'off' };
  var modButtons = { ctrl: [], alt: [] };
  function renderMods() {
    ['ctrl', 'alt'].forEach(function (m) {
      modButtons[m].forEach(function (b) {
        b.classList.toggle('once', mods[m] === 'once');
        b.classList.toggle('locked', mods[m] === 'locked');
      });
    });
  }
  function cycleMod(m) {
    mods[m] = mods[m] === 'off' ? 'once' : (mods[m] === 'once' ? 'locked' : 'off');
    renderMods();
  }
  function consumeMods() {
    var used = { ctrl: mods.ctrl !== 'off', alt: mods.alt !== 'off' };
    ['ctrl', 'alt'].forEach(function (m) { if (mods[m] === 'once') mods[m] = 'off'; });
    renderMods();
    return used;
  }
  function anyMod() { return mods.ctrl !== 'off' || mods.alt !== 'off'; }
  function ctrlChar(c) {
    if (/^[a-zA-Z]$/.test(c)) return String.fromCharCode(c.toUpperCase().charCodeAt(0) & 31);
    var map = { '@': '\x00', ' ': '\x00', '[': '\x1b', '\\': '\x1c', ']': '\x1d', '^': '\x1e',
      '_': '\x1f', '-': '\x1f', '?': '\x7f', '2': '\x00', '3': '\x1b', '4': '\x1c', '5': '\x1d',
      '6': '\x1e', '7': '\x1f', '8': '\x7f' };
    return map[c] !== undefined ? map[c] : c;
  }
  function applyMods(data) {
    if (!anyMod() || !data.length) return data;
    var used = consumeMods();
    var c = data[0];
    if (used.ctrl) c = ctrlChar(c);
    if (used.alt) c = '\x1b' + c;
    return c + data.slice(1);
  }

  term.onData(function (data) {
    if (!connected) { if (data === '\r') connect(); return; }
    // Pasted text (more than one character with nothing armed) goes through unchanged.
    send(data.length > 1 && !anyMod() ? data : applyMods(data));
  });
  term.onResize(sendResize);

  // ---------- Key bar ----------
  var LABELS = { ESC: 'ESC', TAB: 'TAB', CTRL: 'CTRL', ALT: 'ALT', LEFT: '←', RIGHT: '→', UP: '↑',
    DOWN: '↓', HOME: 'HOME', END: 'END', PGUP: 'PGUP', PGDN: 'PGDN', DEL: 'DEL', INS: 'INS',
    ENTER: '↵', BKSP: '⌫', SPACE: '␣' };
  var TILDE = { PGUP: 5, PGDN: 6, DEL: 3, INS: 2, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21,
    F11: 23, F12: 24 };
  var LETTER = { UP: 'A', DOWN: 'B', RIGHT: 'C', LEFT: 'D', HOME: 'H', END: 'F',
    F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };
  var LITERAL_LABELS = { '-': '—' };

  function keySequence(tok) {
    var used = consumeMods();
    var m = 1 + (used.alt ? 2 : 0) + (used.ctrl ? 4 : 0);
    var appCursor = term.modes && term.modes.applicationCursorKeysMode;
    if (LETTER[tok]) {
      var L = LETTER[tok];
      if (m > 1) return '\x1b[1;' + m + L;
      if (/^F/.test(tok)) return '\x1bO' + L;
      return (appCursor ? '\x1bO' : '\x1b[') + L;
    }
    if (TILDE[tok]) return '\x1b[' + TILDE[tok] + (m > 1 ? ';' + m : '') + '~';
    var simple = { ESC: '\x1b', TAB: '\t', ENTER: '\r', BKSP: '\x7f', SPACE: ' ' }[tok];
    return (used.alt ? '\x1b' : '') + (used.ctrl && tok === 'SPACE' ? '\x00' : simple);
  }

  function pressKey(tok) {
    if (tok === 'CTRL') return cycleMod('ctrl');
    if (tok === 'ALT') return cycleMod('alt');
    if (!connected) return;
    clearSelection();
    if (LETTER[tok] || TILDE[tok] || LABELS[tok]) send(keySequence(tok));
    else send(applyMods(tok));
  }

  // Tap handling that keeps the on-screen keyboard open.
  function onTap(el, action) {
    var sx = 0, sy = 0, moved = false;
    el.addEventListener('touchstart', function (e) {
      moved = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (Math.abs(e.touches[0].clientX - sx) > 10 || Math.abs(e.touches[0].clientY - sy) > 10) moved = true;
    }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (e.cancelable) e.preventDefault();
      if (!moved) action(e);
    });
    el.addEventListener('mousedown', function (e) { if (el.tagName === 'BUTTON') e.preventDefault(); });
    el.addEventListener('click', function (e) { action(e); });
  }

  function renderKeys(rows) {
    var bar = $('hs-keys');
    bar.innerHTML = '';
    modButtons = { ctrl: [], alt: [] };
    (rows || []).forEach(function (row) {
      var r = document.createElement('div');
      r.className = 'hs-keyrow';
      row.forEach(function (tok) {
        var up = String(tok).toUpperCase();
        var special = LABELS[up] || LETTER[up] || TILDE[up];
        var b = document.createElement('button');
        b.className = 'hs-key';
        b.textContent = special ? (LABELS[up] || up) : (LITERAL_LABELS[tok] || tok);
        b.dataset.key = special ? up : tok;
        if (up === 'CTRL') modButtons.ctrl.push(b);
        if (up === 'ALT') modButtons.alt.push(b);
        onTap(b, function () { pressKey(special ? up : tok); });
        r.appendChild(b);
      });
      bar.appendChild(r);
    });
    bar.style.display = (rows && rows.length) ? '' : 'none';
    renderMods();
    fitNow();
  }

  // ---------- Clipboard ----------
  var toastTimer = null;
  function toast(msg) {
    var t = $('hs-toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1500);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; },
        function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function bufferText() {
    var buf = term.buffer.active;
    var lines = [];
    for (var i = 0; i < buf.length; i++) {
      var line = buf.getLine(i);
      if (!line) continue;
      var s = line.translateToString(true);
      if (line.isWrapped && lines.length) lines[lines.length - 1] += s; else lines.push(s);
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines.join('\n');
  }

  // Desktop shortcuts: Ctrl+Shift+C copies, Ctrl+Shift+V pastes (browser paste).
  term.attachCustomKeyEventHandler(function (e) {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    var k = e.key.toLowerCase();
    if (k === 'c') {
      var s = term.getSelection();
      if (s) copyText(s).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
      e.preventDefault();
      return false;
    }
    return k !== 'v';
  });

  // ---------- Long-press selection (touch) ----------
  var hStart = $('hs-h-start'), hEnd = $('hs-h-end'), selbar = $('hs-selbar');
  var sel = null;      // { s: {c, r}, e: {c, r} } in buffer coordinates, inclusive
  var anchor = null;   // word picked by the long-press, while growing
  var drag = null;     // 'start' | 'end' | 'grow'
  var lp = null;       // pending long-press

  function geom() {
    var r = screenEl.getBoundingClientRect();
    return { r: r, cw: r.width / term.cols, ch: r.height / term.rows };
  }
  function cellAt(x, y) {
    var g = geom();
    return {
      c: clamp(Math.floor((x - g.r.left) / g.cw), 0, term.cols - 1),
      r: term.buffer.active.viewportY + clamp(Math.floor((y - g.r.top) / g.ch), 0, term.rows - 1)
    };
  }
  function cmp(a, b) { return (a.r - b.r) || (a.c - b.c); }
  function lineText(r) { var l = term.buffer.active.getLine(r); return l ? l.translateToString(false) : ''; }
  function wordAt(p) {
    var t = lineText(p.r);
    if (!t[p.c] || /\s/.test(t[p.c])) return { s: { c: p.c, r: p.r }, e: { c: p.c, r: p.r } };
    var a = p.c, b = p.c;
    while (a > 0 && !/\s/.test(t[a - 1])) a--;
    while (b < t.length - 1 && !/\s/.test(t[b + 1])) b++;
    return { s: { c: a, r: p.r }, e: { c: b, r: p.r } };
  }
  function applySel() {
    var len = (sel.e.r - sel.s.r) * term.cols + sel.e.c - sel.s.c + 1;
    term.select(sel.s.c, sel.s.r, len);
    placeSelUi();
  }
  function show(el, x, y, visible) {
    el.style.display = visible ? 'block' : 'none';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }
  function placeSelUi() {
    if (!sel) return;
    var g = geom();
    var tr = termEl.getBoundingClientRect();
    var top = term.buffer.active.viewportY;
    var pos = function (p, after) {
      return {
        x: g.r.left - tr.left + (p.c + (after ? 1 : 0)) * g.cw,
        y: g.r.top - tr.top + (p.r - top + 1) * g.ch,
        vis: p.r >= top && p.r < top + term.rows
      };
    };
    var a = pos(sel.s, false), b = pos(sel.e, true);
    show(hStart, a.x - 22, a.y, a.vis);
    show(hEnd, b.x, b.y, b.vis);
    selbar.style.display = 'flex';
    var bw = selbar.offsetWidth, bh = selbar.offsetHeight;
    var x = clamp(a.x - bw / 2 + 11, 4, tr.width - bw - 4);
    var y = a.y - g.ch - bh - 10;
    if (!a.vis || y < 4) y = b.vis ? b.y + 30 : 8;
    selbar.style.left = x + 'px';
    selbar.style.top = clamp(y, 4, tr.height - bh - 4) + 'px';
  }
  function clearSelection() {
    sel = null; anchor = null; drag = null;
    hStart.style.display = hEnd.style.display = selbar.style.display = 'none';
    term.clearSelection();
  }

  termEl.addEventListener('touchstart', function (e) {
    if (lp) { clearTimeout(lp.timer); lp = null; }
    if (e.touches.length !== 1 || selbar.contains(e.target)) return;
    if (e.target === hStart || e.target === hEnd) {
      drag = e.target === hStart ? 'start' : 'end';
      e.preventDefault(); e.stopPropagation();
      return;
    }
    // Own the gesture: no browser long-press menu, no synthetic mouse events.
    // xterm still receives the touch events and scrolls by itself.
    if (e.cancelable) e.preventDefault();
    var t = e.touches[0];
    lp = { x: t.clientX, y: t.clientY, moved: false, fired: false };
    lp.timer = setTimeout(function () {
      lp.fired = true;
      var w = wordAt(cellAt(lp.x, lp.y));
      sel = { s: w.s, e: w.e };
      anchor = { s: w.s, e: w.e };
      drag = 'grow';
      applySel();
      if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) { /* ignore */ } }
    }, 450);
  }, { capture: true, passive: false });

  termEl.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    if (drag && sel) {
      e.preventDefault(); e.stopPropagation();
      var p = cellAt(t.clientX, t.clientY - (drag === 'grow' ? 0 : 24));
      if (drag === 'grow') {
        sel = cmp(p, anchor.s) < 0 ? { s: p, e: anchor.e } : { s: anchor.s, e: cmp(p, anchor.e) > 0 ? p : anchor.e };
      } else if (drag === 'start') {
        sel.s = p;
        if (cmp(sel.s, sel.e) > 0) { var x = sel.s; sel.s = sel.e; sel.e = x; drag = 'end'; }
      } else {
        sel.e = p;
        if (cmp(sel.s, sel.e) > 0) { var y = sel.s; sel.s = sel.e; sel.e = y; drag = 'start'; }
      }
      applySel();
      return;
    }
    if (lp && !lp.fired && (Math.abs(t.clientX - lp.x) > 10 || Math.abs(t.clientY - lp.y) > 10)) {
      lp.moved = true; clearTimeout(lp.timer);
    }
  }, { capture: true, passive: false });

  termEl.addEventListener('touchend', function (e) {
    if (selbar.contains(e.target)) return;
    if (drag) {
      e.preventDefault(); e.stopPropagation();
      drag = null; anchor = null;
      if (lp) { clearTimeout(lp.timer); lp = null; }
      placeSelUi();
      return;
    }
    if (lp) {
      clearTimeout(lp.timer);
      if (!lp.moved && !lp.fired) {
        // A plain tap: clear a selection, otherwise focus the terminal (opens the keyboard).
        if (sel) clearSelection(); else term.focus();
      }
      lp = null;
    }
  }, { capture: true, passive: false });

  termEl.addEventListener('touchcancel', function () {
    if (lp) { clearTimeout(lp.timer); lp = null; }
    if (drag) { drag = null; anchor = null; placeSelUi(); }
  }, { capture: true });

  // A long-press also makes the browser fire mouse events; xterm would clear the
  // selection on that mousedown, so swallow them while a touch selection is active.
  var lastTouch = 0;
  ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
    termEl.addEventListener(t, function () { lastTouch = Date.now(); }, { capture: true, passive: true });
  });
  ['mousedown', 'mouseup', 'click', 'dblclick'].forEach(function (t) {
    termEl.addEventListener(t, function (e) {
      if (Date.now() - lastTouch < 1000 && (sel || (lp && lp.fired)) && !selbar.contains(e.target)) {
        e.preventDefault(); e.stopPropagation();
      }
    }, true);
  });

  termEl.addEventListener('contextmenu', function (e) { if (sel || lp) e.preventDefault(); });
  term.onScroll(placeSelUi);
  term.onRender(placeSelUi);
  term.onSelectionChange(function () { if (sel && !drag && !term.hasSelection()) clearSelection(); });

  onTap($('hs-sel-copy'), function () {
    var s = term.getSelection();
    copyText(s).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
    clearSelection();
  });
  onTap($('hs-sel-all'), function () {
    var buf = term.buffer.active;
    sel = { s: { c: 0, r: 0 }, e: { c: term.cols - 1, r: buf.length - 1 } };
    applySel();
  });
  onTap($('hs-sel-text'), function () {
    clearSelection();
    var area = $('hs-textview-area');
    area.value = bufferText();
    $('hs-textview').classList.add('open');
    area.scrollTop = area.scrollHeight;
  });
  onTap($('hs-textview-close'), function () { $('hs-textview').classList.remove('open'); term.focus(); });
  onTap($('hs-textview-copyall'), function () {
    copyText($('hs-textview-area').value).then(function (ok) { toast(ok ? 'Copied all' : 'Copy failed'); });
  });

  // ---------- Settings panel ----------
  var panel = $('hs-settings');
  var draft = null;

  function toHex(v) {
    var ctx = document.createElement('canvas').getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillStyle = v;
    var s = ctx.fillStyle;
    if (s[0] === '#') return s;
    var m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return '#000000';
    return '#' + m[1].split(',').slice(0, 3).map(function (n) {
      return ('0' + parseInt(n, 10).toString(16)).slice(-2);
    }).join('');
  }

  function lookValue(f) {
    var v = draft.theme[f.k] !== undefined ? String(draft.theme[f.k]) : cssVar('--' + f.k);
    if (f.type === 'color') return toHex(v);
    if (f.type === 'number') return String(parseFloat(v) || '');
    return v.replace(/^["']|["']$/g, '');
  }

  function renderLook() {
    var box = $('hs-look-fields');
    box.innerHTML = '';
    LOOK.forEach(function (f) {
      var row = document.createElement('div');
      row.className = 'hs-field';
      var id = 'hs-look-' + f.k;
      var label = document.createElement('label');
      label.htmlFor = id; label.textContent = f.label;
      var input = document.createElement('input');
      input.id = id; input.type = f.type;
      if (f.min) { input.min = f.min; input.max = f.max; }
      input.value = lookValue(f);
      input.addEventListener('input', function () {
        var v = input.value.trim();
        if (!v) return;
        if (f.type === 'color' && f.alpha) v += f.alpha;
        if (f.type === 'number') v = String(clamp(parseFloat(v) || f.min, f.min, f.max));
        draft.theme[f.k] = v;
        applyTheme(draft.theme);
      });
      var reset = document.createElement('button');
      reset.className = 'hs-reset'; reset.textContent = '↺'; reset.title = 'Reset';
      reset.addEventListener('click', function () {
        delete draft.theme[f.k];
        applyTheme(draft.theme);
        input.value = lookValue(f);
      });
      row.appendChild(label); row.appendChild(input); row.appendChild(reset);
      box.appendChild(row);
    });
  }

  function renderConnList() {
    var box = $('hs-conn-list');
    box.innerHTML = '';
    draft.connections.forEach(function (c, i) {
      var card = document.createElement('div');
      card.className = 'hs-conn';
      [['name', 'Name'], ['host', 'Host or IP'], ['user', 'User'], ['port', 'Port (22)'],
        ['identity_file', 'Key file (optional)']].forEach(function (pair) {
        var input = document.createElement('input');
        input.placeholder = pair[1];
        input.type = pair[0] === 'port' ? 'number' : 'text';
        input.autocapitalize = 'off'; input.spellcheck = false;
        input.value = c[pair[0]] == null ? '' : c[pair[0]];
        if (pair[0] === 'identity_file') input.style.gridColumn = '1 / -1';
        input.addEventListener('input', function () {
          c[pair[0]] = pair[0] === 'port' ? (input.value ? Number(input.value) : null) : input.value;
        });
        card.appendChild(input);
      });
      var del = document.createElement('button');
      del.className = 'hs-btn hs-del'; del.textContent = 'Delete';
      del.addEventListener('click', function () { draft.connections.splice(i, 1); renderConnList(); });
      card.appendChild(del);
      box.appendChild(card);
    });
  }
  $('hs-conn-add').addEventListener('click', function () {
    draft.connections.push({ name: '', host: '', user: '', port: null, identity_file: '' });
    renderConnList();
    var inputs = $('hs-conn-list').querySelectorAll('input');
    if (inputs.length) inputs[inputs.length - 5].focus();
  });

  function rowsToText(rows) { return (rows || []).map(function (r) { return r.join(' '); }).join('\n'); }
  function textToRows(text) {
    return text.split('\n').map(function (l) { return l.trim().split(/\s+/).filter(Boolean); })
      .filter(function (r) { return r.length; });
  }
  $('hs-keys-edit').addEventListener('input', function () {
    draft.keys = textToRows($('hs-keys-edit').value);
    renderKeys(draft.keys);
  });
  $('hs-keys-reset').addEventListener('click', function () {
    draft.keys = clone(TERMUX_KEYS);
    $('hs-keys-edit').value = rowsToText(draft.keys);
    renderKeys(draft.keys);
  });
  $('hs-look-reset').addEventListener('click', function () {
    draft.theme = {};
    applyTheme(draft.theme);
    renderLook();
  });
  $('hs-layout').addEventListener('change', function () {
    draft.layout = $('hs-layout').value;
    applyLayout(draft.layout);
  });
  $('hs-pubkey-copy').addEventListener('click', function () {
    copyText($('hs-pubkey').value).then(function (ok) { toast(ok ? 'Key copied' : 'Copy failed'); });
  });

  panel.querySelectorAll('header button').forEach(function (b) {
    b.addEventListener('click', function () {
      panel.querySelectorAll('header button').forEach(function (x) { x.classList.toggle('active', x === b); });
      panel.querySelectorAll('section').forEach(function (s) {
        s.classList.toggle('active', s.id === 'hs-tab-' + b.dataset.tab);
      });
    });
  });

  function openSettings() {
    clearSelection();
    draft = clone(settings);
    delete draft.public_key;
    renderConnList();
    renderLook();
    $('hs-keys-edit').value = rowsToText(draft.keys);
    $('hs-layout').value = draft.layout;
    $('hs-pubkey').value = settings.public_key || '(no key yet)';
    $('hs-settings-error').textContent = '';
    panel.classList.add('open');
    term.blur();
  }
  function closeSettings() { panel.classList.remove('open'); draft = null; term.focus(); }

  onTap($('hs-gear'), function () { if (panel.classList.contains('open')) cancelSettings(); else openSettings(); });
  function cancelSettings() {
    applyTheme(settings.theme);
    renderKeys(settings.keys);
    applyLayout(settings.layout);
    closeSettings();
  }
  $('hs-settings-cancel').addEventListener('click', cancelSettings);
  $('hs-settings-save').addEventListener('click', async function () {
    var body = clone(draft);
    body.connections = body.connections.filter(function (c) { return (c.name || '').trim() || (c.host || '').trim(); });
    $('hs-settings-error').textContent = '';
    try {
      var r = await fetch(base + 'api/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      var data = await r.json();
      if (!r.ok) { $('hs-settings-error').textContent = data.error || 'Saving failed'; return; }
      data.public_key = settings.public_key;
      settings = data;
      rebuildConnSelect();
      applyTheme(settings.theme);
      renderKeys(settings.keys);
      applyLayout(settings.layout);
      closeSettings();
      toast('Saved');
    } catch (e) {
      $('hs-settings-error').textContent = 'Saving failed: ' + e.message;
    }
  });

  // ---------- Top bar ----------
  onTap($('hs-reconnect'), function () { connect(); term.focus(); });
  onTap($('hs-kbd'), function () { term.focus(); });

  // ---------- Layout and start ----------
  if (window.ResizeObserver) new ResizeObserver(function () { fitNow(); placeSelUi(); }).observe(termEl);
  if (window.visualViewport) {
    var vv = window.visualViewport;
    var onVV = function () { document.body.style.height = vv.height + 'px'; window.scrollTo(0, 0); fitNow(); };
    vv.addEventListener('resize', onVV);
    onVV();
  }
  window.addEventListener('resize', fitNow);

  applyLayout(settings.layout);
  applyTheme(settings.theme);
  renderKeys(settings.keys);
  rebuildConnSelect();
  fitNow();
  connect();
  term.focus();
})();
