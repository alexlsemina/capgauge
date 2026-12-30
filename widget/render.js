// Canvas drawing: neon HUD gauge with a glowing trace screen below.
// scripts/build.mjs joins widget/*.js into one script, so private names start with _cg.
export const WIDTH = 480;
export const HEIGHT = 360;

const _cgSans = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
const _cgMono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const _cgColor = { nocap: "#00ff9d", sus: "#ffd000", cap: "#ff2a6d", purple: "#d946ef", cyan: "#00f0ff" };
const _cgEdge = "rgba(0,240,255,0.22)";

const _cgStamps = {
  cap: ["CHAT CALLS CAP!", "cap"],
  nocap: ["CHAT SAYS NO CAP", "nocap"],
  bigcap: ["BIG CAP", "cap"],
  copium: ["COPIUM", "purple"],
  receipts: ["RECEIPTS?", "cyan"],
  sus: ["SUS", "sus"],
  truth: ["NO CAP", "nocap"],
  timesus: ["TIME! SUS", "sus"],
};
const _cgSkins = { gavel: "⚖", neon: "☢", tinfoil: "⚠", wig: "♕" };

/** Rectangle with cut corners, filled and optionally outlined. */
function _cgBox(ctx, x, y, w, h, cut, fill, stroke, lineWidth = 1) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function _cgText(ctx, value, x, y, font, color, align = "center", glow = 0, glowColor = color) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = glow;
  ctx.fillText(value, x, y);
  ctx.restore();
}

function _cgLine(ctx, points, color, lineWidth, glow = 0) {
  ctx.save();
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.stroke();
  ctx.restore();
}

function _cgDot(ctx, x, y, r, color, glow = 0) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.fill();
  ctx.restore();
}

function _cgHeader(ctx, view) {
  _cgDot(ctx, 40, 28, 4.2, _cgColor.cyan, 6 + 4 * Math.sin((view.now ?? 0) / 380));
  _cgText(ctx, "CAPGAUGE", 52, 28.5, `italic 900 15px ${_cgSans}`, "#e0faff", "left", 10, _cgColor.cyan);
  // The session scoreboard: verdicts so far. The newest one lights up.
  const score = view.session ?? { cap: 0, nocap: 0, sus: 0 };
  const latest = view.stamp && view.stampAge < 3000 ? { cap: "cap", nocap: "nocap", timesus: "sus" }[view.stamp] : null;
  let right = 446;
  for (const [zone, name] of [["cap", "CAP"], ["sus", "SUS"], ["nocap", "NO CAP"]]) {
    ctx.font = `900 17px ${_cgMono}`;
    const numberWidth = ctx.measureText(String(score[zone])).width;
    ctx.font = `italic 800 9px ${_cgSans}`;
    const width = numberWidth + ctx.measureText(name).width + 17;
    const lit = latest === zone;
    const color = _cgColor[zone];
    right -= width;
    _cgBox(ctx, right, 15, width, 26, 6, lit ? color : `${color}1f`, color, 1.2);
    _cgText(ctx, String(score[zone]), right + 6, 28.5, `900 17px ${_cgMono}`, lit ? "#05070f" : "#ffffff", "left");
    _cgText(ctx, name, right + width - 6, 29, `italic 800 9px ${_cgSans}`, lit ? "#05070f" : color, "right");
    right -= 4;
  }
  _cgText(ctx, "SESSION", right - 3, 28.5, `700 10px ${_cgMono}`, "#a5f3fc", "right");
}

function _cgBadge(ctx, label, x, y, color, hot) {
  ctx.save();
  ctx.font = `italic 900 13px ${_cgSans}`;
  const width = ctx.measureText(label).width + 20;
  ctx.globalAlpha = hot ? 1 : 0.45;
  ctx.shadowColor = color;
  ctx.shadowBlur = hot ? 14 : 0;
  _cgBox(ctx, x - width / 2, y - 12, width, 24, 5, hot ? `${color}2e` : "#080d1c", hot ? color : `${color}66`, hot ? 1.8 : 1);
  ctx.shadowBlur = 0;
  ctx.fillStyle = hot ? "#ffffff" : color;
  ctx.fillRect(x - width / 2 + 6, y + 9.5, width - 12, 2);
  _cgText(ctx, label, x, y - 0.5, ctx.font, hot ? "#ffffff" : color, "center", hot ? 10 : 0, color);
  ctx.restore();
}

