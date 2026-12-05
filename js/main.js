import { tg, paint } from "./tg.js";
import { onFailure, onStatus, listen, connected } from "./bus.js";
import { $, toast } from "./ui.js";
import * as finance from "./sections/finance.js";
import * as lamp from "./sections/lamp.js";
import * as power from "./sections/power.js";
import * as prices from "./sections/prices.js";
import * as reminders from "./sections/reminders.js";
import * as band from "./sections/band.js";
import * as health from "./sections/health.js";
import * as jobs from "./sections/jobs.js";

// home, top to bottom: power, the lamp with its controls, band and money side by side,
// reminders, then the quieter things as rows of one card
const LAYOUT = [power, lamp, [band, finance], reminders, { group: [jobs, prices, health] }];
const OFFLINE_AFTER_MS = 4000;

tg.ready();
tg.expand();
paint(getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());

const home = $("#home");
home.insertAdjacentHTML("afterbegin", `<div id="offline" hidden></div>`);
for (const part of LAYOUT) {
  if (part.mount) {
    part.mount(home);
    continue;
  }
  const box = document.createElement("div");
  box.className = part.group ? "card group" : "pair";
  home.append(box);
  (part.group || part).forEach(s => s.mount(box));
}

// a failed command or a bot that does not answer shows up as a red toast
onFailure(d => toast(d.text.split("\n")[0].replace(/^[^\p{L}\d]+/u, ""), true));

// no link: a strip on top, after a short wait so a slow first connect does not flash it
const strip = $("#offline");
let downTimer = null;
function link(up, wait = OFFLINE_AFTER_MS) {
  clearTimeout(downTimer);
  if (up) return strip.hidden = true;
  downTimer = setTimeout(() => {
    strip.textContent = "Немає зв'язку з ботом — показую останнє, що знаю";
    strip.hidden = false;
  }, wait);
}

if (connected) {
  onStatus(link);
  link(false, 2 * OFFLINE_AFTER_MS);  // the first connect clears it
  listen();
} else {
  strip.textContent = "Відкрий панель з кнопки бота, щоб керувати";
  strip.hidden = false;
}
