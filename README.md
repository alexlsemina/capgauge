# CapGauge

A lie-detector style gauge for your Twitch stream that **your chat moves by voting**. Viewers type `!cap`, `!sus` or `!nocap` and the needle swings. It's a chat vote game, not a real lie detector.

![CapGauge in OBS](screenshot.png)

One HTML file runs in an OBS Browser Source on your own computer. It needs no account with us, no server and no subscription. It's free under the MIT license.

## Set it up in OBS

1. Download `capgauge.html` from the [latest release](https://github.com/alexlsemina/capgauge/releases/latest), or build it yourself (below). Keep it somewhere it will stay.
2. In OBS: **Sources > + > Browser**. Tick **Local file** and choose `capgauge.html`. Width 480, height 360.
3. Right-click the source > **Interact**. Type your channel name and press **Save**.
4. You or a mod type `!capstart` in chat to open a 60-second round (`!capstart 90` for 90 seconds).

The settings panel hides once a channel is saved. To see it again, open Interact and double-click the gauge.

## How a round works

- Chat votes with `!cap`, `!sus` and `!nocap`.
- A side wins by holding 75% for 5 seconds. If neither side does before time runs out, the verdict is SUS.
- Viewers can change their vote after a short wait (6 to 30 seconds, longer when more people vote).
- `!capstop` closes a round early. The session score carries over between rounds, and `!capreset` clears it.
- Countdown and verdict sounds can be turned off in the settings panel. To set their volume, tick **Control audio via OBS** in the source properties.

## Optional: Bits Power-ups

If your channel has Bits, press **Connect Twitch for Bits rewards** in the settings panel and enter the code shown at twitch.tv/activate. CapGauge adds seven Custom Power-ups to your channel (power votes, stamps, a siren). Viewers see them only while a round is open.

- Change their prices in your Twitch dashboard. To remove one, delete it there and CapGauge leaves it out.
- The Bits go to you under Twitch's Power-up terms. We take none.
- If OBS closes mid-round, the Power-ups stay visible until CapGauge opens again.
- If the gauge says **RECONNECT BITS** (for example after a month without streaming), open Interact, double-click the gauge and press Connect again. Power-ups you deleted stay deleted.

The sign-in uses Twitch's device login with the public client ID in `widget/powerups.js`. To use your own Twitch app, register one at dev.twitch.tv/console/apps as a **Public** client and change `CLIENT_ID`.

## Troubleshooting

- **Gauge says "TYPE !capstart":** no round is open. Only you and your mods can start one.
- **Votes do nothing:** check the channel name in the settings panel, then right-click the source > Properties > **Refresh cache of current page**.
- **Testing alone, no side ever wins:** one voter only moves the gauge to about 63% (or 38%). It takes a few viewers on the same side to reach 75%.
- **Gauge moves by itself:** no channel is saved yet, so it's playing its demo.
- **Score resets when you switch scenes:** in the source properties, untick **Shutdown source when not visible**.

Chat is read over Twitch's anonymous chat connection, which Twitch doesn't formally document. If Twitch closes it, chat voting stops working.

## Privacy

Everything runs in OBS on your computer. CapGauge reads your channel's public chat straight from Twitch. If you connect Bits rewards, your sign-in token and Power-up IDs stay in OBS's local storage, and the widget talks only to Twitch (id.twitch.tv, api.twitch.tv and Twitch's event connection). Nothing is sent to us.

## Build and test

```
npm install
npm test        # unit tests (Vitest)
npm run build   # writes dist/capgauge.html
```

The code in `widget/` is plain JavaScript modules with no dependencies. `scripts/build.mjs` joins them into one file because browsers won't load modules from `file://`.

## License

MIT. See [LICENSE](LICENSE). Made by [Padua Works](https://paduaworks.com). Not affiliated with or endorsed by Twitch or OBS.
