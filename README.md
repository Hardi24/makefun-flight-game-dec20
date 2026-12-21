# Ember Isles Rescue ✈🌋

A complete, original flight game that plays offline in a desktop browser from its own
static files — no build step, no network requests, no libraries. Built for make.fun's
best-flight-game bounty (20 Dec 2026).

One red bush plane, one volcanic archipelago at sunset, three crews waiting for dark.

## The three sorties

1. **Volcano Survey** — thread all 6 glowing survey rings around Ember Peak.
   Dead-centre passes pay a bonus.
2. **Beacon Rescue** — drop supply pods (SPACE) onto the 3 lit beacon pads where
   stranded crews are waiting. Pods drift with your speed and the crosswind, so lead
   the target and fly low.
3. **Crosswind Landing** — put her down on the Ember Strip runway: slow, aligned,
   gentle, flaps down, crabbing against an east crosswind.

Score, fuel and hull carry through the run. Stall the wing, scrape a hillside, ditch
in the sea, run the tanks dry or let the light fade and the sortie is scrubbed.
Land well and fuel/hull/time bonuses stack on top of the landing points.

## Controls

| Input | Action |
|---|---|
| W / S or mouse wheel | Throttle |
| ↑ ↓ or mouse up/down | Pitch (climb / descend) |
| ← → / A D or mouse left/right | Bank and turn |
| SPACE | Drop a supply pod (Sortie 2) |
| F | Flaps |
| C | Chase view / cockpit view |
| P | Pause |
| H | Help |
| M | Mute |
| R | Restart run |
| Enter / click | Take off / fly again |

## What's inside

- Software-projected 3D chase view on Canvas 2D: faceted volcanic islands with a lava
  crater and smoke, sunset sky with sun glitter on the sea, pine forests, sailboats,
  drifting clouds, a village strip with runway lights and PAPI lamps.
- The aircraft in frame with lit instruments: dashboard gauges (airspeed, altitude,
  attitude, vertical speed, fuel), throttle quadrant, flap/gear/stall lamps, plus HUD
  heading tape, speed and altitude tapes, fuel/hull bars, minimap and target arrow.
- Flight model with throttle discipline, bank-to-turn, energy bleed in climbs, stall,
  crosswind gusts, fuel burn and hull damage.
- Synthesized WebAudio: engine hum tracking throttle, propeller wash, mission chimes.
  No audio files.

Source is split by job under `game/src/`: `config.js` (tuning), `world.js` (the
archipelago), `flight.js` (physics + mission rules), `render.js` (projection, terrain,
plane, HUD), `input.js`, `audio.js`, `shots.js` (screenshot scenes), `main.js` (loop).

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or serve `game/` with any static file server, or open `game/index.html` directly.

`main.ts` (Node 22) is the make.fun hand-in program: it copies `game/` and
`screenshots/` to `/output` and writes the judge dossier with the vendored library in
`vendor/makefun-game.ts` (copied from the competition kit unchanged). Outside the
grader container: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## License

MIT — see [LICENSE](LICENSE).
