# Survey Night

This is **Survey Night**, not Family Feud / Family Beach Feud.

This repo is the playable game. Play locally from [`survey-night/`](survey-night/) (TV board + host phone).

## Open both views

Keep the TV board and host on the **same origin**. Two tabs in one browser is enough.

- **TV board** — [`survey-night/tv.html`](survey-night/tv.html) on the room screen
- **Host phone** — [`survey-night/host.html`](survey-night/host.html) on a phone

[`survey-night/index.html`](survey-night/index.html) is the hub. The repo-root [`index.html`](index.html) redirects there.

Opening the files directly (`file://`) often works. If it feels awkward, any local static server is fine — no backend. From the repo root:

```bash
python3 -m http.server
```

Then open the hub (or the two views above) on that origin.

## Settings

- Sound on/off
- On the TV board, a control that unlocks/arms Web Audio so the room speaker can play
- Host stays silent; the TV is the room speaker
- New game / reset asks for confirmation first (on by default)

## One host

The first host tab is the host. Extra host tabs stay out and cannot start over a live match.

## Play

Face-off, then steal after strikes, scoring rounds, then fast money. Host undo takes back the last reveal or strike.
