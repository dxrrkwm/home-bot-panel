// python vacancies from djinni and dou: the queue as cards, a letter to copy, what was sent and who said no.
// Nothing is sent for him: "Відгукнутись" only opens the letter and the vacancy, he applies on the site himself.
import { request, on, last, ready, connected } from "../bus.js";
import { icon } from "../icons.js";
import { tg, haptic, confirm } from "../tg.js";
import { $, $$, esc, loading, screen, open, isOpen, toast, busy, head } from "../ui.js";

const PAY = [500, 600, 700, 800, 1000];

const scr = screen("jobs", "Вакансії", { refresh: () => act("refresh") });
const body = $("[data-body]", scr);

let data = null;
const gone = new Set();     // acted on here, hidden until the bot's next data agrees
const unfolded = new Set(); // cards with the letter open
let showHidden = false;

const act = arg => request(`jobs-act:${arg}`);
const plain = s => String(s || "").replace(/^[^\p{L}\d]+/u, "");
const queue = d => d.items.filter(j => !gone.has(j.id));

function count(n) {
  const last = n % 10, teen = n % 100 > 10 && n % 100 < 20;
  return `${n} ${teen || last > 4 || last === 0 ? "вакансій" : last === 1 ? "вакансія" : "вакансії"}`;
}

async function openJobs() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  open("jobs");
  if (data) render();
  else {
    body.innerHTML = `<div class="card">${loading}</div>`;
    const cached = await last("jobs", "48h").catch(() => null);
    if (cached && !data) take(cached);
  }
  request("jobs-panel");
}

function take(d) {
  data = d;
  // forget local marks once the bot has caught up
  const ids = new Set([...d.items.map(j => j.id)]);
  for (const id of gone) if (!ids.has(id)) gone.delete(id);
  renderCard();
  if (isOpen("jobs")) render();
}

on("jobs", take);

