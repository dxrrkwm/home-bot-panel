// food: today, what is at home, what to buy, recipes. The hub keeps the one copy (pantry.json, food.json);
// here every tap is a command and the bot answers with the full state. Recipes and lists come apart ("foodbook"), they rarely change.
import { request, on, last, ready, connected } from "../bus.js";
import { icon } from "../icons.js";
import { $, $$, esc, loading, screen, open, back, isOpen, toast, head, busy } from "../ui.js";
import { haptic } from "../tg.js";
import * as chef from "./chef.js";

const scr = screen("food", "Їжа", { refresh: () => { request("food-panel"); request("food-book"); chef.refresh(); } });
const dishScr = screen("dish", "Рецепт");
const body = $("[data-body]", scr);
const dishBody = $("[data-body]", dishScr);
const TABS = [["today", "Сьогодні"], ["home", "Вдома"], ["buy", "Купити"], ["dishes", "Рецепти"]];
const GROUPS = [["ready", "Готове"], ["cold", "Холодильник"], ["veg", "Овочі та фрукти"], ["dry", "Сухе й консерви"]];
const TASK_DONE = { shop: "Закупився", cook: "Приготував", thaw: "Переставив", text: "Зроблено" };
const EVENTS = { cooked: "приготував", eat: "з'їв", buy: "купив" };
const READY = "готове: ", FROZEN = " (морозилка)";
const ANSWER_MS = 20000, UNDO_MS = 10 * 60e3;

let data = null, book = null;
let tab = "today", day = 0, listId = null, editing = null;
let dish = null;      // open recipe: { id, p: portions, cold: of them to the freezer }
let folds = new Set();
let waiting = 0, timer = 0, lastAct = "";
let view = "";        // what the inputs belong to, so a redraw keeps the typed text

// ---- commands ----
function act(obj) {
  const cmd = JSON.stringify(obj);
  if (waiting && cmd === lastAct && obj.a !== "adj") return;  // a double tap must not cook twice
  lastAct = cmd;
  waiting++;
  haptic();
  clearTimeout(timer);
  timer = setTimeout(() => {
    waiting = 0;
    toast("Бот не відповідає, зміна могла не зберегтись", true);
    request("food-panel");
  }, ANSWER_MS);
  request(`food-act:${cmd}`);
}

function take(d) {
  if (!d.book) return;  // state of an older bot
  if (waiting && --waiting) return;  // more answers are on the way, the last one has everything
  clearTimeout(timer);
  data = d;
  busy(scr, false);
  cardSub();
  if (book?.rev !== d.book) request("food-book");
  render();
  if (d.msg && !(/"a":"(tick|adj)"/.test(lastAct) && !/не вийшло/i.test(d.msg))) toast(d.msg.split("\n")[0], /не вийшло/i.test(d.msg));
}
on("food", take);
on("foodbook", b => { book = b; render(); });

// ---- texts ----
const num = s => { const n = parseFloat(String(s).replace(",", ".")); return Number.isFinite(n) ? n : null; };
const UNITS = { "банка": ["банка", "банки", "банок"], "порц": ["порція", "порції", "порцій"], "пачка": ["пачка", "пачки", "пачок"], "пляшка": ["пляшка", "пляшки", "пляшок"], "контейнер": ["контейнер", "контейнери", "контейнерів"] };
const unitOf = (q, unit) => UNITS[unit] ? (q % 1 ? UNITS[unit][1] : plural(q, ...UNITS[unit])) : unit;
const amount = (q, unit) => unit === "г" && q >= 1000 ? `${+(q / 1000).toFixed(2)} кг`.replace(".", ",") : `${+q.toFixed(1)} ${unitOf(q, unit)}`.replace(".", ",").trim();
const qtyText = it => it.qty == null ? "є" : amount(it.qty, it.unit);
const cap = s => s[0].toUpperCase() + s.slice(1);
const dateOf = iso => new Date(`${iso}T12:00`);
const dm = iso => iso.slice(5, 10).split("-").reverse().join(".");
const wd = iso => dateOf(iso).toLocaleDateString("uk", { weekday: "short" });
const daysTo = iso => Math.round((dateOf(iso) - new Date().setHours(12, 0, 0, 0)) / 864e5);
const when = iso => ({ 0: "сьогодні", 1: "завтра" })[daysTo(iso)] || `${wd(iso)} ${dm(iso)}`;
const plural = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many;
const portions = n => `${n} ${plural(n, "порція", "порції", "порцій")}`;
const recipe = id => book.recipes[id];
const listName = x => x.name || x.dishes.map(id => recipe(id)?.short).filter(Boolean).join(", ");

