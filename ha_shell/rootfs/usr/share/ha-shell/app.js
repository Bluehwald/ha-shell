/* HA Shell – browser side. Talks the ttyd websocket protocol. */
(function () {
  'use strict';

  var cfg = { keys: '', connections: [] };
  try { cfg = JSON.parse(document.getElementById('hs-config').textContent); } catch (e) { /* defaults */ }

  // ---------- Layout: touch controls only where they help ----------
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var mobile = cfg.layout === 'mobile' || (cfg.layout !== 'desktop' && coarse);
  document.body.classList.add(mobile ? 'hs-mobile' : 'hs-desktop');

  var enc = new TextEncoder();
  var dec = new TextDecoder();
  var $ = function (id) { return document.getElementById(id); };

  // ---------- Theme from CSS custom properties ----------
  var rootStyle = getComputedStyle(document.documentElement);
  var cssVar = function (name) { return rootStyle.getPropertyValue(name).trim(); };
  var themeKeys = ['background', 'foreground', 'cursor', 'cursorAccent', 'selectionBackground',
    'selectionForeground', 'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
    'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta',
    'brightCyan', 'brightWhite'];
  var theme = {};
  themeKeys.forEach(function (k) {
    var v = cssVar('--term-' + k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }));
    if (v) theme[k] = v;
  });

  var term = new Terminal({
    theme: theme,
    fontSize: parseFloat(cssVar('--term-font-size')) || 14,
    fontFamily: cssVar('--term-font-family') || 'monospace',
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: true
  });
  var fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open($('hs-term'));
  window.hsTerm = term;

  // ---------- Connection handling (ttyd protocol) ----------
  var ws = null;
  var connected = false;
  var connIdx = '';
  try {
    var saved = localStorage.getItem('hs-conn');
    if (saved !== null && (saved === '' || Number(saved) < cfg.connections.length)) connIdx = saved;
  } catch (e) { /* storage unavailable */ }

  var select = $('hs-conn');
  var addOpt = function (value, label) {
    var o = document.createElement('option');
    o.value = value; o.textContent = label; select.appendChild(o);
  };
  addOpt('', 'Local shell');
  cfg.connections.forEach(function (c, i) { addOpt(String(i), c.name); });
  select.value = connIdx;
  select.addEventListener('change', function () {
    connIdx = select.value;
    try { localStorage.setItem('hs-conn', connIdx); } catch (e) { /* ignore */ }
    connect();
    term.focus();
  });

  function send(data) {
    if (connected && ws) ws.send(enc.encode('0' + data));
  }

  function sendResize() {
    if (connected && ws) ws.send(enc.encode('1' + JSON.stringify({ columns: term.cols, rows: term.rows })));
  }

  function connect() {
    if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* ignore */ } }
    connected = false;
    term.reset();
    var base = location.pathname.replace(/\/+$/, '');
    var url = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + base + '/ws' +
      (connIdx !== '' ? '?arg=' + encodeURIComponent(connIdx) : '');
    ws = new WebSocket(url, ['tty']);
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      connected = true;
      fit.fit();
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
    var rest = data.slice(1);
    if (used.ctrl) c = ctrlChar(c);
    if (used.alt) c = '\x1b' + c;
    return c + rest;
  }

  var pasting = false;
  term.onData(function (data) {
    if (!connected) {
      if (data === '\r') { connect(); }
      return;
    }
    send(pasting ? data : applyMods(data));
  });
  term.onResize(sendResize);

  // ---------- Key bar ----------
  var labels = { ESC: 'Esc', TAB: '⇥', CTRL: 'Ctrl', ALT: 'Alt', LEFT: '←', RIGHT: '→', UP: '↑',
    DOWN: '↓', HOME: 'Home', END: 'End', PGUP: 'PgUp', PGDN: 'PgDn', DEL: 'Del', INS: 'Ins',
    ENTER: '⏎', BKSP: '⌫', SPACE: '␣' };
  var tilde = { PGUP: 5, PGDN: 6, DEL: 3, INS: 2, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21,
    F11: 23, F12: 24 };
  var letter = { UP: 'A', DOWN: 'B', RIGHT: 'C', LEFT: 'D', HOME: 'H', END: 'F',
    F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };

  function keySequence(tok) {
    var used = consumeMods();
    var m = 1 + (used.alt ? 2 : 0) + (used.ctrl ? 4 : 0);
    var appCursor = term.modes && term.modes.applicationCursorKeysMode;
    if (letter[tok]) {
      var L = letter[tok];
      if (m > 1) return '\x1b[1;' + m + L;
      if (/^F/.test(tok)) return '\x1bO' + L;
      return (appCursor ? '\x1bO' : '\x1b[') + L;
    }
    if (tilde[tok]) return '\x1b[' + tilde[tok] + (m > 1 ? ';' + m : '') + '~';
    var simple = { ESC: '\x1b', TAB: '\t', ENTER: '\r', BKSP: '\x7f', SPACE: ' ' }[tok];
    return (used.alt ? '\x1b' : '') + (used.ctrl && tok === 'SPACE' ? '\x00' : simple);
  }

  function pressKey(tok) {
    if (tok === 'CTRL') return cycleMod('ctrl');
    if (tok === 'ALT') return cycleMod('alt');
    if (!connected) return;
    if (letter[tok] || tilde[tok] || labels[tok]) send(keySequence(tok));
    else send(applyMods(tok));
  }

  // Tap handling that keeps the on-screen keyboard open and lets the bar scroll.
  function onTap(el, action) {
    var startX = 0, startY = 0, moved = false;
    el.addEventListener('touchstart', function (e) {
      moved = false; startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (Math.abs(e.touches[0].clientX - startX) > 10 || Math.abs(e.touches[0].clientY - startY) > 10) moved = true;
    }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (e.cancelable) e.preventDefault();
      if (!moved) action();
    });
    el.addEventListener('mousedown', function (e) { e.preventDefault(); });
    el.addEventListener('click', function () { action(); });
  }

  var keyBar = $('hs-keys');
  (cfg.keys || '').trim().split(/\s+/).filter(Boolean).forEach(function (tok) {
    var up = tok.toUpperCase();
    var special = labels[up] || letter[up] || tilde[up];
    var b = document.createElement('button');
    b.className = 'hs-key';
    b.textContent = special ? (labels[up] || up) : tok;
    b.dataset.key = special ? up : tok;
    if (up === 'CTRL') modButtons.ctrl.push(b);
    if (up === 'ALT') modButtons.alt.push(b);
    onTap(b, function () { pressKey(special ? up : tok); });
    keyBar.appendChild(b);
  });
  if (!keyBar.children.length) keyBar.style.display = 'none';

  // ---------- Copy / paste ----------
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

  // Desktop shortcuts: Ctrl+Shift+C copies the selection, Ctrl+Shift+V pastes (browser paste).
  term.attachCustomKeyEventHandler(function (e) {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    var k = e.key.toLowerCase();
    if (k === 'c') {
      var sel = term.getSelection();
      if (sel) copyText(sel).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
      e.preventDefault();
      return false;
    }
    if (k === 'v') return false;
    return true;
  });

  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); term.focus(); }

  onTap($('hs-copy'), function () {
    var sel = term.getSelection();
    if (sel) {
      copyText(sel).then(function (ok) { toast(ok ? 'Copied' : 'Copy failed'); });
      term.clearSelection();
      return;
    }
    var area = $('hs-textview-area');
    area.value = bufferText();
    openModal('hs-textview');
    area.scrollTop = area.scrollHeight;
  });
  onTap($('hs-textview-close'), function () { closeModal('hs-textview'); });
  onTap($('hs-textview-copyall'), function () {
    copyText($('hs-textview-area').value).then(function (ok) { toast(ok ? 'Copied all' : 'Copy failed'); });
  });
  // Native selection inside the text view: copy what is selected on demand.
  $('hs-textview-area').addEventListener('copy', function () { toast('Copied'); });

  function doPaste(text) {
    if (!text) return;
    pasting = true;
    try { term.paste(text); } finally { pasting = false; }
  }
  onTap($('hs-paste'), function () {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (t) { doPaste(t); term.focus(); }, function () {
        $('hs-paste-area').value = '';
        openModal('hs-pasteview');
        $('hs-paste-area').focus();
      });
    } else {
      $('hs-paste-area').value = '';
      openModal('hs-pasteview');
      $('hs-paste-area').focus();
    }
  });
  onTap($('hs-paste-cancel'), function () { closeModal('hs-pasteview'); });
  onTap($('hs-paste-send'), function () {
    var t = $('hs-paste-area').value;
    closeModal('hs-pasteview');
    doPaste(t);
  });

  onTap($('hs-reconnect'), function () { connect(); term.focus(); });
  onTap($('hs-kbd'), function () { term.focus(); });

  // ---------- Layout ----------
  function fitNow() { try { fit.fit(); } catch (e) { /* not visible yet */ } }
  if (window.ResizeObserver) new ResizeObserver(fitNow).observe($('hs-term'));
  if (window.visualViewport) {
    var vv = window.visualViewport;
    var onVV = function () { document.body.style.height = vv.height + 'px'; window.scrollTo(0, 0); fitNow(); };
    vv.addEventListener('resize', onVV);
    onVV();
  }
  window.addEventListener('resize', fitNow);

  fitNow();
  connect();
  term.focus();
})();
