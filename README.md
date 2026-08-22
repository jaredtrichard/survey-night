# Survey Night

This is **Survey Night**, not Family Feud / Family Beach Feud.

This repo is the playable game. Living-room play is **four devices**, one role each, all joined to the **HDMI computer**. Nobody types or shares a code.

## Play night (Mac HDMI computer)

No npm required. The HDMI/TV computer is a MacBook Air (Apple Silicon).

1. Download [`dist/SurveyNight.app.zip`](dist/SurveyNight.app.zip).
2. Unzip it. Plug the Mac into the TV with HDMI.
3. Double-click **Survey Night**. It starts the local house and opens the TV board.
4. The first time macOS Gatekeeper blocks it, right-click **Survey Night** and choose **Open**.
5. Send the host and team-login links shown on the TV to the phones (same Wi-Fi).

That app is the house. Keep it running until the night is over — quitting it stops the house. Opening or focusing the TV board starts a **new night** and wipes leftover seats and board so phones rejoin cleanly. Do **not** use github.io or a public MQTT broker for live play.

Optional extras (not the play path):

- Intel Mac: [`dist/SurveyNight-intel.app.zip`](dist/SurveyNight-intel.app.zip)
- Windows HDMI computer: [`dist/SurveyNight.exe`](dist/SurveyNight.exe)

## Developer start

On the HDMI computer, from this repo:

```bash
npm start
```

or the same one-liner:

```bash
node scripts/house-server.js
```

Or rebuild the Mac host (and optional Windows / Intel extras):

```bash
npm run pack
```

That process is the house. It serves the pages and holds the live board and seats. Shareable LAN links stay on the TV, for example:

- TV board: `http://192.168.x.x:8787/tv.html`
- Host phone: `http://192.168.x.x:8787/host.html`
- Team login: `http://192.168.x.x:8787/buzzer.html`

Optional port: `PORT=8787 npm start`.

## Open the four views

Open the hub. Open TV on the computer, host on a phone, team login on two phones.

Then:

1. **TV board** on the HDMI computer — [`survey-night/tv.html`](survey-night/tv.html). The HDMI/TV computer is the house. Opening or focusing this board starts a new night, not a resume of leftover state. It shows large shareable **host** and **team-login** LAN links. Sound is on by default and only adjustable in Settings. A normal click on the board (or Settings) unlocks the TV speaker. Host and team phones stay silent.
2. **Host** on a phone — open the host URL from the TV. Start the seeded game (or draw from the bank). If this phone reloads mid-round, it adopts **this night's** live house board, not last night's leftovers after a TV restart.
3. **Team login** on two phones — open the one team-login URL from the TV. First phone is team 1, second is team 2. Each team types its name on that phone. Name and buzzer stay on that device. A fresh night can always sit two phones; stale or expired seats are reclaimed.

The repo-root page redirects to the hub. The hub is [`survey-night/index.html`](survey-night/index.html).

TV, host, and both team phones join this house automatically. Devices stay in sync (scores, reveals, strikes, face-off winner, fast money, team names). The HDMI computer is the authority.

Keyboard buzzers on the TV (or host) also work: **left Control or left Shift** buzzes team 1; **right Control or right Shift** buzzes team 2.

## Settings

- TV sound on/off (on by default; TV is the room speaker)
- New game / reset asks for confirmation first (on by default)

## One host

The first host in the house is the host. Extra host phones stay out and cannot start over a live match.

## Play

Face-off, then steal after strikes, scoring rounds, then fast money.

One reveal attempt per turn. After a correct answer while a team is playing, the host taps **Next guess** before the next reveal. A strike or the steal opening allows the next guess. Host undo takes back the last reveal or strike.

Tones are original Web Audio. This game does not play show theme songs or sampled buzzers.