function soon(it) {
  if (it.days == null) return "";
  if (it.days < 0) return `<span class="soon">термін минув ${dm(it.exp)}</span>`;
  return it.days <= 2 ? `<span class="soon">до ${dm(it.exp)}, з'їсти першим</span>` : `до ${dm(it.exp)}`;
}

function cardSub() {
  const n = data.items.length, first = data.items.filter(i => i.days != null && i.days <= 2).length;
  const task = data.tasks[0];
  $("[data-sub]", $("#foodCard")).textContent = task && daysTo(task.at.slice(0, 10)) <= 0 ? task.text
    : `${n} ${plural(n, "позиція", "позиції", "позицій")}${first ? ` · з'їсти першим: ${first}` : ""}`;
}

const card = (title, rows, empty = "") => rows || empty ? `<div class="card">${title ? `<div class="title">${title}</div>` : ""}${rows || `<span class="muted">${empty}</span>`}</div>` : "";
const row = (name, sub, right = "", attrs = "") => `<div class="food-row"><div class="grow" ${attrs}><div class="food-name">${name}</div>${sub ? `<div class="food-qty">${sub}</div>` : ""}</div>${right}</div>`;
const fold = (id, title, inner) => `<div class="card"><button class="food-fold" data-fold="${id}" aria-expanded="${folds.has(id)}">${title}${icon("chevron", 18)}</button>${folds.has(id) ? inner() : ""}</div>`;

// ---- today ----
function today() {
  const tasks = data.tasks.map(t => {
    const at = daysTo(t.at.slice(0, 10)) > 0 ? `<div class="food-qty">${when(t.at.slice(0, 10))} о ${t.at.slice(11)}</div>` : "";
    return `<div class="food-task"><div>${esc(t.text)}</div>${at}<div class="chips">
      <button class="on" data-task="${t.id}" data-how="done">${TASK_DONE[t.kind]}</button>
      <button data-task="${t.id}" data-how="later">Пізніше</button><button data-task="${t.id}" data-how="skip">Пропустити</button></div></div>`;
  }).join("");
  const boxes = data.items.filter(i => i.g === "ready").map(i => {
    const name = i.k.replace(READY, "").replace(FROZEN, ""), cold = i.k.endsWith(FROZEN);
    return row(esc(cap(name)), `${amount(i.qty ?? 1, i.unit)} · ${cold ? "морозилка" : soon(i)}`,
      `${cold ? `<button class="fix" data-thaw="${esc(i.k)}">Дістати</button>` : ""}<button class="fix" data-eat="${esc(i.k)}">З'їв</button>`);
  }).join("");
  const first = data.items.filter(i => i.g !== "ready" && i.days != null && i.days <= 2).map(i => row(esc(cap(i.k)), `${qtyText(i)} · ${soon(i)}`)).join("");
  const next = data.lists.find(l => !l.done && l.date && daysTo(l.date) >= 0), x = next && book.lists.find(l => l.id === next.id);
  const shop = x ? `<div class="card tap" data-golist="${x.id}">${head("cart", `Закупка ${when(next.date)}`, `${esc(listName(x))}, ${x.total} грн`)}</div>` : "";
  return card("Що зробити", tasks) + card("Готові порції", boxes) + plan() + card("З'їсти першим", first) + shop
    + fold("notes", "Як це працює", () => book.notes.map(n => `<div class="food-note"><b>${esc(n.h)}</b>${n.li.map(([b, t]) => `<p>${b ? `<b>${esc(b)}</b> ` : ""}${esc(t)}</p>`).join("")}
      ${(n.links || []).map(l => `<a href="${esc(l.url || l[1])}" target="_blank" rel="noopener">${esc(l.text || l[0])}</a>`).join("")}</div>`).join(""));
}

