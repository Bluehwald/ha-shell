/* HA Shell – browser side. */
(async function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var base = location.pathname.replace(/\/+$/, '') + '/';
  var enc = new TextEncoder();
  var dec = new TextDecoder();
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

  var TERMUX_KEYS = [
    ['ESC', '/', '-', 'HOME', 'UP', 'END', 'PGUP'],
    ['TAB', 'CTRL', 'ALT', 'LEFT', 'DOWN', 'RIGHT', 'PGDN']
  ];

  function randomColor() {
    var h = Math.random() * 360, s = 0.65, l = 0.65;
    var f = function (n) {
      var k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }
  function randomId() {
    var a = new Uint8Array(4);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  // ---------- Settings from the server ----------
  var settings = { layout: 'auto', keys: TERMUX_KEYS, theme: {}, connections: [], public_key: '' };
  try {
    var res = await fetch(base + 'api/settings', { cache: 'no-store' });
    if (res.ok) settings = await res.json();
  } catch (e) { /* keep defaults */ }
  function connById(id) {
    for (var i = 0; i < settings.connections.length; i++) if (settings.connections[i].id === id) return settings.connections[i];
    return null;
  }

  var termHost = $('hs-term');
  var kbdFields = [$('hs-input'), $('hs-input-2')];
  var kbd = kbdFields[0]; // the field in use, see resetField
  var tabs = [];
  var active = null;
  var toastTimer = null;
  function toast(msg) {
    var t = $('hs-toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1500);
  }

  // ---------- Look ----------
  var FONTS = [
    { label: 'JetBrains Mono', css: '"JetBrains Mono", monospace', bundled: true },
    { label: 'Fira Code', css: '"Fira Code", monospace', bundled: true },
    { label: 'Source Code Pro', css: '"Source Code Pro", monospace', bundled: true },
    { label: 'Ubuntu Mono', css: '"Ubuntu Mono", monospace', bundled: true }
  ];
  ['DejaVu Sans Mono', 'Liberation Mono', 'Noto Sans Mono', 'Roboto Mono', 'Droid Sans Mono',
    'Cascadia Code', 'Cascadia Mono', 'Consolas', 'SF Mono', 'Menlo', 'Monaco', 'Courier New'
  ].forEach(function (name) {
    // A system font counts as installed if text in it measures differently from the fallbacks.
    var ctx = document.createElement('canvas').getContext('2d');
    var probe = 'mmmmmmmmmmlli10OQ@#';
    var differs = ['monospace', 'serif'].some(function (fb) {
      ctx.font = '40px ' + fb; var w0 = ctx.measureText(probe).width;
      ctx.font = '40px "' + name + '", ' + fb; return ctx.measureText(probe).width !== w0;
    });
    if (differs) FONTS.push({ label: name + ' (this device)', css: '"' + name + '", monospace' });
  });
  FONTS.push({ label: 'System default', css: 'monospace' });

  var LOOK = [
    { k: 'term-background', label: 'Background', type: 'color' },
    { k: 'term-foreground', label: 'Output text', type: 'color' },
    { k: 'input-color', label: 'Typed commands (new tabs)', type: 'color' },
    { k: 'prompt-color', label: 'Prompt ha-shell# (new tabs)', type: 'color' },
    { k: 'term-cursor', label: 'Cursor', type: 'color' },
    { k: 'term-selection-background', label: 'Selection', type: 'color', alpha: '66' },
    { k: 'term-font-family', label: 'Font', type: 'font' },
    { k: 'term-font-size', label: 'Font size', type: 'number', min: 8, max: 32 },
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

  var termOptions = {};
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
    var family = cssVar('--term-font-family') || 'monospace';
    termOptions = { theme: t, fontSize: parseFloat(cssVar('--term-font-size')) || 14, fontFamily: family };
    tabs.forEach(applyTermOptions);
    renderTabs();
    // Bundled web fonts load on first use; re-measure once they are there.
    if (document.fonts && document.fonts.load) {
      document.fonts.load(termOptions.fontSize + 'px ' + family).then(function () {
        if (termOptions.fontFamily !== family) return; // a newer font was chosen meanwhile
        tabs.forEach(function (tab) {
          tab.term.options.fontFamily = 'monospace';
          tab.term.options.fontFamily = family;
          fitTab(tab);
        });
      }, function () { /* ignore */ });
    }
  }
  function applyTermOptions(tab) {
    tab.term.options.theme = termOptions.theme;
    tab.term.options.fontSize = termOptions.fontSize;
    tab.term.options.fontFamily = termOptions.fontFamily;
    fitTab(tab);
  }

  // ---------- Layout and on-screen keyboard ----------
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var mobileLayout = true;
  function applyLayout(layout) {
    mobileLayout = layout === 'mobile' || (layout !== 'desktop' && coarse);
    document.body.classList.toggle('hs-mobile', mobileLayout);
    document.body.classList.toggle('hs-desktop', !mobileLayout);
    fitViewport();
  }

  // The HA app shows us in an iframe. When the keyboard opens, the iframe often keeps its
  // size and the keyboard covers its lower part, so measure what is really visible using
  // the Home Assistant page around us (same origin) and shrink to that.
  var maxHeight = { portrait: 0, landscape: 0 };
  function fitViewport() {
    var avail = window.innerHeight;
    var shift = 0;
    try {
      var pw = window.parent;
      if (pw && pw !== window && window.frameElement && pw.visualViewport) {
        // Visible part of our iframe: the keyboard may cover the bottom, and Home Assistant
        // may scroll the iframe up when the keyboard opens. Keep everything inside that part.
        var fr = window.frameElement.getBoundingClientRect();
        var pv = pw.visualViewport;
        var visTop = Math.max(fr.top, pv.offsetTop);
        var visBottom = Math.min(fr.bottom, pv.offsetTop + pv.height);
        avail = Math.min(avail, visBottom - visTop);
        shift = Math.max(0, visTop - fr.top);
      }
    } catch (e) { /* not same origin: use our own viewport only */ }
    if (window.visualViewport) {
      avail = Math.min(avail, window.visualViewport.height);
      shift += window.visualViewport.offsetTop;
    }
    avail = Math.max(60, Math.round(avail));
    document.body.style.transform = shift ? 'translateY(' + Math.round(shift) + 'px)' : '';

    var orient = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
    var full = window.innerHeight;
    try { if (window.parent !== window) full = Math.max(full, window.frameElement.getBoundingClientRect().height); } catch (e) { /* ignore */ }
    maxHeight[orient] = Math.max(maxHeight[orient], full);
    var kbdOpen = mobileLayout && avail < maxHeight[orient] * 0.8;

    document.body.style.height = avail + 'px';
    document.body.classList.toggle('hs-kbd-open', kbdOpen);
    document.body.classList.toggle('hs-compact', mobileLayout && (avail < 420 || orient === 'landscape'));
    // Landscape with the keyboard open: only the terminal and a single row of keys fit.
    document.body.classList.toggle('hs-tiny', mobileLayout && avail < 200);
    if (window.scrollY) window.scrollTo(0, 0);
    if (active) fitTab(active);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }
  try {
    if (window.parent !== window && window.parent.visualViewport) {
      window.parent.visualViewport.addEventListener('resize', fitViewport);
      window.parent.visualViewport.addEventListener('scroll', fitViewport);
      window.parent.addEventListener('resize', fitViewport);
    }
  } catch (e) { /* not same origin */ }
  window.addEventListener('resize', fitViewport);
  window.addEventListener('orientationchange', function () { setTimeout(fitViewport, 300); });

  // ---------- Tabs and sessions ----------
  function fitTab(tab) {
    if (!tab || !tab.pane.classList.contains('active')) return;
    try { tab.fit.fit(); } catch (e) { /* hidden */ }
  }

  function tabLabel(tab) {
    if (!tab.conn) return 'ha-shell';
    var c = connById(tab.conn);
    return c ? c.name : 'ssh';
  }
  function tabColor(tab) {
    if (!tab.conn) return cssVar('--prompt-color') || '#4ec9b0';
    var c = connById(tab.conn);
    return c && c.color ? c.color : '#999999';
  }

  function renderTabs() {
    var bar = $('hs-tabs');
    tabs.forEach(function (tab) {
      if (!tab.el) {
        tab.el = document.createElement('div');
        tab.el.className = 'hs-tab';
        tab.el.innerHTML = '<span class="hs-dot"></span><span class="hs-name"></span><button class="hs-x" title="Close">×</button>';
        onTap(tab.el.querySelector('.hs-name'), function () { activate(tab); });
        onTap(tab.el.querySelector('.hs-dot'), function () { activate(tab); });
        var x = tab.el.querySelector('.hs-x');
        onTap(x, function () {
          if (x.classList.contains('confirm')) { closeTab(tab); return; }
          x.classList.add('confirm'); x.textContent = 'Close?';
          setTimeout(function () { x.classList.remove('confirm'); x.textContent = '×'; }, 3000);
        });
        tab.el.addEventListener('click', function (e) { if (e.target === tab.el) activate(tab); });
      }
      tab.el.querySelector('.hs-name').textContent = tabLabel(tab);
      tab.el.querySelector('.hs-dot').style.background = tabColor(tab);
      tab.el.classList.toggle('active', tab === active);
      if (tab.el.parentNode !== bar) bar.appendChild(tab.el);
    });
  }

  function makeTab(sid, conn) {
    var pane = document.createElement('div');
    pane.className = 'hs-pane';
    termHost.appendChild(pane);
    var term = new Terminal({ cursorBlink: true, scrollback: 10000, allowProposedApi: true, allowTransparency: true });
    var fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(pane);
    var tab = { sid: sid, conn: conn, pane: pane, term: term, fit: fit, ws: null, connected: false, started: false };
    term.attachCustomKeyEventHandler(desktopKeys);
    term.onData(function (data) { typeData(tab, data); });
    term.onResize(function () { sendResize(tab); });
    term.onScroll(function () { if (tab === active) placeSelUi(); });
    term.onRender(function () { if (tab === active) placeSelUi(); });
    term.onSelectionChange(function () {
      if (tab === active && sel && !drag && !term.hasSelection()) clearSelection();
    });
    if (termOptions.theme) applyTermOptions(tab);
    tabs.push(tab);
    return tab;
  }

  function activate(tab) {
    if (!tab) return;
    clearSelection();
    active = tab;
    tabs.forEach(function (t) { t.pane.classList.toggle('active', t === tab); });
    renderTabs();
    if (tab.el) tab.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    store.set('hs-active', tab.sid);
    renderScrollbar();
    requestScrollState(tab);
    fitTab(tab);
    if (!tab.started) connectTab(tab);
    resetField();
    focusTerm();
  }

  function newTab(conn) {
    var tab = makeTab(randomId(), conn || '');
    activate(tab);
  }

  async function sessionAlive(sid) {
    try {
      var r = await fetch(base + 'api/sessions', { cache: 'no-store' });
      var list = await r.json();
      return list.some(function (s) { return s.id === sid; });
    } catch (e) { return true; }
  }

  function removeTab(tab) {
    tab.closing = true;
    if (tab.ws) { tab.ws.onclose = null; try { tab.ws.close(); } catch (e) { /* ignore */ } }
    tab.term.dispose();
    tab.pane.remove();
    if (tab.el) tab.el.remove();
    var i = tabs.indexOf(tab);
    tabs.splice(i, 1);
    if (active === tab) {
      active = null;
      if (tabs.length) activate(tabs[Math.max(0, i - 1)]); else newTab('');
    }
  }

  async function closeTab(tab) {
    try { await fetch(base + 'api/sessions/' + tab.sid, { method: 'DELETE' }); } catch (e) { /* ignore */ }
    removeTab(tab);
  }

  function typeData(tab, data) {
    if (!tab.connected) { if (data === '\r') connectTab(tab); return; }
    send(tab, data.length > 1 && !anyMod() ? data : applyMods(data));
  }
  function send(tab, data) { if (tab.connected && tab.ws) tab.ws.send(enc.encode('0' + data)); }
  function sendResize(tab) {
    if (tab.connected && tab.ws) {
      tab.ws.send(enc.encode('1' + JSON.stringify({ columns: tab.term.cols, rows: tab.term.rows })));
    }
  }

  function connectTab(tab) {
    if (tab.ws) { tab.ws.onclose = null; try { tab.ws.close(); } catch (e) { /* ignore */ } }
    tab.started = true;
    tab.connected = false;
    if (tab === active) clearSelection();
    tab.term.reset();
    fitTab(tab);
    var url = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + base + 'ws' +
      '?session=' + encodeURIComponent(tab.sid) + '&conn=' + encodeURIComponent(tab.conn);
    var ws = new WebSocket(url, ['tty']);
    tab.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      tab.connected = true;
      fitTab(tab);
      ws.send(enc.encode(JSON.stringify({ AuthToken: '', columns: tab.term.cols, rows: tab.term.rows })));
      setTimeout(function () { requestScrollState(tab); }, 800);
    };
    ws.onmessage = function (ev) {
      var d = new Uint8Array(ev.data);
      if (!d.length) return;
      if (d[0] === 48) tab.term.write(d.subarray(1));
      else if (d[0] === 51) { // '3': scroll position in tmux's history
        if (tab === active && barDrag) return; // the finger decides while dragging
        try { tab.scrollState = JSON.parse(dec.decode(d.subarray(1))); } catch (e) { return; }
        if (tab === active) renderScrollbar();
      }
    };
    ws.onclose = async function () {
      tab.connected = false;
      if (tab.closing) return;
      // The shell exited (session gone): close the tab, like Termux does.
      if (!(await sessionAlive(tab.sid))) { removeTab(tab); return; }
      tab.term.write('\r\n\x1b[33m[Disconnected – press Enter to reconnect]\x1b[0m\r\n');
    };
  }

  // New-tab menu
  var menu = $('hs-newmenu');
  function openMenu() {
    menu.innerHTML = '';
    var add = function (label, color, conn) {
      var b = document.createElement('button');
      b.innerHTML = '<span class="hs-dot"></span><span></span>';
      b.firstChild.style.background = color;
      b.lastChild.textContent = label;
      b.addEventListener('click', function () { closeMenu(); newTab(conn); });
      menu.appendChild(b);
    };
    add('Local shell (ha-shell)', cssVar('--prompt-color'), '');
    settings.connections.forEach(function (c) { add(c.name, c.color, c.id); });
    var r = $('hs-new').getBoundingClientRect();
    menu.classList.add('open');
    menu.style.top = (r.bottom + 4) + 'px';
    menu.style.left = clamp(r.right - menu.offsetWidth, 4, window.innerWidth - menu.offsetWidth - 4) + 'px';
  }
  function closeMenu() { menu.classList.remove('open'); }
  document.addEventListener('pointerdown', function (e) {
    if (menu.classList.contains('open') && !menu.contains(e.target) && e.target !== $('hs-new')) closeMenu();
  });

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

  // ---------- Key bar ----------
  var LABELS = { ESC: 'ESC', TAB: 'TAB', CTRL: 'CTRL', ALT: 'ALT', LEFT: '←', RIGHT: '→', UP: '↑',
    DOWN: '↓', HOME: 'HOME', END: 'END', PGUP: 'PGUP', PGDN: 'PGDN', DEL: 'DEL', INS: 'INS',
    ENTER: '↵', BKSP: '⌫', SPACE: '␣' };
  var TILDE = { PGUP: 5, PGDN: 6, DEL: 3, INS: 2, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21,
    F11: 23, F12: 24 };
  var LETTER = { UP: 'A', DOWN: 'B', RIGHT: 'C', LEFT: 'D', HOME: 'H', END: 'F',
    F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };
  var LITERAL_LABELS = { '-': '—' };

  function keySequence(tok, held) {
    var used = consumeMods();
    if (held) { used.ctrl = used.ctrl || held.ctrl; used.alt = used.alt || held.alt; }
    var m = 1 + (used.alt ? 2 : 0) + (used.ctrl ? 4 : 0);
    var appCursor = active && active.term.modes && active.term.modes.applicationCursorKeysMode;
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
    if (!active || !active.connected) return;
    clearSelection();
    if (LETTER[tok] || TILDE[tok] || LABELS[tok]) send(active, keySequence(tok));
    else send(active, applyMods(tok));
    resetField();
  }

  // ---------- Text input on mobile ----------
  // Phone keyboards "compose" words: the text under the cursor stays provisional until space or
  // Enter, and xterm.js only passes it on then. Ctrl+C, Tab, arrows… would overtake it. So on
  // mobile we use our own field and send every change at once: what disappeared from the end of
  // the field is deleted with backspaces, what is new is typed.
  var sent = ''; // the field's text as far as the shell has received it
  // Start with an empty field. Keyboards keep their own copy of the text and may later put a word
  // in the wrong place if the field is emptied under them (seen with Samsung Keyboard), so change
  // over to a second, empty field instead: for the keyboard that is a new start, and it stays open.
  // After Enter this is needed even for an empty field: the keyboard believes it now holds a
  // line break and would be off by one character from then on.
  function resetField(always) {
    sent = '';
    if (!kbd.value && !always) return;
    var used = kbd;
    if (document.activeElement === used) {
      kbd = kbdFields[used === kbdFields[0] ? 1 : 0];
      kbd.value = '';
      kbd.focus({ preventScroll: true });
    }
    used.value = '';
  }
  function focusTerm() {
    if (!active) return;
    if (!mobileLayout) { active.term.focus(); return; }
    // xterm.js draws no cursor until its own field had the focus once.
    if (!active.cursorShown) { active.cursorShown = true; active.term.focus(); }
    kbd.focus({ preventScroll: true });
  }
  // Android opens the keyboard only when a field gains focus, not when it already has it.
  function reopenKeyboard() {
    if (document.activeElement === kbd) { kbd.blur(); setTimeout(focusTerm, 50); } else focusTerm();
  }
  function showCursorFocus() {
    var on = document.activeElement === kbd;
    tabs.forEach(function (t) { t.term.options.cursorInactiveStyle = on ? 'block' : 'outline'; });
  }
  // Listens on both fields; the one not in use only reports leftovers of its last word.
  function onField(type, handler) {
    kbdFields.forEach(function (f) {
      f.addEventListener(type, function (e) { if (f === kbd) handler(e); });
    });
  }
  onField('focus', showCursorFocus);
  onField('blur', showCursorFocus);

  onField('input', function (e) {
    var before = Array.from(sent), now = Array.from(kbd.value), same = 0;
    while (same < before.length && same < now.length && before[same] === now[same]) same++;
    var gone = before.length - same, text = now.slice(same).join('');
    sent = kbd.value;
    if (!active || (!gone && !text)) return;
    if (sel) clearSelection();
    var modified = anyMod();
    if (gone) {
      if (text) send(active, '\x7f'.repeat(gone)); else typeData(active, '\x7f'.repeat(gone));
    }
    if (text.length > 1 && /\n/.test(text)) active.term.paste(text); // several lines at once: a paste
    else if (text) typeData(active, text.replace(/\n/g, '\r'));
    // Start afresh once the shell's line no longer ends with the field's text.
    if (modified || /\n/.test(text) || (!e.isComposing && kbd.value.length > 500)) resetField();
  });

  onField('paste', function (e) {
    var text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text || !active) return;
    e.preventDefault();
    pasteText(text);
  });

  // Nothing (left) in the field: the keyboard cannot delete there, but the shell can.
  onField('beforeinput', function (e) {
    if (e.inputType === 'deleteContentBackward' && !kbd.value && active) {
      e.preventDefault();
      typeData(active, '\x7f');
    }
  });

  var KEYDOWN = { Enter: 'ENTER', Tab: 'TAB', Escape: 'ESC', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
    ArrowUp: 'UP', ArrowDown: 'DOWN', Home: 'HOME', End: 'END', PageUp: 'PGUP', PageDown: 'PGDN',
    Delete: 'DEL', Insert: 'INS' };
  onField('keydown', function (e) {
    if (!active || e.isComposing || e.metaKey || e.key === 'Unidentified' || e.key === 'Process') return;
    var data = null;
    var tok = KEYDOWN[e.key] || (/^F([1-9]|1[0-2])$/.test(e.key) ? e.key : '');
    if (tok === 'TAB' && e.shiftKey) data = '\x1b[Z';
    else if (tok) data = keySequence(tok, { ctrl: e.ctrlKey, alt: e.altKey });
    else if (e.key === 'Backspace' && !kbd.selectionEnd) data = applyMods(e.altKey ? '\x1b\x7f' : '\x7f');
    else if (e.key.length === 1 && e.ctrlKey !== e.altKey && !e.getModifierState('AltGraph')) {
      if (!desktopKeys(e)) return;              // Ctrl+Shift+C copied
      if (e.ctrlKey && e.key.toLowerCase() === 'v') return; // the browser pastes
      data = e.ctrlKey ? ctrlChar(e.key) : '\x1b' + e.key;
    }
    if (data === null) return;
    e.preventDefault();
    if (active.connected) send(active, data); else typeData(active, data);
    resetField(tok === 'ENTER');
  });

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
    el.addEventListener('click', function (e) { e.stopPropagation(); action(e); });
  }

  function renderKeys(rows) {
    var bar = $('hs-keys');
    bar.innerHTML = '';
    modButtons = { ctrl: [], alt: [] };
    (rows || []).forEach(function (row) {
      var r = document.createElement('div');
      r.className = 'hs-keyrow';
      r.style.flexGrow = row.length; // equal keys when the rows share one line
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
    if (active) fitTab(active);
  }

  // ---------- Clipboard ----------
  function fallbackCopy(text) {
    // Through the copy event: the focus, and with it the on-screen keyboard, stays put.
    var done = false;
    var onCopy = function (e) { e.clipboardData.setData('text/plain', text); e.preventDefault(); e.stopPropagation(); done = true; };
    document.addEventListener('copy', onCopy, true);
    try { document.execCommand('copy'); } catch (e) { /* try the next way */ }
    document.removeEventListener('copy', onCopy, true);
    if (done) return true;
    var focused = document.activeElement;
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (focused && focused.focus) focused.focus({ preventScroll: true });
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; },
        function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function bufferText(term) {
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

  // Desktop shortcuts: Ctrl+Shift+C copies, Ctrl+Shift+V pastes (browser paste),
  // Ctrl+Shift+T new tab.
  function desktopKeys(e) {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    var k = e.key.toLowerCase();
    if (k === 'c') {
      var s = active && active.term.getSelection();
      if (s) copyText(s).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
      e.preventDefault();
      return false;
    }
    return k !== 'v';
  }

  // ---------- Long-press selection (touch) ----------
  var hStart = $('hs-h-start'), hEnd = $('hs-h-end'), selbar = $('hs-selbar');
  var sel = null;      // { s: {c, r}, e: {c, r} } in buffer coordinates, inclusive
  var anchor = null;   // word picked by the long-press, while growing
  var drag = null;     // 'start' | 'end' | 'grow'
  var lp = null;       // pending long-press
  var LONG_PRESS_MS = 500, SLOP = 8;
  // Own touch scrolling with momentum (xterm's is line-by-line and slow).
  var scroller = { on: false, y: 0, acc: 0, samples: [], raf: 0 };
  // Scrolling goes through tmux's history (the server switches to tmux copy mode),
  // batched to one message per frame.
  var pendingLines = 0, flushQueued = false;
  function scrollLinesRemote(lines) {
    if (!active || !active.connected || !lines) return;
    if (sel) clearSelection(); // it marks a place on the screen, not the text that now moves away
    pendingLines += lines;
    if (flushQueued) return;
    flushQueued = true;
    requestAnimationFrame(function () {
      flushQueued = false;
      var n = pendingLines; pendingLines = 0;
      if (n && active && active.connected) active.ws.send(enc.encode('2' + JSON.stringify({ scroll: n })));
    });
  }
  function scrollByPixels(dy) {
    if (!active) return;
    var ch = geom().ch || 16;
    scroller.acc += dy;
    var lines = Math.trunc(scroller.acc / ch);
    if (lines) { scroller.acc -= lines * ch; scrollLinesRemote(lines); }
  }
  function stopFling() { if (scroller.raf) cancelAnimationFrame(scroller.raf); scroller.raf = 0; }
  function fling(v) { // v in px per ms, positive = towards newer lines
    stopFling();
    var last = performance.now();
    var step = function (now) {
      var dt = Math.min(48, now - last); last = now;
      scrollByPixels(v * dt);
      v *= Math.pow(0.95, dt / 16);
      if (Math.abs(v) > 0.05) scroller.raf = requestAnimationFrame(step); else scroller.raf = 0;
    };
    scroller.raf = requestAnimationFrame(step);
  }

  function geom() {
    var t = active.term;
    var r = active.pane.querySelector('.xterm-screen').getBoundingClientRect();
    return { r: r, cw: r.width / t.cols, ch: r.height / t.rows };
  }
  function cellAt(x, y) {
    var g = geom(), t = active.term;
    return {
      c: clamp(Math.floor((x - g.r.left) / g.cw), 0, t.cols - 1),
      r: t.buffer.active.viewportY + clamp(Math.floor((y - g.r.top) / g.ch), 0, t.rows - 1)
    };
  }
  function cmp(a, b) { return (a.r - b.r) || (a.c - b.c); }
  function lineText(r) { var l = active.term.buffer.active.getLine(r); return l ? l.translateToString(false) : ''; }
  function wordAt(p) {
    var t = lineText(p.r);
    if (!t[p.c] || /\s/.test(t[p.c])) return { s: { c: p.c, r: p.r }, e: { c: p.c, r: p.r } };
    var a = p.c, b = p.c;
    while (a > 0 && !/\s/.test(t[a - 1])) a--;
    while (b < t.length - 1 && !/\s/.test(t[b + 1])) b++;
    return { s: { c: a, r: p.r }, e: { c: b, r: p.r } };
  }
  function applySel() {
    var t = active.term;
    var len = (sel.e.r - sel.s.r) * t.cols + sel.e.c - sel.s.c + 1;
    t.select(sel.s.c, sel.s.r, len);
    placeSelUi();
  }
  function show(el, x, y, visible) {
    el.style.display = visible ? 'block' : 'none';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }
  function placeSelUi() {
    if (!sel || !active) return;
    var g = geom(), t = active.term;
    var tr = termHost.getBoundingClientRect();
    var top = t.buffer.active.viewportY;
    var pos = function (p, after) {
      return {
        x: g.r.left - tr.left + (p.c + (after ? 1 : 0)) * g.cw,
        y: g.r.top - tr.top + (p.r - top + 1) * g.ch,
        vis: p.r >= top && p.r < top + t.rows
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
    var had = sel;
    sel = null; anchor = null; drag = null;
    hStart.style.display = hEnd.style.display = selbar.style.display = 'none';
    if (had && active) active.term.clearSelection();
  }

  termHost.addEventListener('touchstart', function (e) {
    if (lp) { clearTimeout(lp.timer); lp = null; }
    drag = null; anchor = null; // a new touch never continues the previous one
    if (!active || e.touches.length !== 1 || selbar.contains(e.target) || scrollEl.contains(e.target)) return;
    if (e.target === hStart || e.target === hEnd) {
      drag = e.target === hStart ? 'start' : 'end';
      e.preventDefault(); e.stopPropagation();
      return;
    }
    // Own the gesture: no browser long-press menu, no synthetic mouse events, own scrolling.
    if (e.cancelable) e.preventDefault();
    var wasFlinging = !!scroller.raf;
    stopFling();
    var t = e.touches[0];
    scroller.on = false; scroller.y = t.clientY; scroller.acc = 0;
    scroller.samples = [{ y: t.clientY, t: performance.now() }];
    lp = { x: t.clientX, y: t.clientY, moved: false, fired: false, stopTap: wasFlinging };
    lp.timer = setTimeout(function () {
      lp.fired = true;
      var w = wordAt(cellAt(lp.x, lp.y));
      sel = { s: w.s, e: w.e };
      anchor = { s: w.s, e: w.e };
      drag = 'grow';
      applySel();
      if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) { /* ignore */ } }
    }, LONG_PRESS_MS);
  }, { capture: true, passive: false });

  termHost.addEventListener('touchmove', function (e) {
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
    if (lp) e.stopPropagation(); // scrolling is ours, not xterm's
    if (lp && !lp.fired && (Math.abs(t.clientX - lp.x) > SLOP || Math.abs(t.clientY - lp.y) > SLOP)) {
      lp.moved = true; clearTimeout(lp.timer);
      scroller.on = true;
    }
    if (scroller.on) {
      e.preventDefault(); e.stopPropagation(); // xterm must not scroll a second time
      scrollByPixels(scroller.y - t.clientY);
      scroller.y = t.clientY;
      var now = performance.now();
      scroller.samples.push({ y: t.clientY, t: now });
      while (scroller.samples.length > 2 && now - scroller.samples[0].t > 100) scroller.samples.shift();
    }
  }, { capture: true, passive: false });

  termHost.addEventListener('touchend', function (e) {
    if (selbar.contains(e.target) || scrollEl.contains(e.target)) return;
    if (drag) {
      e.preventDefault(); e.stopPropagation();
      drag = null; anchor = null;
      if (lp) { clearTimeout(lp.timer); lp = null; }
      placeSelUi();
      return;
    }
    if (scroller.on) {
      scroller.on = false;
      var sm = scroller.samples, a = sm[0], z = sm[sm.length - 1];
      if (z.t - a.t > 0 && performance.now() - z.t < 80) {
        var v = (a.y - z.y) / (z.t - a.t);
        if (Math.abs(v) > 0.3) fling(v);
      }
    }
    if (lp) {
      clearTimeout(lp.timer);
      if (!lp.moved && !lp.fired && !lp.stopTap && active) {
        // A plain tap: clear a selection, otherwise focus the terminal (opens the keyboard).
        if (sel) clearSelection();
        else if (!mobileLayout || !document.body.classList.contains('hs-kbd-open')) reopenKeyboard();
      }
      lp = null;
    }
  }, { capture: true, passive: false });

  termHost.addEventListener('touchcancel', function () {
    if (lp) { clearTimeout(lp.timer); lp = null; }
    if (drag) { drag = null; anchor = null; placeSelUi(); }
  }, { capture: true });

  var lastTouch = 0;
  ['touchstart', 'touchmove', 'touchend'].forEach(function (t) {
    termHost.addEventListener(t, function () { lastTouch = Date.now(); }, { capture: true, passive: true });
  });
  ['mousedown', 'mouseup', 'click', 'dblclick'].forEach(function (t) {
    termHost.addEventListener(t, function (e) {
      if (Date.now() - lastTouch < 1000 && (sel || (lp && lp.fired)) && !selbar.contains(e.target)) {
        e.preventDefault(); e.stopPropagation();
      }
    }, true);
  });
  termHost.addEventListener('contextmenu', function (e) { if (sel || lp) e.preventDefault(); });

  // Mouse wheel / touchpad (desktop): also scroll tmux's history.
  var wheelAcc = 0;
  termHost.addEventListener('wheel', function (e) {
    if (!active) return;
    e.preventDefault(); e.stopPropagation();
    var ch = geom().ch || 16;
    wheelAcc += e.deltaMode === 1 ? e.deltaY * ch : e.deltaMode === 2 ? e.deltaY * ch * active.term.rows : e.deltaY;
    var lines = Math.trunc(wheelAcc / ch);
    if (lines) { wheelAcc -= lines * ch; scrollLinesRemote(lines); }
  }, { capture: true, passive: false });

  onTap($('hs-sel-copy'), function () {
    var s = active.term.getSelection();
    copyText(s).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
    clearSelection();
  });
  // Paste: straight from the clipboard where the browser allows it. The HA app usually does not,
  // so there a normal text field opens, where Android's own long-press "Paste" works.
  var pasteBox = $('hs-paste'), pasteArea = $('hs-paste-area');
  function pasteText(text) {
    if (!text || !active) return;
    resetField();
    active.term.paste(text);
  }
  function closePaste() { pasteBox.classList.remove('open'); pasteArea.value = ''; focusTerm(); }
  onTap($('hs-sel-paste'), async function () {
    clearSelection();
    var text = null;
    try { text = await navigator.clipboard.readText(); } catch (e) { /* not allowed here */ }
    if (text) { pasteText(text); return; }
    pasteArea.value = '';
    pasteBox.classList.add('open');
    pasteArea.focus();
  });
  onTap($('hs-paste-insert'), function () { var text = pasteArea.value; closePaste(); pasteText(text); });
  onTap($('hs-paste-cancel'), closePaste);
  pasteArea.addEventListener('paste', function (e) { // no need to tap Insert as well
    var text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    closePaste();
    pasteText(text);
  });
  onTap($('hs-sel-all'), function () {
    var t = active.term;
    sel = { s: { c: 0, r: 0 }, e: { c: t.cols - 1, r: t.buffer.active.length - 1 } };
    applySel();
  });
  onTap($('hs-sel-text'), async function () {
    clearSelection();
    var area = $('hs-textview-area');
    var text = '';
    try {
      var r = await fetch(base + 'api/sessions/' + active.sid + '/history', { cache: 'no-store' });
      if (r.ok) text = (await r.text()).replace(/\s+$/, '');
    } catch (e) { /* fall back to what the browser has */ }
    area.value = text || bufferText(active.term);
    $('hs-textview').classList.add('open');
    area.scrollTop = area.scrollHeight;
  });
  onTap($('hs-textview-close'), function () { $('hs-textview').classList.remove('open'); focusTerm(); });
  onTap($('hs-textview-copyall'), function () {
    copyText($('hs-textview-area').value).then(function (ok) { toast(ok ? 'Copied all' : 'Copy failed'); });
  });

  // ---------- Scroll bar ----------
  var scrollEl = $('hs-scroll'), thumb = $('hs-scroll-thumb');
  var barDrag = null; // { offset, until }
  function requestScrollState(tab) {
    if (tab && tab.connected && tab.ws) tab.ws.send(enc.encode('3'));
  }
  function barGeom(st) {
    var H = scrollEl.clientHeight;
    var total = st.hist + st.rows;
    var th = Math.max(36, Math.min(H, H * st.rows / Math.max(total, 1)));
    return { H: H, th: th, range: Math.max(1, H - th) };
  }
  function renderScrollbar() {
    var st = active && active.scrollState;
    if (!st || !st.hist) { scrollEl.classList.remove('show'); return; }
    scrollEl.classList.add('show');
    var g = barGeom(st);
    thumb.style.height = g.th + 'px';
    thumb.style.top = ((1 - st.pos / st.hist) * g.range) + 'px';
  }
  var gotoQueued = false;
  function barMoveTo(clientY) {
    var st = active && active.scrollState;
    if (!st || !st.hist) return;
    var g = barGeom(st);
    var top = clamp(clientY - scrollEl.getBoundingClientRect().top - barDrag.offset, 0, g.range);
    st.pos = Math.round((1 - top / g.range) * st.hist);
    renderScrollbar();
    if (gotoQueued) return;
    gotoQueued = true;
    requestAnimationFrame(function () {
      gotoQueued = false;
      if (active && active.connected) active.ws.send(enc.encode('2' + JSON.stringify({ goto: active.scrollState.pos })));
    });
  }
  scrollEl.addEventListener('pointerdown', function (e) {
    var st = active && active.scrollState;
    if (!st || !st.hist) return;
    e.preventDefault(); e.stopPropagation();
    clearSelection();
    var tr = thumb.getBoundingClientRect();
    // Grab the thumb where it was touched; touching the track centres the thumb there.
    var offset = (e.clientY >= tr.top && e.clientY <= tr.bottom) ? e.clientY - tr.top : tr.height / 2;
    barDrag = { offset: offset };
    scrollEl.classList.add('dragging');
    try { scrollEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    barMoveTo(e.clientY);
  });
  scrollEl.addEventListener('pointermove', function (e) { if (barDrag) { e.preventDefault(); barMoveTo(e.clientY); } });
  var endBarDrag = function () {
    if (!barDrag) return;
    barDrag = null;
    scrollEl.classList.remove('dragging');
    setTimeout(function () { requestScrollState(active); }, 150);
  };
  scrollEl.addEventListener('pointerup', endBarDrag);
  scrollEl.addEventListener('pointercancel', endBarDrag);
  ['touchstart', 'touchmove', 'touchend', 'mousedown', 'click'].forEach(function (t) {
    scrollEl.addEventListener(t, function (e) { e.stopPropagation(); if (t !== 'click' && e.cancelable) e.preventDefault(); }, { passive: false });
  });
  // Keep the bar current while output arrives (history grows).
  setInterval(function () {
    if (active && !document.hidden && !barDrag) requestScrollState(active);
  }, 1500);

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
    return v;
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
      var input;
      if (f.type === 'font') {
        input = document.createElement('select');
        var current = lookValue(f).replace(/'/g, '"');
        var found = false;
        FONTS.forEach(function (font) {
          var o = document.createElement('option');
          o.value = font.css; o.textContent = font.label;
          o.style.fontFamily = font.css;
          if (font.css === current) { o.selected = true; found = true; }
          input.appendChild(o);
        });
        if (!found) {
          var o = document.createElement('option');
          o.value = current; o.textContent = current.split(',')[0].replace(/"/g, '') + ' (custom.css)';
          o.selected = true;
          input.insertBefore(o, input.firstChild);
        }
      } else {
        input = document.createElement('input');
        input.type = f.type;
        if (f.min) { input.min = f.min; input.max = f.max; }
        input.value = lookValue(f);
      }
      input.id = id;
      var onChange = function () {
        var v = input.value.trim();
        if (!v) return;
        if (f.type === 'color' && f.alpha) v += f.alpha;
        if (f.type === 'number') v = String(clamp(parseFloat(v) || f.min, f.min, f.max));
        draft.theme[f.k] = v;
        applyTheme(draft.theme);
      };
      input.addEventListener('input', onChange);
      input.addEventListener('change', onChange);
      var reset = document.createElement('button');
      reset.className = 'hs-reset'; reset.textContent = '↺'; reset.title = 'Reset';
      reset.addEventListener('click', function () {
        delete draft.theme[f.k];
        applyTheme(draft.theme);
        renderLook();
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
      card.style.borderLeft = '4px solid ' + (c.color || '#999');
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
      var opts = document.createElement('div');
      opts.className = 'hs-conn-opts';
      var color = document.createElement('input');
      color.type = 'color'; color.value = c.color || '#999999'; color.title = 'Colour';
      color.addEventListener('input', function () { c.color = color.value; card.style.borderLeft = '4px solid ' + c.color; });
      var promptBox = document.createElement('input');
      promptBox.type = 'checkbox'; promptBox.checked = c.prompt !== false;
      promptBox.id = 'hs-prompt-' + i;
      promptBox.addEventListener('change', function () { c.prompt = promptBox.checked; });
      var promptLabel = document.createElement('label');
      promptLabel.htmlFor = promptBox.id; promptLabel.textContent = 'Prompt';
      opts.appendChild(color); opts.appendChild(promptBox); opts.appendChild(promptLabel);
      card.appendChild(opts);
      var del = document.createElement('button');
      del.className = 'hs-btn hs-del'; del.textContent = 'Delete';
      del.addEventListener('click', function () { draft.connections.splice(i, 1); renderConnList(); });
      card.appendChild(del);
      box.appendChild(card);
    });
  }
  $('hs-conn-add').addEventListener('click', function () {
    draft.connections.push({ id: randomId(), name: '', host: '', user: '', port: null, identity_file: '',
      color: randomColor(), prompt: true });
    renderConnList();
    var cards = $('hs-conn-list').querySelectorAll('.hs-conn');
    cards[cards.length - 1].querySelector('input').focus();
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
    closeMenu();
    draft = clone(settings);
    delete draft.public_key;
    renderConnList();
    renderLook();
    $('hs-keys-edit').value = rowsToText(draft.keys);
    $('hs-layout').value = draft.layout;
    $('hs-pubkey').value = settings.public_key || '(no key yet)';
    $('hs-settings-error').textContent = '';
    panel.classList.add('open');
    if (active) active.term.blur();
    kbd.blur();
  }
  function closeSettings() { panel.classList.remove('open'); draft = null; focusTerm(); }
  function cancelSettings() {
    applyTheme(settings.theme);
    renderKeys(settings.keys);
    applyLayout(settings.layout);
    closeSettings();
  }
  onTap($('hs-gear'), function () { if (panel.classList.contains('open')) cancelSettings(); else openSettings(); });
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
  onTap($('hs-new'), function () { if (menu.classList.contains('open')) closeMenu(); else openMenu(); });
  // ⌨ also resets the keyboard's input state, in case it ever gets stuck.
  onTap($('hs-kbd'), function () {
    resetField();
    reopenKeyboard();
  });

  // ---------- Start ----------
  if (window.ResizeObserver) new ResizeObserver(function () { if (active) fitTab(active); placeSelUi(); }).observe(termHost);

  applyLayout(settings.layout);
  applyTheme(settings.theme);
  renderKeys(settings.keys);

  var sessions = [];
  try {
    var sr = await fetch(base + 'api/sessions', { cache: 'no-store' });
    if (sr.ok) sessions = await sr.json();
  } catch (e) { /* none */ }
  sessions.forEach(function (s) { makeTab(s.id, s.conn); });
  renderTabs();
  if (!tabs.length) {
    newTab('');
  } else {
    var want = store.get('hs-active');
    activate(tabs.filter(function (t) { return t.sid === want; })[0] || tabs[tabs.length - 1]);
  }
  fitViewport();
  window.hsTabs = tabs;
  Object.defineProperty(window, 'hsTerm', { get: function () { return active && active.term; } });
})();
