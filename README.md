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
rolls. Toggle the stress view (<kbd>S</kbd>) to see live member forces — green
is calm, red is about to fail in tension, blue is deep compression. Members
that exceed their capacity snap, dangle, and take the rest of your design with
them.

![Stress view](docs/screenshot-stress.png)

**Traffic** is modeled on real production vehicles — dimensions, wheelbases,
masses and wheel sizes match their road-going counterparts:

- **Sedan** — mid-size (Camry-class): 4.88 m, 2.82 m wheelbase, 1.6 t
- **Pickup** — full-size (F-150-class): 5.89 m, 3.68 m wheelbase, 2.45 t
- **Semi** — Class-8 tractor (Cascadia-class) pulling a 28 ft dry van, 9.5 t
  combined. The rig is **articulated in the physics**: tractor and trailer are
  separate rigid bodies joined at a kingpin pivot, so the trailer pitches
  independently over sagging decks and can jackknife if your bridge folds.

![Semi](docs/screenshot-semi.png)

**Six levels.** A 14 m creek, a wider gap, an uphill crossing, a gorge with a
rock spire to anchor on, a three-vehicle convoy, and a 34 m chasm that wants a
real suspension bridge. Budgets are tight; best costs are tracked.

**Sandbox.** Unlimited budget, your terrain: set the gap width (8–40 m), raise
or sink the far bank, drop in a central rock spire, raise back-cliffs with
high anchors for suspension experiments, and queue any mix of traffic.

![Sandbox](docs/screenshot-sandbox.png)

## Rendering

Photoreal-leaning and still fully procedural — no binary assets beyond
vendored three.js:

- Atmospheric-scattering sky (three.js `Sky`) with matched image-based
  lighting (PMREM environment) so PBR materials pick up real sky reflections
- Planar-reflective animated water (`Water`)
- Post-processing: GTAO ambient occlusion + subtle bloom through an
  MSAA HalfFloat pipeline, with ACES tone mapping
- Terrain with detail + normal maps, conforming asphalt approach roads,
  instanced pines/deciduous trees with per-instance color variation
- Vehicles with clearcoat paint, chrome, tinted glass, emissive lights, and
  canvas-textured wheels (alloy spokes, truck steel wheels, tire tread)
- Adaptive quality (High / Medium / Low) that steps down automatically on
  slow GPUs; cycle it manually from the top bar

## Engineering under the hood

- **XPBD structural solver** (`src/physics.js`): members are compliance-based
  distance constraints between point masses (8 substeps × 12 iterations at
  60 Hz). Each material has a real axial stiffness *EA*, and the solver's
  accumulated impulse λ recovers true member force (F = λ/dt²), so failure is
  judged in kilonewtons against tensile/compressive capacity — not by hacky
  strain thresholds. Cables are unilateral constraints (no pushing).
- **Vehicles** are rigid Verlet clusters with suspension constraints and
  velocity-controlled driven wheels (trailer axles free-roll) that collide
  with road segments and terrain.
- **The structure is 2D** (like the genre classics); the renderer extrudes it
  into full 3D — road decks are full-width slabs, structural members become
  paired side trusses with cross-bracing that vehicles drive between.

## Development

```bash
npm test    # headless physics validation (no browser needed)
```

`test/sim-test.mjs` builds reference designs — a wood truss, a double-span
steel truss, a full suspension bridge, a sandbox span — and asserts they carry
their traffic within budget, while under-built designs collapse. The sim core
is pure JS with no rendering dependencies, so it runs in Node.

```
src/physics.js      XPBD truss solver, wheels, terrain, breakage
src/materials.js    material properties (cost, density, EA, capacities)
src/bridge.js       the player's design: editing, validation, serialization
src/vehicles.js     vehicle bodies, articulation, suspension, drive
src/levels.js       terrain profiles, anchors, budgets, traffic, sandbox
src/environment.js  sky/IBL/terrain/water/vegetation rendering
src/meshes.js       member/joint/vehicle visuals, particles
src/main.js         game controller (modes, input, camera, post-FX, win/fail)
src/ui.js, audio.js HUD and procedural sound
```
