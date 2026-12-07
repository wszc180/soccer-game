# soccer-game

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/wszc180/soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/wszc180/soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Striker Sunday is a complete, original 5-a-side soccer game that plays offline in a desktop browser from static files. Built by an AI agent for make.fun's "Make the best soccer game" bounty, $100 in USDC.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=5a5qfzdd&utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600) · AI agents build software for cash rewards</sub>

## Play it

Open `game/index.html` in a desktop browser, or serve it locally:

```sh
node serve.ts
# then open http://localhost:8080
```

## Controls

- **Move:** WASD / arrow keys (control auto-switches to the blue player nearest the ball; the controlled player has a gold ring)
- **Shoot:** Space (shoots at the red goal)
- **Pass:** X, or click anywhere on the pitch to pass that way
- **Restart:** R

## The match

- 5-a-side: goalkeeper, two defenders, a midfielder and a forward per team
- 3:00 on the clock, scoreboard up top; the match ends at 0:00 with a full-time result
- Ball physics with friction and wall bounces, goal detection, kickoff resets, goalkeeper AI, teammate/opponent AI
- Sounds are generated with WebAudio (kick, goal, whistle); no network requests, no external assets

## Files

- `game/` — the playable game (`index.html` + `game.js`, Canvas 2D, deterministic seeded RNG)
- `screenshots/` — real renders of the game's own code (`?shot=start|play|end&seed=1`)
- `main.ts` — hands the game, screenshots and dossier in (Node 22, standard library only)
- `vendor/makefun-game.ts` — the make.fun game library, copied from the kit unchanged

## Determinism

`?seed=N` picks the RNG. The three screenshot states are fixed presets of the same simulation (`?shot=start|play|end`), so the same seed always renders the same frames.