function _cgDial(ctx, view, zone) {
  const cx = 240;
  const cy = 200;
  const color = _cgColor[zone];
  const angle = (p) => -Math.PI / 2 + p * (Math.PI / 2.75);

  _cgBox(ctx, 34, 46, 412, 176, 12, "#050710");
  const tint = ctx.createRadialGradient(cx, 196, 10, cx, 160, 190);
  tint.addColorStop(0, `${color}20`);
  tint.addColorStop(1, "rgba(0,0,0,0)");
  _cgBox(ctx, 34, 46, 412, 176, 12, tint, _cgEdge);

  // 19 LED segments. Segments of one color share a path, so the glow is drawn once.
  const position = view.position;
  const paths = {};
  for (let i = 0; i < 19; i += 1) {
    const at = -1 + i / 9;
    const lit = Math.abs(at - position) < 0.36 || (at * position >= 0 && Math.abs(at) <= Math.abs(position));
    const key = !lit ? "off" : at <= -0.5 ? "nocap" : at >= 0.5 ? "cap" : "sus";
    paths[key] ??= new Path2D();
    const segment = new Path2D();
    segment.arc(cx, cy, 118, angle(at - 0.04), angle(at + 0.04));
    paths[key].addPath(segment);
  }
  for (const [key, path] of Object.entries(paths)) {
    ctx.save();
    ctx.lineWidth = 18;
    ctx.strokeStyle = _cgColor[key] ?? "rgba(255,255,255,0.08)";
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = key === "off" ? 0 : 12;
    ctx.stroke(path);
    ctx.restore();
  }

  _cgBadge(ctx, "NO CAP", 88, 174, _cgColor.nocap, zone === "nocap");
  _cgBadge(ctx, "SUS", cx, 60, _cgColor.sus, zone === "sus");
  _cgBadge(ctx, "CAP!", 392, 174, _cgColor.cap, zone === "cap");

  // Needle, then the readout plate on top so the needle never crosses the numbers.
  const na = angle(Math.max(-1.06, Math.min(1.06, view.needle ?? position)));
  const needle = [[cx, cy], [cx + Math.cos(na) * 112, cy + Math.sin(na) * 112]];
  _cgLine(ctx, needle, color, 5, 16);
  _cgLine(ctx, needle, "#ffffff", 2);

  const idle = !view.closed && _cgIdle(view);
  const percent = idle || view.closed?.fresh ? "--" : `${needleReading(view.position)}%`;
  const side = (s) => (s === "cap" ? "CAP" : "NO CAP");
  const winner = view.closed?.winner;
  const verdict = view.closed
    ? winner === "sus"
      ? "VERDICT: SUS"
      : winner
        ? `${side(winner)} WINS`
        : view.closed.fresh
          ? "NOT STARTED"
          : "VOTING CLOSED"
    : view.hold
      ? `HOLDING ${side(view.hold.side)}`
      : idle
        ? "AWAITING VOTES"
        : { cap: "CHAT: CAP", nocap: "CHAT: NO CAP", sus: "SUS LEVEL" }[zone];
  _cgBox(ctx, cx - 56, 123, 112, 46, 8, "rgba(5,7,16,0.92)", `${color}55`);
  _cgText(ctx, percent, cx, 139, `900 25px ${_cgMono}`, "#ffffff", "center", 14, color);
  _cgText(ctx, verdict, cx, 159, `italic 800 10.5px ${_cgSans}`, color, "center", 8);

  _cgDot(ctx, cx, cy, 13, "#0a1122");
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.strokeStyle = _cgColor.cyan;
  ctx.lineWidth = 2;
  ctx.stroke();
  _cgDot(ctx, cx, cy, 4, color);
}

function _cgScreen(ctx, trace, color) {
  _cgBox(ctx, 34, 232, 412, 86, 10, "#04070e", _cgEdge);
  ctx.save();
  _cgBox(ctx, 34, 232, 412, 86, 10);
  ctx.clip();
  ctx.strokeStyle = "rgba(0,240,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 50; x < 446; x += 22) {
    ctx.moveTo(x, 232);
    ctx.lineTo(x, 318);
  }
  for (let y = 253; y < 318; y += 21.5) {
    ctx.moveTo(34, y);
    ctx.lineTo(446, y);
  }
  ctx.stroke();

  const points = trace.map((p, i) => [434 - (trace.length - 1 - i) * 2, 275 + p * 33]);
  if (points.length) {
    const fill = ctx.createLinearGradient(0, 236, 0, 318);
    fill.addColorStop(0, `${color}33`);
    fill.addColorStop(1, "rgba(0,0,0,0)");
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.lineTo(434, 318);
    ctx.lineTo(points[0][0], 318);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    _cgLine(ctx, points, color, 2.4, 10);
    _cgDot(ctx, 434, points.at(-1)[1], 3.8, "#ffffff", 8);
  }
  ctx.restore();
}

