// lamp: the most used thing, so all controls stay right on the home card
import { send, request, on, ready } from "../bus.js";
import { $, $$, head } from "../ui.js";

// the bot commands keep their emoji, the buttons show words only
const PRESETS = [["🌙 Нічник", "Нічник"], ["🕯 Тепле", "Тепле"], ["🌤 Денне", "Денне"], ["❄️ Холодне", "Холодне"]];
const COLORS = ["#F7C4D4", "#9FD0F2", "#FF8C69", "#C3A6EF", "#A8E0B0"];
const MY_COLORS = "lampColors";  // colors picked by hand, kept on this device
const MY_MAX = 4;

let color = null;
let lampOn = false;

const mine = () => JSON.parse(localStorage.getItem(MY_COLORS) || "[]");

function remember(c) {
  if (COLORS.includes(c)) return;
  localStorage.setItem(MY_COLORS, JSON.stringify([c, ...mine().filter(x => x !== c)].slice(0, MY_MAX)));
  drawDots();
}

function describe(s) {
  if (s.error) return "недоступна";
  if (!s.on) return "вимкнена";
  return `${s.bright}% · ${s.rgb || s.ct + " K"}`;
}

// the picker is drawn once and never redrawn: redrawing it while it is open broke the choice,
// and the color goes to the lamp only when the picker is closed with the final color, not on every tap
function drawDots() {
  const dots = [...COLORS, ...mine()];
  $("#lampColorDots").innerHTML = dots.map(c => `<button class="swatch" style="background:${c}" data-color="${c}" aria-label="Колір ${c}"></button>`).join("");
  $$("[data-color]", $("#lampDots")).forEach(b => b.onclick = () => pick(b.dataset.color));
  markDot();
}

function drawPicker() {
  $("#lampDots").innerHTML = `<span id="lampColorDots" class="swatches-inline"></span>
    <button class="swatch picker" id="pickerDot" aria-label="Свій колір"><input type="color" id="color" value="#ff8c69"></button>`;
  const input = $("#color");
  input.onchange = () => pick(input.value.toUpperCase(), true);
  drawDots();
}

function markDot() {
  const dot = $$("[data-color]").find(d => d.dataset.color === color);
  $$(".swatch", $("#lamp")).forEach(d => d.classList.toggle("on", Boolean(color) && d === dot));
}

// the card glows in the lamp's own light: its color, or the white's temperature
function glow(s) {
  const light = !s.on || s.error ? "transparent" : s.rgb ? `color-mix(in srgb, ${s.rgb} 55%, transparent)` : (s.ct < 3500 ? "#ffc28a" : s.ct < 5000 ? "#fff1e0" : "#cfe6ff");
  $("#lamp").style.setProperty("--glow", light);
}

// brightness track fills up to its value, both ranges show the value inside
function fill() {
  const bright = $("#bright"), ct = $("#ct");
  bright.style.setProperty("--p", `${bright.value}%`);
  $("#brightVal").textContent = bright.value + "%";
  $("#ctVal").textContent = ct.value + " K";
}

// put the real lamp state into the controls, so the sliders and colors are not always the defaults
function show(s) {
  const root = $("#lamp");
  lampOn = Boolean(s.on);
  $("[data-sub]", root).textContent = describe(s);
  $("#lampSwitch").classList.toggle("on", lampOn);
  $(".ico", root).className = `ico ${lampOn ? "amber" : ""}`;
  glow(s);
  root.classList.toggle("down", Boolean(s.error));  // controls do nothing while the lamp is unreachable
  if (s.error) return;
  $("#bright").value = s.bright;
  if (s.ct) $("#ct").value = s.ct;
  fill();
  color = s.rgb;
  markDot();
}

// after a command the bot answers with text, then we ask for the fresh state
const refresh = () => request("lamp-state");

function pick(c, custom = false) {
  color = c;
  if (custom) remember(c);
  markDot();
  send(`${c} ${$("#bright").value}%`, refresh);
}

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card" id="lamp">
    ${head("bulb", "Лампа", "…", '<button class="switch" id="lampSwitch" aria-label="Увімкнути або вимкнути"></button>', "")}
    <label class="range"><input type="range" id="bright" min="1" max="100" value="60" aria-label="Яскравість">
      <span>Яскравість</span><em id="brightVal"></em></label>
    <label class="range ct"><input type="range" id="ct" min="1700" max="6500" step="100" value="4000" aria-label="Тепло або холод">
      <span>Тепле · холодне</span><em id="ctVal"></em></label>
    <div class="swatches gap" id="lampDots"></div>
    <div class="chips gap">${PRESETS.map(([cmd, label]) => `<button data-cmd="${cmd}">${label}</button>`).join("")}</div>
  </div>`);

  const root = $("#lamp");
  const bright = $("#bright");
  const ct = $("#ct");
  drawPicker();

  $("#lampSwitch").onclick = () => {
    lampOn = !lampOn;
    $("#lampSwitch").classList.toggle("on", lampOn);
    send(lampOn ? "💡 Увімкнути" : "🌑 Вимкнути", refresh);
  };
  $$("[data-cmd]", root).forEach(b => b.onclick = () => send(b.dataset.cmd, refresh));
  fill();
  bright.oninput = () => {
    fill();
    $("[data-sub]", root).textContent = bright.value + "%";
  };
  bright.onchange = () => send(`${color ? color + " " : ""}${bright.value}%`, refresh);
  ct.oninput = () => {
    fill();
    $("[data-sub]", root).textContent = ct.value + " K";
  };
  ct.onchange = () => {
    color = null;  // white light, not a color any more
    markDot();
    send(`${ct.value}K`, refresh);
  };

  on("lamp", show);
  ready.then(refresh);
}
