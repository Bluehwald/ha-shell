# Changelog

## 0.3.1

- Fix: SSH tabs keep their connection after a reload with newer tmux versions

## 0.3.0

- Tabs: open local shells and SSH connections side by side, close with ×
- Persistent sessions (tmux): tabs and their output survive closing the page, on every device
- Key bar stays above the on-screen keyboard; compact layout in landscape
- Prompt is now `ha-shell#`, with its own colour; typed commands and output have separate colours
- SSH connections get a colour (random for existing ones) and a coloured `<name>$` prompt
- Font dropdown with bundled fonts (JetBrains Mono, Fira Code, Source Code Pro, Ubuntu Mono)
- A failed SSH connection keeps its tab open so the error can be read

## 0.2.0

- Settings menu (⚙): SSH connections, live-preview colours and sizes, key bar editor, layout
- Termux-style key bar: fixed rows, no scrolling
- Long-press selection with handles and a Copy / All / Text bubble
- Removed the Copy and Paste buttons (paste with the keyboard instead)
- Replaced ttyd with a small built-in server; settings apply without a restart
- Only accepts connections through Home Assistant Ingress
- App options removed: settings now live in settings.json in the app config folder

## 0.1.0

- First version