// Big "CAP IN 3" over the trace screen, with a bar that drains over the five seconds.
function _cgCountdown(ctx, hold) {
  const color = _cgColor[hold.side];
  const left = Math.max(0, Math.min(1, hold.ms / 5000));
  _cgBox(ctx, 130, 244, 220, 62, 10, "rgba(5,8,18,0.9)", color, 2);
  const label = `${hold.side === "cap" ? "CAP" : "NO CAP"} IN ${Math.max(1, Math.ceil(hold.ms / 1000))}`;
  _cgText(ctx, label, 240, 270, `italic 900 30px ${_cgSans}`, "#ffffff", "center", 14, color);
  ctx.fillStyle = color;
  ctx.fillRect(150, 291, 180 * left, 5);
}

// 4.1622776 reads as "4.2x", 2 as "2x".
const _cgTimes = (weight) => `${Number(weight.toFixed(1))}x`;

// The last five seconds of a round, counted down big.
function _cgFinal(ctx, timeLeft) {
  _cgBox(ctx, 130, 244, 220, 62, 10, "rgba(5,8,18,0.9)", _cgColor.sus, 2);
  _cgText(ctx, `TIME IN ${Math.ceil(timeLeft / 1000)}`, 240, 275, `italic 900 30px ${_cgSans}`, "#ffffff", "center", 14, _cgColor.sus);
}

function _cgFooter(ctx, view) {
  ctx.font = `700 11px ${_cgMono}`;
  if (view.commands) {
    let x = 38;
    for (const [command, zone] of [["!cap", "cap"], ["!sus", "sus"], ["!nocap", "nocap"]]) {
      _cgText(ctx, command, x, 336, `700 11px ${_cgMono}`, _cgColor[zone], "left");
      x += ctx.measureText(command).width + 12;
    }
  } else {
    const share = view.capPercent === null ? "NO VOTES YET" : `${view.capPercent}% CAP VOTES`;
    _cgText(ctx, `SESSION: ${share}`, 38, 336, `700 11px ${_cgMono}`, "#a5f3fc", "left");
  }
  const paid = view.flash ? `${_cgTimes(view.flash.weight)} VOTE \u2192 ${view.flash.side === "cap" ? "CAP" : "NO CAP"}` : null;
  // While a round runs, the time left sits here.
  const seconds = view.timeLeft == null ? null : Math.ceil(view.timeLeft / 1000);
  const clock = seconds === null ? null : seconds > 0 ? `${seconds}s LEFT` : "OVERTIME";
  // A Bits problem (RECONNECT BITS) shows even while a round runs.
  const problem = paid ? null : view.problem ?? null;
  const right = paid ?? problem ?? clock ?? view.status ?? (view.streak > 1 ? `NO CAP STREAK x${view.streak}` : "IS IT CAP?");
  const color = paid
    ? _cgColor[view.flash.side]
    : problem
      ? _cgColor.cap
      : clock
      ? seconds > 10 ? "#a5f3fc" : _cgColor.cap
      : view.streak > 1 ? _cgColor.nocap : "#94a3b8";
  _cgText(ctx, right, 442, 336, `italic 800 11.5px ${_cgSans}`, color, "right");
}

function _cgBolt(ctx, x, y, color) {
  ctx.save();
  ctx.beginPath();
  for (const [dx, dy] of [[4, -18], [-8, -1], [2, -1], [-6, 18], [11, -3], [1, -3]]) ctx.lineTo(x + dx, y + dy);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fill();
  ctx.restore();
}

// Stamps viewers paid for sit at the side of the dial, never over the verdict.
function _cgTray(ctx, tray, now) {
  tray.forEach(({ stamp, skin, count, at, until }, i) => {
    const [label, zone] = _cgStamps[stamp] ?? _cgStamps.sus;
    const color = _cgColor[zone];
    const value = `${_cgSkins[skin] ? `${_cgSkins[skin]} ` : ""}${label}${count > 1 ? ` \u00d7${count}` : ""}`;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (until - now) / 500));
    // A new or repeated stamp pops.
    const pop = 1 + Math.max(0, 1 - (now - at) / 180) * 0.25;
    ctx.translate(388, 60 + i * 22);
    ctx.scale(pop, pop);
    _cgBox(ctx, -52, -10, 104, 19, 5, "rgba(5,8,18,0.9)", color, 1.2);
    _cgText(ctx, value, 0, 0, `italic 900 10px ${_cgSans}`, "#ffffff", "center", 6, color);
    ctx.restore();
  });
}

