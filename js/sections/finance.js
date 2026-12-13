// money till the next pay: what is free, the bills before it, who owes me, the credit card, the week and the month.
// everything the bot counts by is edited here too: pay windows, bills, rules, loans, alerts, the kind of any operation
import { request, on, last, ready, connected } from "../bus.js";
import { confirm, haptic } from "../tg.js";
import { $, $$, esc, money, loading, screen, open, isOpen, toast, busy } from "../ui.js";
import { icon } from "../icons.js";

const fin = screen("finance", "Гроші", { refresh: () => request("fin-panel:force") });
const set = screen("fin-set", "Як рахувати гроші");
const body = $("[data-body]", fin);
const setBody = $("[data-body]", set);

const MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
// tone of the money: the class of the hero and its glow
const TONE = {
  plenty: ["good", "rgba(134, 214, 154, .55)"],
  ok: ["blue", "rgba(169, 212, 245, .5)"],
  tight: ["amber", "rgba(243, 213, 155, .55)"],
  short: ["bad", "rgba(255, 138, 128, .6)"],
};
const FILTERS = [["all", "Усі"], ["out", "Витрати"], ["in", "Надходження"], ["mine", "Змінені"]];
const DIRS = [["in", "надходження"], ["out", "витрата"], ["", "будь-що"]];
const OPS_FIRST = 15;

let data = null;
let opOpen = null;  // operation with its kind picker open
let opPick = null;  // kind picked there that still needs details (lent, bill)
let opFilter = "all";
let opsAll = false;
let loanOpen = null;
const opened = { bill: null, rule: null };  // row open in the settings

const pad = n => String(n).padStart(2, "0");
const day = s => new Date(s + "T00:00");
const dm = s => `${day(s).getDate()} ${MONTHS[day(s).getMonth()]}`;
const ddmm = s => `${pad(day(s).getDate())}.${pad(day(s).getMonth() + 1)}`;
const sign = v => (v < 0 ? "−" : "") + money(Math.abs(v));
const kindName = k => data.kinds[k] || k;
const num = v => Number(String(v).replace(/\s/g, "").replace(",", "."));
const till = p => p.name === "ЗП" ? "зарплати" : p.name === "аванс" ? "авансу" : `«${p.name}»`;

function range(p) {
  if (p.from === p.to) return dm(p.from);
  const a = day(p.from), b = day(p.to);
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${dm(p.to)}` : `${dm(p.from)} – ${dm(p.to)}`;
}
const rangeShort = p => p.from === p.to ? ddmm(p.from) : `${day(p.from).getDate()}–${ddmm(p.to)}`;

// a change goes to the bot, the fresh picture comes back as "fin"; an error comes as a red toast
function act(cmd) {
  if (!connected) return toast("Немає зв'язку з ботом", true);
  haptic("select");
  busy(fin, true);
  request("fin-act:" + cmd);
}
const put = (key, value) => act(`put:${key}:${JSON.stringify(value)}`);

export async function openFinance() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("finance");
  if (!body.innerHTML) body.innerHTML = `<div class="card">${loading}</div>`;
  const cached = await last("fin").catch(() => null);
  if (cached && !data) take(cached);
  else render();
  request("fin-panel");
}

function take(d) {
  if (!d?.b) return;  // an old picture from before the new money code
  data = d;
  renderCard();
  busy(fin, Boolean(d.syncing));
  if (isOpen("finance")) render();
  if (isOpen("fin-set")) renderSet();
}

let shownError = null;
on("fin", d => {
  if (d.error && d.error !== shownError && !d.syncing && isOpen("finance")) toast("Виписка не оновилась: " + d.error, true);
  shownError = d.error;
  take(d);
});

// ---------- home tile ----------
function renderCard() {
  const b = data.b, p = b.period, card = $("#finCard");
  card.style.setProperty("--glow", (TONE[b.tone] || TONE.ok)[1]);
  const next = `${p.name} ${p.late ? "запізнюється" : rangeShort(p)}`;
  let label, value, bar = "";
  if (b.per_day > 0) {
    const over = b.left_today < 0;
    [label, value] = [over ? "Сьогодні понад" : "Сьогодні можна", money(Math.abs(b.left_today))];
    bar = `<div class="bar"><i class="${over ? "bad" : "good"}" style="width:${Math.min(100, 100 * b.spent / b.per_day)}%"></i></div>`;
  } else if (b.free < 0) {
    [label, value] = b.short ? ["Бракує до грошей", money(b.short)] : ["Із запасу", money(-b.free)];
  } else {
    [label, value] = ["Вільних нема", "0"];
  }
  const cls = b.per_day > 0 && b.left_today >= 0 ? "" : "minus";
  card.innerHTML = `<div class="tile-label">${label}</div><div class="tile-num ${cls}">${value}</div>
    <div class="tile-sub">грн · ${esc(next)}</div>${bar}`;
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card tap" id="finCard">
    <div class="tile-label">Гроші</div><div class="tile-num">—</div><div class="tile-sub">${loading}</div></div>`);
  $("#finCard").onclick = openFinance;
  // only the cached picture here: asking the bot would start a bank sync on every panel open
  ready.then(async () => {
    const cached = await last("fin", "48h").catch(() => null);
    if (cached && !data) take(cached);
  });
}

