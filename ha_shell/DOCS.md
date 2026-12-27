# HA Shell

A web terminal for Home Assistant that works on desktop and on a phone. On touch devices it
adds a Termux-style key bar and long-press selection. A settings menu (⚙) manages saved SSH
connections, colours, keys and layout.

It opens through Ingress (sidebar or app page), so only Home Assistant admins can reach it.
It does not open any port.

## Tabs and sessions

Open new tabs with **+**: a local shell or one of your saved connections. Each tab runs in its
own tmux session on Home Assistant, so closing the browser or the app does not end it: when you
open HA Shell again (on any device), your tabs come back exactly where you left them, including
their recent output. Close a tab with **×** (tap twice to confirm); typing `exit` also closes it.
Sessions end when the app restarts or Home Assistant reboots.

## Settings (⚙)

Everything is saved in `settings.json` in the app's config folder
(`/addon_configs/<id>_ha_shell/`), never in the git repository, and takes effect right away.

- **Connections:** name, host, user, port, an optional key file and a colour. They appear in
  the **+** menu. The colour marks the tab and the remote prompt (`<name>$`). With **Prompt**
  ticked, HA Shell sets that prompt on the remote machine (needs bash there). Untick it to keep
  the machine's own prompt. The tab also shows the app's SSH public key
  to add to `~/.ssh/authorized_keys` on your machines. Password login works too: ssh asks for
  the password in the terminal.
- **Look:** colours for output text, typed commands and the `ha-shell#` prompt, the font
  (four bundled fonts that work on every device, plus fonts installed on the current device),
  and sizes. Changes show live behind the panel; ↺ resets a value. Prompt and typed-command
  colours apply to new tabs.
- **Keys:** the key bar, one line per row, with keys separated by spaces. Special keys:
  `ESC TAB CTRL ALT UP DOWN LEFT RIGHT HOME END PGUP PGDN DEL INS ENTER BKSP SPACE F1…F12`.
  Anything else is typed literally.
- **General:** layout `auto` (key bar only on touch devices), `mobile` or `desktop`.

## Mobile

The key bar stays visible above the on-screen keyboard, in portrait and landscape. In
landscape the bars get more compact; while the keyboard is open there, the tab bar hides and
all keys share one line.

- **Ctrl / Alt** are sticky: tap once to arm them for the next key, tap again to lock them,
  and a third time to release them.
- **Scrolling:** swipe up or down (a quick flick keeps scrolling), or drag the scroll bar on
  the right; tapping its track jumps there. You scroll through the
  session's history (10,000 lines); typing anything jumps back to the bottom. In full-screen
  programs like `less` or `htop`, swiping moves line by line.
- **Selecting text:** hold your finger still on a word for half a second to select it,
  then drag the handles (or keep your finger down and drag) to extend the selection. The bubble
  offers **Copy**, **Paste**, **All**, and **Text**, which opens the session's full history as
  plain text.
- **Paste:** use **Paste** in that bubble or your keyboard's clipboard. Where the app does not
  let HA Shell read the clipboard, **Paste** opens a text field to paste into.

## Desktop

Select text with the mouse, then press **Ctrl+Shift+C** to copy. **Ctrl+Shift+V** pastes.

## Custom CSS

For styling beyond the Look tab, edit `custom.css` in the app's config folder and reload
the page. Values set in the Look tab take priority over the same variables in custom.css.

## SSH details

The key is `ssh/id_ed25519` in the app's config folder, created on first start. You can also
put an OpenSSH `config` file there. New hosts are trusted on first connect (`accept-new`) and
stored in `ssh/known_hosts`.

## Local shell

"Local shell" opens bash in the app container. It starts in `/homeassistant` (your HA
config), with `/share`, `/media`, `/ssl`, `/backup` and the `ha` CLI available.
