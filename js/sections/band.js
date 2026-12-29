import { request, send, on, last, ready, connected, appCode } from "../bus.js";
import { icon } from "../icons.js";
import { $, $$, esc, loading, screen, open, isOpen, toast, copy, busy, head } from "../ui.js";
import { hm, openSleep } from "./sleep.js";

// the band as a remote: "сплю" / "встав" (also as quick replies on the band), bedtime for the shifts,
// a week of sleep laid over the work hours, and the shift calendar
const scr = screen("band", "Браслет", { refresh: () => request("band-panel:force") });
const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
let data = null;
let month = null;  // first day of the month shown in the calendar
let pick = null;   // days tapped in the calendar: { a, b }, a <= b
// what kind of day it is, set here or in the chat; the short name goes into the cell
const TYPES = [["vacation", "Відпустка", "відп."], ["unpaid", "За свій рахунок", "свій р."], ["sick", "Лікарняний", "лікар."], ["off", "Вихідний", "вих."]];
const SHORT = Object.fromEntries(TYPES.map(([k, , s]) => [k, s]));

async function openBand() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("band");
  if (!data) $("[data-body]", scr).innerHTML = `<div class="card">${loading}</div>`;
  request("band-panel");
}

// the card asks for fresh steps when the panel opens
ready.then(() => request("band-panel"));

on("band", d => {
  data = d;
  renderCard(d);
  if (isOpen("band")) render(d);
});

const num = n => Math.round(n).toLocaleString("uk-UA").replace(/,/g, " ");
const short = n => n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(".", ",")}k` : `${n}`;

// two rings like on a sports watch: outer green = steps to the goal, inner blue = the last sleep to 8 h
function rings(a, size, center = "", sub = "") {
  const ring = (r, part, cls) => {
    const c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, part || 0));
    return `<circle cx="60" cy="60" r="${r}" class="track"/>
      <circle cx="60" cy="60" r="${r}" class="fill ${cls}" stroke-dasharray="${c * v} ${c}" transform="rotate(-90 60 60)"/>`;
  };
  const big = size > 80;
  return `<svg class="rings" viewBox="0 0 120 120" width="${size}" height="${size}">
    ${ring(52, a ? a.steps / a.goal : 0, "steps")}${ring(38, a?.slept ? a.slept / 480 : 0, "sleep")}
    <text x="60" y="${big ? 62 : 70}" text-anchor="middle" class="c">${center}</text>
    ${big && sub ? `<text x="60" y="80" text-anchor="middle" class="u">${sub}</text>` : ""}</svg>`;
}

const clock = mins => `${Math.floor(mins / 60)}:${String(Math.round(mins % 60)).padStart(2, "0")}`;

// home tile: steps big, the last sleep under it, a bar to the steps goal
function renderCard(d) {
  const a = d.activity;
  const sub = d.sleeping ? `спиш з ${d.sleeping}` : [a && `кроків з ${num(a.goal)}`, a?.slept && `сон ${clock(a.slept)}`].filter(Boolean).join(" · ");
  $("#bandCard").innerHTML = `<div class="tile-label">Браслет</div>
    <div class="tile-num">${a ? num(a.steps) : "—"}</div><div class="tile-sub">${esc(sub || "кроки, сон, зміни")}</div>
    ${a ? `<div class="bar"><i class="good" style="width:${Math.min(100, 100 * a.steps / a.goal)}%"></i></div>` : ""}`;
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card tap" id="bandCard" style="--glow:rgba(127, 196, 245, .55)">
    <div class="tile-label">Браслет</div><div class="tile-num">—</div><div class="tile-sub">${loading}</div></div>`);
  $("#bandCard").onclick = openBand;
  ready.then(async () => {
    const cached = await last("band", "48h").catch(() => null);
    if (cached && !data) {
      data = cached;
      renderCard(cached);
    }
  });
}

const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const addDays = (day, n) => { const t = new Date(day + "T12:00:00"); t.setDate(t.getDate() + n); return iso(t); };

