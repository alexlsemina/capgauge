// Vote math for the gauge. Pure functions and plain state: no DOM, no timers.
// Times are milliseconds. Vote values: NO CAP = -1, SUS = 0, CAP = +1.

export const VALUES = { nocap: -1, sus: 0, cap: 1 };

export const DEFAULTS = {
  minCooldownMs: 6000,
  maxCooldownMs: 30000,
  cooldownPerVoterMs: 1200,
  activeWindowMs: 60000,
};

// A side wins the round when the reading stays past its line for HOLD_MS.
export const CAP_AT = 75; // CAP at this reading or higher
export const NOCAP_AT = 25; // NO CAP at this reading or lower
export const HOLD_MS = 5000;

// The reading is a Bayesian average: PRIOR pretend "unsure" votes sit beside the
// real ones, so one or two people cannot swing it to the end of the dial.
export const PRIOR = 3;

/**
 * How much one viewer's voice counts after using this many Bits in the round.
 * The square root makes each extra Bit count for less: 0 is 1x, 10 is 2x, 100 about 4x.
 */
export const voteWeight = (bits = 0) => 1 + Math.sqrt(bits / 10);

/** "!cap", "!nocap" / "!no cap", "!sus" at the start of a message. */
export function parseCommand(text) {
  const match = /^\s*!(cap|no\s?cap|sus|capreset|cappause|capopen|capclose|capstart|capstop)(?![\p{L}\p{N}_])/iu.exec(text ?? "");
  if (!match) return null;
  return match[1].toLowerCase().replace(/\s/g, "");
}

export function cooldownMs(activeVoters, config = DEFAULTS) {
  const raw = Math.round((activeVoters * config.cooldownPerVoterMs) / 1000) * 1000;
  return Math.min(config.maxCooldownMs, Math.max(config.minCooldownMs, raw));
}

/** saved is the object returned by snapshot(), so a server can sleep and resume. */
export function createMeter(options = {}, saved) {
  const config = { ...DEFAULTS, ...options };
  let voices = new Map(); // one per viewer: { choice, at, bits }
  let lastVoteByUser = new Map();
  let totals = { cap: 0, nocap: 0, sus: 0 };
  let hold = null; // { side, since } while a side is past its line
  let truthStreak = 0;
  if (saved) {
    voices = new Map(saved.voices ?? []);
    lastVoteByUser = new Map(saved.lastVoteByUser);
    totals = saved.totals;
    hold = saved.hold ?? null;
    truthStreak = saved.truthStreak;
  }

  function prune(now) {
    for (const [user, at] of lastVoteByUser) {
      if (now - at >= config.activeWindowMs) lastVoteByUser.delete(user);
    }
  }

  // 0 (all NO CAP) to 1 (all CAP). Every vote counts until the round ends.
  function score() {
    let cap = PRIOR / 2;
    let all = PRIOR;
    for (const { choice, bits } of voices.values()) {
      const weight = voteWeight(bits);
      cap += weight * ((VALUES[choice] + 1) / 2);
      all += weight;
    }
    return cap / all;
  }

  return {
    /** Returns { accepted }. Winning is decided by judge(), not by a single vote. */
    vote(user, choice, now) {
      if (!(choice in VALUES) || !user) return { accepted: false };
      prune(now);
      const previous = lastVoteByUser.get(user);
      const active = lastVoteByUser.size + (previous === undefined ? 1 : 0);
      if (previous !== undefined && now - previous < cooldownMs(active, config)) {
        return { accepted: false };
      }
      lastVoteByUser.set(user, now);
      // Only the latest opinion counts. Bits already used this round stay with it.
      voices.set(user, { choice, at: now, bits: voices.get(user)?.bits ?? 0 });
      totals[choice] += 1;
      return { accepted: true };
    },

    /** A vote made with Bits. It skips the cooldown and adds to the viewer's weight. */
    boost(user, choice, bits, now) {
      if (!(choice in VALUES) || !user || !(bits > 0)) return;
      prune(now);
      const voice = voices.get(user);
      if (!voice) totals[choice] += 1;
      voices.set(user, { choice, at: now, bits: (voice?.bits ?? 0) + bits });
    },

    /**
     * Call often. Returns the reading (0-100), the voters behind it, the countdown
     * if one is running and, the moment it completes, stamp "cap" or "nocap".
     */
    judge(now) {
      prune(now);
      const value = Math.round(score() * 100);
      const side = value >= CAP_AT ? "cap" : value <= NOCAP_AT ? "nocap" : null;
      if (!side) hold = null;
      else if (hold?.side !== side) hold = { side, since: now };
      let stamp = null;
      if (hold && now - hold.since >= HOLD_MS) {
        stamp = hold.side;
        truthStreak = stamp === "nocap" ? truthStreak + 1 : 0;
        hold = null;
        voices = new Map();
      }
      return { value, voters: voices.size, stamp, hold: hold && { side: hold.side, ms: HOLD_MS - (now - hold.since) } };
    },

    /** A fresh round: everyone can vote again. Session totals and streak stay. */
    newRound() {
      voices = new Map();
      lastVoteByUser = new Map();
      hold = null;
    },

    /** Stops a countdown, e.g. when voting is closed. */
    cancelHold() {
      hold = null;
    },

    score,

    /** Where the needle wants to rest, -1 to +1. */
    target: () => 2 * score() - 1,

    /** Viewers whose voice still counts. */
    voters: () => voices.size,

    /** Share of CAP among CAP and NO CAP votes this session, 0-100, or null. */
    capPercent() {
      const decided = totals.cap + totals.nocap;
      return decided === 0 ? null : Math.round((totals.cap / decided) * 100);
    },

    truthStreak: () => truthStreak,
    totals: () => ({ ...totals }),

    snapshot: () => ({ voices: [...voices], lastVoteByUser: [...lastVoteByUser], totals, hold, truthStreak }),

    /** Starts the session over. */
    reset() {
      voices = new Map();
      lastVoteByUser = new Map();
      totals = { cap: 0, nocap: 0, sus: 0 };
      hold = null;
      truthStreak = 0;
    },
  };
}

