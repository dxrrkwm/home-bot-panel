// food stock: what is at home, what can be cooked, what to buy, a receipt pasted as text.
// The hub keeps the one copy (pantry.json); here every tap is a command and the bot answers with the full state.
import { request, on, last, ready, connected } from "../bus.js";
import { icon } from "../icons.js";
import { $, $$, esc, loading, screen, open, toast, head, busy } from "../ui.js";
import { haptic } from "../tg.js";

const scr = screen("food", "Їжа", { refresh: () => request("food-panel") });
const body = $("[data-body]", scr);
const TABS = [["stock", "Запаси"], ["cook", "Готувати"], ["shop", "Купити"], ["receipt", "Чек"], ["log", "Історія"]];

let data = null;
let tab = "stock";
let editing = null;
let draft = { receipt: "" };

const act = obj => request(`food-act:${JSON.stringify(obj)}`);
const num = s => { const n = parseFloat(String(s).replace(",", ".")); return Number.isFinite(n) ? n : null; };
const qtyText = it => it.qty == null ? "є" : `${Number.isInteger(it.qty) ? it.qty : +it.qty.toFixed(2)} ${it.unit}`.trim();

function soon(it) {
  if (it.days == null) return "";
  return it.days < 0 ? `<span class="soon">прострочено</span>` : it.days <= 2 ? `<span class="soon">з'їсти першим</span>` : `до ${it.exp.slice(5).split("-").reverse().join(".")}`;
}

function cardSub() {
  const n = data.items.length, first = data.items.filter(i => i.days != null && i.days <= 2).length;
  const word = n % 10 === 1 && n % 100 !== 11 ? "позиція" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "позиції" : "позицій";
  $("[data-sub]", $("#foodCard")).textContent = `${n} ${word}${first ? ` · з'їсти першим: ${first}` : ""}`;
}

function take(d) {
  data = d;
  busy(scr, false);
  cardSub();
  render();
  if (d.msg) $("#foodMsg") ? ($("#foodMsg").textContent = d.msg) : toast(d.msg.split("\n")[0]);
}
on("food", take);

function tabs() {
  return `<div class="food-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("")}</div>`;
}

function stock() {
  const units = data.units.map(u => `<option>${u}</option>`).join("");
  const rows = data.items.map(it => `<div class="food-row-wrap ${editing === it.k ? "open" : ""}" data-k="${esc(it.k)}">
    <div class="food-row">
      <div class="grow" data-edit><div class="food-name">${esc(it.k)}</div><div class="food-qty">${[qtyText(it), soon(it)].filter(Boolean).join(" · ")}${it.note ? ` · ${esc(it.note)}` : ""}</div></div>
      ${it.qty != null ? `<button class="food-step" data-adj="-${it.step}" aria-label="Менше">${icon("minus", 16)}</button>
      <button class="food-step" data-adj="${it.step}" aria-label="Більше">${icon("plus", 16)}</button>` : `<button class="food-step" data-eat aria-label="З'їв">${icon("check", 16)}</button>`}
    </div>
    <div class="food-edit">
      <input type="text" data-f="name" placeholder="назва" value="${esc(it.k)}" class="full" enterkeyhint="done">
      <input type="text" inputmode="decimal" data-f="qty" placeholder="к-сть" value="${it.qty ?? ""}">
      <select data-f="unit">${data.units.map(u => `<option ${u === it.unit ? "selected" : ""}>${u}</option>`).join("")}${data.units.includes(it.unit) ? "" : `<option selected>${esc(it.unit)}</option>`}</select>
      <input type="text" data-f="exp" placeholder="придатне до (РРРР-ММ-ДД або +5)" value="${esc(it.exp)}" class="full">
      <input type="text" data-f="note" placeholder="примітка" value="${esc(it.note)}" class="full">
      <div class="acts"><button data-save class="main">Зберегти</button><button data-del class="danger">${icon("trash", 15)} Прибрати</button></div>
    </div></div>`).join("");
  return `<div class="card"><div class="food-add">
      <input type="text" id="fName" placeholder="Що додати?" enterkeyhint="done">
      <input type="text" id="fQty" inputmode="decimal" placeholder="к-сть">
      <select id="fUnit"><option value="">од.</option>${units}</select>
      <button id="fAdd" aria-label="Додати">${icon("plus", 20)}</button></div></div>
    <div class="card">${rows || '<span class="muted">Порожньо</span>'}</div>`;
}