// ---------- the main screen ----------
const line = (name, value, cls = "") => `<div class="fin-line ${cls}"><span>${name}</span><b>${value}</b></div>`;

// the answer first: how much a day, or how much is missing, and the sum it comes from
function hero() {
  const b = data.b, p = b.period, [cls, glow] = TONE[b.tone] || TONE.ok;
  const big = b.per_day > 0
    ? `<div class="fin-num">${money(b.per_day)}<small>грн на день до ${till(p)}</small></div>`
    : `<div class="fin-num ${b.free < 0 ? "minus" : ""}">${b.free < 0 ? "−" + money(-b.free) : "0"}<small>${b.free < 0 ? (b.short === 0 ? "візьметься із запасу" : "бракує до наступних грошей") : "вільних до наступних грошей"}</small></div>`;
  const over = b.left_today < 0;
  const today = b.per_day > 0 ? `<div class="fin-today">
      <div class="line"><span>Сьогодні ${money(b.spent)} з ${money(b.per_day)}</span>
        <span class="push ${over ? "minus" : "plus"}">${over ? "понад " + money(-b.left_today) : "ще " + money(b.left_today)}</span></div>
      <div class="bar"><i class="${over ? "bad" : "good"}" style="width:${Math.min(100, 100 * b.spent / b.per_day)}%"></i></div></div>` : "";
  return `<div class="card fin-hero tone-${cls}" style="--glow:${glow}">
    <div class="fin-tone"><i></i>${esc(data.say)}</div>
    ${big}${today}
    <div class="fin-math">
      ${line("На картці з ранку", money(b.base))}
      ${b.owe ? line(`Віддати до ${till(p)}`, "−" + money(b.owe)) : ""}
      ${b.keep ? line("Запас, не чіпати", "−" + money(b.keep)) : ""}
      ${line("Вільно", sign(b.free), b.free < 0 ? "minus total" : "total")}
      ${b.free > 0 ? line(`÷ ${p.days} дн`, `${money(b.per_day)} на день`, "muted") : ""}
    </div>
    ${period()}
    <div class="fin-pace">${icon("activity", 16)}<span>${esc(data.pace)}</span></div></div>`;
}

// from the last money to the next window: where in it is today
function period() {
  const p = data.b.period, now = day(data.days[data.days.length - 1][0]);
  const from = p.last ? day(p.last.d) : null, to = day(p.end);
  const share = from ? Math.min(100, Math.max(3, 100 * (now - from) / Math.max(1, to - from))) : 50;
  return `<div class="fin-period">
    <div class="bar"><i style="width:${share}%"></i></div>
    <div class="line muted">
      <span>${p.last ? `${esc(p.last.name)} ${ddmm(p.last.d)} · ${money(p.last.sum)}` : ""}</span>
      <span class="push ${p.late ? "minus" : ""}">${esc(p.name)} ${p.late ? "запізнюється" : esc(range(p))}${p.expect ? ` · ≈ ${money(p.expect)}` : ""}</span></div></div>`;
}

function bills() {
  const b = data.b;
  const rows = b.bills.map(x => `<div class="fin-row tap" data-bill="${esc(x.id)}">
      <div class="grow"><div>${esc(x.name)}</div>
        <div class="muted ${x.late ? "minus" : ""}">${x.late ? "не сплачено з " + dm(x.due) : dm(x.due)}</div></div>
      <b>${money(x.sum)}</b></div>`).join("");
  return `<div class="card"><div class="fin-h"><span>До сплати до ${till(b.period)}</span>
      <span class="muted push">${money(b.owe)} грн</span></div>
    ${rows || `<div class="muted line">${icon("check", 14)} Усе сплачено</div>`}
    <button class="link gap" data-open-set>${icon("list", 16)}&nbsp;Платежі, вікна зарплати, правила</button></div>`;
}

