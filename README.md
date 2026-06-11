# SPAN — Bridge Engineering Simulator

A 3D physics-based bridge building game. Draw a bridge member by member, pick
your materials, then send real traffic across it and watch the structural
simulation decide whether your design stands or ends up in the river.

![Crossing](docs/screenshot-crossing.png)

## Play

No build step. Serve the folder over HTTP and open it:

```bash
npm start            # http://localhost:8123
# or: python3 -m http.server 8123
```

(ES modules require HTTP — opening `index.html` directly from disk won't work.)

## How it works

**Draw.** Left-click and drag between grid points to place structural members.
Gold rings are foundation anchors. Right-drag pans, the wheel zooms.

**Materials.** Each behaves like the real thing:

| Material | Strength | Character |
|---|---|---|
| Road Deck | 195 kN tension | The only surface vehicles drive on. Heavy. |
| Wood | 155 / 135 kN | Cheap, light, flexes. Short trusses. |
| Steel | 480 / 420 kN | Strong both ways. Long spans. Expensive. |
| Concrete | 70 / **750** kN | Crushproof piers and towers — but brittle in tension. |
| Cable | 380 kN / — | Tension only; goes slack instead of pushing. Suspension bridges. |

**Test.** Hit ▶ TEST. The structure settles under its own weight, then traffic
rolls: pickups, cars, and a 9-tonne semi, sometimes as a convoy. Toggle the
stress view (<kbd>S</kbd>) to see live member forces — green is calm, red is
about to fail in tension, blue is deep compression. Members that exceed their
capacity snap, dangle, and take the rest of your design with them.

![Stress view](docs/screenshot-stress.png)

**Six levels.** A 14 m creek, a wider gap, an uphill crossing, a gorge with a
rock spire to anchor on, a three-vehicle convoy, and a 34 m chasm that wants a
real suspension bridge. Budgets are tight; best costs are tracked.

## Engineering under the hood

- **XPBD structural solver** (`src/physics.js`): members are compliance-based
  distance constraints between point masses (8 substeps × 12 iterations at
  60 Hz). Each material has a real axial stiffness *EA*, and the solver's
  accumulated impulse λ recovers true member force (F = λ/dt²), so failure is
  judged in kilonewtons against tensile/compressive capacity — not by hacky
  strain thresholds. Cables are unilateral constraints (no pushing).
- **Vehicles** are rigid Verlet clusters with suspension constraints and
  velocity-controlled driven wheels that collide with road segments and
  terrain.
- **The structure is 2D** (like the genre classics); the renderer extrudes it
  into full 3D — road decks are full-width slabs, structural members become
  paired side trusses with cross-bracing that vehicles drive between.
- **Everything is procedural**: terrain from each level's elevation profile +
  value noise, canvas-generated asphalt/wood/concrete textures, sky dome
  shader, animated water, and synthesized WebAudio (engine hum, creaks under
  load, snapping members, splashes). No binary assets except vendored
  three.js.

## Development

```bash
npm test    # headless physics validation (no browser needed)
```

`test/sim-test.mjs` builds reference designs — a wood truss, a double-span
steel truss, a full suspension bridge — and asserts they carry their traffic
within budget, while under-built designs collapse. The sim core is pure JS
with no rendering dependencies, so it runs in Node.

```
src/physics.js      XPBD truss solver, wheels, terrain, breakage
src/materials.js    material properties (cost, density, EA, capacities)
src/bridge.js       the player's design: editing, validation, serialization
src/vehicles.js     vehicle bodies, suspension, drive
src/levels.js       terrain profiles, anchors, budgets, traffic
src/environment.js  terrain/water/sky/vegetation rendering
src/meshes.js       member/joint/vehicle visuals, particles
src/main.js         game controller (modes, input, camera, win/fail)
src/ui.js, audio.js HUD and procedural sound
```
