// Reads a channel's public chat without a login ("justinfan" connection).
// Twitch does not document anonymous reading, so a paid release should move to
// the EventSub channel.chat.message topic with the streamer's own token.

export function normalizeChannel(value) {
  const name = (value ?? "").trim().replace(/^#/, "").toLowerCase();
  return /^[a-z0-9_]{1,25}$/.test(name) ? name : null;
}

/** Returns { user, text, isModerator } for a chat message, otherwise null. */
export function parsePrivmsg(line) {
  const match = /^(?:@(\S+) )?:([^!\s]+)!\S+ PRIVMSG #\S+ :(.*)$/.exec(line);
  if (!match) return null;
  const tags = new Map(
    (match[1] ?? "").split(";").filter(Boolean).map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  const badges = tags.get("badges") ?? "";
  return {
    user: tags.get("user-id") || match[2],
    text: match[3],
    isModerator: tags.get("mod") === "1" || /(^|,)broadcaster\//.test(badges),
  };
}

export function connectChat(channel, { onMessage, onStatus, Socket = globalThis.WebSocket }) {
  let socket;
  let retryMs = 1000;
  let timer;
  let closed = false;

  function open() {
    socket = new Socket("wss://irc-ws.chat.twitch.tv:443");
    socket.onopen = () => {
      socket.send("CAP REQ :twitch.tv/tags");
      socket.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      socket.send(`JOIN #${channel}`);
    };
    socket.onmessage = (event) => {
      for (const line of String(event.data).split("\r\n")) {
        if (!line) continue;
        // Chat first, so a viewer's text can never be read as a server command.
        const message = parsePrivmsg(line);
        if (message) {
          onMessage(message);
        } else if (line.startsWith("PING")) {
          socket.send(line.replace("PING", "PONG"));
        } else if (/^(:\S+ )?RECONNECT/.test(line)) {
          socket.close();
        } else if (/ (366|ROOMSTATE) /.test(line)) {
          retryMs = 1000;
          onStatus?.("joined");
        }
      }
    };
    socket.onclose = () => {
      if (closed) return;
      onStatus?.("reconnecting");
      timer = setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, 30000);
    };
  }

  open();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      socket.close();
    },
  };
}
