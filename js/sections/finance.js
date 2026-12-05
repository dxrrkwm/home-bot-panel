import { request, on, last, ready, connected } from "../bus.js";
import { $, $$, esc, money, loading, screen, open, isOpen, toast, busy } from "../ui.js";

// manual refresh also pulls a fresh monobank statement
const fin = screen("finance", "Фінанси", { refresh: () => request("fin-panel:force") });
const detail = screen("detail", "");

export async function openFinance() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("finance");
  if (!$("[data-body]", fin).innerHTML) $("[data-body]", fin).innerHTML = `<div class="card">${loading}</div>`;
  const cached = await last("fin").catch(() => null);
  if (cached) render(cached);
  request("fin-panel");
}

let shownError = null;
on("fin", data => {
  if (data.error && data.error !== shownError && !data.syncing && isOpen("finance")) toast("Виписка не оновилась: " + data.error);
  shownError = data.error;
  renderCard(data);
  if (isOpen("finance")) render(data);
});

// home tile: what can still be spent today, and how far it is to the salary
function renderCard(d) {
  const spent = d.days[d.days.length - 1][1], a = d.allow, left = d.budget - spent;
  const card = $("#finCard");
  let label, value, sub;
  if (a && !a.per_day) {
    [label, value, sub] = ["Вільних до ЗП", "нема", a.free_now < 0 ? `бракує ${money(-a.free_now)} грн` : `сьогодні ${money(spent)} грн`];
  } else if (left >= 0) {
    [label, value, sub] = ["Сьогодні можна", money(left), `грн${a ? ` · до ЗП ${a.days} дн` : ""}`];
  } else {
    [label, value, sub] = ["Сьогодні понад", money(-left), `грн${a ? ` · до ЗП ${a.days} дн` : ""}`];
  }
  const over = left < 0 || (a && !a.per_day);
  card.style.setProperty("--glow", over ? "rgba(255, 138, 128, .55)" : "rgba(134, 214, 154, .5)");
  card.innerHTML = `<div class="tile-label">${label}</div><div class="tile-num ${over ? "minus" : ""}">${value}</div>
    <div class="tile-sub">${sub}</div>
    ${d.budget ? `<div class="bar"><i class="${spent > d.budget ? "bad" : "good"}" style="width:${Math.min(100, 100 * spent / d.budget)}%"></i></div>` : ""}`;
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card tap" id="finCard">
    <div class="tile-label">Фінанси</div><div class="tile-num">—</div><div class="tile-sub">${loading}</div></div>`);
  $("#finCard").onclick = openFinance;
  // only the cached summary here: asking the bot would start a bank sync on every panel open
  ready.then(async () => {
    const cached = await last("fin", "48h").catch(() => null);
    if (cached) renderCard(cached);
  });
}
on("detail", data => isOpen("detail") && renderDetail(data));

function openDetail(id, title) {
  $("[data-title]", detail).textContent = title;
  $("[data-note]", detail).textContent = "";
  $("[data-body]", detail).innerHTML = `<div class="card">${loading}</div>`;
  open("detail");
  request("fin-detail:" + id);
}

function renderDetail(d) {
  $("[data-note]", detail).textContent = `${d.count} шт · ${money(Math.abs(d.total))} грн`;
  const rows = d.items.map(([when, what, amount]) => `<div class="row"><div><div>${esc(what)}</div><div class="muted">${when}</div></div>
    <b class="${amount > 0 ? "plus" : ""}">${amount > 0 ? "+" : ""}${money(amount)}</b></div>`).join("");
  const more = d.count > d.items.length ? `<div class="muted gap">і ще ${d.count - d.items.length}…</div>` : "";
  $("[data-body]", detail).innerHTML = `<div class="card">${rows || '<div class="muted">Нічого немає</div>'}${more}</div>`;
}

function chart(days, budget) {
  const w = 320, h = 120, bw = w / days.length;
  const max = Math.max(budget * 1.2, ...days.map(d => d[1]));
  const y = v => h - 14 - (v / max) * (h - 24);
  const bars = days.map(([day, v], i) =>
    `<rect x="${i * bw + 3}" y="${y(v)}" width="${bw - 6}" height="${h - 14 - y(v)}" rx="3" class="${v > budget ? "over" : "ok"}"/>` +
    (i % 2 === days.length % 2 ? `<text x="${i * bw + bw / 2}" y="${h - 2}" text-anchor="middle">${day.slice(0, 2)}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%">${bars}
    <line x1="0" x2="${w}" y1="${y(budget)}" y2="${y(budget)}" stroke="#8b8fa3" stroke-dasharray="4 4"/>
    <text x="${w - 2}" y="${y(budget) - 3}" text-anchor="end">${budget}</text></svg>`;
}

// till the salary: a column a day. Past days: what went out (green within the day's money, red over it),
// today: what went out and what is still allowed, next days: the allowed share as an empty box,
// bills and the payday marked on their days. Under it: where the last week's pace ends up
const WEEK = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"];
const short = v => (v < 0 ? "−" : "") + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(1).replace(".", ",") + "к" : Math.abs(v));

// one line about a tapped day
function tip(d, t) {
  const day = `${d.d} (${WEEK[d.w]})`;
  const left = v => v < 0 ? `не вистачатиме ${money(-v)} грн` : `лишиться ≈ ${money(v)} грн`;
  if (d.when === "past" && !t.per_day) return `${day}: витратив ${money(d.spent)} грн`;
  if (d.when === "past") return `${day}: витратив ${money(d.spent)} грн — ${d.spent > t.per_day ? `понад ${money(t.per_day)} на ${money(d.spent - t.per_day)}` : "в межах"}`;
  if (d.when === "today") return `Сьогодні витратив ${money(d.spent)}, ${t.per_day ? `ще можна ${money(Math.max(t.per_day - d.spent, 0))}` : "вільних до ЗП нема"}. Якщо далі як цього тижня — після сьогодні ${left(d.left)}`;
  if (d.when === "pay") return `${day}: зарплата. Якщо так і далі — до неї ${left(t.end)}`;
  return `${day}: якщо витрачати ≈ ${money(t.avg)}/день, на кінець дня ${left(d.left)}` + (d.bill ? ` (${d.bill[0]} −${money(d.bill[1])} уже враховано)` : "");
}

export function tillChart(t, w = 320) {
  const n = t.days.length, h = 150, top = 30, bottom = 22;
  const col = w / n, bw = Math.min(26, col * 0.64);
  const max = Math.max(t.per_day * 1.6, ...t.days.map(d => d.spent || 0));
  const y = v => top + (1 - Math.min(v, max) / max) * (h - top - bottom);
  const cx = i => i * col + col / 2;
  const box = (i, v, cls) => `<rect x="${cx(i) - bw / 2}" y="${y(v)}" width="${bw}" height="${Math.max(2, h - bottom - y(v))}" rx="4" class="${cls}"/>`;
  // with no money a day every past day would be red: show them as plain spending then
  const kind = v => !t.per_day ? "plain" : v > t.per_day ? "over" : "ok";
  const now = t.days.findIndex(d => d.when === "today");
  const bars = t.days.map((d, i) => {
    let out = "";
    if (d.when === "next") out += box(i, t.per_day, "allowed");
    if (d.when === "today") out += box(i, Math.max(t.per_day, d.spent), "allowed today") + (d.spent ? box(i, d.spent, kind(d.spent)) : "");
    if (d.when === "past") {
      out += d.spent ? box(i, d.spent, kind(d.spent)) : `<rect x="${cx(i) - bw / 2}" y="${h - bottom - 2}" width="${bw}" height="2" rx="1" class="ok"/>`;
      if (d.spent && (col >= 22 || d.spent > t.per_day)) out += `<text x="${cx(i)}" y="${y(d.spent) - 4}" text-anchor="middle" class="val">${d.spent >= 1000 ? (d.spent / 1000).toFixed(1).replace(".", ",") + "к" : d.spent}</text>`;
    }
    if (d.bill) out += `<text x="${cx(i)}" y="${y(t.per_day) - 21}" text-anchor="middle" class="bill">−${Math.round(d.bill[1] / 1000)}к</text>`;
    const lastNext = i === n - 2;
    if (d.left != null && d.when !== "today" && (col >= 24 || i % 2 === n % 2 || lastNext)) out += `<text x="${cx(i)}" y="${y(t.per_day) - 6}" text-anchor="middle" class="left ${d.left < 0 ? "neg" : ""}">${short(d.left)}</text>`;
    out += `<rect x="${i * col}" y="0" width="${col}" height="${h}" class="hit" data-tip="${esc(tip(d, t))}"/>`;
    if (d.when === "pay") out += `<text x="${cx(i)}" y="${h - bottom - 6}" text-anchor="middle" class="pay">ЗП</text>`;
    const label = d.when === "today" ? "сьогодні" : d.d.slice(0, 2);
    const show = d.when === "today" || d.when === "pay" || (col >= 20 || i % 2 === 0) && (col >= 40 || Math.abs(i - now) !== 1);
    return out + (show ? `<text x="${cx(i)}" y="${h - 6}" text-anchor="middle" class="${d.when === "today" ? "now" : d.w > 4 ? "weekend" : ""}">${label}</text>` : "");
  }).join("");
  const line = `<line x1="0" x2="${w}" y1="${y(t.per_day)}" y2="${y(t.per_day)}" class="limit"/>`;
  const ok = t.end >= 0;
  const pill = `<span class="pace ${ok ? "ahead" : "behind"}">${ok ? `вистачить · +${money(t.end)}` : `за темпом −${money(-t.end)}`}</span>`;
  const next = t.days.filter(d => d.when !== "past").length - 1;
  const forecast = ok
    ? `Якщо витрачати як цього тижня (≈ ${money(t.avg)}/день), на ${esc(t.payday)} лишиться ≈ <b class="plus">${money(t.end)} грн</b>.`
    : t.per_day ? `Якщо витрачати як цього тижня (≈ ${money(t.avg)}/день), до ${esc(t.payday)} <b class="minus">не вистачить ≈ ${money(-t.end)} грн</b>. Тримай до ${money(t.per_day)}/день — і зійдеться.`
    : `Вільних до ЗП нема, тож кожна витрата — у мінус. Якщо витрачати як цього тижня (≈ ${money(t.avg)}/день), до ${esc(t.payday)} буде <b class="minus">мінус ≈ ${money(-t.end)} грн</b>.`;
  return `<div class="card"><div class="line"><span>До зарплати · ${next} дн</span>${pill}</div>
    ${t.per_day ? `<div class="gap"><span class="big">${money(t.per_day)}</span> <span class="muted">грн на день можна</span></div>` : ""}
    <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="till">${line}${bars}</svg>
    <div class="tip muted" data-till-tip>Натисни на день — скажу, що там і скільки лишиться</div>
    <div class="tlegend muted">${t.per_day ? `<span><i class="sq ok"></i>витратив</span><span><i class="sq over"></i>понад</span>` : `<span><i class="sq plain"></i>витратив</span>`}
      <span><i class="sq allowed"></i>можна</span><span><b class="left-key">2,1к</b> лишиться</span></div>
    <div class="forecast gap">${forecast}</div></div>`;
}

function cards(d) {
  return d.cards.map(c => c.lim
    ? `<div class="card"><div class="muted">${esc(c.n)} · борг</div><div class="big">${money(c.debt)}</div>
       <div class="bar"><i class="bad" style="width:${100 * c.debt / c.lim}%"></i></div><div class="muted">з ${money(c.lim)}</div></div>`
    : `<div class="card"><div class="muted">${esc(c.n)}</div><div class="big">${money(c.bal)}</div><div class="muted">грн</div></div>`).join("");
}

// today against what is left till the salary: the white card minus the bills before payday and the goals, per day
function today(d) {
  const spent = d.days[d.days.length - 1][1], left = d.budget - spent, a = d.allow;
  const line = (name, v, cls = "") => `<div class="line ${cls}"><span>${name}</span><span class="push">${v}</span></div>`;
  const skipped = (a?.skipped || []).map(g => `<div class="goal-need late">${esc(g.n[0].toUpperCase() + g.n.slice(1))} ${money(g.sum)} до ЗП не влазить — відклади з зарплати</div>`).join("");
  if (a && !a.per_day) {
    // nothing free till the salary: show the sum of why instead of a day's money of 0
    return `<div class="card"><div class="line"><span>Сьогодні</span><span class="muted push">витрачено ${money(spent)}</span></div>
      <div class="big">Вільних до ЗП нема</div>
      <div class="allow gap">
        ${line("на білій зараз", money(a.balance), "muted")}
        ${a.reserve.map(r => line(`− ${esc(r.n)} · ${esc(r.when)}`, money(r.sum), "muted")).join("")}
        ${line(a.free_now < 0 ? "бракує до ЗП " + esc(a.payday) : "лишається", `<b class="${a.free_now < 0 ? "minus" : ""}">${money(Math.abs(a.free_now))}</b>`)}
      </div>${skipped}</div>`;
  }
  const head = a ? `<div class="line"><span>${left >= 0 ? "Сьогодні можна" : "Сьогодні"}</span><span class="muted push">витрачено ${money(spent)} з ${money(d.budget)}</span></div>
      <div class="big ${left < 0 ? "minus" : ""}">${left >= 0 ? `ще ${money(left)} <span class="muted">грн</span>` : `понад на ${money(-left)} <span class="muted">грн</span>`}</div>`
    : `<div class="line"><span>Сьогодні</span><span class="muted push">${left >= 0 ? "ще можна " + money(left) : "понад на " + money(-left)}</span></div>
      <div class="big">${money(spent)} <span class="muted">/ ${money(d.budget)} грн</span></div>`;
  const till = a ? `<div class="allow gap">
      ${line(`<span class="muted">до зарплати ${esc(a.payday)} · ${a.days} дн</span>`, `вільних <b class="${a.free_now < 0 ? "minus" : ""}">${money(a.free_now)}</b>`)}
      ${a.reserve.map(r => line(`− ${esc(r.n)}`, `${money(r.sum)} · ${esc(r.when)}`, "muted")).join("")}</div>${skipped}` : "";
  return `<div class="card">${head}
    <div class="bar"><i class="${left < 0 ? "bad" : "good"}" style="width:${Math.min(100, 100 * spent / Math.max(1, d.budget))}%"></i></div>${till}</div>`;
}

// the plan: the shops near home and cafes within a month's limit, and how much less goes out than before
function plan(d) {
  const p = d.plan;
  if (!p) return "";
  const over = p.left < 0;
  const saved = p.saved >= 0
    ? `<b class="plus">${money(p.saved)} грн</b> <span class="muted">менше, ніж раніше · з ${esc(p.start)}</span>`
    : `<b class="minus">${money(-p.saved)} грн</b> <span class="muted">більше, ніж раніше · з ${esc(p.start)}</span>`;
  const left = over ? `<span class="minus">понад на ${money(-p.left)}</span>`
    : p.days_left ? `лишилось ${money(p.left)} · ≈ ${money(p.left / p.days_left)}/день` : "";
  return `<div class="card"><div class="line"><span>Під домом і кафе</span><span class="muted push">сьогодні ${money(p.food_today)} · норма ${money(p.norm)}</span></div>
    <div class="gap"><span class="big">${money(p.month_food)}</span> <span class="muted">з ${money(p.month_limit)} за місяць</span></div>
    <div class="bar"><i class="${over ? "bad" : "good"}" style="width:${Math.min(100, 100 * p.month_food / Math.max(1, p.month_limit))}%"></i></div>
    <div class="muted gap">${left}</div>
    <div class="gap">${saved}</div></div>`;
}

function month(d) {
  const top = d.cats.length ? d.cats[0][1] : 1;
  const cats = d.cats.map(([name, v]) => `<div class="cat" data-detail="cat:${esc(name)}" data-name="${esc(name)}">
    <span>${esc(name)}</span><div class="bar"><i style="width:${100 * v / top}%"></i></div><span>${money(v)}</span><span class="arrow">›</span></div>`).join("");
  return `<div class="card"><div>Цей місяць</div>
    <div class="pair gap"><div><div class="muted">витрати</div><div class="big">${money(d.mspent)}</div></div>
    <div data-detail="income" data-name="Надходження"><div class="muted">надходження ›</div><div class="big plus">${money(d.mincome)}</div></div></div>${cats}</div>`;
}

function items(list, amountClass) {
  return list.map(t => `<div class="item" ${t.id ? `data-detail="${esc(t.id)}" data-name="${esc(t.t)}"` : ""}>
      <div class="line"><b>${esc(t.t)}</b>${t.v != null ? `<span class="${amountClass}" style="margin-left:auto">${money(t.v)} грн</span>` : ""}
      ${t.id ? '<span class="arrow">›</span>' : ""}</div>
      <div class="muted">${esc(t.d)}</div>
      ${t.save ? `<div class="plus muted">≈ −${money(t.save)} грн/міс</div>` : ""}</div>`).join("");
}

function goods(list) {
  if (!list.length) return "";
  return `<div class="card"><div class="line"><span>Що добре — тримай так</span><span class="muted" style="margin-left:auto">30 днів</span></div>
    ${items(list, "plus")}</div>`;
}

function tips(list) {
  if (!list.length) return "";
  const save = list.reduce((n, t) => n + t.save, 0);
  return `<div class="card"><div class="line"><span>Зайве і як краще</span><span class="muted" style="margin-left:auto">30 днів</span></div>
    ${save ? `<div class="save">Можна зберегти <b class="plus">≈ ${money(save)} грн/міс</b> — це ${money(save * 12)} на рік</div>` : ""}
    ${items(list, "muted")}</div>`;
}

// goals: jars with a goal and the black card debt, with the pace of the last 30 days and when it gets there
function goals(d) {
  if (!d.goals?.length) return jars(d);
  const row = g => {
    const debt = g.kind === "debt";
    const done = debt ? 1 - g.bal / g.goal : g.bal / g.goal;
    const pace = g.month == null ? "темп з'явиться за кілька днів"
      : debt ? (g.month > 0 ? `−${money(g.month)} за місяць` : g.month < 0 ? `+${money(-g.month)} боргу за місяць` : "за місяць без змін")
      : g.month > 0 ? `+${money(g.month)} за 30 днів` : "за 30 днів нічого";
    const when = g.bal === 0 && debt ? "закрито"
      : g.eta ? `у такому темпі — ${esc(g.eta)}` : g.month > 0 ? "" : "поки без прогнозу";
    const need = g.deadline ? `<div class="goal-need ${g.late ? "late" : "ok"}">до ${esc(g.deadline)} треба ≈ ${money(g.need)}/міс${g.late ? ` · зараз ${money(Math.max(g.month, 0))}` : " · встигаєш"}</div>` : "";
    return `<div class="goal">
      <div class="line"><span>${esc(g.n)}</span>
        <span class="push">${debt ? `борг <b>${money(g.bal)}</b>` : `<b>${money(g.bal)}</b> <span class="muted">/ ${money(g.goal)}</span>`}</span></div>
      <div class="bar"><i class="${debt ? (done > 0.5 ? "good" : "bad") : "good"}" style="width:${Math.max(2, 100 * done)}%"></i></div>
      <div class="muted">${pace}${when ? " · " + when : ""}</div>${need}</div>`;
  };
  return `<div class="card"><div class="line"><span>Цілі</span><span class="muted push">${Math.round(100 * d.goals.filter(g => g.kind === "jar").reduce((n, g) => n + g.bal, 0) / Math.max(1, d.goals.filter(g => g.kind === "jar").reduce((n, g) => n + g.goal, 0)))}% зібрано</span></div>
    ${d.goals.map(row).join("")}</div>`;
}

function jars(d) {
  if (!d.jars.length) return "";
  return `<div class="card"><div>Банки</div>${d.jars.map(j => `<div class="gap">
    <div class="line"><span>${esc(j.n)}</span><span class="muted" style="margin-left:auto">${money(j.bal)}${j.goal ? " / " + money(j.goal) : ""}</span></div>
    ${j.goal ? `<div class="bar"><i style="width:${Math.min(100, 100 * j.bal / j.goal)}%"></i></div>` : ""}</div>`).join("")}</div>`;
}

function operations(d) {
  return `<div class="card"><div>Останні операції</div>${d.tx.map(([when, what, a]) =>
    `<div class="row"><div><div>${esc(what)}</div><div class="muted">${when}</div></div>
     <b class="${a > 0 ? "plus" : ""}">${a > 0 ? "+" : ""}${money(a)}</b></div>`).join("")}</div>`;
}

// salary from the shift schedule: hours of the month at the rates, extra hours and KPI on top
function salary(d) {
  if (!d.salary?.length) return "";
  const rows = d.salary.map(s => `<div class="gap"><div class="line"><span>${esc(s.month)}</span>
      <span class="push big plus">${money(s.total)}</span></div>
    <div class="muted">${s.hours} год${s.extra_hours ? `, з них доп. ${s.extra_hours}` : ""} · основні ${money(s.base)}${s.extra ? ` + доп ${money(s.extra)}` : ""} + KPI ${money(s.kpi)} · прийде ~${s.paid}</div></div>`).join("");
  return `<div class="card"><div class="line"><span>Зарплата за графіком</span><span class="muted push">орієнтовно</span></div>${rows}</div>`;
}

function render(d) {
  busy(fin, Boolean(d.syncing));
  $("[data-note]", fin).textContent = d.syncing ? "оновлюю виписку, ≈ 1–2 хв…" : (d.error ? "не оновилось · дані за " : "оновлено ") + d.upd;
  const body = $("[data-body]", fin);
  const days14 = `<div class="card"><div class="line"><span>14 днів</span><span class="muted" style="margin-left:auto">в середньому ${money(d.avg7)}/день</span></div>${chart(d.days, d.budget)}</div>`;
  body.innerHTML = `<div class="pair">${cards(d)}</div>${today(d)}${d.till ? tillChart(d.till, Math.max(280, (body.clientWidth || 348) - 28)) : days14}${plan(d)}${goals(d)}
    ${month(d)}${salary(d)}${goods(d.goods || [])}${tips(d.tips || [])}${operations(d)}`;
  $$("[data-detail]", body).forEach(el => el.onclick = () => openDetail(el.dataset.detail, el.dataset.name));
  $$(".till .hit", body).forEach(el => el.onclick = () => {
    $$(".till .hit", body).forEach(x => x.classList.toggle("on", x === el));
    const box = $("[data-till-tip]", body);
    box.textContent = el.dataset.tip;
    box.classList.remove("muted");
  });
}
