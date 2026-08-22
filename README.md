# Survey Night

This is **Survey Night**, not Family Feud / Family Beach Feud.

This repo is the playable game. GitHub Pages: https://jaredtrichard.github.io/survey-night/

Living-room play is **four devices on the same Wi-Fi**, one role each. Two tabs on one computer are not that setup.

## Room code

Open the hub and use the room code it shows (or type one and press **Use this room**).

Same-origin GitHub Pages links (from the hub, or add `?room=ABCD` yourself):

| Device | Who | URL |
| --- | --- | --- |
| TV computer | Room screen + speaker | `survey-night/tv.html?room=ABCD` |
| Host phone | Only controlling host | `survey-night/host.html?room=ABCD` |
| Left family phone | That family’s name + buzzer | `survey-night/buzzer.html?room=ABCD&team=left` |
| Right family phone | The other family’s name + buzzer | `survey-night/buzzer.html?room=ABCD&team=right` |

On the published site those are:

- https://jaredtrichard.github.io/survey-night/survey-night/tv.html?room=ABCD
- https://jaredtrichard.github.io/survey-night/survey-night/host.html?room=ABCD
- https://jaredtrichard.github.io/survey-night/survey-night/buzzer.html?room=ABCD&team=left
- https://jaredtrichard.github.io/survey-night/survey-night/buzzer.html?room=ABCD&team=right

The repo-root page redirects to the hub. The hub is [`survey-night/index.html`](survey-night/index.html).

Devices stay in sync over the room code (scores, reveals, strikes, face-off winner, fast money, family names). The host is the authority. A public MQTT WebSocket relay carries the room; nobody has to run a local server.

## Open the four views

1. TV board on the computer (HDMI if you want). Tap **Tap to enable TV sound** once — that gesture unlocks Web Audio so reveal dings and strike buzzes play from the TV. Host and buzzer phones stay silent.
2. Host on a phone. Start the seeded game (or draw from the bank).
3. Left and Right family phones. Each family types its name on its own phone. The name shows on the TV and host. During face-off, that same phone is their buzzer.

Keyboard buzzers on the TV (or host) also work: **left Control or left Shift** buzzes Left; **right Control or right Shift** buzzes Right.

## Settings

- TV sound on/off (TV is the room speaker)
- New game / reset asks for confirmation first (on by default)

## One host

The first host in the room is the host. Extra host phones stay out and cannot start over a live match.

## Play

Face-off, then steal after strikes, scoring rounds, then fast money.

One reveal attempt per turn. After a correct answer while a team is playing, the host taps **Next guess** before the next reveal. A strike or the steal opening allows the next guess. Host undo takes back the last reveal or strike.

Tones are original Web Audio. This game does not play show theme songs or sampled buzzers.
