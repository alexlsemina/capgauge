// OBS browser source. Query options:
//   ?channel=name   read that channel's chat
//   ?demo=1         fake votes, no connection
//   ?sound=1        turn sound on (off by default)
import { connectChat, normalizeChannel } from "./chat.js";
import { addToTray, createMeter, jolt, parseCommand, polygraph, stepNeedle, voteWeight } from "./engine.js";
import { draw, HEIGHT, WIDTH } from "./render.js";
import { createSound } from "./sound.js";

const params = new URLSearchParams(location.search);
const channel = normalizeChannel(params.get("channel") ?? globalThis.localStorage?.getItem("capgauge.channel"));
const demo = params.get("demo") === "1" || !channel;

const canvas = document.querySelector("canvas");
const ratio = window.devicePixelRatio || 1;
canvas.width = WIDTH * ratio;
canvas.height = HEIGHT * ratio;
const ctx = canvas.getContext("2d");
ctx.scale(ratio, ratio);

const meter = createMeter();
let needle = { position: 0, velocity: 0 };
let trace = new Array(200).fill(0);
let stamp = null;
let stampAt = 0;
// { value, winner } while voting is closed. The widget waits for the streamer to start.
let closed = { value: 50, winner: null, fresh: true };
let seconds = 60;
let endsAt = 0;
let session = { cap: 0, nocap: 0, sus: 0 };
let tray = [];
let counted = null;
let roundListener = null;
let soundOn = params.get("sound") === "1";
const sounds = createSound(() => (soundOn ? 1 : 0));

/** The standalone settings panel turns sound on or off. */
export function setSound(on) {
  soundOn = on;
}

/** A Bits-rewards problem to show on the gauge itself (null clears it). */
let problem = null;
export function showProblem(text) {
  problem = text ? String(text).toUpperCase().slice(0, 28) : null;
}

/** Calls listener(true) when a round opens and listener(false) when it closes. */
export function onRound(listener) {
  roundListener = listener;
  listener(!closed);
}
let pending = []; // Power-up votes waiting for the next round
let reading = 50;
let status = channel ? "connecting..." : null;
let lastVoteAt = performance.now();
let flash = null;
let sirenUntil = 0;
let sparkUntil = 0;

/** A paid Power-up effect (standalone edition). bits is what the Power-up costs. */
export function applyEffect(name, user, bits = 10) {
  const now = performance.now();
  lastVoteAt = now;
  const vote = { powercap: "cap", powernocap: "nocap", megacap: "cap", meganocap: "nocap" }[name];
  if (name === "bigcap" || name === "truth") {
    tray = addToTray(tray, name, null, now);
  } else if (vote && closed) {
    // Already paid for, so it waits for the next round.
    pending.push({ user, vote, bits });
  } else if (vote) {
    meter.boost(user, vote, bits, now);
    needle = { position: needle.position, velocity: vote === "cap" ? 14 : -14 };
    flash = { side: vote, weight: voteWeight(bits), until: now + 3000 };
    sparkUntil = now + 1200;
  } else if (name === "siren") {
    sirenUntil = now + 15000;
  }
  if (name === "siren") sounds.siren();
  else sounds.effect();
}

function close(winner) {
  if (closed) return;
  closed = { value: reading, winner };
  if (winner) session[winner] += 1;
  meter.cancelHold();
  roundListener?.(false);
  // The demo has no streamer, so it starts the next round by itself.
  if (demo) setTimeout(openRound, 8000);
}

function openRound(length) {
  if (length >= 10 && length <= 600) seconds = length;
  endsAt = performance.now() + seconds * 1000;
  closed = null;
  meter.newRound();
  tray = [];
  stamp = null;
  sirenUntil = 0;
  roundListener?.(true);
  const now = performance.now();
  for (const { user, vote, bits } of pending) meter.boost(user, vote, bits, now);
  pending = [];
}

function handle(message) {
  const command = parseCommand(message.text);
  if (!command) return;
  if (["capstart", "capopen", "capstop", "capclose", "cappause", "capreset"].includes(command)) {
    if (!message.isModerator) return;
    if (command === "capreset") {
      meter.reset();
      session = { cap: 0, nocap: 0, sus: 0 };
      stamp = null;
      reading = 50;
      if (!closed) roundListener?.(false);
      closed = { value: 50, winner: null, fresh: true };
    } else if (command === "capstart" || command === "capopen") {
      // "!capstart 90" sets the round length.
      if (closed) openRound(Number(message.text.trim().split(/\s+/)[1]));
    } else close(null);
    return;
  }
  if (closed) return;
  const now = performance.now();
  const result = meter.vote(message.user, command, now);
  if (!result.accepted) return;
  lastVoteAt = now;
  needle = jolt(needle, command);
  sounds.vote(command);
}

if (demo) {
  openRound(20);
  let n = 0;
  const choices = ["!cap", "!cap", "!sus", "!nocap", "!cap"];
  setInterval(() => {
    n += 1;
    handle({ user: `demo${n}`, text: choices[Math.floor(Math.random() * choices.length)] });
  }, 700);
} else {
  connectChat(channel, {
    onMessage: handle,
    onStatus: (state) => {
      status = state === "joined" ? null : "reconnecting...";
    },
  });
}

let previous = performance.now();
function frame(now) {
  const dt = (now - previous) / 1000;
  previous = now;
  const round = closed ? null : meter.judge(now);
  if (round) reading = round.value;
  if (round?.stamp) {
    stamp = round.stamp;
    stampAt = now;
    sounds.verdict(round.stamp);
    close(round.stamp);
  } else if (round && now >= endsAt && !round.hold) {
    stamp = "timesus";
    stampAt = now;
    sounds.verdict("sus");
    close("sus");
  }
  const position = ((closed?.value ?? reading) - 50) / 50;
  needle = stepNeedle(needle, position, dt);
  trace.push(closed && !closed.fresh ? polygraph(now) : needle.position);
  trace.shift();
  if (stamp && now - stampAt > 4600) stamp = null;
  // Dim after 90 quiet seconds so the widget stays out of the way.
  canvas.style.opacity = now - lastVoteAt > 90000 ? "0.45" : "1";
  tray = tray.filter((t) => now < t.until);
  const hold = closed ? null : round.hold;
  const timeLeft = closed ? null : Math.max(0, endsAt - now);
  const count = hold ? Math.ceil(hold.ms / 1000) : timeLeft > 0 && timeLeft <= 5000 ? Math.ceil(timeLeft / 1000) : null;
  if (count && count !== counted) sounds.tick(count);
  counted = count;
  draw(ctx, {
    position,
    needle: needle.position,
    hold,
    closed,
    timeLeft,
    voters: closed ? null : round.voters,
    session,
    tray,
    flash: flash && now < flash.until ? flash : null,
    trace,
    capPercent: meter.capPercent(),
    streak: meter.truthStreak(),
    stamp,
    stampAge: now - stampAt,
    status: status ?? problem ?? (closed ? (closed.fresh ? "TYPE !capstart" : "VOTING CLOSED") : null),
    problem,
    commands: true,
    spark: now < sparkUntil,
    siren: now < sirenUntil,
    now,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
