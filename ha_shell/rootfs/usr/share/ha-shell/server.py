"""HA Shell server: serves the page, stores settings and runs terminals (ttyd-compatible protocol)."""
import asyncio
import colorsys
import random
import secrets
import fcntl
import json
import os
import pty
import re
import signal
import struct
import termios

from aiohttp import WSMsgType, web

SHARE = os.environ.get("HS_SHARE", "/usr/share/ha-shell")
CONFIG = os.environ.get("HS_CONFIG_DIR", "/config")
SETTINGS = os.path.join(CONFIG, "settings.json")
CUSTOM_CSS = os.path.join(CONFIG, "custom.css")
PUBKEY = os.path.join(CONFIG, "ssh", "id_ed25519.pub")
LAUNCH = os.environ.get("HS_LAUNCH", "/usr/local/bin/hs-launch")
TMUX = ["tmux", "-L", "hs", "-f", os.path.join(SHARE, "tmux.conf")]
PORT = int(os.environ.get("HS_PORT", "7681"))
# Home Assistant Ingress connects from this address; nothing else may talk to us.
ALLOWED = {"172.30.32.2", "127.0.0.1", "::1"}
ALLOW_ANY = os.environ.get("HS_ALLOW_ANY") == "1"

DEFAULTS = {
    "layout": "auto",
    "keys": [
        ["ESC", "/", "-", "HOME", "UP", "END", "PGUP"],
        ["TAB", "CTRL", "ALT", "LEFT", "DOWN", "RIGHT", "PGDN"],
    ],
    "theme": {},
    "connections": [],
}

THEME_KEYS = {
    "term-background", "term-foreground", "term-cursor", "term-selection-background",
    "term-font-size", "term-font-family", "hs-bar-background", "hs-bar-foreground",
    "hs-key-background", "hs-key-active", "hs-key-locked", "hs-key-height", "hs-key-font-size",
    "prompt-color", "input-color",
}
HEX_ONLY = {"prompt-color", "input-color"}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
ID = re.compile(r"^[a-z0-9]{1,16}$")


def random_color():
    r, g, b = colorsys.hls_to_rgb(random.random(), 0.65, 0.65)
    return "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))


def new_id():
    return secrets.token_hex(4)


def write_settings(data):
    tmp = SETTINGS + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.chmod(tmp, 0o600)
    os.replace(tmp, SETTINGS)
SAFE_CSS_VALUE = re.compile(r"^[#\w\s.,()%\"'-]{1,120}$")