function plan() {
  const days = data.days.filter(d => d.label);  // an older bot has no labels
  if (!days.length) return "";
  const d = days[Math.min(day, days.length - 1)];
  const chips = days.map(x => `<button data-day="${days.indexOf(x)}" class="${x === d ? "on" : ""}">${wd(x.d)} ${+x.d.slice(8)}</button>`).join("");
  const line = (title, sub, id) => row(title, sub, recipe(id) ? icon("chevron", 18) : "", recipe(id) ? `data-dish="${esc(id)}"` : "");
  const off = d.off == null ? "" : `<div class="food-qty">${d.off.length ? `<span class="soon">Без світла: ${d.off.map(esc).join(", ")}</span>` : "Світло за графіком є"}</div>`;
  const m = d.meal, cold = m?.cold ? `без світла: ${esc(m.cold)}` : "";
  const eat = !m ? "" : m.name ? line(`На зміні: ${esc(m.name)}`, [esc(m.from || ""), cold].filter(Boolean).join(" · "), m.r)
    : line("На зміні: готового ще немає", cold || "купи щось, що не треба гріти");
  const c = d.cook, time = c && `${c.from}–${c.to}`;
  const cook = !c ? (d.off?.length ? `<p class="muted">Готувати ніколи: немає часу зі світлом.</p>` : "") : c.r && recipe(c.r) ? line(`Приготувати: ${esc(recipe(c.r).short)}`, `${time}${c.shop ? ", після закупки" : ""}`, c.r)
    : line(c.quick ? "Готувати не обов'язково" : "Час на готування", c.quick ? `якщо захочеш, щось швидке ${time}` : time);
  return `<div class="card"><div class="title">План</div><div class="chips one-row food-days">${chips}</div>
    <div class="food-day"><b>${esc(d.label)}</b>${off}</div>${eat}${d.heat ? `<p class="muted">${esc(d.heat)}</p>` : ""}${cook}
    ${d.pizza ? row("Піца", "увечері, замість готування") : ""}${d.snack ? `<p class="muted">Перекус: ${esc(d.snack)}</p>` : ""}</div>`;
}

// ---- at home ----
function home() {
  const options = u => data.units.map(x => `<option ${x === u ? "selected" : ""}>${x}</option>`).join("") + (!u || data.units.includes(u) ? "" : `<option selected>${esc(u)}</option>`);
  const line = it => `<div class="food-row-wrap" data-k="${esc(it.k)}">
    ${row(esc(cap(it.k.replace(READY, ""))), [qtyText(it), soon(it), esc(it.note)].filter(Boolean).join(" · "),
      it.qty != null ? `<button class="food-step" data-adj="-${it.step}" aria-label="Менше">${icon("minus", 16)}</button>
      <button class="food-step" data-adj="${it.step}" aria-label="Більше">${icon("plus", 16)}</button>` : `<button class="fix" data-eat="${esc(it.k)}">Скінчилось</button>`, "data-edit")}
    ${editing === it.k ? `<div class="food-edit">
      <input type="text" id="eName" placeholder="назва" value="${esc(it.k)}" class="full" enterkeyhint="done">
      <input type="text" inputmode="decimal" id="eQty" placeholder="к-сть" value="${it.qty ?? ""}"><select id="eUnit">${options(it.unit)}</select>
      <input type="text" id="eExp" placeholder="до: 31.12 або +5 днів" value="${it.exp ? dm(it.exp) : ""}" class="full">
      <input type="text" id="eNote" placeholder="примітка" value="${esc(it.note)}" class="full">
      <div class="acts"><button data-save class="main">Зберегти</button><button data-del class="danger">${icon("trash", 15)} Прибрати</button></div></div>` : ""}</div>`;
  const groups = GROUPS.map(([g, title]) => card(title, data.items.filter(i => i.g === g).map(line).join(""))).join("");
  const log = () => (data.history.map(h => row(esc(cap(h.n.replace(READY, ""))), `${EVENTS[h.k] || "використав"} ${h.q != null ? amount(h.q, h.u || "") : ""} · ${dm(h.d)} ${h.d.slice(11)}`)).join("")
    || '<span class="muted">Поки порожньо</span>') + (data.undo ? `<button class="fix food-back" data-undo>Скасувати: ${esc(data.undo.text)}</button>` : "");
  return `<div class="card"><div class="food-add"><input type="text" id="fName" placeholder="Що додати?" enterkeyhint="done">
    <input type="text" id="fQty" inputmode="decimal" placeholder="к-сть"><select id="fUnit"><option value="">од.</option>${options("")}</select>
    <button id="fAdd" aria-label="Додати">${icon("plus", 20)}</button></div></div>${groups || card("", "", "Порожньо")}${fold("log", "Історія", log)}`;
}

