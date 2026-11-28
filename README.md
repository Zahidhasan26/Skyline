# Skyline

A 3D grappling stealth-action game for the browser, built with **three.js**.

The city fell to the giants and was abandoned. You still have your grapple lines.
Swing between skyscrapers, stay out of the giants' sight, and bring them down by
striking the glowing core on their backs.

![Skyline gameplay](docs/screenshot.jpg)

**Play:** https://zahidhasan26.github.io/Skyline/ (works on phone and desktop)

## How to play

| Action | Phone | Desktop |
| --- | --- | --- |
| Run through the streets | Swipe | Arrow keys / WASD |
| Grapple over the rooftops (uses gas) | Tap a spot | Click a spot |
| Grapple-strike a giant | Tap the giant | Click the giant |
| Look around | Tilt the phone | Move the mouse |
| Pause | II button | Esc / P |

- **One hit and you're dead.** Touch a giant from the front or get caught in its
  red vision cone, and the run ends.
- Giants only die when you hit the **glowing core on their back**.
- You can't be caught while you're in the air.
- **Gas** runs out as you grapple. Grab the glowing canisters to refill.
- Three kills fill **Surge**: faster running, free grapples and one frontal-kill shield.
- Objectives rotate every level, and each level is harder than the last:
  - **Extraction**: reach the flare across the city.
  - **Purge**: bring down every giant.
  - **Hold the gate**: keep giants from breaching the gate until time runs out.
- Scores go on a local leaderboard, and you can share a score card image of your run.

## Features

- Procedurally generated city maze (recursive backtracker, braided into loops)
- Real-time 3D: lit skyscrapers with procedural window textures, dusk lighting,
  shadows, fog and bloom glow
- Giant AI with patrol, chase and gate-march states, plus vision cones clipped
  against buildings
- Grapple physics with arcing flights and cables anchored to nearby rooftops
- Gyroscope camera tilt on phones
- Synthesized sound effects (no audio files)
- Shareable score card generated from the last frame of your run
- No build step, no frameworks beyond three.js, and it runs offline

<img src="docs/screenshot-mobile.jpg" alt="Skyline on a phone" width="260" />

## Run locally

Any static file server works. ES modules don't load from `file://`.

```bash
git clone https://github.com/Zahidhasan26/Skyline.git
cd Skyline
python3 -m http.server 8080
# open http://localhost:8080
```

Run the headless gameplay logic tests (Node 18+):

```bash
npm test
```

## Project structure

```
index.html          Page shell: canvas, HUD and menu screens
css/style.css       HUD and menu styling
js/main.js          Boot, fixed-timestep game loop, wiring
js/config.js        All tuning numbers and the level difficulty curve
js/maze.js          City generation, BFS pathfinding, line of sight
js/player.js        Street running and grapple flight
js/giant.js         Giant AI state machine and vision
js/game.js          Rules: objectives, combat, pickups, scoring
js/render.js        three.js scene, models, effects, camera
js/ui.js            HUD, screens, leaderboard, score card
js/input.js         Touch, mouse and keyboard
js/tilt.js          Gyroscope / mouse camera tilt
js/audio.js         WebAudio sound effects
js/vendor/          three.js r187 bundled as one ES module (MIT)
test/sim.test.js    Headless logic tests
```

Game logic (`game.js`, `player.js`, `giant.js`, `maze.js`) has no DOM or
three.js code in it, which is why it can be tested in Node.

## Tech

JavaScript (ES modules) · three.js · WebGL · Canvas 2D (procedural textures) ·
WebAudio · DeviceOrientation API · Web Share API · localStorage

## Credits

Game design, direction and gameplay by **Zahid Hasan**
([GitHub](https://github.com/zahidhasan26) · [Portfolio](https://zahidhasan26.github.io)).
Built with AI-assisted development (Claude).
3D engine: [three.js](https://threejs.org) (MIT).
