# Roadmap implementation plan

The four priority experiments and the electric drive follow-up from the [roadmap](ROADMAP.md) are implemented. Each uses the same solver in the browser and the [command line](../README.md#reproducible-runs). The existing free bench, bare preset URLs and saved JSON remain available.

## Try the experiments

Run `npm ci` and `npm run dev` from the project root. The examples below use Vite’s default port. If Vite chooses a different one, open the printed address and choose **Experiments**.

| Open locally | What to look for | Inspect the result |
| --- | --- | --- |
| [Firing patterns](http://localhost:5173/#i4?v=1&d=1&cut=3&compare=i4&b.cut=9&rpm=3600&angle=405&view=Cutaway&overlay=Studio) | Both runs average 40.81 N·m. Only A has an 89.39 N·m half-order component. Use the port temperatures to identify the cut cylinders. | [Cutaway](firing.jpg) · [Tests](../tests/experiment.test.ts) |
| [Engine balance](http://localhost:5173/#custom-inline-petrol-0-1.2.3.4?v=1&d=1&lab=balance&rpm=3600&angle=0) | The 1 → 2 → 3 → 4 crank has a 406.98 N·m primary rocking moment. Switch to 1 → 3 → 4 → 2 and compare the moment and torque plots. | [Vectors](balance.jpg) · [Forces](../tests/balance.test.ts) · [Flywheel](../tests/flywheel.test.ts) |
| [Road load](http://localhost:5173/#i4?v=1&d=1&lab=road&throttle=100&wall=175&ratio=5&grade=4) | Ratio 8 reaches 80 km/h in 6.04 s on the 4% grade. Try a fixed trip for equal distances. Pin B before changing A’s cooling. | [Pull](road.jpg) · [Work and replay](../tests/road.test.ts) |
| [Operating map](http://localhost:5173/#i4?v=1&d=1&lab=map&throttle=100&wall=175&ratio=5&grade=4&trip=300&at=4) | Inspect a warm drive at 4 s. Of 2,541 grid cells, 273 lack positive shaft output. Compare observations at speeds reserved for testing. | [Overlay](operating-map.jpg) · [Grid](../tests/maps.test.ts) · [CSV guide](MAPS.md) |
| [Field weakening](http://localhost:5173/#pmsm?v=1&d=1&lab=drive&rpm=8000&weakening=1&winding=25&overlay=Field) | At 8,000 rpm and 25 °C the PM motor retains 68.57 N·m. The q-only drive is open and shaft drag contributes −10.05 N·m. | [Current limits](drive.jpg) · [Tests](../tests/drive.test.ts) |

## Implementation order

1. **Firing patterns.** Start with the two-cut round trip. Use a pinned defaults snapshot, checked controls and a common operating-axis definition. Add an imposed shaft speed, a shared angle, separate torque and synthesis scales, a guided diagnosis with thermal evidence and portable results. Exercise direct links, history, custom engines, older files, keyboard and phone layouts.
2. **Engine balance.** Resolve reciprocating reactions and moments from crank phase, bank, mass and spacing. Verify the inline-four, inline-six and opposed layouts. Check work, period and slow-speed behavior before applying 720° flywheel ripple to displayed motion.
3. **Road load.** Keep the brake as the default load. Integrate the locked-gear rolling start with a work balance, speed limits, repeatable time-stamped inputs and an equal-distance comparison. Check all four [reference pulls](ROADMAP-CHECKS.md#a-rolling-start) to 1%.
4. **Operating maps.** Share the grid solver between the CLI and a cancelable worker. Preserve unavailable regions, overlay the drive, restore individual operating points and check measured data separately. Verify the 273 masked inline-four cells and cross-check motor, fan and marine predictions.
5. **Follow-up physics.** Use the roadmap’s first follow-up, equal-inductance PM field weakening. Check the voltage and current limits, losses and continuity through base speed. Keep illustrative geometry separate from the electrical model.

## Workshop plan

**What comes after the five experiments?** The [roadmap](ROADMAP.md#deeper-physics-in-priority-order) and the [future machine survey](FUTURE-MACHINES.md) list about 55 more experiments. Each is now a workshop bench, and three more close gaps the first four roadmap sections left open. Open the index at [`#lab`](http://localhost:5173/#lab).

A bench is one headless module in [`src/sim/workshop/benches`](../src/sim/workshop/benches). It declares its controls and returns readings, up to three plots, an animated cross-section and its own physics checks. The [browser page](../src/workshop.tsx), the [command line](../README.md#reproducible-runs) and the [tests](../tests/workshop.test.ts) all read that one object.

- **One [machine picker](../README.md#choose-a-machine) lists all 104 simulations.** The [search code](../src/sim/library.ts) combines the 36 presets with the 68 Workshop entries. The 55 benches with both views appear once each, including the three vessels. Preset links keep the pinned `d=1` defaults. Bench settings use `#lab/<id>?v=1&…` links.
- **The survey's first check becomes a live check.** It is evaluated at the current settings and shown beside the readings. The tests take each control to both ends of its range and require every check to pass.
- **Each bench has a diagram.** A [3D model](3D-FEASIBILITY.md) can also illustrate the same motion, forces and flows. Both views use the same solver, controls and playback position.

| Step | Benches | Status |
| --- | --- | --- |
| 1. Framework and first load | Link format, CLI commands, workshop page and browser test. [Centrifugal pump](http://localhost:5173/#lab/centrifugal-pump?v=1&speed=1440&valve=0.168) on the induction motor. | Done |
| 2. Pumps | [External gear](http://localhost:5173/#lab/gear-pump?v=1) · [axial piston](http://localhost:5173/#lab/swashplate-pump?v=1) · [peristaltic](http://localhost:5173/#lab/peristaltic-pump?v=1) · [Archimedes screw](http://localhost:5173/#lab/archimedes-screw?v=1) · [hydraulic ram](http://localhost:5173/#lab/hydraulic-ram?v=1) | Done |
| 3. Water and wind turbines | [Pelton](http://localhost:5173/#lab/pelton-wheel?v=1) · [cross-flow](http://localhost:5173/#lab/crossflow-turbine?v=1) · [Francis](http://localhost:5173/#lab/francis-turbine?v=1) · [Kaplan](http://localhost:5173/#lab/kaplan-turbine?v=1) · [wind](http://localhost:5173/#lab/wind-turbine?v=1) · [Wells](http://localhost:5173/#lab/wells-turbine?v=1) | Done |
| 4. Linkages and piston engines | [Extended expansion](http://localhost:5173/#lab/exlink?v=1) · [variable compression](http://localhost:5173/#lab/variable-compression?v=1) · [five-cylinder radial](http://localhost:5173/#lab/radial-engine?v=1) · [two-stroke](http://localhost:5173/#lab/two-stroke?v=1) · [opposed piston](http://localhost:5173/#lab/opposed-piston?v=1) · [Stirling linkages](http://localhost:5173/#lab/stirling-linkages?v=1) · [free piston](http://localhost:5173/#lab/free-piston?v=1) · [scroll compressor](http://localhost:5173/#lab/scroll-compressor?v=1) | Done |
| 5. Motors and drives | [Universal](http://localhost:5173/#lab/universal-motor?v=1) · [capacitor-start](http://localhost:5173/#lab/capacitor-start-motor?v=1) · [wound-field synchronous](http://localhost:5173/#lab/wound-field-synchronous?v=1) · [ultrasonic](http://localhost:5173/#lab/ultrasonic-motor?v=1) · [hydraulic motor](http://localhost:5173/#lab/hydraulic-motor?v=1) · [vane air motor](http://localhost:5173/#lab/vane-air-motor?v=1) · [reluctance](http://localhost:5173/#lab/switched-reluctance?v=1) · [stepper](http://localhost:5173/#lab/stepper-motor?v=1) · [axial-flux](http://localhost:5173/#lab/axial-flux-motor?v=1) · [linear](http://localhost:5173/#lab/linear-motor?v=1) · [salient PM](http://localhost:5173/#lab/salient-pm-drive?v=1) · [air-gap shear](http://localhost:5173/#lab/airgap-shear?v=1) | Done |
| 6. Propulsion | [Propeller test stand](http://localhost:5173/#lab/propeller-stand?v=1) · [waterjet](http://localhost:5173/#lab/waterjet?v=1) · [cycloidal propeller](http://localhost:5173/#lab/cycloidal-propeller?v=1) · [rotor sail](http://localhost:5173/#lab/flettner-rotor?v=1) · [flapping wing](http://localhost:5173/#lab/flapping-wing?v=1) · [electrodynamic tether](http://localhost:5173/#lab/electrodynamic-tether?v=1) · [satellite in shadow](http://localhost:5173/#lab/satellite-eclipse?v=1) | Done |
| 7. Roadmap physics | [Boost response](http://localhost:5173/#lab/boost-response?v=1) · [valve timing](http://localhost:5173/#lab/valve-timing?v=1) · [governor and mill load](http://localhost:5173/#lab/governor-mill-load?v=1) · [marine propeller load](http://localhost:5173/#lab/marine-propeller-load?v=1) · [clearance volume](http://localhost:5173/#lab/clearance-volume?v=1) · [boiler storage](http://localhost:5173/#lab/boiler-storage?v=1) · [spool response](http://localhost:5173/#lab/spool-response?v=1) | Done |
| 8. Systems and cycles | [Turbine generator](http://localhost:5173/#lab/turbine-generator?v=1) · [assist and regeneration](http://localhost:5173/#lab/hybrid-assist-regen?v=1) · [combined cycle](http://localhost:5173/#lab/combined-cycle?v=1) · [recuperated microturbine](http://localhost:5173/#lab/recuperated-microturbine?v=1) · [thermoacoustic engine](http://localhost:5173/#lab/thermoacoustic-engine?v=1) · [heat pump](http://localhost:5173/#lab/heat-pump?v=1) · [cryocooler](http://localhost:5173/#lab/cryocooler?v=1) · [energy and exergy](http://localhost:5173/#lab/energy-exergy?v=1) · [mystery fault](http://localhost:5173/#lab/mystery-fault?v=1) | Done |
| 9. Gaps in the first four sections | [Standing start](http://localhost:5173/#lab/standing-start?v=1) with clutch slip, a grip limit and gear changes · [engine block on its mounts](http://localhost:5173/#lab/engine-mounts?v=1) · [economy line](http://localhost:5173/#lab/economy-line?v=1), a constrained least-fuel search | Done |
| 10. App features | Embedding, offline use, a movable section plane and synchronized firing comparisons. | Done |

**What a passing check establishes.** Every bench's checks pass at both ends of every control. Most checks compare two routes through the same model, such as shaft power against itemised losses. A few are identities of the model, and their detail text says so. None compares the model with a real machine. Four benches go further and reproduce fetched public figures.

| Bench | Published figure reproduced |
| --- | --- |
| [Propeller test stand](http://localhost:5173/#lab/propeller-stand?v=1) | The survey's [held-out wind-tunnel run](FUTURE-MACHINES.md#predict-a-wind-tunnel-run): 55.32% predicted against 56.6% measured at J = 0.353, and the three root mean square errors. The four [Illinois tables](../src/sim/workshop/data/apc-sf-9x3.8.ts) are stored verbatim. |
| [Water-vapour heat pump](http://localhost:5173/#lab/heat-pump?v=1) | All ten entries of the recompression table in a [US DOE steam tip sheet](https://www.energy.gov/sites/prod/files/2014/05/f16/steam11_waste_steam.pdf), within 0.15 Btu/lb. |
| [Archimedes screw](http://localhost:5173/#lab/archimedes-screw?v=1) | Two pocket volumes from the [Caltech report](https://authors.library.caltech.edu/records/y9skc-3z683) the survey links: 0.1703 × πR² × pitch ÷ blades for the worked example, and 0.0460 m³ for a second geometry. |
| [Hydraulic ram](http://localhost:5173/#lab/hydraulic-ram?v=1) | The worked example on the [NC State page](https://content.ces.ncsu.edu/hydraulic-ram-pumps): 2,880 gallons a day. Efficiency is an input, so this checks the definition and the units. |

### Workshop loading

The [library](../src/library.tsx) uses a catalog of names, families, questions and related IDs generated by [Vite](../vite.config.ts) from the [synchronous registry](../src/sim/workshop/index.ts). Each group key names a file and an export in `slices/`. Opening a bench or validating an imported setup [loads that group](../src/benchLoader.ts) on demand. The [navigation review](NAVIGATION.md) explains how filtering, ordering and activity launches work. A [shared codec](../src/sim/workshop/codec.ts) applies the same version, range, step and duplicate-key checks in the browser and CLI. The [WebGL viewer](../src/benchModel.tsx) imports each [3D scene](../src/scene/workshop/models/) on demand. The [model list](../src/sim/workshop/link.ts) keeps the picker and link codec independent of Three.js. The marine comparison and [vessel scene](../src/scene/workshop/vesselScene.ts) load separately.

Before the split, the combined Workshop JavaScript for 66 benches was 771.35 kB, or 285.08 kB gzipped. The shared search catalog for 68 benches takes 14.66 kB, or 4.43 kB gzipped. The simulator loads it when the picker or Workshop first opens. The 13 solver groups range from about 17 to 119 kB before compression. These figures exclude the shared application, CSS, fonts and the service worker’s background offline cache.

After building, `npm run test:browser -- --dist` [opens every entry](../tests/browser.ts) from the picker in one tab. Run `npm run test:library -- --dist --subpath` to check [the picker](../tests/library.ts) on both pages, including vessel settings, Back, small screens and animation startup. The [loading test](../tests/workshopLoading.ts) runs with `npm run test:loading -- --dist --subpath` and blocks service workers to verify that searching either index downloads no bench solvers. It also delays one group while another opens, checks Back and Forward, and compares all names and questions with the headless registry. The [offline test](../tests/offline.ts) covers the real-gas tables, the 3D submersible, the axial piston pump and an embedded radial engine. The [Workshop 3D test](../tests/workshop3d.ts) checks rendered pixels, labels, controls, phone layouts and the diagram fallback when WebGL 2 is unavailable. Run `npm run test:workshop3d -- --dist --subpath --detailed` after building.

### Marine collection

Three connected [marine benches](MARINE.md) share water and propulsion settings. All three offer a 3D model alongside the animated diagram. [Open a 3D comparison](http://localhost:5173/#lab/ship-diesel?v=1&view=3d&rpm=115&pitch=120&rack=60&fleet.heat=8&fleet.ballast=600) and switch vessels. A copied link restores the selected view and all three sets of controls. The 36 original presets and their identifiers stay unchanged.

### Vehicle and engine dynamics

[Wheelspin and load transfer](DYNAMICS.md) adds wheel inertia, frictional heating, dynamic normal loads, torque intervention and a 50 km/h downshift test alongside the original standing start. Engine balance also supports [rotating masses](DYNAMICS.md#rotating-masses) and their effect on shaft inertia. The [Torque roll](DYNAMICS.md#torque-roll) view adds the combustion torque reaction on the mounts.

### Paired firing comparisons

The [paired view](../src/scene/paired.ts) uses two scissor rectangles in one WebGL canvas. Each engine has its own geometry, section plane, gas state and solid temperatures. One orbit drives both cameras around the corresponding machine centres at matching relative zoom. The active run supplies the common crank angle, including its speed ripple. The second run integrates heat and work at the imposed mean rpm. Switching controls exchanges the two frame histories. The link stores configurations and cursor, so reopening it starts fresh thermal histories.

Dual mode uses direct multisampled rendering with the selected lighting and resolution. It skips the single-view shadow map and screen-space finishing pass. Selecting one view restores them. The [browser test](../tests/paired.ts) checks rendered pixels in both panes, camera movement, switching after a cylinder edit, playback, links and five viewport sizes from 340 to 1,440 pixels.

Run `npm run build` followed by `npm run profile:comparison -- --dist --subpath`. On an Apple M4 Max, Chrome with ANGLE Metal at 1,440 × 900 delivered 60 fps in all three passes. The single view used 302 GL submissions per frame, both views together used 330, and closing the pair restored 302. The 95th percentile frame interval was 16.8 ms for the first two passes. The [script](../scripts/profile-comparison.ts) samples 75 frames per pass after 15 frames of warm-up. Performance depends on the hardware, scene and browser.

### Shared cylinder draws

[`shareUnits`](../src/scene/share.ts) groups repeated cylinder and rotor meshes by geometry, finish, shadow setting and handedness. Each group draws as one instanced mesh. The hidden originals keep animating. After each update the instances copy their world transforms.

Selecting a part shows the highlighted originals and scales just their instances to zero. The other cylinders keep sharing the draw. Picking still tests the originals, including hidden ones marked `sharedOriginal`, so part names and cylinder numbers stay the same.

An overlay changes the materials on the originals. If a group gets the same material throughout, the shared draw takes that material. Airflow dims the hardware this way and draws the flow traces separately. Thermal gives each cylinder its own readings. For opaque surfaces with the same finish, each instance takes its sensor colour for both reflected and emitted light. A group that mixes incompatible finishes draws its originals. Leaving Thermal resets instance colours to white and keeps the transform buffers for the next view.

Measured with `npm run profile -- --dist --headed --repeat=3` on the phone profile (CPU slowed fourfold):

| Engine | Draws per frame | Main thread per frame | Ready after load |
| --- | --- | --- | --- |
| Inline-4 | 605 → 305 | 9.9 → 6.3 ms | 616 → 637 ms |
| Boxer-4 | 730 → 467 | 11.0 → 8.8 ms | 600 → 675 ms |
| V6 | 898 → 440 | 14.1 → 8.1 ms | 649 → 712 ms |
| V8 | 1,084 → 449 | 17.2 → 8.9 ms | 681 → 751 ms |
| V12 | 1,483 → 476 | 23.4 → 9.6 ms | 766 → 803 ms |

These measurements cover Studio with no part selected. Loading costs up to about 75 ms more on the phone profile, mostly for the instanced shader variants. To keep that down, `mergeShapes` builds each merged shape once and reuses it for identical cylinders.

The selection and overlay comparison used `0af49e1` as the baseline. That version stopped sharing all groups in these views. After the first draw, the test selected **Piston** or turned on one overlay, then sampled 90 frames after 10 warm-up frames. The table gives median draws and main-thread time (`scriptMsPerFrame`) across three headed runs on the same phone profile.

| View | V8 draws | V8 ms/frame | V12 draws | V12 ms/frame |
| --- | --- | --- | --- | --- |
| Piston selected | 1,084 → 487 | 18.41 → 10.48 | 1,483 → 515 | 24.69 → 12.15 |
| Thermal | 1,092 → 457 | 16.35 → 9.94 | 1,495 → 488 | 22.23 → 12.11 |
| Airflow | 1,104 → 469 | 18.29 → 10.37 | 1,514 → 507 | 24.50 → 12.42 |

The screenshot comparison covered the V12, V8, Inline-4, Boxer-4 and Twin-rotor Wankel in Cutaway, Assembled and Exploded, with and without a selection in Studio, Thermal and Airflow. Across 90 pairs, at most 21 of 601,155 pixels differed with Pixelmatch at threshold 0.1 including antialiasing (0.0035%). Counting every RGB change, even one level, gave up to 2.22%. Additional checks covered a cut cylinder and crank movement after switching overlays. All 165 test clicks gave the same part and probe readings or the same miss.

### Calibration with measured records

[Compare fitted curves](CALIBRATION.md) with an experimental pump test and the Wilo product curve. At three held-out laboratory flows, the quadratic model has 0.099 m head RMSE and 6.16 W power RMSE. The original centrifugal pump keeps its synthetic curves and saved links.

[Wind turbine calibration](CALIBRATION.md#wind-turbine-output) compares a fixed capture factor and rating with a local fit to NREL’s SWIFT test. Across 15 excluded bins the two estimates give 352.99 W and 20.56 W RMSE.

[PM motor calibration](CALIBRATION.md#pm-motor-voltage) estimates four pole pairs and fits RMS and peak back EMF on eight dynamometer speeds. The other four speeds give a peak error of 6.80 V RMS with the fitted crest factor and 55.87 V with a sine assumption.

### Solver updates

- **PM regeneration.** Both controllers now enforce current and voltage limits for signed q current. The regeneration bench uses the shared controller, including when braking. [Regression tests](../tests/drive.test.ts) cover the negative voltage root, losses, field weakening and current reversal.

- **Turbofan.** An assumed idle fuel schedule and variable fan loading permit a static sea-level step from 50% to 100%. [Tests](../tests/flight.test.ts) check every whole-percent setting, momentum, shaft work and fuel. [Model limits](PHYSICS.md#aviation) still apply.

- **Real gases.** The [helium refrigerator and supercritical CO₂ cycle](REAL-GAS.md) use offline properties with NIST checks. The original ideal-gas cryocooler remains available for comparison.

- **Knock onset.** An [iso-octane replay](KNOCK.md) calculates unburned gas temperature and compares autoignition timing with six published pressure records. Its mean absolute error is 0.43° at that test condition. Engine limits stay unchanged.

- **Solver API.** The [local v1 interface](SOLVER.md) accepts typed requests or JSON for discovery, control descriptions, points and sweeps. All presets and benches use the existing validators and share links.

### Prediction lessons

Every guided experiment now asks a question, takes a real control change as the test and explains the result with the lab's own numbers. [`lessons.ts`](../src/sim/lessons.ts) computes each answer, so a lesson opened on a live, edited machine still states what that machine does. [`predict.tsx`](../src/predict.tsx) is the shared prompt; the firing lesson keeps its own diagnosis steps.

| Guide | Question | Test | Default answer |
| --- | --- | --- | --- |
| Field weakening | At the held speed, what happens if weakening is switched off? | Switch it off | At 8,000 rpm the drive loses control from 7,708 rpm and only −10.05 N·m of drag remains |
| Engine balance | What does a 1 → 2 → 3 → 4 crank do to the mounts? | Try that order | The 1× force stays at 0; a 407 N·m rocking moment appears because pins pair 1 and 3, 2 and 4 |
| Road load | On a 6% hill, which gear burns less from 40 to 80 km/h? | Set the grade | Ratio 8: 31.46 g against 35.04 g, though ratio 5 wins on the level |
| Operating map | Is a power cheaper slow and heavy or fast and light? | Inspect both cells | At 22 kW, 1,320 rpm and full throttle: 235 g/kWh against 303 g/kWh at 3,120 rpm |

The q-only reading in the drive's limit card and the balance hint stay hidden until the prediction is tested; the drive plot still draws the q-only curve. The road verdict is frozen when the hill runs arrive and matched to gears by ratio, so swapping gears afterwards cannot relabel it. Answers differ by machine: on the V8 and V12 the taller gear still wins uphill, on the twin it times out, and the single cannot climb 6% in either gear. Diesels get no throttling explanation, because their intake is not throttled in the model. [`lessons.test.ts`](../tests/lessons.test.ts) checks each answer against the solver, and the [browser tests](../tests/experiments.ts) predict, test and read each explanation.

### Bench predictions

A bench can declare a `predict` field: a question, choices, a test that changes the settings, and an `answer` that compares `solve()` before and after. The page keeps the verdict from the moment the test runs. Where the question has no clear answer, such as the test control already at its limit, `unready` returns a note saying what to change.

| Bench | Question | Test | Answer at the defaults |
| --- | --- | --- | --- |
| Propeller test stand | What does 8 m/s tunnel air do to thrust and efficiency? | Airspeed 6.7 → 8 m/s | Both fall: J passes the efficiency peak near 0.36, 55.3% → 51.0% |
| Heat pump | What does halving the lift do to the heating COP? | Lift 30 → 15 K | It roughly doubles, 7.53 → 14.59, keeping about 72% of the Carnot COP |
| Marine propeller load | Does the cubic law hold with a 15 kN tow? | Tow 0 → 15 kN | It predicts too little: 18.7 kW against 30.8 kW at half shaft speed |
| Hydraulic ram | Does a longer drive pipe deliver more water per minute? | Length 12 → 24 m | Delivery stays at 6.95 L/min as each beat delivers twice as much water at half the beat rate |
| Capacitor-start induction motor | Does a bigger capacitor increase starting torque? | Capacitance 120 → 400 µF | Auxiliary current rises from 10.09 to 12.95 A, but its phase lead shrinks and torque falls from 11.13 to 8.60 N·m |
| Horizontal-axis wind turbine | Do thrust and disk power rise together? | Axial induction 0.33 → 0.45 | Thrust rises from 344.6 to 385.8 kN as the air slows at the disk. Power falls from 2,078 to 1,910 kW |

[`benchPredict.test.ts`](../tests/benchPredict.test.ts) checks these answers and runs each prediction at every control's limits. The [Workshop browser test](../tests/workshop.ts) answers each question and checks that the verdict survives a reset and a visit to the Physics tab.

### First visit

A visit to the bare address shows a "New here? Try a guided experiment" chip in the lower right of the stage. It opens Experiments on the Guided tab. Using it, dismissing it or opening any guide sets `torquelab.welcome.1` in local storage, and the chip does not return. Links never show it, and neither does a browser whose storage cannot be read.

### What stays open

- **Model exports and external integrations** still need separate proposals.
- **Flight conditions.** Inlet and high-speed flight effects wait for supporting data.
- **The economy line has no interior optimum.** In the inline-four model, fuel at fixed power rises with speed, so the best point always rests on a constraint. The bench reports which one.

**Knock:** the simulator shows an uncalibrated [knock indicator](PHYSICS.md#knock-indicator) that moves with spark advance, compression, boost, intake heat, speed and fuel. It claims no knock limit and stops no setting. TorqueLab is MIT-licensed and published on [GitHub Pages](https://ahmad-luqman.github.io/torquelab/) from each passing push to `main`.

## Reproduce the checks

With Node 22.13 or newer and the dependencies installed, run the same checks as the [CI workflow](../.github/workflows/check.yml).

```sh
npx playwright install chromium
export CHROME_CHANNEL=chromium
npm run check
npm run test:framing -- --dist
```

`npm run check` includes the [workshop browser test](../tests/workshop.ts). It opens every bench, scrubs and plays its cross-section, moves a control and requires all physics checks to pass. Add `--shots=DIR` to `npm run test:workshop` to save a screenshot of each bench. The [offline test](../tests/offline.ts) reloads the packaged app with the network off and reopens a preset, a bench and the firing example.

On Linux runners without a GPU, the workflow sets `LIBGL_ALWAYS_SOFTWARE=1` and runs both npm commands under `xvfb-run -a`. This gives Chromium a virtual display and Mesa software rendering. The tests use the same production app, graphics settings and camera checks.

The [browser tests](../tests/experiments.ts) load the packaged app under `/torquelab/`. They cover keyboard and narrow-screen interactions, links, saved experiments, chart exports, worker cancellation, the two road CSVs after replay and precise map selections. The [CLI tests](../tests/cli.test.ts) check the same reference points without a renderer. The [framing suite](../tests/framing.ts) checks 640 camera positions, including the shared experiments and all 36 presets.

The results above are predictions under the [model assumptions](PHYSICS.md). The [measurement tests](../tests/measurements.test.ts) use synthetic data to check the import, fit and held-out errors. The [Workshop calibration checks](CALIBRATION.md) use separate empirical datasets. The operating-map import still needs independent measurements for each specific machine.
