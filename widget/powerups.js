// Standalone edition only: the streamer's own Twitch Custom Power-ups drive the
// gauge. Everything runs in the OBS page; no server of ours is involved.
// Uses Twitch's device login for public clients, so there is no client secret.

/** "CapGauge Overlay" at dev.twitch.tv/console/apps. A Public client ID is not a secret. */
export const CLIENT_ID = "jurfac5dncz38uonz3rydt2q318ge8";
const SCOPE = "channel:manage:power_ups";

export const EFFECTS = {
  powercap: { title: "CapGauge: Power vote CAP", bits: 10 },
  powernocap: { title: "CapGauge: Power vote NO CAP", bits: 10 },
  megacap: { title: "CapGauge: Mega vote CAP", bits: 100 },
  meganocap: { title: "CapGauge: Mega vote NO CAP", bits: 100 },
  bigcap: { title: "CapGauge: Stamp BIG CAP", bits: 25 },
  truth: { title: "CapGauge: Stamp NO CAP", bits: 25 },
  siren: { title: "CapGauge: Copium siren", bits: 100 },
};

async function form(url, body, http) {
  const response = await http(url, { method: "POST", body: new URLSearchParams(body) });
  return { ok: response.ok, data: await response.json() };
}

export function startLogin(clientId = CLIENT_ID, http = fetch) {
  return form("https://id.twitch.tv/oauth2/device", { client_id: clientId, scopes: SCOPE }, http).then((r) => {
    if (!r.ok) throw new Error(r.data.message ?? "Twitch refused the sign-in request");
    return r.data;
  });
}

/** Waits for the streamer to type the code on twitch.tv/activate. */
export async function waitForToken(login, clientId = CLIENT_ID, http = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let waited = 0; waited < login.expires_in; waited += login.interval || 5) {
    await sleep((login.interval || 5) * 1000);
    const { ok, data } = await form(
      "https://id.twitch.tv/oauth2/token",
      { client_id: clientId, scopes: SCOPE, device_code: login.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
      http,
    );
    if (ok) return data;
    if (data.message !== "authorization_pending") throw new Error(data.message);
  }
  throw new Error("The code expired. Try again.");
}

/** Refresh tokens work once, so the new one must be saved every time. */
export async function refreshToken(token, clientId = CLIENT_ID, http = fetch) {
  const { ok, data } = await form(
    "https://id.twitch.tv/oauth2/token",
    { client_id: clientId, grant_type: "refresh_token", refresh_token: token },
    http,
  );
  if (!ok) throw new Error("Sign in to Twitch again");
  return data;
}

export function createApi(accessToken, clientId = CLIENT_ID, http = fetch) {
  return async (path, body, method = body ? "POST" : "GET") => {
    const response = await http(`https://api.twitch.tv/helix/${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, "Client-Id": clientId, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = response.status === 204 ? {} : await response.json();
    if (!response.ok) throw Object.assign(new Error(data.message ?? `Twitch error ${response.status}`), { status: response.status });
    return data;
  };
}

/**
 * Keeps a signed-in session going for a whole stream: the access token is renewed
 * five minutes before it expires, and once more on a 401. Each renewal saves the
 * new one-time refresh token through saveRefresh.
 */
export function createSession(tokens, { saveRefresh, onError = () => {}, clientId = CLIENT_ID, http = fetch, timer = setTimeout } = {}) {
  let current;
  let refresh;
  let renewing = null;
  function use(next) {
    refresh = next.refresh_token;
    saveRefresh?.(refresh);
    current = createApi(next.access_token, clientId, http);
    if (next.expires_in) timer(() => renew().catch(onError), Math.max(60, next.expires_in - 300) * 1000);
  }
  function renew() {
    renewing ??= refreshToken(refresh, clientId, http)
      .then(use)
      .finally(() => (renewing = null));
    return renewing;
  }
  use(tokens);
  return async (...args) => {
    try {
      return await current(...args);
    } catch (error) {
      if (error.status !== 401) throw error;
      await renew();
      return current(...args);
    }
  };
}

/**
 * Creates the Power-ups that do not exist yet. saved maps Power-up id to effect.
 * Effects in removed were deleted by the streamer in Twitch and stay deleted.
 */
export async function ensurePowerUps(api, broadcasterId, saved = {}, removed = []) {
  const have = new Set([...Object.values(saved), ...removed]);
  const map = { ...saved };
  for (const [effect, { title, bits }] of Object.entries(EFFECTS)) {
    if (have.has(effect)) continue;
    const { data } = await api(`bits/custom_power_ups?broadcaster_id=${broadcasterId}`, { title, bits });
    map[data[0].id] = effect;
  }
  return map;
}

/**
 * Shows or hides our Power-ups for viewers, so nobody pays between rounds.
 * A Power-up the streamer deleted in Twitch (404) is dropped from map and its
 * effect returned, so it is not made again; the others still change.
 */
export async function setPowerUps(api, broadcasterId, map, enabled) {
  const deleted = [];
  for (const [id, effect] of Object.entries(map)) {
    try {
      await api(`bits/custom_power_ups?broadcaster_id=${broadcasterId}&id=${id}`, { is_enabled: enabled }, "PATCH");
    } catch (error) {
      if (error.status !== 404) throw error;
      delete map[id];
      deleted.push(effect);
    }
  }
  return deleted;
}

export function connectEvents(api, broadcasterId, map, onEffect, Socket = WebSocket) {
  let socket;
  function open(url, subscribe) {
    const next = new Socket(url);
    next.onmessage = async (event) => {
      const { metadata, payload } = JSON.parse(event.data);
      if (metadata.message_type === "session_welcome") {
        if (socket && socket !== next) {
          socket.onclose = null;
          socket.close();
        }
        socket = next;
        if (subscribe) {
          await api("eventsub/subscriptions", {
            type: "channel.custom_power_up_redemption.add",
            version: "1",
            condition: { broadcaster_user_id: broadcasterId },
            transport: { method: "websocket", session_id: payload.session.id },
          });
        }
      } else if (metadata.message_type === "session_reconnect") {
        // Subscriptions move with the session.
        open(payload.session.reconnect_url, false);
      } else if (metadata.message_type === "notification") {
        const effect = map[payload.event.custom_power_up?.id];
        // The streamer can reprice a Power-up, so the vote weight follows what it costs now.
        if (effect) onEffect(effect, payload.event.user_id, payload.event.custom_power_up.bits ?? EFFECTS[effect]?.bits);
      }
    };
    next.onclose = () => setTimeout(() => open("wss://eventsub.wss.twitch.tv/ws", true), 5000);
  }
  open("wss://eventsub.wss.twitch.tv/ws", true);
}
