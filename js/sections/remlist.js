// my reminders: tap one to change its text, time or repeat, or delete it
import { send, request, on, connected } from "../bus.js";
import { confirm } from "../tg.js";
import { $, $$, esc, loading, screen, open, isOpen, toast, busy } from "../ui.js";
import { whenPicker, dayName } from "../when.js";

const REPEAT = [[5, "5 хв"], [10, "10 хв"], [30, "30 хв"], [60, "1 год"], [0, "раз"]];

const el = screen("remlist", "Мої нагадування", { refresh: () => request("rem-list") });
const body = $("[data-body]", el);
let items = [];
let editing = null;

const pad = n => String(n).padStart(2, "0");
const when = ts => {
  const d = new Date(ts * 1000);
  return `${dayName(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const repeatText = m => !m ? "без повтору" : m % 60 ? `кожні ${m} хв` : `кожні ${m / 60} год`;

function form(r) {
  return `<div class="edit">
    <textarea data-f="text" rows="3">${esc(r.text)}</textarea>
    <div data-when></div>
    <div class="muted">Повтор, поки не натиснеш «Зроблено»</div>
    <div class="chips">${REPEAT.map(([m, label]) =>
      `<button data-every="${m}" class="${m === r.every ? "on" : ""}">${label}</button>`).join("")}</div>
    <div class="grid two"><button class="danger" data-del>Видалити</button><button class="main" data-save>Зберегти</button></div>
  </div>`;
}

function render() {
  busy(el, false);
  if (!isOpen("remlist")) return;
  if (!items.length) {
    body.innerHTML = `<div class="card muted">Нагадувань немає</div>`;
    return;
  }
  body.innerHTML = `<div class="card">${items.map(r => `<div class="item rem" data-id="${esc(r.id)}">
      <div class="line"><b>${when(r.ts)}</b><span class="muted push">${repeatText(r.every)}</span></div>
      <div>${esc(r.text)}</div>
      ${editing === r.id ? form(r) : ""}</div>`).join("")}</div>`;
  $$(".rem", body).forEach(row => row.onclick = e => {
    if (e.target.closest(".edit")) return;
    editing = editing === row.dataset.id ? null : row.dataset.id;
    render();
  });
  const box = $(".edit", body);
  if (box) wire(box, items.find(r => r.id === editing));
}

function wire(box, r) {
  let every = r.every;
  const at = whenPicker($("[data-when]", box), r.ts);
  $$("[data-every]", box).forEach(b => b.onclick = () => {
    every = Number(b.dataset.every);
    $$("[data-every]", box).forEach(x => x.classList.toggle("on", x === b));
  });
  $("[data-save]", box).onclick = () => {
    const text = $("[data-f=text]", box).value.trim();
    if (!text) return toast("Напиши текст нагадування", true);
    const d = at.value();
    if (!d) return toast(at.error(), true);
    const ts = Math.round(d.getTime() / 1000);
    // an overdue one may keep its time, a new time must be ahead
    if (Math.abs(ts - r.ts) >= 60 && at.error()) return toast(at.error(), true);
    editing = null;
    send("remedit:" + JSON.stringify({ id: r.id, text, ts, every }), done);
  };
  $("[data-del]", box).onclick = async () => {
    if (!await confirm("Видалити?\n" + r.text)) return;
    editing = null;
    send("delrem:" + r.id, done);
  };
}

function done(reply) {
  toast(reply.text.split("\n")[0]);
  request("rem-list");
}

on("reminders", data => {
  items = data;
  render();
});

export function openList() {
  if (!connected) return toast("Відкрий панель з кнопки бота");
  editing = null;
  if (!items.length) body.innerHTML = `<div class="card">${loading}</div>`;
  open("remlist");
  render();
  request("rem-list");
}