function ago(min) {
  if (min < 60) return `${min} хв тому`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} год тому`;
  return "давно";
}

// today: steps in the rings, distance and calories on the sides, pulse and the last sleep below
function activityCard(a, d) {
  if (!a) return "";
  const left = Math.max(0, a.goal - a.steps);
  const chips = [
    a.pulse && `<span class="chip">пульс ${a.pulse.bpm} · ${ago(a.pulse.ago)}</span>`,
    a.rhr && `<span class="chip">у спокої ${a.rhr}</span>`,
    a.slept && `<span class="chip sl">сон ${hm(a.slept)}${a.score ? ` · ${a.score}` : ""}</span>`,
    (!d.sleeping || d.auto) && `<button class="chip go-sleep" data-mode="band:sleep">${icon("moon", 13)} Сплю</button>`,
  ].filter(Boolean).join("");
  return `<div class="card"><div class="act">
      <div class="act-side"><span class="muted">км</span><b>${String(a.km).replace(".", ",")}</b></div>
      ${rings(a, 150, num(a.steps), left ? `ще ${num(left)}` : "ціль є")}
      <div class="act-side"><span class="muted">ккал</span><b>${num(a.kcal)}</b></div></div>
    <div class="center muted">ціль ${num(a.goal)} кроків</div>
    ${chips ? `<div class="act-chips">${chips}</div>` : ""}</div>`;
}

// 14 days of steps with the goal line, then the numbers that matter
function stepsCard(a) {
  if (!a) return "";
  const w = 320, h = 120, bw = w / a.days.length;
  const max = Math.max(a.goal * 1.2, ...a.days.map(x => x[1]));
  const y = v => h - 14 - (v / max) * (h - 24);
  const bars = a.days.map(([day, v], i) => `<rect x="${i * bw + 3}" y="${y(v)}" width="${bw - 6}" height="${h - 14 - y(v)}" rx="3" class="${v >= a.goal ? "hit" : "miss"}"/>`
    + (i % 2 === a.days.length % 2 ? `<text x="${i * bw + bw / 2}" y="${h - 2}" text-anchor="middle">${day.slice(8)}</text>` : "")).join("");
  const goal = y(a.goal);
  const stat = (label, value) => `<div><div class="muted">${label}</div><div class="big">${value}</div></div>`;
  return `<div class="card"><div class="line"><span>Кроки, 14 днів</span><span class="muted push">${String(a.km7).replace(".", ",")} км за тиждень</span></div>
    <svg class="steps-chart" viewBox="0 0 ${w} ${h}" width="100%">${bars}
      <line x1="0" x2="${w}" y1="${goal}" y2="${goal}" stroke="#8b8fa3" stroke-dasharray="4 4"/></svg>
    <div class="grid gap band-stats">${stat("в середньому", a.avg7 ? num(a.avg7) : "—")}${stat("рекорд", a.best ? num(a.best.steps) : "—")}${stat("днів підряд", a.streak)}</div></div>`;
}

// only while the sleep mode is on: "сплю" (chat or the button on the steps card) or by itself,
// when the laptop is untouched at night; waking up also ends it by itself
function stateCard(d) {
  if (!d.sleeping) return "";
  const note = d.auto ? "Ноут давно без руху, тож бот пише без звуку. Посидиш за ноутом кілька хвилин — звук повернеться."
                      : "Бот пише без звуку, нагадування й таблетки чекають до «встав».";
  return `<div class="card"><div class="band-state"><span class="ico blue">${icon("moon")}</span>
      <div class="grow"><div class="h-title">${d.auto ? "Схоже, спиш" : "Спиш"} з ${d.sleeping} · ${hm(d.slept)}</div>
      <div class="muted">${note}</div></div></div>
    <button class="main gap" data-mode="band:wake">Встав</button></div>`;
}

function shiftCard(d) {
  const debt = d.debt ? (d.debt.min ? `Недосип за ${d.debt.days} дн. з браслета: ${hm(d.debt.min)}` : "За тиждень висипаєшся") : "";
  const body = d.advice || (d.next ? "Підкажу, коли лягати, ближче до зміни." : Object.keys(d.shifts).length ? "Найближчими днями змін немає." : "Додай зміни в Лавесі — бот підкаже, коли лягати.");
  const next = d.next && !body.includes(d.next) ? d.next : "";  // the advice already names the shift
  return `<div class="card"><div class="line"><span>Сон під зміни</span><span class="muted push">${esc(next)}</span></div>
    <div class="gap">${esc(body)}</div>${debt ? `<div class="muted gap">${esc(debt)}</div>` : ""}</div>`;
}

// a week back and a week ahead: sleep from the band (blue, naps pink) over the work hours (amber)
function week(d) {
  const sleepTl = d.sleep?.timeline || {};
  const rows = [];
  for (let i = -6; i <= 7; i++) {
    const day = addDays(d.today, i);
    const work = (d.work[day] || []).map(([a, b, extra]) => `<i class="work${extra ? " extra" : ""}" style="left:${100 * a / 1440}%;width:${100 * (b - a) / 1440}%"></i>`);
    const slept = (sleepTl[day] || []).map(([a, b, main]) =>
      `<i class="${main ? "main" : "nap"}" style="left:${100 * a / 1440}%;width:${Math.max(0.6, 100 * (b - a) / 1440)}%"></i>`);
    const cls = day === d.today ? "muted today" : "muted";
    rows.push(`<div class="tl-row"><span class="${cls}">${day.slice(8)}.${day.slice(5, 7)}</span><div class="tl">${work.join("")}${slept.join("")}</div></div>`);
  }
  const ticks = [0, 6, 12, 18, 24].map(h => `<span style="left:${100 * h / 24}%">${h}</span>`).join("");
  return `<div class="card"><div class="line"><span>Сон і зміни</span><span class="muted push">±7 днів</span></div>
    <div class="tl-row"><span></span><div class="tl-ticks">${ticks}</div></div>${rows.join("")}
    <div class="legend"><span><b class="ldot ph-deep"></b>сон</span><span><b class="ldot ph-rem"></b>дрімота</span><span><b class="ldot work"></b>зміна</span></div></div>`;
}

// a month of shifts: green = the main shift with its hours, blue = extra hours, moon = night shift
function cell(day, n, s, today, type) {
  const extra = s.extras?.length;
  const hours = s.main ? `<span class="h">${esc(s.main)}</span>` : extra ? `<span class="h x">${esc(s.extras[0])}</span>` : type ? mark(type) : `<span class="h"></span>`;
  const plus = s.main && extra ? `<span class="x">+${s.extra_h}</span>` : "";
  const on = pick && day >= pick.a && day <= pick.b;
  const cls = ["cal-day", s.main ? "work" : extra ? "extra" : type ? "typed" : "", day === today && "today", on && "picked"].filter(Boolean).join(" ");
  return `<button class="${cls}" data-pick="${day}" aria-pressed="${Boolean(on)}"><span class="n">${n}</span>${hours}
    <span class="ic">${s.night ? icon("moon", 11) : ""}${plus}</span>${type && (s.main || extra) ? mark(type) : ""}</button>`;
}

const mark = type => `<span class="h t-${esc(type)}">${esc(SHORT[type] || "")}</span>`;

// under the calendar: what the days are, for a tapped day or a range
function typeBar(d) {
  if (!pick) return `<div class="muted gap">Торкни день або перший і останній, щоб позначити відпустку чи вихідний. Години змін змінюються в Лавесі.</div>`;
  const dm = day => `${day.slice(8)}.${day.slice(5, 7)}`;
  const types = d.types || {};
  let marked = false;
  for (let day = pick.a; day <= pick.b; day = addDays(day, 1)) marked ||= Boolean(types[day]);
  return `<div class="cal-types"><div class="line"><b>${pick.a === pick.b ? dm(pick.a) : `${dm(pick.a)} – ${dm(pick.b)}`}</b>
      <button class="icon-btn push" data-unpick aria-label="Зняти вибір">${icon("x", 18)}</button></div>
    <div class="cal-type-grid">${TYPES.map(([k, name]) => `<button data-type="${k}">${name}</button>`).join("")}</div>
    ${marked ? `<button class="wide gap" data-type="clear">Прибрати позначку</button>` : ""}</div>`;
}

function wireCalendar(d, body) {
  $$("[data-pick]", body).forEach(b => b.onclick = () => {
    const day = b.dataset.pick;
    if (!pick || pick.a !== pick.b) pick = { a: day, b: day };  // a third tap starts again
    else if (day === pick.a) pick = null;
    else pick = day < pick.a ? { a: day, b: pick.a } : { a: pick.a, b: day };
    render(d);
  });
  $("[data-unpick]", body)?.addEventListener("click", () => { pick = null; render(d); });
  $$("[data-type]", body).forEach(b => b.onclick = () => {
    $$("[data-type]", body).forEach(x => x.disabled = true);
    const cmd = `daytype:${b.dataset.type}:${pick.a}:${pick.b}`;
    pick = null;
    send(cmd, answer => { if (!/не вийшло/i.test(answer.text)) toast(answer.text); });
  });
}

function calendar(d) {
  const first = month || new Date(d.today.slice(0, 7) + "-01T12:00:00");
  month = first;
  const lead = (first.getDay() + 6) % 7;  // monday first
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: lead }, () => "<span></span>");
  for (let n = 1; n <= days; n++) {
    const day = iso(new Date(first.getFullYear(), first.getMonth(), n));
    cells.push(cell(day, n, d.shifts[day] || {}, d.today, d.types?.[day]));
  }
  const week = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"].map(w => `<span class="muted">${w}</span>`).join("");
  return `<div class="card"><div class="line"><button class="icon-btn" data-month="-1">${icon("back", 18)}</button>
      <span class="grow center">${MONTHS[first.getMonth()]} ${first.getFullYear()}</span>
      <button class="icon-btn" data-month="1">${icon("chevron", 18)}</button></div>
    <div class="cal">${week}${cells.join("")}</div>
    <div class="legend cal-legend"><span><b class="ldot work"></b>зміна</span><span>${icon("moon", 12)}нічна</span>
      <span><b class="x">+1</b>допка, год</span></div>
    <div class="legend cal-legend">${TYPES.map(([k, name, s]) => `<span><b class="t-${k}">${s}</b> ${name.toLowerCase()}</span>`).join("")}</div>
    ${typeBar(d)}
    <button class="gap" id="appCode">${icon("copy", 16)} Код для Лавехи</button></div>`;
}

function lastSleep(d) {
  const l = d.sleep?.last;
  if (!l) return "";
  const score = l.score ? ` · оцінка ${l.score}` : "";
  return `<div class="card tap" id="sleepMore">${head("moon", "Сон з браслета", `${hm(l.dur)}${score} · ${l.date}`)}</div>`;
}

function render(d) {
  busy(scr, false);
  $("[data-note]", scr).textContent = d.sleep ? `Mi Fitness · ${d.sleep.upd}` : "";
  const body = $("[data-body]", scr);
  body.innerHTML = activityCard(d.activity, d) + stateCard(d) + stepsCard(d.activity) + shiftCard(d) + week(d) + calendar(d) + lastSleep(d);
  const mode = $("[data-mode]", body);
  if (mode) mode.onclick = e => {
    const cmd = e.currentTarget.dataset.mode;
    e.currentTarget.disabled = true;
    send(cmd, answer => toast(answer.text.split("\n")[0]));
  };
  $("#appCode", body).onclick = async () => copy(await appCode(), "Код скопійовано, встав його в Лавесі");
  $$("[data-month]", body).forEach(b => b.onclick = () => {
    month = new Date(month.getFullYear(), month.getMonth() + Number(b.dataset.month), 1, 12);
    render(d);
  });
  wireCalendar(d, body);
  $("#sleepMore")?.addEventListener("click", openSleep);
}