// who owes me: what is left; their transfers back are found by the text
function loans() {
  const list = data.s.loans || [];
  if (!list.length) return "";
  const left = Object.fromEntries(data.b.loans.map(x => [x.id, x.left]));
  const rows = list.map(x => {
    const rest = left[x.id] ?? 0;
    const form = loanOpen === x.id ? `<div class="edit">
        <label class="field"><span>Хто</span><input type="text" data-f="who" value="${esc(x.who)}"></label>
        <label class="field"><span>Сума</span><input type="text" inputmode="decimal" data-f="sum" value="${x.sum}"></label>
        <label class="field"><span>Повернули поза випискою</span><input type="text" inputmode="decimal" data-f="back" value="${x.back || 0}"></label>
        <label class="field"><span>Текст у виписці</span><input type="text" data-f="match" value="${esc(x.match || "")}" placeholder="прізвище з переказу"></label>
        <div class="muted">Перекази з цим текстом — повернення боргу, а не дохід</div>
        <div class="grid two"><button class="danger" data-loan-del>Закрити борг</button><button class="main" data-loan-save>Зберегти</button></div></div>` : "";
    return `<div class="fin-row tap col" data-loan="${esc(x.id)}">
      <div class="line"><div class="grow"><div>${esc(x.who)}</div><div class="muted">з ${dm(x.date)}${rest < x.sum ? ` · повернули ${money(x.sum - rest)}` : ""}</div></div>
      <b class="${rest ? "" : "plus"}">${rest ? money(rest) : "повернули"}</b></div>
      ${rest < x.sum ? `<div class="bar"><i class="good" style="width:${100 * (x.sum - rest) / x.sum}%"></i></div>` : ""}${form}</div>`;
  }).join("");
  const total = data.b.loans.reduce((n, x) => n + x.left, 0);
  return `<div class="card"><div class="fin-h"><span>Мені винні</span><span class="muted push">${money(total)} грн</span></div>${rows}
    <div class="muted gap">У «вільно» не входить, поки не повернуть</div></div>`;
}

function credit() {
  const c = data.credit;
  if (!c) return "";
  const week = data.week.debt;
  const pace = c.pay && c.months ? `По ${money(c.pay)} на місяць закриєш за ${c.months} міс`
    : c.pay ? `${money(c.pay)} на місяць не покривають відсотки` : "";
  const trend = week ? `<span class="${week > 0 ? "minus" : "plus"}">${week > 0 ? "+" : "−"}${money(Math.abs(week))} за тиждень</span>` : "за тиждень без змін";
  return `<div class="card"><div class="fin-h"><span>Кредитка</span><span class="muted push">${trend}</span></div>
    <div class="big">${money(c.debt)} <span class="muted">боргу з ${money(c.limit)}</span></div>
    <div class="bar"><i class="bad" style="width:${Math.min(100, 100 * c.debt / c.limit)}%"></i></div>
    <div class="fin-sub">
      ${line("Вільно на ній", money(c.left), "muted")}
      ${c.interest ? line(`Відсотки ${dm(c.interest_d)}`, `<span class="minus">${money(c.interest)}</span>`, "muted") : ""}
      ${c.month != null ? line("Борг за 30 днів", `<span class="${c.month > 0 ? "minus" : "plus"}">${c.month > 0 ? "+" : "−"}${money(Math.abs(c.month))}</span>`, "muted") : ""}</div>
    <label class="field gap"><span>Плачу на неї в місяць</span>
      <input type="text" inputmode="decimal" data-credit-pay value="${c.pay || ""}" placeholder="0"></label>
    ${pace ? `<div class="muted gap">${pace}</div>` : ""}</div>`;
}

// 14 days of spending against the usual day; tap a day for its sum
function chart() {
  const days = data.days, usual = data.b.usual, limit = data.b.per_day, w = 320, h = 120, n = days.length;
  const max = Math.max(usual * 1.6, limit * 1.2, ...days.map(d => d[1]), 1);
  const y = v => h - 16 - (v / max) * (h - 30), bw = w / n;
  const bars = days.map(([d, v], i) => `<rect x="${i * bw + 3}" y="${y(v)}" width="${bw - 6}" height="${Math.max(2, h - 16 - y(v))}" rx="4"
      class="${v > Math.max(usual * 1.5, 300) ? "over" : "ok"}"/>
    ${i % 2 === 1 && i < n - 2 || i === n - 1 ? `<text x="${i === n - 1 ? w : i * bw + bw / 2}" y="${h - 3}" text-anchor="${i === n - 1 ? "end" : "middle"}" class="${i === n - 1 ? "now" : ""}">${i === n - 1 ? "сьогодні" : day(d).getDate()}</text>` : ""}
    <rect x="${i * bw}" y="0" width="${bw}" height="${h}" class="hit" data-tip="${dm(d)}: ${money(v)} грн"/>`).join("");
  const mark = (v, cls) => v ? `<line x1="0" x2="${w}" y1="${y(v)}" y2="${y(v)}" class="${cls}"/>` : "";
  const key = (v, cls, text) => v ? `<span class="fin-key ${cls}"><i></i>${text} ${money(v)}</span>` : "";
  const sum = days.reduce((s, d) => s + d[1], 0);
  return `<div class="card"><div class="fin-h"><span>14 днів</span><span class="muted push">${money(sum)} грн</span></div>
    <svg viewBox="0 0 ${w} ${h}" width="100%" class="fin-chart">${mark(usual, "usual")}${mark(limit, "limit")}${bars}</svg>
    <div class="fin-keys">${key(usual, "usual", "звичний день")}${key(limit, "limit", "можна зараз")}</div>
    <div class="muted" data-chart-tip>Натисни на день — покажу суму</div></div>`;
}

