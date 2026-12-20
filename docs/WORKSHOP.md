# Writing a workshop bench

[Workshop plan](IMPLEMENTATION.md#workshop-plan) · [Roadmap](ROADMAP.md) · [Future machines](FUTURE-MACHINES.md)

**A bench is one file that answers one question.** It exports a [`Bench`](../src/sim/workshop/types.ts) object. The [workshop page](../src/workshop.tsx), the command line and the tests all read that object. Use the [centrifugal pump](../src/sim/workshop/benches/centrifugal-pump.ts) as the reference.

## Where things go

| File | Contents |
| --- | --- |
| `src/sim/workshop/benches/<id>.ts` | The bench and its exported pure model functions |
| `src/sim/workshop/slices/<slice>.ts` | The ordered list of benches in one slice |
| `src/scene/workshop/models/<id>.ts` | Optional Three.js assembly and motion for this bench |
| `tests/workshop-<slice>.test.ts` | `verifyBench` for each bench, then reference values |

Add the bench to an existing slice, or register a new slice in `benchGroups` in [the registry](../src/sim/workshop/index.ts). A new slice’s filename, named export and group key must agree. The [shared library](NAVIGATION.md) builds its [search index](IMPLEMENTATION.md#workshop-loading) from these groups. Choose an ID distinct from all existing presets and benches. Registering a bench once makes its title and question searchable from both **Machines** and **Experiments**. Set `related` to a 3D preset ID or `companion` to another bench ID to place related questions together. The [solver API](SOLVER.md) also lists the new bench. Keep the reading names unique within a result and the existing names and units stable.

A bench imports only from `../types`, `../shapes` and the existing solvers under `src/sim`. It never imports React, Three.js or the DOM, and it leaves the solvers it calls unchanged.

## The model

- **Use SI inside the model.** Put the unit in the name when it is not SI, as in `lift_m`, `flow_L_s` or `speed_rpm`. Convert at the controls and readings.
- **Export the pure functions.** Tests call them with values outside the slider range, such as zero speed or twice the rated flow.
- **Stay finite everywhere.** Each control is taken to both ends of its range. Handle standstill, zero flow and reversed direction without dividing by zero.
- **Label the origin of every number.** Constants are either derived, cited with a link, or named as assumed. Never reconstruct a published table from memory. Fetch it and record the URL, or leave the comparison out and say so in `limits`.
- **Build on the existing solvers** where the roadmap asks for it. `evaluate` in [`bench.ts`](../src/sim/bench.ts) covers every preset. [`water.ts`](../src/sim/water.ts) has IAPWS-IF97 water and steam.

## Controls, readings and plots

- **Controls** use `control(key, label, value, min, max, unit, step)` and `choice(key, label, options)`. Every value, including the default, must sit on the step grid from `min`. Use 4 to 9 controls in two or three titled sections. Keys are short lower-case words and never `v` or `embed`.
- **Readings** number 6 to 14. Lead with the answer to the bench's question. Set `digits` so the value shows three or four significant figures.
- **Plots** number one to three. Every line of a plot shares one x grid of at least 41 points. Clamp a curve instead of returning a non-finite value. Use `marker` for the current operating point.
- **Keep plot labels short.** The legend wraps onto a second row when it has to, and each extra row pushes the page down. Labels become CSV column headers, so they cannot contain a comma.
- **`warning`** names an operating condition, such as stall or no delivery. Leave it undefined otherwise.

## Physics checks

**The first check is the survey's or roadmap's own check, in its words.** Add two to five more. A check compares two independent routes to the same quantity: a closed form against an integral, input against output plus losses, or a mirrored case against its original. Report both numbers in `detail`.

Every check must pass at the defaults and with each control at either end of its range. A check that only holds for some settings should say so and evaluate the model at its own fixed inputs.

## The cross-section

`draw(p, phase)` returns shapes in scene coordinates: x to the right, y up, visible from −100 to 100 and −60 to 60. Use the helpers in [`shapes.ts`](../src/sim/workshop/shapes.ts).

- **Loop seamlessly.** `phase` runs from 0 to 1. Multiply it by a whole number of turns so the last frame meets the first.
- **Respond to the controls.** Geometry, speed and arrows change with the settings. Something visible should stop when the machine stalls.
- **Use tones for meaning.** `metal` and `dark` for parts, `accent` for the moving element, `fluid`, `gas`, `hot` and `cool` for working media, `force` for arrows, `field` for magnetic flux, `good` for an open or healthy state and `muted` for labels.
- **Label sparingly.** Use text of size 4 to 6 for three to eight labels. Keep them clear of each other and inside the frame. Stay under about 300 shapes.

## Optional 3D view

Start with the [axial piston pump](../src/scene/workshop/models/swashplate-pump.ts) for a mechanism or the [boiler](../src/scene/workshop/models/boiler-storage.ts) for a time history. The [3D report](3D-FEASIBILITY.md) links to each example and its implementation.

1. Add the ID to [`workshopModels`](../src/sim/workshop/link.ts) and create the matching module under `src/scene/workshop/models/`. Reserve the key `view` on dual-view benches. The [viewer](../src/benchModel.tsx) imports the default [`Build`](../src/scene/workshop/scene.ts) function only when the model opens.
2. Import calculations from the bench. Read the same parameters and phase as the diagram. Derive motion from the current phase so that scrubbing and reversing work while paused. For a transient, sample the solver history on its own time grid.
3. Use the [assembly helpers](../src/scene/workshop/assembly.ts) for moving joints, part labels, covers and guides. Set a camera direction and detail point. Include any extreme positions between framing samples in `envelope`. Identify magnified motion in the caption.
4. Leave camera interaction, playback, resizing and disposal to the viewer. Verify that a copy of the link or an embed opens with the same settings and view. Keep the diagram usable on devices without WebGL 2.

## Verify

```sh
npx tsx --test tests/workshop-<slice>.test.ts
npm run --silent bench -- point <id>
npm run --silent bench -- sweep <id> plot=2
npx tsx tests/workshop.ts --only=<id>,<id> --shots=/tmp/shots
```

The last command opens each bench in Chrome, plays and scrubs the cross-section, moves a control and saves a screenshot. Look at the screenshot. Check the label positions and make sure changing a control changes the drawing.

For a 3D addition, check the geometry at each control limit, compare motion with the numerical model and inspect the browser captures. Substitute the new ID for `swashplate-pump` or omit `--only` to run every Workshop model.

```sh
MODEL_EDGES=1 node --import tsx --test tests/workshop3d.test.ts
node --import tsx --test tests/workshopMotion.test.ts
npm run build
npm run test:workshop3d -- --dist --subpath --detailed --only=swashplate-pump --shots=output/models
```

In `tests/workshop-<slice>.test.ts`, call `verifyBench(bench)` from [`workshopHarness.ts`](../tests/workshopHarness.ts) for each bench. Then add at least four assertions per bench against values you can derive by hand, with the derivation in a comment.
