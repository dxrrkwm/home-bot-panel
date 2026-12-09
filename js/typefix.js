// Telegram Desktop (7.x, Windows) hands key presses to the panel's webview but drops the editing
// itself: keydown fires, yet no character appears and Backspace does nothing. So after each key
// we look whether the browser did its job, and if it did not, we do it ourselves. In every other
// client the browser edits first and this stays out of the way.
const editable = t => t instanceof HTMLTextAreaElement
  || (t instanceof HTMLInputElement && t.selectionStart !== null);

function put(t, text, from, to) {
  t.setRangeText(text, from, to, "end");
  t.dispatchEvent(new Event("input", { bubbles: true }));
}

function act(t, e) {
  const { value } = t, a = t.selectionStart, b = t.selectionEnd, n = value.length;
  const to = pos => t.setSelectionRange(pos, pos);
  switch (e.key) {
    case "Backspace": if (a !== b) put(t, "", a, b); else if (a > 0) put(t, "", a - 1, a); break;
    case "Delete": if (a !== b) put(t, "", a, b); else if (a < n) put(t, "", a, a + 1); break;
    case "ArrowLeft": to(a !== b ? a : Math.max(0, a - 1)); break;
    case "ArrowRight": to(a !== b ? b : Math.min(n, b + 1)); break;
    case "Home": to(0); break;
    case "End": to(n); break;
    case "a": case "A": case "ф": case "Ф": if (e.ctrlKey || e.metaKey) t.select(); break;
    default: if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) put(t, e.key, a, b);
  }
}

document.addEventListener("keydown", e => {
  const t = e.target;
  if (!editable(t) || e.isComposing) return;
  const before = [t.value, t.selectionStart, t.selectionEnd].join("\u0000");
  let edited = false;
  const mark = () => { edited = true; };
  t.addEventListener("beforeinput", mark, { once: true });
  setTimeout(() => {
    t.removeEventListener("beforeinput", mark);
    if (edited) return;
    if ([t.value, t.selectionStart, t.selectionEnd].join("\u0000") !== before) return;
    act(t, e);
  });
});
