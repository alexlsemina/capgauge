import { describe, expect, it } from "vitest";
import { connectChat, normalizeChannel, parsePrivmsg } from "../widget/chat.js";
import { addToTray, CAP_AT, cooldownMs, createMeter, HOLD_MS, parseCommand, polygraph, stepNeedle, TRAY_MS, voteWeight } from "../widget/engine.js";

describe("parseCommand", () => {
  it("reads vote and moderator commands at the start of a message", () => {
    expect(parseCommand("!cap")).toBe("cap");
    expect(parseCommand("  !NO CAP fr")).toBe("nocap");
    expect(parseCommand("!nocap")).toBe("nocap");
    expect(parseCommand("!sus??")).toBe("sus");
    expect(parseCommand("!capreset")).toBe("capreset");
    expect(parseCommand("!capopen")).toBe("capopen");
    expect(parseCommand("!capclose now")).toBe("capclose");
    expect(parseCommand("!capstart 90")).toBe("capstart");
  });
  it("ignores other text", () => {
    expect(parseCommand("that is cap")).toBeNull();
    expect(parseCommand("!captain")).toBeNull();
    expect(parseCommand("!susy")).toBeNull();
  });
});

describe("meter", () => {
  it("scales the cooldown with active voters between 6 and 30 seconds", () => {
    expect(cooldownMs(1)).toBe(6000);
    expect(cooldownMs(10)).toBe(12000);
    expect(cooldownMs(100)).toBe(30000);
  });

  it("rejects a repeat vote inside the cooldown", () => {
    const meter = createMeter();
    expect(meter.vote("a", "cap", 0).accepted).toBe(true);
    expect(meter.vote("a", "cap", 5999).accepted).toBe(false);
    expect(meter.vote("a", "cap", 6000).accepted).toBe(true);
  });

  const crowd = (meter: ReturnType<typeof createMeter>, choice: string, count: number, at = 0, from = 0) => {
    for (let i = from; i < from + count; i += 1) meter.vote(`u${i}`, choice, at);
  };

  it("wins only after holding 75% for five seconds", () => {
    const meter = createMeter();
    crowd(meter, "cap", 5);
    expect(meter.judge(0)).toMatchObject({ value: 81, voters: 5, stamp: null, hold: { side: "cap", ms: HOLD_MS } });
    expect(meter.judge(HOLD_MS - 1).stamp).toBeNull();
    expect(meter.judge(HOLD_MS).stamp).toBe("cap");
    expect(meter.judge(HOLD_MS + 1)).toMatchObject({ value: 50, voters: 0, stamp: null, hold: null });
  });

  it("starts a countdown as soon as the reading crosses, however it got there", () => {
    const meter = createMeter();
    meter.boost("a", "cap", 100, 0);
    expect(meter.judge(0)).toMatchObject({ voters: 1, hold: { side: "cap", ms: HOLD_MS } });
    meter.vote("b", "nocap", 1000);
    expect(meter.judge(1000).hold).toBeNull();
  });

  it("keeps every vote until the round ends, so nothing drifts", () => {
    const meter = createMeter();
    crowd(meter, "cap", 1);
    crowd(meter, "nocap", 1, 0, 1);
    meter.vote("z", "sus", 0);
    expect(meter.judge(10 * 60_000)).toMatchObject({ value: 50, voters: 3, hold: null });
  });

  it("makes Bits a louder voice with a square root, not a fixed share", () => {
    expect([voteWeight(0), voteWeight(10)]).toEqual([1, 2]);
    expect(voteWeight(100)).toBeCloseTo(4.16, 2);
    const small = createMeter();
    crowd(small, "cap", 6);
    crowd(small, "nocap", 4, 0, 6);
    expect(small.score()).toBeCloseTo(0.58, 2);
    small.boost("u0", "cap", 100, 0);
    expect(small.score()).toBeCloseTo(0.66, 2);
    const big = createMeter();
    crowd(big, "cap", 600);
    crowd(big, "nocap", 400, 0, 600);
    big.boost("u0", "cap", 100, 0);
    expect(big.score()).toBeCloseTo(0.601, 3);
  });

  it("gives one voice per viewer, and splitting Bits adds up to the same weight", () => {
    const split = createMeter();
    for (let i = 0; i < 10; i += 1) split.boost("a", "cap", 10, 0);
    const once = createMeter();
    once.boost("a", "cap", 100, 0);
    expect(split.score()).toBeCloseTo(once.score());
    once.vote("a", "nocap", 100);
    expect(once.voters()).toBe(1);
    expect(once.score()).toBeLessThan(0.3); // the weight stays with the new opinion
  });

  it("counts a truth streak and resets it on CAP", () => {
    const meter = createMeter();
    const round = (choice: string, at: number) => {
      crowd(meter, choice, 5, at);
      meter.judge(at);
      return meter.judge(at + HOLD_MS).stamp;
    };
    expect(round("nocap", 0)).toBe("nocap");
    expect(round("nocap", 40000)).toBe("nocap");
    expect(meter.truthStreak()).toBe(2);
    expect(round("cap", 80000)).toBe("cap");
    expect(meter.truthStreak()).toBe(0);
  });

  it("moves the needle toward the vote and leaves it there", () => {
    const meter = createMeter();
    expect(meter.capPercent()).toBeNull();
    meter.vote("a", "cap", 0);
    expect(meter.score()).toBeCloseTo(0.625);
    expect(meter.target()).toBeCloseTo(0.25);
    expect(meter.capPercent()).toBe(100);
    meter.reset();
    expect(meter.capPercent()).toBeNull();
  });

  it("settles the spring on its target and stays in range", () => {
    let needle = { position: 0, velocity: 40 };
    for (let i = 0; i < 600; i += 1) {
      needle = stepNeedle(needle, 0.5, 1 / 60);
      expect(Math.abs(needle.position)).toBeLessThanOrEqual(1.08);
    }
    expect(needle.position).toBeCloseTo(0.5, 3);
  });
});

