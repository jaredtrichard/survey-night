# Survey Night

This is **Survey Night**, not Family Feud / Family Beach Feud.

This repo is the playable game. GitHub Pages: https://jaredtrichard.github.io/survey-night/

Living-room play is **four devices**, one role each, all in the same house. Nobody types or shares a code.

## Open the four views

Open the hub. Open TV on the computer, host on a phone, team login on two phones.

Then:

1. **TV board** on the computer (HDMI if you want) — [`survey-night/tv.html`](survey-night/tv.html). That screen shows large shareable **host** and **team-login** links to send to the phones. Sound is on by default and only adjustable in Settings. A normal click on the board (or Settings) unlocks the TV speaker. Host and team phones stay silent.
2. **Host** on a phone — open the host URL from the TV. Start the seeded game (or draw from the bank).
3. **Team login** on two phones — open the one team-login URL from the TV. First phone is team 1, second is team 2. Each team types its name on that phone. Name and buzzer stay on that device.

On the published site those are:

- https://jaredtrichard.github.io/survey-night/survey-night/tv.html
- https://jaredtrichard.github.io/survey-night/survey-night/host.html
- https://jaredtrichard.github.io/survey-night/survey-night/buzzer.html

The repo-root page redirects to the hub. The hub is [`survey-night/index.html`](survey-night/index.html).

TV, host, and both team phones join this house automatically. Devices stay in sync (scores, reveals, strikes, face-off winner, fast money, team names). The host is the authority. A public MQTT WebSocket relay carries the house; nobody has to run a local server.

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