function cats(list) {
  if (!list.length) return "";
  const top = list[0][1];
  return `<div class="gap">${list.map(([n, v]) => `<div class="fin-cat"><span>${esc(n)}</span><div class="bar"><i style="width:${100 * v / top}%"></i></div><b>${money(v)}</b></div>`).join("")}</div>`;
}

const incomes = inc => Object.entries(inc).filter(([, v]) => v).map(([k, v]) => line(esc(kindName(k)), `<span class="plus">+${money(v)}</span>`)).join("");

function week() {
  const w = data.week, diff = w.spent - w.prev;
  const cmp = w.prev ? `<span class="${diff > 0 ? "minus" : "plus"}">на ${money(Math.abs(diff))} ${diff > 0 ? "більше" : "менше"}</span>, ніж тиждень до того` : "";
  const top = w.top ? line(`Найбільша: ${esc(w.top.n)}, ${dm(w.top.d)}`, money(w.top.sum), "muted") : "";
  return `<div class="card"><div class="fin-h"><span>Тиждень</span><span class="muted push">${w.quiet ? `${w.quiet} дн без витрат` : ""}</span></div>
    <div class="big">${money(w.spent)} <span class="muted">грн витрат</span></div>
    ${cmp ? `<div class="muted">${cmp}</div>` : ""}
    ${cats(w.cats)}
    ${top || incomes(w.income) ? `<div class="fin-sub">${top}${incomes(w.income)}</div>` : ""}</div>`;
}

function month() {
  const m = data.month, inc = Object.values(m.income).reduce((s, v) => s + v, 0);
  const extra = (m.bills ? line("Обов'язкові платежі", money(m.bills), "muted") : "") + (m.jars ? line("У банки", money(m.jars), "muted") : "");
  return `<div class="card"><div class="fin-h"><span>${esc(m.name[0].toUpperCase() + m.name.slice(1))}</span></div>
    <div class="fin-pair"><div><div class="muted">прийшло</div><div class="big plus">${money(inc)}</div></div>
      <div><div class="muted">витрати</div><div class="big">${money(m.spent)}</div></div></div>
    ${incomes(m.income) + extra ? `<div class="fin-sub">${incomes(m.income)}${extra}</div>` : ""}
    ${cats(m.cats)}</div>`;
}

function jars() {
  const list = data.b.jars.filter(j => j.bal || j.goal);
  if (!list.length) return "";
  return `<div class="card"><div class="fin-h"><span>Банки</span><span class="muted push">${money(data.b.saved)} грн</span></div>
    ${list.map(j => `<div class="fin-jar">${line(esc(j.n), `${money(j.bal)}${j.goal ? `<span class="muted"> / ${money(j.goal)}</span>` : ""}`)}
      ${j.goal ? `<div class="bar"><i style="width:${Math.max(1, Math.min(100, 100 * j.bal / j.goal))}%"></i></div>` : ""}</div>`).join("")}</div>`;
}

// salary from the shift schedule: hours of the month at the rates, extra hours and KPI on top
function salary() {
  if (!data.salary?.length) return "";
  return `<div class="card"><div class="fin-h"><span>Зарплата за графіком</span><span class="muted push">орієнтовно</span></div>
    ${data.salary.map(s => `<div class="fin-jar">${line(esc(s.month), `<span class="plus">${money(s.total)}</span>`)}
      <div class="muted">${s.hours} год${s.extra_hours ? `, доп. ${s.extra_hours}` : ""} · основні ${money(s.base)}${s.extra ? ` + доп ${money(s.extra)}` : ""} + KPI ${money(s.kpi)} · прийде ${esc(s.paid)}</div></div>`).join("")}</div>`;
}

