export const tg = window.Telegram.WebApp;

// light tap for commands, "error" for failures, "select" when a choice changes
export function haptic(kind = "light") {
  const h = tg.HapticFeedback;
  if (!h || !tg.isVersionAtLeast("6.1")) return;
  if (kind === "select") h.selectionChanged();
  else if (kind === "error" || kind === "success") h.notificationOccurred(kind);
  else h.impactOccurred(kind);
}

// the panel has its own dark colors, telegram's header and bottom bar follow them
export function paint(color) {
  if (tg.isVersionAtLeast("6.1")) {
    tg.setHeaderColor(color);
    tg.setBackgroundColor(color);
  }
  if (tg.isVersionAtLeast("7.10")) tg.setBottomBarColor(color);
}

export function confirm(text) {
  if (!tg.isVersionAtLeast("6.2")) return Promise.resolve(window.confirm(text));
  return new Promise(ok => tg.showConfirm(text, ok));
}