// ---- to buy ----
const tickRow = (on, name, sub, attrs, right = "") => `<div class="food-row"><button class="food-tick" role="checkbox" aria-checked="${on}" ${attrs}>
  <span class="box">${icon("check", 16)}</span><span class="grow"><span class="food-name">${name}</span>${sub ? `<span class="food-qty">${sub}</span>` : ""}</span></button>${right}</div>`;

function buy() {
  const state = data.lists.filter(l => book.lists.some(x => x.id === l.id));
  const cur = state.find(l => l.id === listId) || state.find(l => !l.done) || state[0];
  const chips = state.map(l => `<button data-list="${l.id}" class="${l === cur ? "on" : ""}">${l.done ? icon("check", 14) : ""}${l.date ? dm(l.date) : esc(listName(book.lists.find(x => x.id === l.id)) || "список")}</button>`).join("");
  const need = data.need.map(n => tickRow(false, esc(cap(n)), "", `data-bought="${esc(n)}"`, `<button class="food-step" data-unneed="${esc(n)}" aria-label="Прибрати">${icon("x", 16)}</button>`)).join("");
  return (chips ? `<div class="chips food-lists">${chips}</div>` : "") + (cur ? shopping(cur, book.lists.find(x => x.id === cur.id)) : "")
    + `<div class="card"><div class="title">Ще треба</div>${need}<div class="food-add short"><input type="text" id="nName" placeholder="Додати" enterkeyhint="done">
      <button id="nAdd" aria-label="Додати">${icon("plus", 20)}</button></div></div>`
    + fold("receipt", "Додати з чека", () => `<p class="muted">Рядки як «Яйця 10шт 54.59». Якщо покупки вже відмічені в списку, чек не потрібен: порахується двічі.</p>
      <textarea class="food-text" id="rText" placeholder="Текст чека"></textarea><button class="main gap" id="rGo">Додати в запаси</button>`);
}