// ---------- operations: tap one to say what it really was ----------
function shown() {
  const list = data.ops.filter(([, , , amt, , , marked]) =>
    opFilter === "all" || (opFilter === "out" ? amt < 0 : opFilter === "in" ? amt > 0 : marked));
  return opsAll ? list : list.slice(0, OPS_FIRST);
}

function picker(op) {
  const [, , desc, amt, kind, auto, marked] = op;
  const kinds = amt < 0 ? data.out_kinds : data.in_kinds;
  let more = "";
  if (opPick === "lent") {
    more = `<label class="field"><span>Кому</span><input type="text" data-f="who" placeholder="мама"></label>
      <label class="field"><span>Текст у виписці</span><input type="text" data-f="match" placeholder="як підписані перекази від неї"></label>
      <button class="main" data-lend>Записати борг</button>`;
  } else if (opPick === "bill") {
    more = `<div class="muted">Який це платіж?</div><div class="chips">${data.s.bills.map(b =>
      `<button data-to-bill="${esc(b.id)}">${esc(b.name)}</button>`).join("")}<button data-to-bill="">інший</button></div>`;
  }
  return `<div class="edit">
    <div class="chips">${kinds.map(k => `<button data-kind="${k}" class="${k === (opPick || kind) ? "on" : ""}">${esc(kindName(k))}</button>`).join("")}</div>
    ${more}
    <label class="fin-check"><input type="checkbox" data-rule> завжди так для «${esc(desc)}»</label>
    ${marked ? `<button class="link" data-reset>${icon("repeat", 14)}&nbsp;як бачить бот: ${esc(kindName(auto))}</button>` : ""}</div>`;
}

function operations() {
  const rows = shown().map(op => {
    const [id, when, desc, amt, kind, , marked, black] = op;
    return `<div class="fin-op tap ${opOpen === id ? "open" : ""}" data-op="${esc(id)}">
      <div class="line"><div class="grow"><div class="one">${esc(desc)}</div>
        <div class="muted">${when}${black ? " · кредитка" : ""}</div></div>
        <div class="fin-amt"><b class="${amt > 0 ? "plus" : ""}">${amt > 0 ? "+" : ""}${money(amt)}</b>
          <span class="fin-kind k-${kind} ${marked ? "mine" : ""}">${esc(kindName(kind))}</span></div></div>
      ${opOpen === id ? picker(op) : ""}</div>`;
  }).join("");
  const more = !opsAll && data.ops.length > OPS_FIRST ? `<button class="link" data-ops-all>Показати всі ${data.ops.length}</button>` : "";
  return `<div class="card"><div class="fin-h"><span>Операції</span><span class="muted push">натисни, щоб змінити вид</span></div>
    <div class="seg fin-seg">${FILTERS.map(([k, n]) => `<button data-filter="${k}" class="${k === opFilter ? "on" : ""}">${n}</button>`).join("")}</div>
    ${rows || '<div class="muted gap">Нічого</div>'}${more}</div>`;
}

function wireOps() {
  $$("[data-filter]", body).forEach(b => b.onclick = () => { opFilter = b.dataset.filter; opOpen = null; render(); });
  $("[data-ops-all]", body)?.addEventListener("click", () => { opsAll = true; render(); });
  $$(".fin-op", body).forEach(row => row.onclick = e => {
    if (e.target.closest(".edit")) return;
    opOpen = opOpen === row.dataset.op ? null : row.dataset.op;
    opPick = null;
    render();
  });
  const box = $(".fin-op.open .edit", body);
  if (!box) return;
  const op = data.ops.find(o => o[0] === opOpen), [id, , desc, amt] = op;
  // the rule goes first: the mark after it is what the bot answers with
  const rule = kind => {
    if (!$("[data-rule]", box).checked) return;
    put("rules", [...data.s.rules.filter(r => r.match !== desc), { match: desc, kind, dir: amt < 0 ? "out" : "in" }]);
  };
  const done = kind => { op[4] = kind; op[6] = true; opOpen = opPick = null; render(); };
  $$("[data-kind]", box).forEach(b => b.onclick = () => {
    const k = b.dataset.kind;
    if (k === "lent" || (k === "bill" && data.s.bills.length)) { opPick = k; render(); return; }
    rule(k);
    act(`mark:${id}:${k}`);
    done(k);
  });
  $$("[data-to-bill]", box).forEach(b => b.onclick = () => {
    rule("bill");
    act(`mark:${id}:bill${b.dataset.toBill ? ":" + b.dataset.toBill : ""}`);
    done("bill");
  });
  $("[data-lend]", box)?.addEventListener("click", () => {
    const who = $("[data-f=who]", box).value.trim().replace(/:/g, " ");
    if (!who) return toast("Кому позичив?", true);
    act(`lend:${id}:${who}:${$("[data-f=match]", box).value.trim()}`);
    done("lent");
  });
  $("[data-reset]", box)?.addEventListener("click", () => {
    act(`mark:${id}:`);
    [op[4], op[6], opOpen] = [op[5], false, null];
    render();
  });
}

