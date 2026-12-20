# Design

Derived from the shipped panel (2026-12). Tokens live in `css/base.css`; this file says how they are used.

## World
Operate: a phone utility opened for seconds, often at night. Precision and scanability over effects.
Dark only (decision 2026-12): Telegram theme params are ignored, `paint()` sets header and background to `--bg`.

## Color
- Ground `--bg #12141b`, cards `--card #1b1e27` with a hairline `--line`, raised controls `--raised`, buttons `--btn`.
- Text `--text`, secondary `--hint`.
- Accents: pastel blue `--blue` (primary action, selected chip, selected tab), soft pink `--pink` (second accent, icons). Accents only, never large fills.
- Meaning: `--good` ok / fits, `--bad` failed / no power / over, `--amber` attention, the lamp's warm light.
- Glow: a home card may carry a soft corner glow (`--glow`) that shows live state: the lamp's own color, power on (blue) or off (red). Nothing else glows.

## Type
Onest (self-hosted, Cyrillic + Latin subsets), 15/1.4 body, tabular numbers everywhere.
Big numbers (station %, steps) are the only display type. Card titles 15–16 semibold, sub-lines 13 `--hint`.

## Shape and spacing
Cards `--r-card 22px`, controls `--r-ctl 14px`, chips and tabs fully round. Page padding 14 px.
Touch targets ≥ 40 px (chips, tabs, swatches, ± steps, icon buttons).

## Components
- Home card: icon tile, title, one-line state; tap opens a screen with a back button and refresh.
- Chips: one choice from a short list; `.one-row` for rows that must not wrap at 360 px.
- Status dot + row: health screen, problems first.
- Toast: every failed command shows one; nothing fails silently.
- Unavailable device: the card says so and its controls are dimmed (`#lamp.down`), the switch stays.

## Copy
Ukrainian, short, plain. No onboarding text: the only user knows every feature. Hints stay only where syntax is not obvious (CSV import, «допка 21.12 9-21»).

## Motion
Short ease-out (`--ease-out`), respect `prefers-reduced-motion`.
