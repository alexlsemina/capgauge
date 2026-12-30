// Standalone edition settings, opened with OBS "Interact" (or double-click).
import { connectEvents, createSession, ensurePowerUps, refreshToken, setPowerUps, startLogin, waitForToken, CLIENT_ID } from "./powerups.js";
import { applyEffect, onRound, setSound, showProblem } from "./obs.js";

const setupPanel = document.getElementById("setup");
const say = (text) => (document.getElementById("setupNote").textContent = text);
const store = localStorage;
// Bits-reward problems also show on the gauge, because the panel is usually hidden.
const fail = (error) => {
  say(error.message);
  showProblem("RECONNECT BITS");
};

async function start(tokens) {
  const api = createSession(tokens, { saveRefresh: (token) => store.setItem("capgauge.refresh", token), onError: fail });
  const { data } = await api("users");
  const removed = JSON.parse(store.getItem("capgauge.removed") ?? "[]");
  const map = await ensurePowerUps(api, data[0].id, JSON.parse(store.getItem("capgauge.powerups") ?? "{}"), removed);
  store.setItem("capgauge.powerups", JSON.stringify(map));
  connectEvents(api, data[0].id, map, applyEffect);
  // Viewers only see the Power-ups while a round is open. One change at a time.
  let queue = Promise.resolve();
  onRound((open) => {
    queue = queue
      .then(() => setPowerUps(api, data[0].id, map, open))
      .then((deleted) => {
        if (!deleted.length) return showProblem(null);
        store.setItem("capgauge.powerups", JSON.stringify(map));
        store.setItem("capgauge.removed", JSON.stringify([...new Set([...removed, ...deleted])]));
      })
      .catch(fail);
  });
  showProblem(null);
  say("Bits rewards are connected.");
}

const soundBox = document.getElementById("sound");
soundBox.checked = store.getItem("capgauge.sound") !== "off";
setSound(soundBox.checked);
soundBox.addEventListener("change", () => {
  store.setItem("capgauge.sound", soundBox.checked ? "on" : "off");
  setSound(soundBox.checked);
});

const channelInput = document.getElementById("channel");
channelInput.value = store.getItem("capgauge.channel") ?? "";
setupPanel.hidden = Boolean(channelInput.value);
document.querySelector("canvas").addEventListener("dblclick", () => (setupPanel.hidden = !setupPanel.hidden));

document.getElementById("saveChannel").addEventListener("click", () => {
  store.setItem("capgauge.channel", channelInput.value.trim());
  location.reload();
});

document.getElementById("connect").addEventListener("click", async () => {
  try {
    if (!CLIENT_ID) return say("Bits rewards are not switched on in this copy yet.");
    const login = await startLogin();
    say(`Go to twitch.tv/activate and enter ${login.user_code}`);
    store.removeItem("capgauge.removed");
    await start(await waitForToken(login));
  } catch (error) {
    say(error.message);
  }
});

const saved = store.getItem("capgauge.refresh");
if (saved && CLIENT_ID) {
  refreshToken(saved)
    .then(start)
    .catch((error) => {
      say(error.message);
      setupPanel.hidden = false;
    });
}