function shopping(l, x) {
  const deps = [...new Set(x.rows.map(r => r.dep || ""))];
  const left = x.rows.filter(r => !l.ticks.includes(r.k)).reduce((s, r) => s + r.c, 0);
  const rows = deps.map(dep => `${dep ? `<div class="food-dep">${esc(dep)}</div>` : ""}${x.rows.filter(r => (r.dep || "") === dep).map(r =>
    tickRow(l.ticks.includes(r.k), esc(r.n), [r.q, r.for, r.c ? `${Math.round(r.c)} грн` : ""].filter(Boolean).map(esc).join(" · "), `data-tick="${esc(r.k)}"`)).join("")}`).join("");
  const info = `<div class="food-row"><div class="grow"><div class="food-name wrap">${esc(listName(x))}</div>
      <div class="food-qty">${l.ticks.length && left ? `лишилось на ${Math.round(left)} з ${x.total} грн` : `${x.total} грн`}${x.optional ? " · за бажанням" : ""}</div></div></div>
    ${l.date && !l.done ? `<div class="food-row"><div class="grow">${cap(when(l.date))}${daysTo(l.date) > 1 ? "" : `, ${dm(l.date)}`}</div>
      <button class="food-step" data-move="-1" aria-label="На день раніше">${icon("minus", 16)}</button><button class="food-step" data-move="1" aria-label="На день пізніше">${icon("plus", 16)}</button></div>` : ""}
    ${x.note ? `<p class="muted">${esc(x.note)}</p>` : ""}`;
  const all = l.ticks.length === x.rows.length;
  const end = l.done ? `<button class="wide gap" data-finish="0">Відкрити список знову</button>`
    : `<div class="food-end"><button data-tickall ${all ? "disabled" : ""}>Відмітити все</button><button class="main" data-finish="1">Закупився</button></div>`;
  const cook = x.steps?.length ? fold(`cook-${x.id}`, "Як готувати", () => `<p class="muted">${esc(x.time)}</p><ol class="food-steps">${x.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
    ${x.dishes.map(id => row(esc(recipe(id).name), "", icon("chevron", 18), `data-dish="${id}"`)).join("")}${x.why ? `<p class="muted">${esc(x.why)}</p>` : ""}`) : "";
  return `<div class="card">${info}</div><div class="card">${rows}${end}</div>${cook}`;
}

// ---- recipes ----
function dishes() {
  const line = c => row(esc(recipe(c.id).name), [esc(recipe(c.id).time), c.miss.length ? `<span class="soon">нема: ${esc(c.miss.join(", "))}</span>` : c.urgent ? `<span class="soon">з'їсти першим: ${esc(c.urgent.join(", "))}</span>` : ""].filter(Boolean).join(" · "),
    icon("chevron", 18), `data-dish="${esc(c.id)}"`);
  const can = data.can.filter(c => recipe(c.id));
  return chef.card() + card("Можна зараз", can.filter(c => !c.miss.length).map(line).join(""), "З наявного нічого повного не виходить")
    + card("Не вистачає одного", can.filter(c => c.miss.length === 1).map(line).join(""))
    + card("Решта", can.filter(c => c.miss.length > 1).map(line).join(""));
}

function openDish(id) {
  dish = { id, p: recipe(id).portions, cold: Math.min(recipe(id).freeze, recipe(id).portions) };
  open("dish");
  renderDish();
}

function renderDish() {
  const r = recipe(dish.id);
  if (!r) return back();
  const miss = data.can.find(c => c.id === dish.id)?.miss || [];
  $("[data-title]", dishScr).textContent = r.name;
  $("[data-note]", dishScr).textContent = r.time;
  const ing = r.ing.map(([names, q, u]) => {
    const n = names.split("|")[0], no = miss.includes(n);
    return `<div class="food-ing ${no ? "no" : ""}">${icon(no ? "x" : "check", 16)}<span class="grow">${esc(cap(n))}</span><span>${q ? amount(q * dish.p / r.portions, u) : ""}</span></div>`;
  }).join("");
  const step = (key, label, value) => `<div class="food-row"><div class="grow">${label}</div><button class="food-step" data-set="${key}" data-d="-1" aria-label="Менше">${icon("minus", 16)}</button>
    <b class="food-num">${value}</b><button class="food-step" data-set="${key}" data-d="1" aria-label="Більше">${icon("plus", 16)}</button></div>`;
  dishBody.innerHTML = `${r.img ? `<figure class="food-photo"><img src="img/food/${esc(r.img)}" alt="" loading="lazy"><figcaption>Фото: <a href="${esc(r.src)}" target="_blank" rel="noopener">${esc(r.credit)}</a></figcaption></figure>` : ""}
    <div class="card"><div class="title">Продукти</div>${ing}${miss.length ? `<button class="wide gap" data-needall>Додати, чого бракує, у «Купити»</button>` : ""}</div>
    <div class="card"><ol class="food-steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>
    <div class="card">${step("p", "Порцій", dish.p)}${step("cold", "З них у морозилку", dish.cold)}
      <div class="food-end"><button data-send>У Telegram</button><button class="main" data-cooked>Приготував</button></div></div>
    ${r.own ? `<button class="wide danger" data-forget>Прибрати з рецептів</button>` : ""}`;
  $$("[data-set]", dishBody).forEach(b => b.onclick = () => {
    const key = b.dataset.set;
    dish[key] = Math.max(key === "p" ? 1 : 0, Math.min(key === "p" ? 20 : dish.p, dish[key] + +b.dataset.d));
    dish.cold = Math.min(dish.cold, dish.p);
    haptic();
    renderDish();
  });
  $("[data-needall]", dishBody)?.addEventListener("click", () => act({ a: "need", name: r.short, names: miss }));
  $("[data-forget]", dishBody)?.addEventListener("click", () => { act({ a: "recipe-del", id: dish.id }); back(); });
  $("[data-send]", dishBody).onclick = () => { request(`food-send:${dish.id}`); toast("Надсилаю в чат"); };
  $("[data-cooked]", dishBody).onclick = () => { act({ a: "cooked", dish: dish.id, portions: dish.p, freeze: dish.cold }); tab = "today"; back(); };
}

