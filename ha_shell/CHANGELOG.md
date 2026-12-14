# Changelog

## 0.4.2

- Scroll bar on the right (wider on mobile): shows the position in the session's history; drag
  it, or tap the track to jump
- Fix: swiping sent arrow keys when a full-screen program had left the terminal in its
  alternate screen; HA Shell now switches back to the normal screen when only a shell runs

## 0.4.1

- Keyboard suggestions and autocorrect are off in the terminal; on Android the keyboard now
  sends plain characters instead of composing words, which could jam input
- ⌨ also resets the keyboard's input state if it ever gets stuck

## 0.4.0

- Tab bar stays visible while the on-screen keyboard is open
- Smooth touch scrolling with momentum; long-press needs half a second without moving
- Scrolling (touch and mouse wheel) goes through the session's full history, also for output
  that arrived in one burst; typing jumps back to the bottom
- In full-screen programs (less, man, htop…) swiping sends arrow keys
- "Text" view shows the session's complete history
- The terminal background may be transparent (e.g. a gradient set in custom.css)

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