// Smooth random values between -1 and 1, the same for the same t.
function noise(t) {
  const at = (n) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };
  const i = Math.floor(t);
  const f = t - i;
  return at(i) + (at(i + 1) - at(i)) * f * f * (3 - 2 * f);
}

/**
 * The pen after a verdict, -1 to 1: slow uneven waves, constant jitter and now
 * and then a nervous burst, with no beat to it.
 */
export function polygraph(ms) {
  const waves = 0.2 * noise(ms / 520) + 0.11 * Math.sin(ms / 230 + 3 * noise(ms / 900));
  const nerves = Math.max(0, noise(ms / 1300 + 40) - 0.15);
  const jitter = (0.07 + 0.6 * nerves) * noise(ms / 55 + 7) + 0.04 * noise(ms / 23 + 91);
  return Math.max(-1, Math.min(1, waves + jitter));
}

// Viewer stamps wait at the side of the dial: at most TRAY_SIZE kinds, repeats counted.
export const TRAY_MS = 5000;
export const TRAY_SIZE = 3;

export function addToTray(tray, stamp, skin, now) {
  const live = tray.filter((t) => now < t.until);
  const fresh = { stamp, skin, count: 1, at: now, until: now + TRAY_MS };
  if (!live.some((t) => t.stamp === stamp)) return [...live, fresh].slice(-TRAY_SIZE);
  return live.map((t) => (t.stamp === stamp ? { ...fresh, skin: skin ?? t.skin, count: t.count + 1 } : t));
}

/** One step of a damped spring. dt is in seconds. */
export function stepNeedle(needle, target, dt) {
  const step = Math.min(dt, 0.05);
  const velocity = needle.velocity + ((target - needle.position) * 90 - needle.velocity * 9) * step;
  const position = needle.position + velocity * step;
  if (position > 1.08) return { position: 1.08, velocity: 0 };
  if (position < -1.08) return { position: -1.08, velocity: 0 };
  return { position, velocity };
}

/** Kick given to the needle by a single vote, so every vote is visible. */
export function jolt(needle, choice, random = Math.random) {
  const kick = choice === "sus" ? (random() < 0.5 ? -3 : 3) : VALUES[choice] * 2.5;
  return { position: needle.position, velocity: needle.velocity + kick };
}