// ---- drawing ----
function render() {
  if (!data || !book) return;
  if (isOpen("dish")) renderDish();
  if (isOpen("idea")) chef.renderIdea();
  const now = `${tab}/${editing}`;
  const typed = view === now ? $$("input[id], select[id], textarea[id]", body).map(e => [e.id, e.value]) : [];
  const focus = view === now && body.contains(document.activeElement) ? document.activeElement.id : "";
  view = now;
  const u = data.undo && Date.now() - data.undo.t * 1000 < UNDO_MS ? `<div class="food-undo"><span class="grow">${esc(cap(data.undo.text))}</span><button data-undo>Скасувати</button></div>` : "";
  const lists = $(".food-lists", body)?.scrollLeft;
  body.innerHTML = `<div class="food-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("")}</div>${({ today, home, buy, dishes })[tab]()}${u}`;
  for (const [id, value] of typed) if ($("#" + id)) $("#" + id).value = value;
  if (focus) $("#" + focus)?.focus();
  if (lists && tab === "buy") $(".food-lists", body).scrollLeft = lists;
  wire();
}

const tap = (sel, fn) => $$(sel, body).forEach(e => e.onclick = () => fn(e.dataset, e));

function wire() {
  tap("[data-tab]", d => { tab = d.tab; editing = null; render(); window.scrollTo(0, 0); });
  tap("[data-fold]", d => { folds.has(d.fold) ? folds.delete(d.fold) : folds.add(d.fold); render(); });
  tap("[data-undo]", () => act({ a: "undo", id: data.undo.id }));
  tap("[data-task]", d => act({ a: "task", id: d.task, how: d.how }));
  tap("[data-eat]", d => act({ a: "eat", name: d.eat }));
  tap("[data-thaw]", d => act({ a: "thaw", name: d.thaw }));
  tap("[data-day]", d => { day = +d.day; render(); });
  tap("[data-dish]", d => openDish(d.dish));
  tap("[data-golist]", d => { tab = "buy"; listId = d.golist; render(); window.scrollTo(0, 0); });
  wireHome();
  wireBuy();
  chef.wire(body);
}

chef.setup({ act, row, portions, amount, cap, render, openSaved: id => recipe(id) ? openDish(id) : request("food-book"),
  when: at => `${when(at.slice(0, 10))} ${at.slice(11, 16)}` });

