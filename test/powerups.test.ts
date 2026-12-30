import { describe, expect, it } from "vitest";
import { connectEvents, createApi, createSession, EFFECTS, ensurePowerUps, setPowerUps, waitForToken } from "../widget/powerups.js";

const reply = (data: unknown, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => data });

describe("powerups", () => {
  it("waits for the streamer to approve the code", async () => {
    let calls = 0;
    const http = async () => (++calls < 3 ? reply({ message: "authorization_pending" }, false) : reply({ access_token: "a" }));
    const token = await waitForToken({ expires_in: 60, interval: 5, device_code: "d" }, "id", http as any, async () => {});
    expect(token.access_token).toBe("a");
    expect(calls).toBe(3);
  });

  it("creates only the Power-ups that are missing", async () => {
    const titles: string[] = [];
    const http = async (_url: string, init: any) => {
      const body = JSON.parse(init.body);
      titles.push(body.title);
      return reply({ data: [{ id: `id-${titles.length}` }] });
    };
    const map = await ensurePowerUps(createApi("t", "id", http as any), "100", { old: "siren" });
    expect(titles).toHaveLength(Object.keys(EFFECTS).length - 1);
    expect(titles).not.toContain(EFFECTS.siren.title);
    expect(Object.values(map).sort()).toEqual(Object.keys(EFFECTS).sort());
    expect(titles.every((t) => t.length <= 45)).toBe(true);
  });

  it("shows and hides our Power-ups between rounds", async () => {
    const calls: string[] = [];
    const http = async (url: string, init: any) => {
      calls.push(`${init.method} ${url.split("?")[1]} ${init.body}`);
      return reply({ data: [] });
    };
    await setPowerUps(createApi("t", "id", http as any), "100", { p1: "megacap" }, false);
    expect(calls).toEqual(['PATCH broadcaster_id=100&id=p1 {"is_enabled":false}']);
  });

  it("subscribes on welcome and passes on our redemptions only", async () => {
    let socket: any;
    class FakeSocket {
      constructor() {
        socket = this;
      }
      close() {}
    }
    const calls: any[] = [];
    const got: unknown[] = [];
    connectEvents((async (path: string, body: any) => calls.push({ path, body })) as any, "100", { p1: "jolt" }, (...e: unknown[]) => got.push(e), FakeSocket as any);
    const send = (type: string, payload: unknown) => socket.onmessage({ data: JSON.stringify({ metadata: { message_type: type }, payload }) });
    await send("session_welcome", { session: { id: "s" } });
    await send("notification", { event: { custom_power_up: { id: "other" } } });
    await send("notification", { event: { user_id: "7", custom_power_up: { id: "p1", bits: 250 } } });
    expect(calls[0].body.transport.session_id).toBe("s");
    expect(got).toEqual([["jolt", "7", 250]]);
  });

  it("does not make again a Power-up the streamer deleted, and keeps going past it", async () => {
    const calls: string[] = [];
    const http = async (url: string) => {
      calls.push(url.split("id=").pop()!);
      return url.endsWith("id=gone") ? reply({ message: "Not Found" }, false, 404) : reply({ data: [] });
    };
    const map: Record<string, string> = { gone: "siren", p2: "megacap" };
    const deleted = await setPowerUps(createApi("t", "id", http as any), "100", map, true);
    expect(deleted).toEqual(["siren"]);
    expect(calls).toEqual(["gone", "p2"]);
    expect(map).toEqual({ p2: "megacap" });
    const titles: string[] = [];
    const make = async (_url: string, init: any) => {
      titles.push(JSON.parse(init.body).title);
      return reply({ data: [{ id: `id-${titles.length}` }] });
    };
    await ensurePowerUps(createApi("t", "id", make as any), "100", map, deleted);
    expect(titles).not.toContain(EFFECTS.siren.title);
    expect(titles).toHaveLength(Object.keys(EFFECTS).length - 2);
  });

  it("renews the sign-in before it expires and once on a 401, saving each new refresh token", async () => {
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const saved: string[] = [];
    let n = 0;
    const seen: string[] = [];
    const http = async (url: string, init: any) => {
      if (url.includes("oauth2/token")) {
        n += 1;
        return reply({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 14400 });
      }
      const auth = init.headers.Authorization;
      seen.push(auth);
      return auth === "Bearer a0" && seen.length === 1 ? reply({ message: "Invalid OAuth token" }, false, 401) : reply({ data: [] });
    };
    const api = createSession(
      { access_token: "a0", refresh_token: "r0", expires_in: 14400 },
      { saveRefresh: (t) => saved.push(t), http: http as any, timer: ((fn: () => void, ms: number) => timers.push({ fn, ms })) as any },
    );
    expect(timers[0].ms).toBe((14400 - 300) * 1000);
    await api("users");
    expect(seen).toEqual(["Bearer a0", "Bearer a1"]);
    timers[0].fn();
    await new Promise((r) => setTimeout(r, 0));
    await api("users");
    expect(seen.at(-1)).toBe("Bearer a2");
    expect(saved).toEqual(["r0", "r1", "r2"]);
  });
  it("keeps one renewal timer after a 401 and stops cleanly", async () => {
    let next = 0;
    const live = new Map<number, () => void>();
    const timer = ((fn: () => void) => {
      next += 1;
      live.set(next, fn);
      return next;
    }) as any;
    const clear = ((id: number) => live.delete(id)) as any;
    let first = true;
    const http = async (url: string) => {
      if (url.includes("oauth2/token")) return reply({ access_token: "a1", refresh_token: "r1", expires_in: 14400 });
      if (first) {
        first = false;
        return reply({ message: "Invalid OAuth token" }, false, 401);
      }
      return reply({ data: [] });
    };
    const api = createSession({ access_token: "a0", refresh_token: "r0", expires_in: 14400 }, { http: http as any, timer, clear });
    await api("users");
    expect(live.size).toBe(1);
    api.stop();
    expect(live.size).toBe(0);
  });

  it("reports a failed resubscribe and stops reconnecting once closed", async () => {
    const sockets: any[] = [];
    class FakeSocket {
      closed = false;
      onmessage: any;
      onclose: any;
      constructor() {
        sockets.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    const errors: unknown[] = [];
    const api = (async () => {
      throw new Error("subscription refused");
    }) as any;
    const events = connectEvents(api, "100", {}, () => {}, FakeSocket as any, (e: unknown) => errors.push(e));
    await sockets[0].onmessage({ data: JSON.stringify({ metadata: { message_type: "session_welcome" }, payload: { session: { id: "s" } } }) });
    expect((errors[0] as Error).message).toBe("subscription refused");
    events.close();
    expect(sockets[0].closed).toBe(true);
    expect(sockets[0].onclose).toBe(null);
  });
});
