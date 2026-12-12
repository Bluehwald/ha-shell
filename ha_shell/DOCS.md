# HA Shell

A web terminal for Home Assistant that works on desktop and on a phone. On touch devices it
adds a Termux-style key bar and long-press selection. A settings menu (⚙) manages saved SSH
connections, colours, keys and layout.

It opens through Ingress (sidebar or app page), so only Home Assistant admins can reach it.
It does not open any port.

## Settings (⚙)

Everything is saved in `settings.json` in the app's config folder
(`/addon_configs/<id>_ha_shell/`), never in the git repository, and takes effect right away.

- **Connections:** name, host, user, port and an optional key file. They appear in the
  dropdown at the top, and picking one connects. The tab also shows the app's SSH public key
  to add to `~/.ssh/authorized_keys` on your machines. Password login works too: ssh asks for
  the password in the terminal.
- **Look:** colours, font, key size. Changes show live behind the panel; ↺ resets a value.
- **Keys:** the key bar, one line per row, with keys separated by spaces. Special keys:
  `ESC TAB CTRL ALT UP DOWN LEFT RIGHT HOME END PGUP PGDN DEL INS ENTER BKSP SPACE F1…F12`.
  Anything else is typed literally.
- **General:** layout `auto` (key bar only on touch devices), `mobile` or `desktop`.

## Mobile

- **Ctrl / Alt** are sticky: tap once to arm them for the next key, tap again to lock them,
  and a third time to release them.
- **Selecting text:** long-press a word to select it, then drag the handles (or keep your
  finger down and drag) to extend the selection. The bubble offers **Copy**, **All**, and
  **Text**, which opens the scrollback as plain text for native selection.
- **Paste:** use your keyboard's clipboard or paste function.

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