function renderCard() {
  const n = queue(data).length;
  $("[data-sub]", $("#jobsCard")).textContent = `${n ? count(n) : "нових нема"} · від $${data.min}`;
  $("#jobsCount").textContent = n || "";
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card tap" id="jobsCard">
    ${head("briefcase", "Вакансії", "…", `<span class="jobs-count" id="jobsCount"></span>${icon("chevron", 18)}`, "pink")}</div>`);
  $("#jobsCard").onclick = openJobs;
  ready.then(async () => {
    const cached = await last("jobs", "48h").catch(() => null);
    if (cached && !data) take(cached);
  });
}

function job(j) {
  const tags = [
    !j.core && `<span class="tag">суміжне</span>`,
    j.office && `<span class="tag warn">є офіс або гібрид</span>`,
  ].filter(Boolean).join("");
  const stack = j.stack.length ? `<div class="stack">${j.stack.map(s => `<span>${esc(s)}</span>`).join("")}</div>` : "";
  const before = j.before ? `<div class="before">${icon("repeat", 14)}${esc(plain(j.before))}</div>` : "";
  const open = unfolded.has(j.id);
  return `<article class="card job${open ? " open" : ""}" data-id="${esc(j.id)}">
    <div class="job-top">
      <div class="grow"><h3>${esc(j.title)}</h3>
        <div class="muted">${esc(j.company)} · ${esc(j.src)}</div></div>
      <div class="pay${j.paid ? "" : " none"}">${esc(j.paid ? j.pay : "ЗП не вказана")}</div></div>
    <div class="muted job-where">${esc([j.level, j.where].filter(Boolean).join(" · "))}</div>
    ${tags ? `<div class="tags">${tags}</div>` : ""}${stack}${before}
    <div class="letter-wrap"><div class="letter-in">
      <div class="letter">${esc(j.letter)}</div>
      <div class="job-acts">
        <button data-copy>${icon("copy", 16)}Скопіювати лист</button>
        <button data-link>${icon("external", 16)}Відкрити</button></div>
      <button class="main" data-done>${icon("check", 18)}Я відгукнувся</button>
    </div></div>
    <div class="job-acts" data-closed>
      <button class="main" data-apply>Відгукнутись</button>
      <button data-skip>Пропустити</button>
      <button class="icon-btn" data-hide aria-label="Не показувати ${esc(j.company)}">${icon("eyeOff", 18)}</button></div>
  </article>`;
}

// the latest step from the mail; a plain application still offers "they said no"
const STEPS = { reply: "відповіли", test: "тестове", interview: "співбесіда", offer: "офер" };

function applied(a) {
  const step = STEPS[a.status];
  const right = a.refused
    ? `<span class="refused">відмова</span>`
    : step
      ? `<span class="step ${a.status}">${step}</span>`
      : `<button class="fix" data-refuse="${esc(a.id)}">Відмовили</button>`;
  return `<div class="status-row" data-url="${esc(a.url)}">
    <div class="grow"><div class="one-line">${esc(a.title || a.company)}</div>
      <div class="muted">${esc(a.company)} · ${esc(a.date)}</div></div>${right}</div>`;
}

function render() {
  const d = data;
  busy(scr, Boolean(d.checking));
  $("[data-note]", scr).textContent = d.checking ? "перевіряю Djinni і DOU…" : `Djinni, DOU${d.upd ? ` · ${d.upd}` : ""}`;
  const items = queue(d);
  const chips = PAY.map(p => `<button class="${p === d.min ? "on" : ""}" data-pay="${p}">$${p}</button>`).join("");
  body.innerHTML = `
    <div class="card">
      <div class="line"><span>Зарплата від</span><span class="muted push">без вказаної ЗП теж показую</span></div>
      <div class="chips gap one-row">${chips}</div></div>
    ${items.map(job).join("") || `<div class="card empty"><div class="h-title">Нових вакансій нема</div>
      <div class="muted">Перевіряю сам кілька разів на день. Можна знизити поріг ЗП або оновити зараз.</div></div>`}
    ${d.applied.length ? `<h2 class="jobs-h">Відгуки</h2><div class="card">${d.applied.map(applied).join("")}</div>` : ""}
    ${d.hidden.length ? `<button class="link fold${showHidden ? " open" : ""}" data-fold>${icon("chevron", 16)}Сховані компанії · ${d.hidden.length}</button>
      <div class="chips hidden-list" ${showHidden ? "" : "hidden"}>${d.hidden.map(h =>
        `<button data-show="${esc(h)}" aria-label="Повернути ${esc(h)}">${esc(h)}${icon("x", 14)}</button>`).join("")}</div>` : ""}`;
  wire();
}

// a card that is done with folds away, then the data catches up
function leave(id) {
  gone.add(id);
  unfolded.delete(id);
  const el = $$(".job", body).find(e => e.dataset.id === id);  // index.html's CSS list hides window.CSS
  renderCard();
  if (!el) return;
  el.classList.add("leaving");
  el.addEventListener("animationend", () => { el.remove(); if (!queue(data).length) render(); }, { once: true });
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    document.body.append(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
  haptic("success");
  toast("Лист скопійовано");
}

function wire() {
  $$("[data-pay]", body).forEach(b => b.onclick = () => {
    const n = Number(b.dataset.pay);
    if (n === data.min) return;
    haptic("select");
    data.min = n;
    data.checking = true;
    render();
    renderCard();
    act(`pay:${n}`);
  });
  $$(".job", body).forEach(el => {
    const id = el.dataset.id;
    const j = data.items.find(x => x.id === id);
    $("[data-apply]", el).onclick = () => {
      unfolded.add(id);
      el.classList.add("open");
      haptic();
    };
    $("[data-copy]", el).onclick = () => copy(j.letter);
    $("[data-link]", el).onclick = () => { copy(j.letter); tg.openLink(j.url); };
    $("[data-done]", el).onclick = () => {
      act(`a:${id}`);
      data.applied.unshift({ id, company: j.company, title: j.title, url: j.url, date: new Date().toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" }) });
      leave(id);
      setTimeout(render, 320);
    };
    $("[data-skip]", el).onclick = () => { haptic(); act(`s:${id}`); leave(id); };
    $("[data-hide]", el).onclick = async () => {
      if (!await confirm(`Більше не показувати вакансії ${j.company}?`)) return;
      act(`h:${id}`);
      for (const x of data.items) if (x.company === j.company) leave(x.id);
      toast(`${j.company} сховано`);
    };
  });
  $$("[data-refuse]", body).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const a = data.applied.find(x => x.id === b.dataset.refuse);
    if (!await confirm(`${a.company} відмовили? Компанію сховаю.`)) return;
    act(`r:${a.id}`);
    a.refused = true;
    render();
  });
  $$("[data-url]", body).forEach(r => r.onclick = () => r.dataset.url && tg.openLink(r.dataset.url));
  const fold = $("[data-fold]", body);
  if (fold) fold.onclick = () => {
    showHidden = !showHidden;
    fold.classList.toggle("open", showHidden);
    $(".hidden-list", body).hidden = !showHidden;
  };
  $$("[data-show]", body).forEach(b => b.onclick = () => {
    haptic("select");
    act(`show:${b.dataset.show}`);
    data.hidden = data.hidden.filter(h => h !== b.dataset.show);
    render();
  });
}
