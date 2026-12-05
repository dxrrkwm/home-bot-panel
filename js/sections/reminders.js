import { send, request, on, ready } from "../bus.js";
import { icon } from "../icons.js";
import { $, $$, head, toast } from "../ui.js";
import { haptic } from "../tg.js";
import { ask } from "./answer.js";
import { openList } from "./remlist.js";

const SOON = ["15 хв", "30 хв", "1 год", "2 год"];
// repeat until "done" in the chat; minutes, 0 = once, "" = own value
const REPEAT = [["5", "5 хв"], ["10", "10 хв"], ["30", "30 хв"], ["60", "1 год"], ["0", "раз"], ["", "…"]];
const REPEAT_DEFAULT = "10";
// "тиша <arg>" in the bot
const MUTE = [["30 хв", "30 хв"], ["1 год", "1 год"], ["3 год", "3 год"], ["до ранку", "до ранку"]];

on("mute", d => {
  const until = d.until ? new Date(d.until * 1000) : null;
  const card = $("#reminders");
  if (!card) return;
  card.classList.toggle("muted-on", Boolean(until));
  const time = until?.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
  $("#muteText").textContent = until ? `Тиша до ${time} — потім прийде все, що чекало` : "Нагадування й таблетки почекають і прийдуть після";
  $("#muteOff").hidden = !until;
  $("[data-sub]", card).textContent = until ? `тиша до ${time}` : "";
});

export function mount(home) {
  home.insertAdjacentHTML("beforeend", `<div class="card" id="reminders" style="--glow:rgba(245, 198, 214, .45)">
    ${head("bell", "Нагадування", "", `<button class="link" id="remList">Мої${icon("chevron", 16)}</button>`, "pink")}
    <div class="ask"><input type="text" id="what" placeholder="Що нагадати?" enterkeyhint="send">
      <button id="remind" aria-label="Нагадати">${icon("arrowUp", 20)}</button></div>
    <div class="chips gap">
      ${SOON.map(s => `<button data-in="${s}" class="${s === "30 хв" ? "on" : ""}">${s}</button>`).join("")}
      <button data-in="">о…</button>
    </div>
    <div class="line gap" id="atLine" hidden>
      <input type="text" id="at" inputmode="numeric" placeholder="20:00" maxlength="5">
      <div class="chips"><button id="tomorrow">завтра</button></div>
    </div>
    <button class="link fold gap" id="repeatFold">${icon("chevron", 14)}<span id="repeatText"></span></button>
    <div id="repeatBox" hidden>
      <div class="chips">
        ${REPEAT.map(([v, label]) => `<button data-every="${v}" class="${v === REPEAT_DEFAULT ? "on" : ""}">${label}</button>`).join("")}
      </div>
      <div class="line gap" id="everyLine" hidden>
        <input type="text" id="every" inputmode="numeric" placeholder="кожні … хв" maxlength="3">
      </div>
    </div>
    <div class="foot gap">
      <button data-ask="💊 Таблетки" data-title="Таблетки">${icon("pill", 15)} Таблетки</button>
      <button data-mute-open>${icon("bellOff", 15)} Тиша</button>
    </div>
    <div id="muteBox" class="gap" hidden>
      <div class="line"><span class="grow muted" id="muteText">Нагадування й таблетки почекають і прийдуть після</span>
        <button class="fix" id="muteOff" hidden>Зняти тишу</button></div>
      <div class="chips gap">
        ${MUTE.map(([arg, label]) => `<button data-mute="${arg}">${label}</button>`).join("")}
        <button data-mute="">свій…</button>
      </div>
      <div class="line gap" id="muteOwnLine" hidden>
        <input type="text" id="muteOwn" placeholder="2 год, 45 хв або до 14:30">
        <button class="fix" id="muteGo">OK</button>
      </div>
    </div></div>`);

  const root = $("#reminders");
  let when = "30 хв", tomorrow = false, every = REPEAT_DEFAULT;

  const fold = (button, box) => {
    box.hidden = !box.hidden;
    button.classList.toggle("open", !box.hidden);
  };
  const repeatText = () => $("#repeatText").textContent = every === "0" ? "Без повтору"
    : every ? `Повтор кожні ${REPEAT.find(([v]) => v === every)[1]}` : "Повтор: свій";
  repeatText();
  $("#repeatFold").onclick = () => fold($("#repeatFold"), $("#repeatBox"));
  $("[data-mute-open]", root).onclick = () => fold($("[data-mute-open]", root), $("#muteBox"));

  $$("[data-every]", root).forEach(b => b.onclick = () => {
    $$("[data-every]", root).forEach(x => x.classList.toggle("on", x === b));
    haptic("select");
    every = b.dataset.every;
    repeatText();
    $("#everyLine").hidden = every !== "";
    if (every === "") $("#every").focus();
  });
  $("#every").oninput = e => e.target.value = e.target.value.replace(/\D/g, "");

  const repeat = () => {
    const min = every === "" ? $("#every").value : every;
    if (!min) return null;
    return min === "0" ? " без повтору" : ` кожні ${min} хв`;
  };

  $$("[data-in]", root).forEach(b => b.onclick = () => {
    $$("[data-in]", root).forEach(x => x.classList.toggle("on", x === b));
    haptic("select");
    when = b.dataset.in;
    $("#atLine").hidden = Boolean(when);
    if (!when) $("#at").focus();
  });
  $("#tomorrow").onclick = e => {
    tomorrow = !tomorrow;
    e.target.classList.toggle("on", tomorrow);
  };
  $("#at").oninput = e => {
    const v = e.target.value.replace(/\D/g, "").slice(0, 4);
    e.target.value = v.length > 2 ? v.slice(0, 2) + ":" + v.slice(2) : v;
  };
  $("#remind").onclick = () => {
    const what = $("#what").value.trim();
    if (!what) return toast("Напиши, що нагадати");
    let at = "через " + when;
    if (!when) {
      if (!/^\d{1,2}:\d{2}$/.test($("#at").value)) return toast("Вкажи час, напр. 20:00");
      at = (tomorrow ? "завтра " : "") + $("#at").value;
    }
    const rep = repeat();
    if (rep === null) return toast("Вкажи, як часто повторювати, напр. 15");
    send(`нагадай ${at} ${what}${rep}`, d => toast(d.text.split("\n")[0]));
    $("#what").value = "";
  };
  $("#what").onkeydown = e => e.key === "Enter" && $("#remind").click();
  $("#remList").onclick = openList;

  const mute = arg => send("тиша " + arg, d => { toast(d.text.split("\n")[0]); request("mute-state"); });
  $$("[data-mute]", root).forEach(b => b.onclick = () => {
    if (b.dataset.mute) return mute(b.dataset.mute);
    $("#muteOwnLine").hidden = false;
    $("#muteOwn").focus();
  });
  $("#muteGo").onclick = () => {
    const v = $("#muteOwn").value.trim();
    if (!v) return toast("Напиши, напр. 2 год або до 14:30");
    mute(/^\d{1,2}[:.]\d{2}$/.test(v) ? "до " + v : v);
    $("#muteOwnLine").hidden = true;
    $("#muteOwn").value = "";
  };
  $("#muteOff").onclick = () => mute("вимк");
  ready.then(() => request("mute-state"));
  $$("[data-ask]", root).forEach(b => b.onclick = () => ask(b.dataset.ask, b.dataset.title));
}
