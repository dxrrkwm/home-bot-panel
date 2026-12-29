// recipe ideas from Claude on the laptop, a card in the recipes tab and a screen for one idea.
// All texts here come from outside, so everything is escaped.
import { request, on, last } from "../bus.js";
import { icon } from "../icons.js";
import { $, $$, esc, screen, open, back } from "../ui.js";
import { haptic } from "../tg.js";

const KINDS = [["shift", "На зміну"], ["quick", "Швидко"], ["batch", "Про запас"], ["cold", "Без світла"]];
const SEEN_MS = 20000, ANSWER_MS = 170000;  // the bot takes the request, Claude answers

const scr = screen("idea", "Ідея");
const body = $("[data-body]", scr);
let food;             // helpers of the food section
let state = null, kind = "shift", openId = null;
let pending = false, timer = 0, note = "";

export function setup(helpers) {
  food = helpers;
  on("chef", take);
}

export const refresh = () => request("chef-panel");
export const restore = async () => { state ||= await last("chef", "48h").catch(() => null); };

function take(s) {
  clearTimeout(timer);
  pending = Boolean(s.busy);
  note = "";
  state = s;
  if (pending) wait(ANSWER_MS, "Відповіді немає, спробуй ще раз");
  food.render();
}

function wait(ms, text) {
  clearTimeout(timer);
  timer = setTimeout(() => { pending = false; note = text; food.render(); }, ms);
}

function ask() {
  haptic();
  pending = true;
  note = "";
  wait(SEEN_MS, "Бот не відповідає, спробуй пізніше");
  request(`chef-ask:${JSON.stringify({ kind, wish: $("#cWish").value.trim() })}`);
  food.render();
}

const cost = i => i.ing.filter(x => i.miss.includes(x.label)).reduce((s, x) => s + (x.price || 0), 0);
const frozen = i => i.freeze ? (i.freeze === i.portions ? "можна заморозити" : `${i.freeze} можна заморозити`) : "не для морозилки";

export function card() {
  const chips = KINDS.map(([k, l]) => `<button data-kind="${k}" class="${k === kind ? "on" : ""}">${l}</button>`).join("");
  const error = note || (!pending && state?.error) || "";
  const status = pending ? `<p class="muted" role="status">Claude на ноуті думає, до хвилини. Можна вийти, ідеї збережуться.</p>`
    : error ? `<p class="soon" role="status">${esc(food.cap(error))}</p>` : "";
  return `<div class="card"><div class="title">Підібрати рецепти</div><div class="chips chef-kinds">${chips}</div>
    <input type="text" id="cWish" class="chef-wish" maxlength="120" placeholder="Побажання, якщо є: щось азійське" enterkeyhint="done">
    <button class="main wide gap" data-chef ${pending ? "disabled" : ""}>${pending ? "Підбираю…" : "Підібрати"}</button>${status}</div>${ideas()}`;
}

function ideas() {
  if (!state?.ideas?.length) return "";
  const line = i => {
    const miss = i.miss.length ? `<span class="soon">докупити: ${esc(i.miss.join(", "))}${cost(i) ? `, ≈ ${cost(i)} грн` : ""}</span>` : "";
    return food.row(esc(i.name), [esc(i.time), food.portions(i.portions), miss].filter(Boolean).join(" · "), icon(i.saved ? "check" : "chevron", 18), `data-idea="${esc(i.id)}"`);
  };
  const part = (title, list) => list.length ? `<div class="food-dep">${title}</div>${list.map(line).join("")}` : "";
  const about = [(KINDS.find(k => k[0] === state.kind) || ["", ""])[1].toLowerCase(), state.wish && `«${state.wish}»`, food.when(state.at)].filter(Boolean).join(", ");
  return `<div class="card"><div class="title">Ідеї</div><div class="food-qty">${esc(about)}</div>
    ${part("Є все", state.ideas.filter(i => !i.miss.length))}${part("Треба докупити", state.ideas.filter(i => i.miss.length))}</div>`;
}

export function wire(root) {
  $$("[data-kind]", root).forEach(b => b.onclick = () => { kind = b.dataset.kind; food.render(); });
  $("[data-chef]", root)?.addEventListener("click", ask);
  $$("[data-idea]", root).forEach(b => b.onclick = () => { openId = b.dataset.idea; open("idea"); renderIdea(); });
}

export function renderIdea() {
  const i = state?.ideas.find(x => x.id === openId);
  if (!i) return back();
  $("[data-title]", scr).textContent = i.name;
  $("[data-note]", scr).textContent = i.time;
  const ing = i.ing.map(x => {
    const no = i.miss.includes(x.label), price = no && x.price ? `≈ ${x.price} грн` : "";
    return `<div class="food-ing ${no ? "no" : ""}">${icon(no ? "x" : "check", 16)}<span class="grow">${esc(food.cap(x.label))}</span><span>${[x.q ? esc(food.amount(x.q, x.u)) : "", price].filter(Boolean).join(" · ")}</span></div>`;
  }).join("");
  body.innerHTML = `<div class="card">${esc(i.why)}<div class="food-qty">${food.portions(i.portions)}, ${frozen(i)}</div></div>
    <div class="card"><div class="title">Продукти</div>${ing}${i.miss.length ? `<button class="wide gap" data-buy>Додати, чого бракує, у «Купити»</button>` : ""}</div>
    <div class="card"><ol class="food-steps">${i.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>
    <button class="main wide" data-keep>${i.saved ? "Відкрити в рецептах" : "Зберегти в рецепти"}</button>`;
  $("[data-buy]", body)?.addEventListener("click", () => food.act({ a: "idea-need", id: i.id }));
  $("[data-keep]", body).onclick = () => i.saved ? food.openSaved(`c${i.id}`) : food.act({ a: "idea-save", id: i.id });
}