function wireHome() {
  $$(".food-row-wrap", body).forEach(w => {
    const k = w.dataset.k, it = data.items.find(i => i.k === k);
    $("[data-edit]", w).onclick = () => { editing = editing === k ? null : k; render(); };
    $$("[data-adj]", w).forEach(b => b.onclick = () => {
      const d = Math.max(+b.dataset.adj, -it.qty);
      it.qty += d;
      if (it.qty <= 0) data.items = data.items.filter(i => i !== it);
      render();
      act({ a: "adj", name: k, delta: d });
    });
    $("[data-save]", w)?.addEventListener("click", () => {
      const f = id => $(id, w).value.trim(), exp = expiry(f("#eExp"), it.exp);
      if (exp == null) return toast("Дата: 31.12 або +5", true);
      act({ a: "set", name: k, rename: f("#eName").toLowerCase(), qty: f("#eQty") === "" ? -1 : num(f("#eQty")), unit: f("#eUnit"), exp, note: f("#eNote") });
      editing = null;
    });
    $("[data-del]", w)?.addEventListener("click", () => { act({ a: "del", name: k }); editing = null; });
  });
  const add = () => {
    const name = $("#fName").value.trim();
    if (!name) return;
    act({ a: "add", name, qty: num($("#fQty").value), unit: $("#fUnit").value });
    $("#fName").value = $("#fQty").value = "";
  };
  if ($("#fAdd")) {
    $("#fAdd").onclick = add;
    $("#fName").onkeydown = $("#fQty").onkeydown = e => e.key === "Enter" && add();
  }
}

// "31.12" or "+5" -> 2026-12-31, the nearest such day ahead; null if not a date
function expiry(text, old) {
  if (!text) return "";
  if (old && text === dm(old)) return old;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  if (/^\+\d+$/.test(text)) return iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + +text));
  const m = text.match(/^(\d{1,2})[./](\d{1,2})$/);
  if (!m || +m[2] > 12 || +m[2] < 1 || +m[1] > 31 || +m[1] < 1) return null;
  const d = new Date(now.getFullYear(), m[2] - 1, +m[1]);
  if (now - d > 60 * 864e5) d.setFullYear(d.getFullYear() + 1);
  return iso(d);
}

function wireBuy() {
  if (tab !== "buy") return;
  const l = data.lists.find(x => x.id === ($(".food-lists .on", body)?.dataset.list));
  tap("[data-list]", d => { listId = d.list; render(); });
  tap("[data-tick]", d => {
    const on = !l.ticks.includes(d.tick);
    l.ticks = on ? [...l.ticks, d.tick] : l.ticks.filter(k => k !== d.tick);
    render();
    act({ a: "tick", list: l.id, k: d.tick, on });
  });
  tap("[data-tickall]", () => act({ a: "tick", list: l.id, k: "*", on: true }));
  tap("[data-move]", d => act({ a: "move", list: l.id, days: +d.move }));
  tap("[data-finish]", d => { listId = l.id; act({ a: "finish", list: l.id, on: d.finish === "1" }); });
  tap("[data-bought]", d => { data.need = data.need.filter(n => n !== d.bought); render(); act({ a: "add", name: d.bought }); });
  tap("[data-unneed]", d => act({ a: "unneed", name: d.unneed }));
  const need = () => { const name = $("#nName").value.trim(); if (name) act({ a: "need", name }); $("#nName").value = ""; };
  $("#nAdd").onclick = need;
  $("#nName").onkeydown = e => e.key === "Enter" && need();
  $("#rGo")?.addEventListener("click", () => {
    const text = $("#rText").value.trim();
    if (!text) return;
    act({ a: "receipt", text });
    $("#rText").value = "";
  });
}

function openFood() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("food");
  if (data && book) render(); else body.innerHTML = `<div class="card">${loading}</div>`;
  request("food-panel");
  chef.refresh();
  if (!book) request("food-book");
}

export function mount(home_) {
  home_.insertAdjacentHTML("beforeend", `<div class="card tap" id="foodCard">${head("utensils", "Їжа", "запаси, план, рецепти", icon("chevron", 18), "pink")}</div>`);
  $("#foodCard").onclick = openFood;
  ready.then(async () => {
    const [cached, cachedBook] = await Promise.all([last("food", "48h").catch(() => null), last("foodbook", "48h").catch(() => null)]);
    chef.restore();
    if (cachedBook && !book) book = cachedBook;
    if (cached?.book && !data) { data = cached; cardSub(); }
  });
}