function cook() {
  const ready_ = data.items.filter(i => i.k.startsWith("готове:"));
  const dishes = data.can.map(c => `<div class="food-dish"><div class="line"><div class="grow"><div class="food-name">${esc(c.dish)}</div>
      ${c.missing.length ? `<div class="food-warn">нема: ${esc(c.missing[0])}</div>` : c.urgent.length ? `<div class="food-warn">з'їсти першим: ${esc(c.urgent.join(", "))}</div>` : ""}
      ${c.how ? `<div class="muted">${esc(c.how)}</div>` : ""}</div>
      <button class="fix" data-cooked="${esc(c.dish)}">${icon("utensils", 14)} Приготував</button></div></div>`).join("");
  return `${ready_.length ? `<div class="card"><div class="title">Вже готово</div>${ready_.map(i => `<div class="food-row"><div class="grow"><div class="food-name">${esc(i.k.slice(7).trim())}</div><div class="food-qty">${qtyText(i)} ${soon(i)}</div></div>
      <button class="fix" data-eatready="${esc(i.k)}">З'їв порцію</button></div>`).join("")}</div>` : ""}
    <div class="card"><div class="title">Можна приготувати</div>${dishes || '<span class="muted">З наявного нічого повного не виходить</span>'}</div>`;
}

function shop() {
  const rows = data.shop.map(s => `<div class="food-row"><div class="grow"><div class="food-name">${esc(s.k)}</div>
    ${s.qty ? `<div class="food-qty">≈ ${s.qty} ${s.unit}</div>` : ""}</div>
    ${data.need.includes(s.k) ? `<button class="fix" data-unneed="${esc(s.k)}">${icon("x", 14)}</button>` : ""}</div>`).join("");
  return `<div class="card"><div class="title">Що докупити (на 3 дні)</div>${rows || '<span class="muted">Нічого</span>'}</div>
    <div class="card"><div class="food-add" style="grid-template-columns:1fr 44px"><input type="text" id="nName" placeholder="Додати в «треба купити»">
      <button id="nAdd">${icon("plus", 20)}</button></div></div>`;
}

function receipt() {
  return `<div class="card"><div class="title">Чек</div>
    <div class="muted" style="margin:6px 0 10px">Рядки як «Яйця 10шт 54.59». Невпізнане покажу окремо.</div>
    <textarea class="food-text" id="rText" placeholder="Текст чека">${esc(draft.receipt)}</textarea>
    <button class="main" id="rGo" style="margin-top:10px">Додати в запаси</button><div class="food-msg" id="foodMsg"></div></div>`;
}

function log() {
  const rows = data.history.map(h => `<div class="food-row"><div class="grow"><div class="food-name">${esc(h.n)}</div>
    <div class="food-qty">${h.k === "cooked" ? "приготував" : h.k === "eat" ? "з'їв" : "використав"} ${h.q ?? ""} ${esc(h.u || "")} · ${h.d.slice(5, 10).split("-").reverse().join(".")} ${h.d.slice(11)}</div></div></div>`).join("");
  return `<div class="card"><div class="title">Що було з'їдено й приготовано</div>${rows || '<span class="muted">Поки порожньо</span>'}</div>`;
}

function render() {
  if (!data) return;
  const keep = { name: $("#fName")?.value, qty: $("#fQty")?.value, unit: $("#fUnit")?.value };
  if ($("#rText")) draft.receipt = $("#rText").value;
  body.innerHTML = tabs() + ({ stock, cook, shop, receipt, log }[tab])();
  if (keep.name != null && tab === "stock") { $("#fName").value = keep.name; $("#fQty").value = keep.qty; $("#fUnit").value = keep.unit; }
  wire();
}

// local change first, the bot's full state replaces it a moment later
function local(k, fn) {
  const it = data.items.find(i => i.k === k);
  if (it) fn(it);
}

function wire() {
  $$("[data-tab]", body).forEach(b => b.onclick = () => { tab = b.dataset.tab; editing = null; render(); });
  $$(".food-row-wrap", body).forEach(w => {
    const k = w.dataset.k;
    $("[data-edit]", w).onclick = () => { editing = editing === k ? null : k; render(); };
    $$("[data-adj]", w).forEach(b => b.onclick = () => {
      const d = +b.dataset.adj;
      local(k, it => { it.qty += d; if (it.qty <= 0) data.items = data.items.filter(i => i !== it); });
      render(); act({ a: "adj", name: k, delta: d });
    });
    $("[data-eat]", w)?.addEventListener("click", () => { data.items = data.items.filter(i => i.k !== k); render(); act({ a: "eat", name: k }); });
    $("[data-save]", w)?.addEventListener("click", () => {
      const f = n => $(`[data-f=${n}]`, w).value.trim();
      act({ a: "set", name: k, rename: f("name").toLowerCase(), qty: f("qty") === "" ? -1 : num(f("qty")), unit: f("unit"), exp: f("exp").startsWith("+") ? new Date(Date.now() + parseInt(f("exp")) * 864e5).toISOString().slice(0, 10) : f("exp"), note: f("note") });
      editing = null; toast("Збережено");
    });
    $("[data-del]", w)?.addEventListener("click", () => { data.items = data.items.filter(i => i.k !== k); editing = null; render(); act({ a: "del", name: k }); });
  });
  $("#fAdd")?.addEventListener("click", () => {
    const name = $("#fName").value.trim();
    if (!name) return;
    const qty = num($("#fQty").value), unit = $("#fUnit").value;
    const key = name.toLowerCase(), have = data.items.find(i => i.k === key);
    if (have && qty != null && have.qty != null) have.qty += qty;
    else if (!have) data.items.unshift({ k: key, qty, unit: unit || "", exp: "", days: null, note: "", step: 1 });
    act({ a: "add", name, qty, unit });
    render();
    $("#fName").value = $("#fQty").value = ""; haptic();
  });
  $("#fName")?.addEventListener("keydown", e => e.key === "Enter" && $("#fAdd").click());
  $$("[data-cooked]", body).forEach(b => b.onclick = () => { act({ a: "cooked", dish: b.dataset.cooked }); toast("Списую інгредієнти"); });
  $$("[data-eatready]", body).forEach(b => b.onclick = () => act({ a: "adj", name: b.dataset.eatready, delta: -1 }));
  $$("[data-unneed]", body).forEach(b => b.onclick = () => act({ a: "unneed", name: b.dataset.unneed }));
  $("#nAdd")?.addEventListener("click", () => { const n = $("#nName").value.trim(); if (n) act({ a: "need", name: n }); });
  $("#rGo")?.addEventListener("click", () => {
    const text = $("#rText").value.trim();
    if (!text) return;
    act({ a: "receipt", text }); draft.receipt = ""; $("#rText").value = ""; $("#foodMsg").textContent = "Додаю…";
  });
}

async function openFood() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("food");
  if (data) render(); else body.innerHTML = `<div class="card">${loading}</div>`;
  request("food-panel");
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card tap" id="foodCard">${head("utensils", "Їжа", "запаси, що приготувати", icon("chevron", 18), "pink")}</div>`);
  $("#foodCard").onclick = openFood;
  ready.then(async () => {
    const cached = await last("food", "48h").catch(() => null);
    if (cached && !data) { data = cached; cardSub(); }
  });
}