function _cgStamp(ctx, stamp, age, skin) {
  const [label, zone] = _cgStamps[stamp] ?? _cgStamps.sus;
  const color = _cgColor[zone];
  const value = _cgSkins[skin] ? `${_cgSkins[skin]} ${label} ${_cgSkins[skin]}` : label;
  const scale = 1 + Math.max(0, 1 - age / 180) * 0.55;
  const font = `italic 900 22px ${_cgSans}`;
  ctx.save();
  ctx.translate(240, 275);
  ctx.rotate(-0.05);
  ctx.scale(scale, scale);
  ctx.globalAlpha = age > 4000 ? Math.max(0, 1 - (age - 4000) / 600) : 0.98;
  ctx.font = font;
  const width = Math.max(200, ctx.measureText(value).width + 58);
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  _cgBox(ctx, -width / 2, -22, width, 44, 8, "rgba(5,8,18,0.84)", color, 2.5);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 12);
    _cgLine(ctx, [[x, -8], [x - side * 7, 0], [x, 8]], color, 2.5, 8);
  }
  _cgText(ctx, value, 0, 1, font, "#ffffff", "center", 12, color);
  ctx.restore();
}

/** The big number: where the needle is now. Left end 0% CAP, straight up 50%, right end 100%. */
export function needleReading(position) {
  return Math.round(50 * (1 + Math.max(-1, Math.min(1, position))));
}

// No CAP or NO CAP vote yet and the needle at rest.
function _cgIdle(view) {
  return !view.voters && Math.abs(view.position) < 0.05;
}

/**
 * position is the reading (-1 to 1); needle is where the needle is drawn.
 * hold: { side, ms } while a countdown runs. closed: { winner, fresh } while voting is closed.
 * session: { cap, nocap, sus } verdicts so far. tray: viewer stamps, see addToTray.
 * timeLeft: ms left in the round, null when no round is running. flash: { side, weight } just after a paid vote.
 * view: { position, needle, trace, capPercent, streak, stamp, stampAge, skin, status, problem, rig, siren, spark, now, commands }
 * problem: a Bits-rewards problem (standalone), shown in place of the round clock.
 * commands: show the chat commands (only where typing them in chat counts as a vote).
 */
export function draw(ctx, view) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const chassis = ctx.createLinearGradient(0, 8, 0, 352);
  chassis.addColorStop(0, "#0c1224");
  chassis.addColorStop(1, "#060913");
  _cgBox(ctx, 18, 8, 444, 344, 18, chassis, "rgba(0,240,255,0.42)", 2);
  _cgLine(ctx, [[18, 44], [18, 26], [36, 8], [64, 8]], _cgColor.cyan, 2.5);
  _cgLine(ctx, [[416, 8], [444, 8], [462, 26], [462, 44]], _cgColor.cyan, 2.5);

  // 75% and 25%, the lines in engine.js that a side has to hold to win.
  const zone = view.position <= -0.5 ? "nocap" : view.position >= 0.5 ? "cap" : "sus";
  const percent = view.capPercent === null ? "--" : `${view.capPercent}%`;
  _cgHeader(ctx, view);
  _cgDial(ctx, view, zone);
  _cgScreen(ctx, view.trace, _cgColor[zone]);
  _cgFooter(ctx, view);
  if (view.spark) {
    _cgBolt(ctx, 160, 112, _cgColor.cyan);
    _cgBolt(ctx, 320, 108, _cgColor.cap);
  }
  if (view.siren && Math.floor((view.now ?? 0) / 220) % 2 === 0) {
    ctx.save();
    ctx.shadowColor = _cgColor.cap;
    ctx.shadowBlur = 18;
    _cgBox(ctx, 18, 8, 444, 344, 18, null, _cgColor.cap, 6);
    ctx.restore();
  }
  if (view.tray?.length) _cgTray(ctx, view.tray, view.now ?? 0);
  if (view.stamp) _cgStamp(ctx, view.stamp, view.stampAge, view.skin);
  else if (view.hold) _cgCountdown(ctx, view.hold);
  else if (view.timeLeft > 0 && view.timeLeft <= 5000) _cgFinal(ctx, view.timeLeft);
}