function wireLoans() {
  $$("[data-loan]", body).forEach(row => row.onclick = e => {
    if (e.target.closest(".edit")) return;
    loanOpen = loanOpen === row.dataset.loan ? null : row.dataset.loan;
    render();
  });
  const box = $("[data-loan] .edit", body);
  if (!box) return;
  const list = data.s.loans, x = list.find(l => l.id === loanOpen);
  $("[data-loan-save]", box).onclick = () => {
    const f = n => $(`[data-f=${n}]`, box).value.trim();
    if (!f("who") || !(num(f("sum")) > 0)) return toast("Вкажи хто і скільки", true);
    loanOpen = null;
    put("loans", list.map(l => l.id === x.id ? { ...l, who: f("who"), sum: num(f("sum")), back: num(f("back")) || 0, match: f("match") } : l));
  };
  $("[data-loan-del]", box).onclick = async () => {
    if (!await confirm(`Закрити борг «${x.who}»? Він зникне зі списку`)) return;
    loanOpen = null;
    put("loans", list.filter(l => l.id !== x.id));
  };
}

function render() {
  if (!data) return;
  $("[data-note]", fin).textContent = data.syncing ? "оновлюю виписку, ≈ 1–2 хв…" : (data.error ? "не оновилось · дані за " : "оновлено ") + data.upd;
  body.innerHTML = hero() + bills() + loans() + credit() + chart() + week() + month() + jars() + salary() + operations();
  $("[data-open-set]", body).onclick = openSet;
  $$("[data-bill]", body).forEach(r => r.onclick = () => { opened.bill = r.dataset.bill; openSet(); });
  $$(".fin-chart .hit", body).forEach(el => el.onclick = () => {
    $$(".fin-chart .hit", body).forEach(x => x.classList.toggle("on", x === el));
    $("[data-chart-tip]", body).textContent = el.dataset.tip;
  });
  const pay = $("[data-credit-pay]", body);
  if (pay) pay.onchange = () => put("credit_pay", num(pay.value) || 0);
  wireLoans();
  wireOps();
}

// ---------- settings screen ----------
function openSet() {
  if (!data) return;
  open("fin-set");
  renderSet();
}

const winRow = (w = {}) => `<div class="fin-win" data-win>
    <input type="text" data-f="name" value="${esc(w.name || "")}" placeholder="аванс" aria-label="Назва">
    <input type="text" inputmode="numeric" data-f="from" value="${w.from || ""}" placeholder="20" aria-label="З числа">
    <span class="muted">–</span>
    <input type="text" inputmode="numeric" data-f="to" value="${w.to || ""}" placeholder="25" aria-label="По число">
    <button class="icon-btn" data-win-del aria-label="Прибрати">${icon("x", 16)}</button></div>`;

function windows() {
  return `<div class="card"><div class="fin-h"><span>Коли приходять гроші</span></div>
    <div class="muted">Числа місяця. «На день» рахується до початку наступного вікна; прийшли раніше — бот одразу бере наступне</div>
    <div data-wins>${data.s.salary.map(winRow).join("")}</div>
    <div class="grid two gap"><button data-win-add>+ Вікно</button><button class="main" data-win-save>Зберегти</button></div>
    <label class="field gap"><span>Запас на картці — не рахувати в «на день»</span>
      <input type="text" inputmode="decimal" data-value="keep" value="${data.s.keep || 0}"></label>
    <label class="field gap"><span>Зарплата — надходження від</span>
      <input type="text" inputmode="decimal" data-value="salary_min" value="${data.s.salary_min}"></label></div>`;
}