def load_settings():
    data = {}
    try:
        with open(SETTINGS, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        pass
    out = json.loads(json.dumps(DEFAULTS))
    if isinstance(data, dict):
        out.update({k: v for k, v in data.items() if k in DEFAULTS})
    # Older settings: give every connection a stable id and a colour of its own.
    changed = False
    for c in out.get("connections", []):
        if isinstance(c, dict):
            if not ID.match(str(c.get("id", ""))):
                c["id"] = new_id()
                changed = True
            if not HEX.match(str(c.get("color", ""))):
                c["color"] = random_color()
                changed = True
            if "prompt" not in c:
                c["prompt"] = True
                changed = True
    if changed and data:
        write_settings(out)
    return out


def validate(data):
    if not isinstance(data, dict):
        raise ValueError("settings must be an object")
    out = {}

    layout = data.get("layout", "auto")
    if layout not in ("auto", "mobile", "desktop"):
        raise ValueError("layout must be auto, mobile or desktop")
    out["layout"] = layout

    keys = data.get("keys", DEFAULTS["keys"])
    if not isinstance(keys, list) or len(keys) > 6:
        raise ValueError("keys must be a list of up to 6 rows")
    rows = []
    for row in keys:
        if not isinstance(row, list) or len(row) > 20:
            raise ValueError("each key row must be a list of up to 20 keys")
        rows.append([str(k)[:16] for k in row if str(k).strip()])
    out["keys"] = [r for r in rows if r]

    theme = data.get("theme", {})
    if not isinstance(theme, dict):
        raise ValueError("theme must be an object")
    clean = {}
    for k, v in theme.items():
        if k not in THEME_KEYS:
            continue
        v = str(v).strip()
        if not SAFE_CSS_VALUE.match(v) or (k in HEX_ONLY and not HEX.match(v)):
            raise ValueError(f"invalid value for {k}")
        clean[k] = v
    out["theme"] = clean

    conns = data.get("connections", [])
    if not isinstance(conns, list) or len(conns) > 100:
        raise ValueError("connections must be a list")
    clean_conns = []
    for c in conns:
        if not isinstance(c, dict):
            raise ValueError("each connection must be an object")
        name = str(c.get("name", "")).strip()[:60]
        host = str(c.get("host", "")).strip()[:255]
        if not name or not host:
            raise ValueError("every connection needs a name and a host")
        if host.startswith("-") or re.search(r"\s", host):
            raise ValueError(f"invalid host for {name}")
        user = str(c.get("user") or "").strip()[:64]
        if user.startswith("-") or re.search(r"[\s@]", user):
            raise ValueError(f"invalid user for {name}")
        port = c.get("port")
        if port in (None, ""):
            port = None
        else:
            port = int(port)
            if not 1 <= port <= 65535:
                raise ValueError(f"invalid port for {name}")
        ident = str(c.get("identity_file") or "").strip()[:255]
        cid = str(c.get("id") or "")
        if not ID.match(cid) or cid in {x["id"] for x in clean_conns}:
            cid = new_id()
        color = str(c.get("color") or "")
        if not HEX.match(color):
            color = random_color()
        clean_conns.append({"id": cid, "name": name, "host": host, "user": user, "port": port,
                            "identity_file": ident, "color": color,
                            "prompt": c.get("prompt", True) is not False})
    out["connections"] = clean_conns
    return out


@web.middleware
async def ingress_only(request, handler):
    if not ALLOW_ANY and request.remote not in ALLOWED:
        raise web.HTTPForbidden(text="HA Shell is only reachable through Home Assistant.")
    response = await handler(request)
    response.headers["Cache-Control"] = "no-store"
    return response


async def index(_request):
    return web.FileResponse(os.path.join(SHARE, "web", "index.html"))


async def custom_css(_request):
    try:
        with open(CUSTOM_CSS, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        text = ""
    return web.Response(text=text, content_type="text/css")


async def get_settings(_request):
    data = load_settings()
    try:
        with open(PUBKEY, encoding="utf-8") as f:
            data["public_key"] = f.read().strip()
    except OSError:
        data["public_key"] = ""
    return web.json_response(data)


async def put_settings(request):
    try:
        data = validate(await request.json())
    except (ValueError, TypeError) as err:
        return web.json_response({"error": str(err)}, status=400)
    write_settings(data)
    return web.json_response(data)


async def tmux(*args):
    proc = await asyncio.create_subprocess_exec(
        *TMUX, *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    out, _ = await proc.communicate()
    return proc.returncode, out.decode(errors="replace")


async def list_sessions(_request):
    code, out = await tmux("list-sessions", "-F", "#{session_name}|#{@hs_conn}|#{session_created}")
    sessions = []
    if code == 0:
        for line in out.splitlines():
            name, conn, created = (line.split("|") + ["", ""])[:3]
            if name.startswith("hs-"):
                sessions.append({"id": name[3:], "conn": conn, "created": int(created or 0)})
    sessions.sort(key=lambda s: s["created"])
    return web.json_response(sessions)


async def session_history(request):
    sid = request.match_info["sid"]
    if not ID.match(sid):
        raise web.HTTPBadRequest()
    _, out = await tmux("capture-pane", "-p", "-J", "-S", "-10000", "-t", f"=hs-{sid}:")
    return web.Response(text=out.rstrip("\n") + "\n", content_type="text/plain")


SHELLS = {"bash", "sh", "ash", "dash", "zsh", "fish", "hs-session"}


def only_shell_running(pane_pid):
    """Is nothing but a shell in the pane's foreground? tmux names just the job's leader, so
    `git log | less` can show up as "bash" there while less is still running."""
    def stat(pid):
        with open(f"/proc/{pid}/stat", encoding="utf-8", errors="replace") as f:
            head, tail = f.read().rsplit(")", 1)
        return head.split("(", 1)[1], tail.split()
    try:
        foreground = stat(pane_pid)[1][5]  # tpgid
    except (OSError, IndexError):
        return False
    names = set()
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            name, fields = stat(pid)
        except (OSError, IndexError):
            continue  # ended meanwhile
        if fields[2] == foreground and fields[0] != "Z":
            names.add(name)
    return bool(names) and names <= SHELLS


class Scroller:
    """Scrolls a session through tmux's own history (copy mode); typing leaves it again."""

    def __init__(self, sid, ws):
        self.target = f"=hs-{sid}:"
        self.ws = ws
        self.copy = False
        self.lock = asyncio.Lock()

    async def _state(self, repair=True):
        _, out = await tmux(
            "display-message", "-p", "-t", self.target,
            "#{alternate_on}|#{pane_in_mode}|#{scroll_position}|#{history_size}|"
            "#{pane_height}|#{pane_current_command}|#{pane_tty}|#{pane_pid}")
        parts = (out.strip().split("|") + [""] * 8)[:8]
        num = lambda v: int(v) if v.isdigit() else 0
        st = {"alt": parts[0] == "1", "mode": parts[1] == "1", "pos": num(parts[2]),
              "hist": num(parts[3]), "rows": num(parts[4]), "cmd": parts[5], "tty": parts[6]}
        if not st["mode"]:
            st["pos"] = 0
        if (repair and st["alt"] and st["cmd"] in SHELLS and st["tty"].startswith("/dev/")
                and only_shell_running(parts[7])):
            # A full-screen program ended without leaving the alternate screen (crash,
            # dropped ssh…). Only a shell is running, so switch back to the normal screen,
            # where the history is.
            try:
                with open(st["tty"], "wb", buffering=0) as tty:
                    tty.write(b"\x1b[?1047l")
                await asyncio.sleep(0.05)
                return await self._state(repair=False)
            except OSError:
                pass
        return st

    async def _send_state(self, st):
        if not self.ws.closed:
            await self.ws.send_bytes(b"3" + json.dumps(
                {"pos": st["pos"], "hist": 0 if st["alt"] else st["hist"],
                 "rows": st["rows"]}).encode())

    async def _scroll(self, st, lines):
        n = str(min(abs(lines), 100000))
        if lines < 0:
            if not st["mode"]:
                await tmux("copy-mode", "-e", "-t", self.target)
            await tmux("send-keys", "-t", self.target, "-X", "-N", n, "scroll-up")
            self.copy = True
        elif st["mode"]:
            await tmux("send-keys", "-t", self.target, "-X", "-N", n, "scroll-down")

    async def scroll(self, lines):
        async with self.lock:
            st = await self._state()
            if st["alt"]:  # full-screen program (less, man, htop…): arrow keys
                await tmux("send-keys", "-t", self.target, "-N", str(min(abs(lines), 500)),
                           "Up" if lines < 0 else "Down")
                return
            await self._scroll(st, lines)
            await self._send_state(await self._state())

    async def goto(self, pos):
        """Scroll so that `pos` lines of history are below the screen (0 = bottom)."""
        async with self.lock:
            st = await self._state()
            if st["alt"]:
                return
            pos = max(0, min(int(pos), st["hist"]))
            if pos == 0 and st["mode"]:
                await tmux("send-keys", "-t", self.target, "-X", "cancel")
                self.copy = False
            elif pos != st["pos"]:
                await self._scroll(st, st["pos"] - pos)
            await self._send_state(await self._state())

    async def report(self):
        async with self.lock:
            await self._send_state(await self._state())

    async def leave(self):
        if self.copy:
            self.copy = False
            async with self.lock:
                await tmux("send-keys", "-t", self.target, "-X", "cancel")


async def close_session(request):
    sid = request.match_info["sid"]
    if not ID.match(sid):
        raise web.HTTPBadRequest()
    await tmux("kill-session", "-t", f"=hs-{sid}")
    return web.json_response({"ok": True})


async def terminal(request):
    ws = web.WebSocketResponse(protocols=("tty",), heartbeat=30)
    await ws.prepare(request)

    first = await ws.receive()
    if first.type not in (WSMsgType.TEXT, WSMsgType.BINARY):
        return ws
    try:
        hello = json.loads(first.data if first.type == WSMsgType.TEXT else first.data.decode())
        cols, rows = int(hello.get("columns", 80)), int(hello.get("rows", 24))
    except (ValueError, AttributeError):
        cols, rows = 80, 24

    sid = request.query.get("session", "")
    conn = request.query.get("conn", "")
    if not ID.match(sid) or (conn and not ID.match(conn)):
        await ws.close()
        return ws
    args = [sid, conn, str(cols), str(rows)]
    # The page may have been left while scrolled up. The session is then still in copy mode,
    # which would swallow the first keys typed.
    await tmux("send-keys", "-t", f"=hs-{sid}:", "-X", "cancel")

    pid, fd = pty.fork()
    if pid == 0:
        signal.signal(signal.SIGINT, signal.SIG_DFL)
        os.environ["TERM"] = "xterm-256color"
        os.execv("/bin/bash", ["/bin/bash", LAUNCH] + args)

    def resize(c, r):
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", max(r, 1), max(c, 1), 0, 0))

    resize(cols, rows)
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    def on_read():
        try:
            data = os.read(fd, 65536)
        except OSError:
            data = b""
        if not data:
            loop.remove_reader(fd)
            queue.put_nowait(None)
        else:
            queue.put_nowait(data)

    loop.add_reader(fd, on_read)

    async def pump():
        while True:
            data = await queue.get()
            if data is None:
                await ws.close()
                return
            await ws.send_bytes(b"0" + data)

    pump_task = asyncio.create_task(pump())
    scroller = Scroller(sid, ws)
    try:
        async for msg in ws:
            if msg.type not in (WSMsgType.TEXT, WSMsgType.BINARY):
                break
            raw = msg.data.encode() if msg.type == WSMsgType.TEXT else msg.data
            cmd, body = raw[:1], raw[1:]
            if cmd == b"0":
                await scroller.leave()
                os.write(fd, body)
            elif cmd == b"2":
                try:
                    req = json.loads(body)
                    if "goto" in req:
                        await scroller.goto(int(req["goto"]))
                    else:
                        await scroller.scroll(int(req["scroll"]))
                except (ValueError, KeyError, TypeError):
                    pass
            elif cmd == b"3":
                await scroller.report()
            elif cmd == b"1":
                try:
                    size = json.loads(body)
                    resize(int(size["columns"]), int(size["rows"]))
                except (ValueError, KeyError, TypeError):
                    pass
    finally:
        pump_task.cancel()
        try:
            loop.remove_reader(fd)
        except (ValueError, OSError):
            pass
        try:
            os.kill(pid, signal.SIGHUP)
        except ProcessLookupError:
            pass
        os.close(fd)
        for _ in range(50):
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
            await asyncio.sleep(0.1)
        else:
            try:
                os.kill(pid, signal.SIGKILL)
                os.waitpid(pid, 0)
            except (ProcessLookupError, ChildProcessError):
                pass
    return ws


def main():
    app = web.Application(middlewares=[ingress_only])
    app.router.add_get("/", index)
    app.router.add_get("/custom.css", custom_css)
    app.router.add_get("/api/settings", get_settings)
    app.router.add_put("/api/settings", put_settings)
    app.router.add_get("/api/sessions", list_sessions)
    app.router.add_delete("/api/sessions/{sid}", close_session)
    app.router.add_get("/api/sessions/{sid}/history", session_history)
    app.router.add_get("/ws", terminal)
    app.router.add_static("/static/", os.path.join(SHARE, "web"))
    web.run_app(app, port=PORT, print=None)


if __name__ == "__main__":
    main()
