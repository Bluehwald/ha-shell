# HA Shell

A web terminal for Home Assistant that works on desktop and on a phone: on touch devices it adds a key bar with Esc, Tab, Ctrl,
Alt, arrows and more, Copy/Paste buttons, a custom stylesheet and saved SSH connections.

It opens through Ingress (sidebar or add-on page), so it is protected by your Home Assistant
login. It does not open any port.

## Desktop and mobile

The `layout` option controls the touch controls (key bar, Copy/Paste and keyboard buttons):

- `auto` (default): they are shown on touch devices and hidden on desktop
- `mobile` / `desktop`: always show or always hide them

On desktop, select text and press **Ctrl+Shift+C** to copy, and **Ctrl+Shift+V** to paste.

## Key bar

- **Ctrl / Alt** are sticky: tap once to arm them for the next key (blue), tap again to lock
  them (orange), and tap a third time to release them. Example: tap **Ctrl**, then type `c`.
- Arrows, Home/End and PgUp/PgDn also work together with Ctrl/Alt.
- You set the layout with the `keys` option: special names are
  `ESC TAB CTRL ALT LEFT DOWN UP RIGHT HOME END PGUP PGDN DEL INS ENTER BKSP SPACE F1…F12`,
  and anything else is typed literally.

## Copy & paste

- **Copy** copies the current selection. With nothing selected, it opens a text view of the
  scrollback, where you can select text with normal long-press selection, or use **Copy all**.
- **Paste** reads the clipboard. If the browser or the HA app blocks clipboard access, a box
  opens: paste into it and press **Send**.

## Custom look

The add-on creates `custom.css` in its config folder:
`/addon_configs/<id>_ha_shell/custom.css` (reachable with the File editor, Studio Code
Server or Samba). Terminal colours and fonts are CSS variables (`--term-background`,
`--term-font-size`, …), and every element can be restyled. **Restart the add-on** after
changes.

## Saved SSH connections

You add them in the add-on **Configuration** tab:

```yaml
connections:
  - name: NAS
    host: 192.168.1.10
    user: admin
    port: 22
  - name: Raspberry Pi
    host: pi.local
    user: pi
```

They appear in the dropdown at the top, and picking one connects right away. The settings
live only in Home Assistant (and its backups), never in the git repository. The browser only
receives the names.

**Keys:** on first start, the add-on creates `/addon_configs/<id>_ha_shell/ssh/id_ed25519`
and prints the public key in the add-on log. Add it to `~/.ssh/authorized_keys` on each target.
`identity_file` lets you use another key from that folder. You can also put an OpenSSH
`config` file in the same folder.

New hosts are trusted on first connect (`accept-new`) and stored in `ssh/known_hosts`.
Password login works too: ssh just asks for it in the terminal.

## Local shell

"Local shell" opens bash in the add-on container. It starts in `/homeassistant` (your HA
config), with `/share`, `/media`, `/ssl`, `/backup` and the `ha` CLI available.