function billForm(b) {
  const once = Boolean(b.date);
  return `<div class="edit" data-once="${once}">
    <label class="field"><span>Назва</span><input type="text" data-f="name" value="${esc(b.name || "")}"></label>
    <label class="field"><span>Сума</span><input type="text" inputmode="decimal" data-f="sum" value="${b.sum || ""}"></label>
    <div class="seg"><button data-once-set="0" class="${once ? "" : "on"}">щомісяця</button><button data-once-set="1" class="${once ? "on" : ""}">один раз</button></div>
    <label class="field" data-show="month"><span>Число місяця</span><input type="text" inputmode="numeric" data-f="day" value="${b.day || ""}"></label>
    <label class="field" data-show="month"><span>До (якщо закінчиться)</span><input type="date" data-f="until" value="${b.until || ""}"></label>
    <label class="field" data-show="once"><span>Дата</span><input type="date" data-f="date" value="${b.date || ""}"></label>
    <label class="field"><span>Текст у виписці</span><input type="text" data-f="match" value="${esc(b.match || "")}" placeholder="щоб бот бачив, що сплачено"></label>
    <div class="grid two"><button class="danger" data-bill-del>${b.id ? "Видалити" : "Скасувати"}</button><button class="main" data-bill-save>Зберегти</button></div></div>`;
}

function billsSet() {
  const list = data.s.bills;
  const when = b => b.date ? dm(b.date) : `щомісяця ${b.day}-го${b.until ? ", до " + dm(b.until) : ""}`;
  return `<div class="card"><div class="fin-h"><span>Обов'язкові платежі</span>
      <span class="muted push">${money(list.filter(b => !b.date).reduce((s, b) => s + b.sum, 0))} / міс</span></div>
    ${list.map(b => `<div class="fin-row tap col" data-set-bill="${esc(b.id)}">
      <div class="line"><div class="grow"><div>${esc(b.name)}</div><div class="muted">${when(b)}${b.match ? ` · «${esc(b.match)}»` : ""}</div></div><b>${money(b.sum)}</b></div>
      ${opened.bill === b.id ? billForm(b) : ""}</div>`).join("")}
    ${opened.bill === "new" ? `<div class="fin-row col" data-set-bill="new">${billForm({})}</div>` : `<button class="wide gap" data-bill-add>+ Платіж</button>`}</div>`;
}