describe("polygraph and tray", () => {
  it("scribbles without a beat and stays on the paper", () => {
    const line = Array.from({ length: 600 }, (_, i) => polygraph(i * 16));
    expect(Math.max(...line.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(new Set(line.map((v) => v.toFixed(3))).size).toBeGreaterThan(300);
  });
  it("counts repeated stamps and keeps only three kinds", () => {
    let tray = addToTray([], "bigcap", null, 0);
    tray = addToTray(tray, "bigcap", "gavel", 100);
    expect(tray).toMatchObject([{ stamp: "bigcap", count: 2, skin: "gavel" }]);
    for (const stamp of ["copium", "receipts", "sus"]) tray = addToTray(tray, stamp, null, 200);
    expect(tray.map((t) => t.stamp)).toEqual(["copium", "receipts", "sus"]);
    expect(addToTray(tray, "truth", null, 200 + TRAY_MS)).toHaveLength(1);
  });
});

describe("chat", () => {
  it("accepts only real channel names", () => {
    expect(normalizeChannel("#Some_Streamer")).toBe("some_streamer");
    expect(normalizeChannel("a b")).toBeNull();
    expect(normalizeChannel(null)).toBeNull();
  });

  it("parses tagged messages and spots moderators", () => {
    const line = "@badges=broadcaster/1;mod=0;user-id=42 :x!x@x.tmi.twitch.tv PRIVMSG #x :!cap";
    expect(parsePrivmsg(line)).toEqual({ user: "42", text: "!cap", isModerator: true });
    expect(parsePrivmsg(":y!y@y.tmi.twitch.tv PRIVMSG #x :hi")).toEqual({ user: "y", text: "hi", isModerator: false });
    expect(parsePrivmsg("PING :tmi.twitch.tv")).toBeNull();
  });

  it("joins the channel, answers PING and delivers messages", () => {
    const sent: string[] = [];
    let socket: any;
    class FakeSocket {
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;
      onclose?: () => void;
      constructor() {
        socket = this;
      }
      send(line: string) {
        sent.push(line);
      }
      close() {}
    }
    const got: string[] = [];
    const chat = connectChat("x", { onMessage: (m: { text: string }) => got.push(m.text), Socket: FakeSocket as any });
    socket.onopen();
    socket.onmessage({ data: "PING :tmi.twitch.tv\r\n:y!y@y.tmi.twitch.tv PRIVMSG #x :!sus\r\n" });
    expect(sent).toContain("JOIN #x");
    expect(sent).toContain("PONG :tmi.twitch.tv");
    socket.onmessage({ data: ":z!z@z.tmi.twitch.tv PRIVMSG #x :say RECONNECT or 366 ROOMSTATE \r\n" });
    expect(got).toEqual(["!sus", "say RECONNECT or 366 ROOMSTATE "]);
    chat.close();
  });
});
