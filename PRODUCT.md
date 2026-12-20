# Product

## Platform
web: Telegram Mini App (Telegram WebView on Android, Nothing Phone 1, ~412×915), opened from the bot keyboard.

## Stack
Static HTML/CSS/ES modules on GitHub Pages, no build step. Telegram WebApp JS, mqtt.js from CDN. Lucide icons inlined in `js/icons.js`.

## Users
One person: the owner of the home bot. Uses it many times a day, often in the dark, half-awake, or between 12-hour shifts. Knows every feature; does not need onboarding.

## Product Purpose
A remote control and glance board for one flat: power station and outages, the lamp, the fitness band, sleep and shifts, reminders, food stock, job offers, and the bot's own health. Commands go to the bot over MQTT, sealed with a key from the button url.

## Positioning
A personal tool, not a product for sale. It should feel calm and cared for, like a well-made phone utility, not like an admin panel or a crypto dashboard.

## Operating Context
- Opened for seconds: is there power, turn the lamp on, what to eat first.
- Night use matters: the panel is dark only, by decision (2026-12). Telegram's light theme is ignored, the header and background are painted with `--bg`.
- Data arrives a few seconds after open (retained MQTT), the bot can be offline (laptop asleep, hub down).

## Capabilities and Constraints
- Telegram theme colors (`--tg-theme-*`) are not used: one dark palette in `css/base.css`.
- GitHub Pages and the WebView cache files; every file is loaded with `?v=<panel_version>`.
- No web fonts from third parties beyond what is needed; the page must open fast on mobile data.

## Brand Commitments
- Palette: dark neutral surfaces; pastel blue is the main accent, soft pink the second, both as accents only. Calm, soft, not neon.
- Ukrainian UI copy, short and plain.

## Evidence on Hand
Current panel in this repo, live data from the bot.

## Product Principles
- A glance first: each home card says the state in one line, tap opens the detail.
- The lamp is used most, its controls live on the home card.
- Never lose a command silently: failures show as an error toast.

## Accessibility & Inclusion
Touch targets ≥ 40px, readable contrast on the dark palette, widths 360–430 px without wrapping or cut text, respect `prefers-reduced-motion`.