function ruleForm(r) {
  return `<div class="edit">
    <label class="field"><span>Текст в описі</span><input type="text" data-f="match" value="${esc(r.match || "")}"></label>
    <div class="seg">${DIRS.map(([k, n]) => `<button data-dir="${k}" class="${(r.dir || "") === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="chips">${Object.keys(data.kinds).map(k => `<button data-rule-kind="${k}" class="${r.kind === k ? "on" : ""}">${esc(kindName(k))}</button>`).join("")}</div>
    <div class="grid two"><button class="danger" data-rule-del>${r.match ? "Видалити" : "Скасувати"}</button><button class="main" data-rule-save>Зберегти</button></div></div>`;
}

function rulesSet() {
  const dir = { in: "надходження", out: "витрата" };
  return `<div class="card"><div class="fin-h"><span>Правила</span></div>
    <div class="muted">Операція з таким текстом завжди цього виду: зарплата, від рідних, повернули борг…</div>
    ${data.s.rules.map((r, i) => `<div class="fin-row tap col" data-set-rule="${i}">
      <div class="line"><div class="grow"><div>«${esc(r.match)}»</div><div class="muted">${dir[r.dir] || "будь-що"}</div></div>
      <span class="fin-kind k-${r.kind}">${esc(kindName(r.kind))}</span></div>
      ${opened.rule === String(i) ? ruleForm(r) : ""}</div>`).join("")}
    ${opened.rule === "new" ? `<div class="fin-row col" data-set-rule="new">${ruleForm({ kind: "salary", dir: "in" })}</div>` : `<button class="wide gap" data-rule-add>+ Правило</button>`}</div>`;
}

function alertsSet() {
  const s = data.s;
  return `<div class="card"><div class="fin-h"><span>Повідомлення в боті</span></div>
    <div class="setting"><div><div>Великі й незвичні витрати</div><div class="muted">і коли прийшли гроші</div></div>
      <button class="switch ${s.alerts ? "on" : ""}" data-alerts aria-label="Сповіщення про витрати"></button></div>
    <label class="field"><span>Велика витрата — від</span><input type="text" inputmode="decimal" data-value="big" value="${s.big}"></label>
    <label class="field"><span>Вечірній підсумок о, год</span><input type="text" inputmode="numeric" data-value="evening" value="${s.evening ?? ""}" placeholder="вимкнено"></label>
    <label class="field"><span>Гроші запізнюються після, дн</span><input type="text" inputmode="numeric" data-value="late_days" value="${s.late_days}"></label></div>`;
}

function renderSet() {
  if (!data) return;
  setBody.innerHTML = windows() + billsSet() + rulesSet() + alertsSet();
  wireWindows();
  wireBills();
  wireRules();
  // single values are saved when the field is left
  $$("[data-value]", setBody).forEach(i => i.onchange = () => {
    const v = i.value.trim();
    put(i.dataset.value, i.dataset.value === "evening" && !v ? "off" : num(v));
  });
  $("[data-alerts]", setBody).onclick = e => {
    const on = e.currentTarget.classList.toggle("on");
    put("alerts", on);
  };
}

function wireWindows() {
  const box = $("[data-wins]", setBody);
  const wireDel = () => $$("[data-win-del]", box).forEach(x => x.onclick = () => x.closest("[data-win]").remove());
  wireDel();
  $("[data-win-add]", setBody).onclick = () => { box.insertAdjacentHTML("beforeend", winRow()); wireDel(); };
  $("[data-win-save]", setBody).onclick = () => {
    const list = $$("[data-win]", box).map(r => ({
      name: $("[data-f=name]", r).value.trim(), from: num($("[data-f=from]", r).value), to: num($("[data-f=to]", r).value),
    }));
    if (list.some(w => !(w.from >= 1 && w.from <= 31 && w.to >= 1 && w.to <= 31))) return toast("Числа — від 1 до 31", true);
    put("salary", list);
  };
}

function wireBills() {
  $$("[data-set-bill]", setBody).forEach(r => r.onclick = e => {
    if (e.target.closest(".edit") || r.dataset.setBill === "new") return;
    opened.bill = opened.bill === r.dataset.setBill ? null : r.dataset.setBill;
    renderSet();
  });
  $("[data-bill-add]", setBody)?.addEventListener("click", () => { opened.bill = "new"; renderSet(); });
  const box = $("[data-set-bill] .edit", setBody);
  if (!box) return;
  box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  const show = () => $$("[data-show]", box).forEach(el => el.hidden = (el.dataset.show === "once") !== (box.dataset.once === "true"));
  show();
  $$("[data-once-set]", box).forEach(x => x.onclick = () => {
    box.dataset.once = x.dataset.onceSet === "1";
    $$("[data-once-set]", box).forEach(y => y.classList.toggle("on", y === x));
    show();
  });
  const list = data.s.bills, id = opened.bill;
  $("[data-bill-save]", box).onclick = () => {
    const f = n => $(`[data-f=${n}]`, box).value.trim();
    const bill = { name: f("name"), sum: num(f("sum")), match: f("match") };
    if (id !== "new") bill.id = id;
    if (box.dataset.once === "true") bill.date = f("date");
    else Object.assign(bill, { day: num(f("day")), until: f("until") });
    if (!bill.name || !(bill.sum > 0)) return toast("Вкажи назву і суму", true);
    if (bill.date === "" || (!("date" in bill) && !(bill.day >= 1 && bill.day <= 31))) return toast("Вкажи число або дату", true);
    opened.bill = null;
    put("bills", id === "new" ? [...list, bill] : list.map(x => x.id === id ? bill : x));
  };
  $("[data-bill-del]", box).onclick = async () => {
    if (id === "new") { opened.bill = null; return renderSet(); }
    if (!await confirm(`Видалити платіж «${list.find(x => x.id === id).name}»?`)) return;
    opened.bill = null;
    put("bills", list.filter(x => x.id !== id));
  };
}

function wireRules() {
  $$("[data-set-rule]", setBody).forEach(r => r.onclick = e => {
    if (e.target.closest(".edit") || r.dataset.setRule === "new") return;
    opened.rule = opened.rule === r.dataset.setRule ? null : r.dataset.setRule;
    renderSet();
  });
  $("[data-rule-add]", setBody)?.addEventListener("click", () => { opened.rule = "new"; renderSet(); });
  const box = $("[data-set-rule] .edit", setBody);
  if (!box) return;
  const list = data.s.rules, i = opened.rule;
  const pickOne = sel => $$(sel, box).forEach(x => x.onclick = () => $$(sel, box).forEach(y => y.classList.toggle("on", y === x)));
  pickOne("[data-dir]");
  pickOne("[data-rule-kind]");
  $("[data-rule-save]", box).onclick = () => {
    const rule = { match: $("[data-f=match]", box).value.trim(), kind: $("[data-rule-kind].on", box)?.dataset.ruleKind };
    const dir = $("[data-dir].on", box)?.dataset.dir;
    if (dir) rule.dir = dir;
    if (!rule.match || !rule.kind) return toast("Вкажи текст і вид", true);
    opened.rule = null;
    put("rules", i === "new" ? [...list, rule] : list.map((r, n) => String(n) === i ? rule : r));
  };
  $("[data-rule-del]", box).onclick = () => {
    opened.rule = null;
    if (i === "new") return renderSet();
    put("rules", list.filter((r, n) => String(n) !== i));
  };
}
