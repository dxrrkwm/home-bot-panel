# home-bot-panel

Telegram Mini App for my home bot: power station and outages, lamp, finances, reminders.
Static page on GitHub Pages, no build step.

## How it works

- The bot runs on my laptop with long polling, there is no public server.
- The panel sends commands to a private [ntfy](https://ntfy.sh) topic, the bot listens to it.
- The bot sends answers back to `<topic>d`, encrypted with a key that exists only in the panel button url.

## Design

- Dark only, its own colors (Telegram's header and bottom bar are painted to match): a deep blue-black ground,
  cards a step lighter with a hairline edge. Pastel blue is the main accent, soft pink the second.
  Tokens are at the top of `css/base.css`, the font is Onest (self-hosted in `fonts/`, Cyrillic and Latin).
- Home, top to bottom: power (state, the station's charge, watts), the lamp with its controls, band and money as two tiles,
  reminders (repeat and silence open on tap), then vacancies and system status as rows of one card.
- The state light: a home card can glow softly in its corner, the color is live state set as `--glow`
  (the lamp glows in its own color, power blue or red, money green or red).
- Each card shows the state at a glance and opens its own screen on tap; screens slide in, presses scale a little,
  everything still with `prefers-reduced-motion`. [Lucide](https://lucide.dev) icons from `js/icons.js`, no emoji in the ui.
- No link to the broker: a strip on top says the data is the last known. Failed commands: a red toast and an error haptic.
- Screens have a back button and, where data comes from the bot, a refresh button. Automatic refresh stays rare
  (power: every 30 s while open, finance: on open if the statement is older than 15 min).

## Structure

```
index.html            shell, loads css and js/main.js
css/base.css          design tokens, font, shared components: cards, tiles, card head, switch, segmented, chips, ranges, bars
css/finance.css       finance screens
css/power.css         power screen
js/main.js            entry point, home layout, the no-link strip
js/icons.js           the icon set
js/tg.js              telegram webapp helpers
js/bus.js             transport: send commands, receive answers
js/seal.js            decrypts bot data
js/ui.js              dom helpers, card head, screens with back and refresh, toast
js/sections/*.js      one file per feature: power, lamp, finance, reminders, answer (bot text as is)
```

`sections/power.js`: is there power, station battery with input and output watts, AC / UPS / eco controls,
battery for 24 hours, outages for 7 days (what happened vs the schedule) and the upcoming schedule.
Data comes from the bot on request `station-panel` (`station-panel:force` skips the cache).
`sections/finance.js`: `fin-panel`, `fin-panel:force` also pulls a new monobank statement.
Changes go as `fin-act:<action>` and the bot answers with a fresh `fin`: `put:<key>:<json>` (pay windows, bills,
rules, loans, alerts), `mark:<op>:<kind>[:<bill>]` (what an operation really was, empty kind resets it),
`lend:<op>:<who>[:<text>]` (money lent, its returns are found by the text). The second screen edits the settings.

A new feature is a new file in `js/sections/` with `mount(home)`, plus its place in `LAYOUT` in `main.js`.
Sections with their own screen create it with `screen(id, title, { refresh })` and open it with `open(id)`.

GitHub Pages and the Telegram webview cache files for 10 minutes. `index.html` adds `?v=<panel_version>`
(from the button url) to every css and js file through an import map, so after a change: bump `panel_version`
in the bot config and send the new keyboard. A new css or js file must be added to the lists in `index.html`.
