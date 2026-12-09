// day and time for a reminder: today / tomorrow / the day after, a month calendar for any other day, the time
import { $ } from "./ui.js";
import { icon } from "./icons.js";
import { haptic } from "./tg.js";

const WEEK = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"];
const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень",
  "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
const TIMES = ["09:00", "14:00", "20:00"];

const pad = n => String(n).padStart(2, "0");
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const same = (a, b) => a.getTime() === b.getTime();
const short = d => `${WEEK[(d.getDay() + 6) % 7]}, ${d.toLocaleDateString("uk-UA", { day: "numeric", month: "short" })}`;

export function dayName(d) {
  const n = Math.round((midnight(d) - midnight(new Date())) / 864e5);
  return ["сьогодні", "завтра", "післязавтра"][n] ?? short(d);
}

// the bot reads "15.12.2026 12:00"
export const botDate = d => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function whenPicker(box, ts = null) {
  const start = ts ? new Date(ts * 1000) : null;
  // until a day is tapped, a time that has passed today means tomorrow
  let day = midnight(start || new Date()), picked = Boolean(start);
  let month = new Date(day.getFullYear(), day.getMonth(), 1);

  box.innerHTML = `<div class="chips">
      <button data-d="0">Сьогодні</button><button data-d="1">Завтра</button><button data-d="2">Післязавтра</button>
      <button data-cal>${icon("calendar", 15)}<span>Інший</span></button></div>
    <div class="pick-cal gap" hidden></div>
    <div class="line gap">
      <input type="text" class="time" inputmode="numeric" placeholder="20:00" maxlength="5"
        value="${start ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : ""}">
      <div class="chips">${TIMES.map(t => `<button data-t="${t}">${t}</button>`).join("")}</div>
    </div>
    <div class="muted gap" data-sum></div>`;
  const cal = $(".pick-cal", box), input = $(".time", box), sum = $("[data-sum]", box);

  function value() {
    const m = input.value.match(/^(\d{1,2}):(\d{2})$/);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    let d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), +m[1], +m[2]);
    if (!picked && d <= new Date()) d.setDate(d.getDate() + 1);
    return d;
  }

  function error() {
    const d = value();
    if (!d) return "Вкажи час, напр. 20:00";
    if (d <= new Date()) return "Цей час уже минув";
    return null;
  }

  function drawCal() {
    const today = midnight(new Date());
    const y = month.getFullYear(), mo = month.getMonth();
    const cells = Array((month.getDay() + 6) % 7).fill("<span></span>");
    for (let i = 1; i <= new Date(y, mo + 1, 0).getDate(); i++) {
      const d = new Date(y, mo, i);
      const cls = [same(d, today) && "today", picked && same(d, day) && "on"].filter(Boolean).join(" ");
      cells.push(`<button data-day="${i}" class="${cls}" ${d < today ? "disabled" : ""}>${i}</button>`);
    }
    cal.innerHTML = `<div class="cal-head">
        <button class="icon-btn" data-m="-1" aria-label="Попередній місяць" ${month <= new Date(today.getFullYear(), today.getMonth(), 1) ? "disabled" : ""}>${icon("back", 18)}</button>
        <b>${MONTHS[mo]} ${y}</b>
        <button class="icon-btn" data-m="1" aria-label="Наступний місяць">${icon("chevron", 18)}</button></div>
      <div class="cal-grid">${WEEK.map(w => `<span class="wd">${w}</span>`).join("")}${cells.join("")}</div>`;
  }

  function update() {
    const near = Math.round((day - midnight(new Date())) / 864e5);
    box.querySelectorAll("[data-d]").forEach(b => b.classList.toggle("on", picked && +b.dataset.d === near));
    const other = picked && near > 2;
    $("[data-cal]", box).classList.toggle("on", other || !cal.hidden);
    $("[data-cal] span", box).textContent = other ? short(day) : "Інший";
    box.querySelectorAll("[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === input.value));
    const d = value(), err = error();
    sum.classList.toggle("bad", Boolean(d && err));
    const name = d && dayName(d);
    sum.textContent = !d ? "" : err || `Нагадаю ${name === short(d) ? name : `${name}, ${short(d)}`} о ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  box.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.d) {
      day = plusDays(midnight(new Date()), +b.dataset.d);
      picked = true;
      cal.hidden = true;
    } else if (b.hasAttribute("data-cal")) {
      cal.hidden = !cal.hidden;
      if (!cal.hidden) {
        month = new Date(day.getFullYear(), day.getMonth(), 1);
        drawCal();
      }
    } else if (b.dataset.m) {
      month = new Date(month.getFullYear(), month.getMonth() + +b.dataset.m, 1);
      drawCal();
    } else if (b.dataset.day) {
      day = new Date(month.getFullYear(), month.getMonth(), +b.dataset.day);
      picked = true;
      cal.hidden = true;
    } else if (b.dataset.t) {
      input.value = b.dataset.t;
    } else return;
    haptic("select");
    update();
  });
  input.addEventListener("input", () => {
    const v = input.value.replace(/\D/g, "").slice(0, 4);
    input.value = v.length > 2 ? v.slice(0, 2) + ":" + v.slice(2) : v;
    update();
  });
  update();
  return { value, error, focus: () => input.focus() };
}
