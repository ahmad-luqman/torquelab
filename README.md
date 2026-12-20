# TorqueLab

Explore **104 simulations** from one [machine picker](#choose-a-machine). Follow steam through three expansion stages, check the power draw of a centrifugal pump, or compare two ship drives on the same hull. **91 have a 3D view**. The library includes 36 original presets and 68 [Workshop benches](#workshop), 55 of which switch between a diagram and 3D. The browser and command line share the same numerical models.

**[Open TorqueLab](https://ahmad-luqman.github.io/torquelab/)** in a browser with WebGL 2. It works offline after the first visit. These are educational reduced-order simulations: parameters are generic and not calibrated against a particular production machine, so treat readings as model predictions, not measurements.

[52 new 3D models](docs/3D-FEASIBILITY.md) · [Navigation review](docs/NAVIGATION.md) · [Steam engines](docs/STEAM.md) · [Spacecraft and chemistry](docs/SPACE.md) · [Heat and materials](docs/MATERIALS.md) · [Physics and assumptions](docs/PHYSICS.md) · [Roadmap](docs/ROADMAP.md) · [Examples and implementation plan](docs/IMPLEMENTATION.md) · [Writing a bench](docs/WORKSHOP.md)

![Inline-4 cutaway with cycle traces and adjustable operating point](docs/bench.jpg)

## Start

Use Node.js 22.13+ and npm. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite, usually [localhost:5173](http://localhost:5173). WebGL 2 renders the assemblies. The calculations also run headlessly. All models, fonts, and sounds are local. No service, account or API key is required. A production build also registers a service worker, so a served copy of `dist/` reopens offline after one visit. A newer build takes over once every tab of the old one has closed.

## Choose a machine

Use **Machines** when you know the equipment or **Experiments** when you have a question. Both open the same library. With **All** selected, the search box finds machine names, IDs, experiments, tools and words from Workshop questions. Try “train”, “submarine”, “CO2”, “neutral buoyancy” or “dyno”. Switch between the two lists without retyping.

Click the current machine name or press `/` to open **Machines**. Enter opens an exact or single match. With multiple matches, use ↓ to focus the first result, Tab to move through the list and Enter to open it.

With an empty search, **Machines** lets you choose a format.

- **All** lists each of the 104 simulations once.
- **3D** lists 91 simulations, including 36 presets, three [marine models](docs/MARINE.md) and [52 more Workshop models](docs/3D-FEASIBILITY.md).
- **Diagram** opens the animated cross-section on any of the 68 Workshop benches.

Search for “pump” to find the [Newcomen pump](http://localhost:5173/#newcomen) alongside the [centrifugal pump](http://localhost:5173/#lab/centrifugal-pump). Each opens with its own controls and readings. When switching between these pumps, use Back to return to the previous setup.

![A search for motor lists machines marked 3D, Diagram or 3D + diagram](docs/library.jpg)

### Find an experiment

**Experiments** puts compatible activities and related questions first. **Guided** shows five lessons and the marine collection. **Workshop** lists the 68 bench questions. **Tools** includes specialist views like **Steam cycle**, **Air gap field** and **Dynamometer**. An **Opens** label names the example machine when an activity needs a different setup.

| View | 3D preset | Workshop bench |
| --- | --- | --- |
| **Simulator** | Run the model and inspect its parts or live telemetry | Adjust the controls and switch between available views |
| **Analysis** | Open the dynamometer, flight envelope, pumping capacity, gas lab or solar lab | Inspect plots and export data |
| **Learn** | Explore how the machine works | Read the explanation, check the assumptions and follow related models |

Use **Parameters** to tune a machine and **Physics** to inspect its behavior. On a phone, **Controls** jumps to that panel. During guided work, **Analysis** and **Learn** offer a return button for the current experiment. **Simulator** leaves the guided activity. Browser Back restores the previous setup and view when you change machines through the library.

### 3D presets

Open a preset directly with its ID, for example [#fan](http://localhost:5173/#fan) or [#r2](http://localhost:5173/#r2).

| Family | Preset IDs | Representative controls |
| --- | --- | --- |
| Spark ignition | `single`, `twin`, `i3`, `i4`, `i6`, `flat`, `v6`, `v8`, `v12` | Fuel, λ, spark, boost, burn duration, compression, stroke and rod geometry |
| Compression ignition | `d4`, `d6` | Injection timing, fuel command, boost and cylinder cutout |
| Wankel | `r1`, `r2` | Generating radius, eccentricity, rotor width, combustion |
| Steam | `newcomen`, `beam`, `steam`, `marine`, `steam-turbine` | Atmospheric mine pump, Watt beam engine, locomotive, triple expansion and condensing turbine |
| Space | `solid`, `liquid`, `hybrid`, `resistojet`, `ion`, `hall`, `sail` | Chemical storage and reaction lessons, steam resistojet, gridded ion and Hall thrusters, solar sail |
| Alpha Stirling | `alpha` | Hot and cold temperatures, regenerator, helium charge, dead volume |
| Electric | `dc`, `bldc`, `pmsm`, `induction` | Supply, current limit, resistance, inductance, pole pairs, cooling, frequency where applicable |
| Aviation | `fan`, `jet`, `prop`, `tp`, `ts`, `ram` | High-bypass turbofan, turbojet, piston propeller, turboprop, turboshaft and ramjet |

**Build engine** in the machine picker creates a custom inline, flat or V engine. Choose ignition, cylinder count, firing order and dimensions. The V layout allows a variable bank angle. Odd and even numbers identify alternating banks. Set each cylinder number once. Independent crank throws permit even firing with arbitrary orders. The builder does not check mechanical interference, balance or manufacturability.

**Save setup** stores parameters and architecture in this browser. **My setups** lists 3D configurations, experiments and Workshop setups together. Open one from any machine or export and import it as JSON. A bare URL hash restores the architecture with default controls. Use **Share experiment** to copy a versioned link with tuning, assembly view, overlay and angle, or save that experiment locally. Shared links open paused and muted. History starts fresh. Road trials and selected drive points can carry an initial crown temperature. PM experiments can specify starting winding temperature. Save a setup to keep it across sessions.

## Use the workbench

Use **Cutaway**, **Assembled** and **Exploded** to change the assembly. Drag to orbit, scroll or pinch to zoom, and click a part for its purpose and available operating readings. Part labels follow the mechanism. Select an intake or exhaust runner to see its local pressure and temperature, then open that cylinder’s flow plot from the part card. On desktop, use the camera button to save a transparent PNG. On phones, tap **Controls** to jump past the gauges.

The sun button opens **Lighting and quality**. Try Studio, Daylight and Rim light, then change exposure and light direction. High and Ultra use multisampling and depth-based occlusion. Fast reduces resolution, shadow cost and post-processing. **Section plane** cuts the assembly across X, Y or Z at a position you drag. Models use local geometry, metal finishes and procedural gas shaders.

The speed selector scales visual motion. The power model, material state and history use operating time. Pause to scrub the shaft or pump phase. Space exhibits have particle controls and silent playback. Restart resets the running state, heat history and traces at the current settings.

Select a **Speed**, **Torque** or **Power** gauge to inspect the calculation. On a piston engine, click either branch of the pressure–volume loop or use the angle slider. **View angle in 3D** opens the matching phase. Select an exhaust reading in **Physics → Cylinder temperatures** to inspect its blowdown and intake assumptions.

### Shared experiments

![Two firing patterns sharing a crank-angle cursor, torque chart and cutaway](docs/firing.jpg)

Open **Experiments → Firing patterns** or [try the two-cut lesson](http://localhost:5173/#i4?v=1&d=1&cut=3&compare=i4&b.cut=9&rpm=3600&angle=405&view=Cutaway&overlay=Studio). Both inline-fours make 40.81 N·m and 15.38 kW at 3,600 rpm. Compare the gaps between pulses, predict which fires unevenly, then identify the cold exhaust ports. Try **View B**, **Orders** and **Dyno curves**. Click or drag across the chart or use the arrow keys on its slider. The cutaway follows the same angle. Listening is optional.

![Two inline-fours with different cold exhaust ports and the same 405° crank angle](docs/dual.jpg)

Select **Dual 3D** or [open the paired thermal view](http://localhost:5173/#i4?v=1&d=1&cut=3&compare=i4&b.cut=9&rpm=3600&angle=405&view=Cutaway&overlay=Thermal&dual=1). Drag either engine to orbit both. The crank angle, speed and zoom stay linked. Click a pane or use **View A** and **View B** to choose which engine to tune, hear and inspect. On narrow screens, B sits below A. Link and report exports remember the paired view and the active engine.

On a shaft machine, **Free shaft** lets the brake and inertia determine acceleration. **Hold speed** replaces the brake with a dynamometer. Click the speed value to type an exact rpm. Changing throttle now changes mean torque at that speed. Use **Experiments → Compare your own cuts** to keep a second four-stroke setup at the same speed. The **Report** contains both sets of inputs, solver revision, angle, orders, port temperatures and mean readings. Export either plot as SVG or CSV.

In [Engine balance](http://localhost:5173/#i4?v=1&d=1&rpm=3600&angle=0&lab=balance), switch between the two firing orders. The torque curves agree, yet the second crank has a primary rocking moment of 406.98 N·m. **Tune crank** changes the firing sequence, rod length, speed and V angle where applicable. Try a custom layout from **Build engine**. **Ripple** follows the flywheel over two revolutions. Try [one cylinder with a counterweight](http://localhost:5173/#single?v=1&d=1&lab=balance&rpm=3600&angle=0&cwMass=173&cwRadius=40) and change the rotating pin mass, counterweight mass and eccentricity under **Tune crank**. Compare vertical and lateral forces as the crank turns. The [Torque roll](docs/DYNAMICS.md#torque-roll) view of the mounts bench takes the two firing cuts and compares movement about the crank axis.

In [Road load](http://localhost:5173/#i4?v=1&d=1&lab=road&throttle=100&ratio=5&grade=4), compare ratios 5 and 8 over a 40–80 km/h pull. Pick **Fixed trip** to hold 80 km/h until both runs travel the same distance. **Pin A as B** freezes a reference while you change the gear, grade or cooling. Start this experiment from a running piston engine to capture its mean crown temperature. Add timestamped changes with **Timed edits**. Import the replay JSON through **My setups** or pass it directly to the CLI. The replay and the share link keep the initial state and commands for A and any pinned B. Compare the **Crown** traces to see cooling take effect. Use **A CSV** and **B CSV** to export both trajectories.

Open the [operating map](http://localhost:5173/#i4?v=1&d=1&lab=map&cell=1633) to probe speed and throttle, switch to a torque axis or open a point on the bench. **View map** from a road trip overlays the drive and sums fuel by speed band. Select the trace to recover a recorded sample, including the exact cruise throttle and mean piston temperature. The [map guide](docs/MAPS.md) covers blank cells, sensitivity, motor, turbofan and marine maps, and comparing your own measurements at held-out speeds.

Each guide asks for a prediction before you test it. **Field weakening** asks what happens at the held speed if weakening is switched off. **Engine balance** asks what a 1 → 2 → 3 → 4 crank does to the mounts. **Road load** shows the level pull, then asks which gear wins on a 6% hill. **Operating map** asks whether a power is cheaper slow at heavy load or fast at light load. The test is a real control change, and the answer comes from the same solver output the lab plots, so it holds for an edited machine. Answers live in `src/sim/lessons.ts`.

Several Workshop benches ask for a prediction above their controls. The [propeller test stand](http://localhost:5173/#lab/propeller-stand?v=1) asks what faster tunnel air does to thrust and efficiency, the [heat pump](http://localhost:5173/#lab/heat-pump?v=1) what halving the temperature lift does to the COP, and [marine propeller load](http://localhost:5173/#lab/marine-propeller-load?v=1) whether the cubic law survives a tow. Try doubling the drive pipe length on the [hydraulic ram](http://localhost:5173/#lab/hydraulic-ram?v=1), fitting a larger capacitor to the [capacitor-start induction motor](http://localhost:5173/#lab/capacitor-start-motor?v=1), or raising axial induction on the [wind turbine](http://localhost:5173/#lab/wind-turbine?v=1). Each answer comes from the bench's own model, before and after the change.

### From atmospheric pumps to steam turbines

![Locomotive cutaway with a working cylinder, steam supply and exhaust](docs/locomotive.jpg)

Select **Steam** in the picker and open **Steam cycle**. Try these experiments.

- On the [Newcomen pump](http://localhost:5173/#newcomen), select **Water injection → View phase in 3D**. The top of the piston is open to air. Condensing the steam below it allows atmospheric pressure to drive the pump. Compare lift height, cycle rate and water delivery.
- On the [Watt beam engine](http://localhost:5173/#beam), choose **Flywheel** and double the trial inertia. Compare speed variation over a revolution while mean speed stays fixed.
- On the [locomotive](http://localhost:5173/#steam), use **Boiling** to follow 1 kg of water through heating, vaporization and superheating. Compare vapor by mass and by volume.
- On the [marine engine](http://localhost:5173/#marine), open **Cylinder ends → Indicator** and switch between the three stages. The same mass of steam occupies progressively larger cylinders.
- On the [steam turbine](http://localhost:5173/#steam-turbine), compare the turbine outlet at different condenser pressures. **Energy** separates gross output, feed pump work, mechanical losses and rejected heat.

See the [illustrated steam guide](docs/STEAM.md) for real-water properties, mechanism equations and numerical checks.

### Spacecraft and chemistry

![Hall thruster and moving charged particles with solar-electric readings](docs/hall.jpg)

Select **Space** and open the [liquid rocket](http://localhost:5173/#liquid). **Compare rockets** follows the storage, reaction and exhaust of solid, liquid and hybrid systems. The three chemical exhibits are conceptual. **Gas lab** is an independent experiment with pure water vapor, nitrogen and carbon dioxide. It measures heat capacity and molecular speeds. It does not predict chemical engine performance.

In the [steam resistojet](http://localhost:5173/#resistojet), explore electrically heated water vapor. With the [ion](http://localhost:5173/#ion) and [Hall](http://localhost:5173/#hall) models, double the solar distance and compare beam current and force. On the [solar sail](http://localhost:5173/#sail), change tilt and reflectance to vary the momentum transferred by light.

The [space guide](docs/SPACE.md) explains the idealized models, the NIST gas data and the independent material sample.

### Flow and temperature

Switch to **Airflow** to follow a port event or the paths through a jet. **Physics → Explore flow** opens the numerical analysis. To connect a flow measurement to a mechanism, select a chamber and a shaft angle, then choose **View angle in 3D**.

- On the [inline-4](http://localhost:5173/#i4), raise boost and vary intercooler efficiency. Compare intake temperature, density and torque. Select **Thermal**, expand **Cylinder temperatures** and cut fuel to one cylinder. Its exhaust port cools immediately while the metal takes time to respond.
- On the [twin-rotor Wankel](http://localhost:5173/#r2), follow a face through 1,080° and compare it with the three port events per rotor in that interval.
- On the [alpha Stirling](http://localhost:5173/#alpha), use **Gas flow** to see the helium change direction. Compare flow at both ends of the regenerator with its stored mass.
- On the [turbofan](http://localhost:5173/#fan), select Core or Bypass and probe the diffuser, burner and exit. Both streams carry energy away. The fan draws its work from the core turbine.

![High-bypass turbofan cutaway and station readings](docs/turbofan.jpg)

See the [airflow overlay](docs/airflow.jpg), [station energy analysis](docs/gas-path.jpg) and [V8 thermal view](docs/thermal.jpg). Port temperatures describe the flowing gas. Crown and winding temperatures describe the solid. Neutral parts have no modeled temperature.

### Material trials

Open **Physics → Compare materials**. Pick a duration and drag across the plot. The trial starts from the current bulk temperature and holds the operating point fixed. On a solid wall, the bars show temperatures across 16 layers from the gas face to the cooled face. On a motor, compare conductor resistance, heating and torque. **Apply** transfers the material choice to the live simulation. A trial does not advance the bench by its selected duration.

The [worked example](docs/MATERIALS.md) shows how two aluminium pistons at almost the same temperature can have substantially different clearances. The guide includes the exact command, input properties, solver and limitations.

### Electromagnetism

Open **Experiments → [Field weakening](http://localhost:5173/#pmsm?v=1&d=1&lab=drive&rpm=8000&weakening=1&overlay=Field&winding=25)** and drag the speed through the current command’s base speed. The orange vector moves left as negative d current frees voltage for torque. Compare shaft torque and winding loss against **q-axis only**. In **Tune motor** change the initial winding temperature, voltage or current limit. The [controller model](docs/PHYSICS.md#pm-field-weakening) explains the two circles and when the drive opens.

Choose [PM synchronous](http://localhost:5173/#pmsm) or [AC induction](http://localhost:5173/#induction), turn on **Field**, then open **Physics**. The phase traces share the field angle with the 3D winding colors. Try changing air gap or magnet temperature on a permanent-magnet rotor. On induction, change the AC frequency and compare rotating field speed with shaft speed.

![Permanent-magnet motor with rotating poles and three-phase waveforms](docs/motor.jpg)

In **Explore field**, drag the white probe around the [air gap map](docs/field.jpg). Use **Hold sample** to freeze the field and compare radii. CSV exports a 360-point ring at the selected radius. The 3D arcs show polarity and phase. The probe computes an idealized excitation field. Equivalent motor circuits determine shaft torque.

## Workshop

[![Nine-piston pump with the swashplate, rotating barrel and flow directions exposed](docs/workshop-3d/swashplate-pump.jpg)](https://ahmad-luqman.github.io/torquelab/#lab/swashplate-pump?v=1&view=3d)

Open the [axial piston pump](https://ahmad-luqman.github.io/torquelab/#lab/swashplate-pump?v=1&view=3d), press **Play** and move the swashplate angle through zero. The pistons stop stroking at neutral, then the ports exchange roles. Select **Part labels** and click a label to inspect a component. Switch to **Diagram** without losing the settings or cycle position. The [3D guide](docs/3D-FEASIBILITY.md) has a short experiment for every new model.

![Centrifugal pump bench with its cross-section, pump and system curves, readings and physics checks](docs/workshop.jpg)

Filter the [machine picker](#choose-a-machine) by **Diagram** or open **Experiments → Workshop** ([`#lab`](http://localhost:5173/#lab)) to browse by question. Each bench asks one question. It answers with an animated cross-section, up to three plots, a set of readings and a list of physics checks evaluated at the current settings. Search by name or browse the eight families. The [index](docs/IMPLEMENTATION.md#workshop-loading) loads the selected group on demand. The offline cache includes all groups.

| Family | Benches |
| --- | --- |
| Pumps | Centrifugal, [pump calibration](docs/CALIBRATION.md), external gear, axial piston, peristaltic, Archimedes screw, hydraulic ram |
| Turbines and compressors | Pelton, cross-flow, Francis, Kaplan, wind, [wind calibration](docs/CALIBRATION.md#wind-turbine-output), Wells, scroll compressor |
| Motors and drives | Universal, capacitor-start, wound-field synchronous, ultrasonic, hydraulic, vane air, salient PM, [PM motor calibration](docs/CALIBRATION.md#pm-motor-voltage), air-gap shear, switched reluctance, stepper, axial-flux, linear |
| Heat engines and cycles | Extended expansion, variable compression, five-cylinder radial, two-stroke, opposed piston, Stirling linkages, free piston, engine mounts, boost response, [iso-octane knock onset](docs/KNOCK.md), valve timing, recuperated microturbine, thermoacoustic engine, heat pump, cryocooler, [real-gas helium and supercritical CO₂](docs/REAL-GAS.md) |
| Propulsion | Propeller test stand, waterjet, cycloidal propeller, rotor sail, flapping wing, electrodynamic tether, turbofan spool response |
| Power systems | Governor and mill load, marine propeller load, clearance volume, boiler storage, turbine generator, assist and regeneration, combined cycle, energy and exergy, satellite in eclipse, standing start, [wheelspin and load transfer](docs/DYNAMICS.md), economy line |
| Marine | Two-stroke ship diesel, research submersible, nuclear-electric ship |
| Diagnosis | Mystery fault |

Try these first.

- On the [centrifugal pump](http://localhost:5173/#lab/centrifugal-pump?v=1&speed=1080), 1,080 rpm with the valve open delivers 6.45 L/s for 464 W in the water. Return to 1,440 rpm and close the valve to the same flow. The valve then dissipates 443 W.
- On the [propeller test stand](http://localhost:5173/#lab/propeller-stand?v=1), step along the reserved 5,010 rpm wind-tunnel run. At J = 0.353 the two reference runs predict 55.32% efficiency against 56.6% measured.
- On the [hydraulic ram](http://localhost:5173/#lab/hydraulic-ram?v=1), a 2 m fall lifts 6% of the stream 20 m. Follow the other 94% out of the waste valve.
- On the [extended-expansion linkage](http://localhost:5173/#lab/exlink?v=1), overlay two crank revolutions and compare the 110 cm³ intake stroke with the 163 cm³ expansion stroke.

**Share experiment → Copy link** saves the controls and view in a `#lab/<id>?v=1&…` link. A 3D link includes `view=3d`. Shared links open paused. **Share experiment → Embed** copies an `<iframe>` for the same settings without the workspace header. Press play or drag **Cycle phase** to advance the model. Each plot exports SVG and CSV. Where a bench builds on a preset, a link below the checks opens that machine in 3D.

Each diagram and its optional 3D view use the same reduced-order model. Constants are assumed unless the bench cites a source, and its **Limits** list what the model leaves out. Most checks compare one route through the physics against another. A few benches also reproduce [fetched public figures](docs/IMPLEMENTATION.md#workshop-plan), among them the propeller stand, the water-vapour heat pump and the Archimedes screw. [Writing a bench](docs/WORKSHOP.md) describes the contract.

### Marine collection

![Two-stroke ship diesel and its controllable-pitch propeller](docs/ship-diesel.jpg)

Choose **Marine** in the machine picker or **Experiments → Marine collection**. Toggle **Diagram** and **3D model**, drag to orbit, close the hull or zoom in on the machinery. Scrub **Cycle phase** to inspect a single revolution. The three vessels share the water density setting. On the two surface ships, the tabs carry over the requested shaft speed, blade pitch and hull fouling. **Share experiment → Copy link** preserves the comparison, the other vessels’ settings and the selected view.

- [Ship diesel](http://localhost:5173/#lab/ship-diesel?v=1&view=3d&rpm=115&pitch=120) shows six crossheads driving one shaft. Reduce blade pitch until the governor recovers 115 rpm.
- [Research submersible](http://localhost:5173/#lab/research-submersible?v=1&view=3d&ballast=600) uses battery power to hold depth. Choose **Trim to neutral**, then switch from seawater to fresh water and compare range.
- [Nuclear-electric ship](http://localhost:5173/#lab/nuclear-electric-ship?v=1&view=3d&heat=10) follows an external heat supply through a steam turbine, generator and propulsion motor. Increase ship services and watch the remaining shaft power fall.

The [marine guide](docs/MARINE.md) gives the equations, assumptions and repeatable runs. Run `npm run test:marine -- --dist --subpath` after building to check vessel switching, trim, responsive layouts and all three WebGL cutaways.

## More experiments

1. **See the work per cycle.** Open Inline-4 and pause. Scrub the shaft to 360°, then step through expansion. Open **Details** and switch between pressure, temperature, torque and the pressure–volume loop. The enclosed area measures indicated work per chamber.
2. **Simulate a misfire.** Resume, enable sound, expand **Firing order** and disable one cylinder. Its compression and pumping work remain. Use **History** to inspect the resulting speed and fuel flow. Restart clears the 60-second history.
3. **Compare builds.** Save a baseline. Change compression or bore and open **Analysis**. Select the baseline, probe the two curves and export CSV. Each shaft or flight sweep uses 121 imposed speeds or Mach numbers. The brake sets the live equilibrium and is removed during a speed sweep.
4. **Find synchronous speed.** Select AC induction. Set 50 Hz and two pole pairs. On the dyno the electromagnetic torque changes sign at 1,500 rpm. Mechanical drag shifts the zero of net torque slightly.
5. **Inspect the gas path.** Choose the turbofan. Open **Details** to compare station pressures and temperatures. Increase the bypass ratio, then observe the remaining core expansion. Try the ramjet at Mach zero and Mach two.
6. **Compare fuel chemistry.** Switch the Inline-4 between gasoline, ethanol and hydrogen. Move λ across one. The ideal exhaust table reports wet mass fractions, including excess oxygen or residual fuel.
7. **Find what the dyno misses.** Pause the Inline-4 and press **Restart**. Under **Firing order**, disable cylinders 1 and 2. Inspect **Details → Torque**, then save the setup. Re-enable 2 and disable 4. Check the torque pulses again. In **Analysis**, compare the saved setup with the current one. The two curves overlap at every speed. [See why the pulses differ](docs/ROADMAP-CHECKS.md#two-cuts-on-one-engine).

### Shortcuts

| Key | Action |
| --- | --- |
| `/` | Search machines, experiments and tools |
| Space | Pause or resume while the bench has focus |
| `.` | Pause and step 5°, or advance ramjet flow or space particles |
| R | Restart at the current settings |
| L | Toggle part labels |
| Esc | Close dialog or leave focus mode |
| ? | Keyboard help |

## Reproducible runs

The UI and CLI import the same TypeScript solver. Use `--silent` for machine-readable output.

```sh
npm run --silent bench -- list
npm run --silent bench -- controls i4
npm run --silent bench -- point i4 rpm=3600
npm run --silent bench -- road i4 ratio=8 grade=4 > uphill.csv
npm run --silent bench -- road i4 ratio=5 grade=4 trip=300 wall=175 edits=2:75:640,4:100:900 > trip.csv
npm run --silent bench -- road i4-road-replay.json side=B > reference.csv
npm run --silent bench -- map i4 > engine-map.csv
npm run --silent bench -- map pmsm winding=90 > motor-map.csv
npm run --silent bench -- balance i4 rpm=3600 > balance.csv
npm run --silent bench -- orders i4 rpm=3600 cut=3
link=$(npm run --silent bench -- link i4 rpm=3600 cut=3 compare=i4 b.cut=9 angle=405)
npm run --silent bench -- compare "$link" > report.json
npm run --silent bench -- cycle "$link" > comparison.csv
npm run --silent bench -- point fan mach=0.78 alt=10500
npm run --silent bench -- sweep pmsm voltage=350 > motor.csv
npm run --silent bench -- drive pmsm winding=90 > controllers.csv
npm run --silent bench -- point pmsm rpm=8000 weakening=1 winding=90
npm run --silent bench -- cycle r2 rpm=4000 > faces.csv
npm run --silent bench -- run i4 throttle=80 load=60 > startup.csv
npm run --silent bench -- flow i4 rpm=3600 chamber=2 cut=2 > ports.csv
npm run --silent bench -- flow fan mach=0.78 alt=10500 > stations.csv
npm run --silent bench -- soak i4 rpm=1872 seconds=180 > crowns.csv
npm run --silent bench -- field pmsm phase=78 depth=50 > air-gap.csv
npm run --silent bench -- cycle newcomen rate=10 > pump.csv
npm run --silent bench -- boiling steam > boiling.csv
npm run --silent bench -- flow marine rpm=90 > water-path.csv
npm run --silent bench -- cycle marine stage=3 rpm=90 > indicator.csv
npm run --silent bench -- molecules liquid sampleTemp=850 > molecules.csv
npm run --silent bench -- point ion distance=2
npm run --silent bench -- sweep sail tilt=20 > sail.csv
npm run --silent bench -- controls hydraulic-ram
npm run --silent bench -- point centrifugal-pump speed=1080
npm run --silent bench -- sweep propeller-stand plot=1 > held-out-run.csv
npm run --silent bench -- link centrifugal-pump speed=1080
```

Replace an ID with an exported setup file ending in `.json` or a quoted experiment link. The `link` command prints a URL fragment. Version `v=1` uses frozen defaults `d=1` and explicit overrides. The `controls` command lists units and slider increments. For example, `boost=1.2` means 1.2 bar and `boost=120` exceeds the 1.5 bar limit. Exact fan map speeds and four-stroke cruise throttles can fall between slider steps. The optional `crown` parameter sets the initial piston temperature in °C for a four-stroke bench point, run or soak. A comparison uses the same `rpm` and `angle` for both setups. The `b.` keys override the second machine's own defaults. Single-point commands use run A. The optional `rpm` override applies to shaft `point`, `cycle`, `flow`, `field`, `orders`, `balance`, `drive`, `soak` and `run` commands. The PM-only `drive` sweep includes this speed as an extra sample if needed. In `run`, it holds mean speed instead of applying a brake. For aviation, use `mach` and the available governor settings. The `run` command records five seconds starting at the initial operating point. A piston `cut` mask uses bit zero for cylinder 1. For example, `cut=5` disables cylinders 1 and 3.

- Road CSV uses SI units except for road speed in km/h, fuel in grams, crown temperature in °C and commands in percent. For a preset the road command starts at full throttle. The default is `side=A`. With `side=B`, use the pinned trial or the alternate gear if no trial was pinned. Grade is percent and trip is metres (0 for the rolling pull). Timed edits use seconds, throttle percent and oil-film coefficient in W/m²K. See [the road model](docs/PHYSICS.md#rolling-road-load) for assumptions and energy accounting.
- Point JSON uses watts, N·m, newtons, kg/s, rpm and fractional efficiency. Gas stations use K and Pa. Component temperatures use °C, growth and clearance use µm, and field strength uses T. Individual detail rows carry their units.
- Shaft and aviation sweep CSV uses rpm or Mach for x, N·m, kW, percent, kg/h, newtons and rpm. Setup 0 in browser comparison exports is the current configuration.
- Rotating cycle CSV uses shaft degrees for x, rpm, N·m, kW, bar, K and cm³. The closing duplicate of the first angle is omitted.
- Flow CSV gives one row per shaft degree including the repeated endpoint for combustion and Stirling engines, or a station table for jets and steam. Chamber numbers start at 1. A Wankel numbers faces A, B and C on the first rotor as 1–3. The second rotor uses 4–6.
- Soak CSV compares all available materials from ambient at fixed speed for 1–600 seconds. Each material contributes 181 samples including time zero. In the browser, the starting temperature is the live bulk reading.
- Field CSV uses a depth of 0% at the rotor and 100% at the stator. Phase is mechanical field angle in degrees. Defaults are 50% depth and 0°. The brushed DC field is fixed.
- The Newcomen pump uses `rate` in cycles/min, a timed cycle and a pump-specific sweep. Rotating steam engines use `rpm`. The marine indicator accepts `stage=1`, `2` or `3`. The `boiling` command gives 201 states at fixed pressure.
- Space sweeps use sample temperature or solar distance. The `molecules` CSV gives density per m/s and cumulative percentages for all three gases. A panel soak follows power absorbed and radiated.
- Workshop bench IDs from `list` work with `controls`, `point`, `sweep` and `link`. A point prints the readings, every physics check with its evidence, and the limits. A sweep prints one plot as CSV. Choose it with `plot=1`, `2` or `3`. A quoted `#lab/…` link can replace the ID.
- History CSV headers include units. A snapshot contains up to one minute sampled at up to 20 Hz of simulated time.

### Solver API

Use the [versioned local API](docs/SOLVER.md) from TypeScript or JSON. It lists all presets and benches, describes controls and returns one point or a sweep with units and links. For example, compare three ballast settings.

```sh
npm run --silent solver -- '{"version":1,"action":"sweep","id":"research-submersible","control":"ballast","values":[600,700,800]}'
```

## Verify and build

```sh
npm test
npm run typecheck
npm run build
npm run preview
npm run test:browser
```

The browser suite starts its own Vite server. It uses installed Google Chrome by default. To use Playwright Chromium, run `npx playwright install chromium` followed by `CHROME_CHANNEL=chromium npm run test:browser`. Run `npm run check` for types, numerical tests, a production build and browser workflows against the packaged app, including direct links under `/torquelab/`. Use `npm run test:browser -- --dist` to repeat the packaged checks without rebuilding. Run `npm run test:experiments -- --dist --subpath` for the shared experiments alone. Run `npm run test:library -- --dist --subpath` to check the shared picker, keyboard navigation and view selection. Run `npm run test:navigation -- --dist --subpath` for view changes, saved setups, mobile controls and cross-machine flows. Run `npm run test:workshop` to open every Workshop bench, with `--only=id,id` for a subset and `--shots=DIR` for screenshots. Run `npm run test:offline -- --dist --subpath` to reload the packaged app with the network off. Run `npm run test:framing -- --dist` for 640 pixel-boundary checks across all presets, assembly views and four viewport sizes, including steam linkages and shared experiments. Use `npm run gallery -- --dist` to regenerate the guide screenshots. Serve `dist/` over HTTP for a static installation. Every push to `main` that passes these checks publishes the tested `dist/` to [GitHub Pages](https://ahmad-luqman.github.io/torquelab/).

Run `npm run test:workshop3d -- --dist --subpath --detailed` to check the 52 new 3D views in a browser. Add `--only=swashplate-pump,radial-engine` to check selected models or `--shots=DIR` to save images of the default, labelled, alternate and phone views. [Writing a bench](docs/WORKSHOP.md#verify) covers additional numerical checks.

Run `npm run profile -- --dist --headed` to record load time, frame time, draw calls and heap for every preset and bench on a desktop and a throttled phone profile. Results go to `output/profile.json`. Compare runs on the same computer only.

See [the physics notes](docs/PHYSICS.md) for equations, units, reference values and limits. See [the materials guide](docs/MATERIALS.md) for property tables and heat-transfer checks. These are educational reduced-order simulations. Parameters and illustrations are generic and have not been calibrated against a particular production machine.

## Project map

- `src/sim/` contains the model catalog, equations, bench, traces, recorder and setup validation.
- `src/scene/` contains generated Three.js parts, mechanisms, lighting and interaction. [Workshop scenes](src/scene/workshop/models/) load on demand through [the bench viewer](src/benchModel.tsx).
- `src/main.tsx`, `widgets.tsx`, `builder.tsx`, `instruments.tsx` and `pages.tsx` implement the interface.
- `src/science.tsx`, `flowLab.tsx`, `fieldLab.tsx`, `steamLab.tsx`, `pumpLab.tsx`, `spaceLab.tsx` and `materialLab.tsx` implement the inspectors, comparisons and probes.
- `src/experimentControls.tsx` opens the five experiments. `src/firingLab.tsx`, `balanceLab.tsx`, `roadLab.tsx`, `mapLab.tsx` and `driveLab.tsx` provide the controls and plots. `src/sim/registry.ts` describes the operating axes and supported experiments.
- `src/navigation.tsx` owns the shared header and view history. `src/library.tsx` renders results from `src/sim/discovery.ts`. Add guided activities and specialist tools in `src/sim/activities.ts`. See the [navigation review](docs/NAVIGATION.md) for extensions and verification.
- `src/sim/workshop/` holds the Workshop. `benches/` has one headless file per bench, `slices/` groups them, `index.ts` orders the groups and `codec.ts` reads and writes `#lab` links. `src/workshop.tsx` draws the page.
- `src/audio.ts` synthesizes exhaust harmonics, steam pulses, airflow noise and motor tones.
- `scripts/bench.ts` and `tests/` exercise the models independently of the renderer.

The starting references were [Calculus into combustion](https://github.com/ahmad-luqman/combustion-engine-sim) and [GRAVITY](https://github.com/ahmad-luqman/3d-phyx-engine). TorqueLab carries forward the live equation displays, angle-based mechanisms, separate numerical tests and switchable 3D experiments.

## License

TorqueLab is released under the [MIT License](LICENSE).
