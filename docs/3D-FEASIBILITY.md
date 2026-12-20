# Where 3D would help in TorqueLab

**39 of 104 simulations have a 3D view.** The picker lists 36 original 3D presets, 3 marine benches with both views and 65 benches with diagrams alone. Of the 65, I would prioritise 38 machines and physical demonstrations, consider 14 more with shared assemblies and keep the other 13 focused on their diagrams and plots. Building all 52 recommended views would bring 3D coverage to 91 of 104 simulations (87.5%).

**Start with the axial piston pump for the clearest demonstration, or the propeller test stand for the smallest first build.** Adding all six initial picks would bring coverage to 45 of 104. Adding the next eight would take it to 53 of 104, just over half the library.

Each machine name opens its existing bench. The proposed 3D views are feasibility estimates. Effort compares the work per scene after the shared viewer is in place. **Lower** means reusable geometry or simple rigid motion. **Medium** means a custom assembly with several linked parts or overlays. **Higher** means changing surfaces, multiple layouts or detailed integration across systems.

## First six additions

| Current bench | Family | Effort | What the 3D view would show |
| --- | --- | --- | --- |
| [Propeller test stand](https://ahmad-luqman.github.io/torquelab/#lab/propeller-stand) | Propulsion | Lower | Reuse the two-blade propeller geometry and add a stand, a thrust arrow and flow markers. Keep the measured propeller data as the source of the readings. |
| [Axial piston pump](https://ahmad-luqman.github.io/torquelab/#lab/swashplate-pump) | Pumps | Medium | Cut away the barrel to show all nine pistons at the default setting. Tilt the plate through neutral to see the stroke vanish and the ports exchange roles. |
| [Five-cylinder radial](https://ahmad-luqman.github.io/torquelab/#lab/radial-engine) | Heat engines and cycles | Medium | Expose the master rod, its four knuckle pins and the linked pistons. Use the existing position solver and retain the stroke plot so small differences remain visible. |
| [Cycloidal propeller](https://ahmad-luqman.github.io/torquelab/#lab/cycloidal-propeller) | Propulsion | Medium | Show the blades orbiting and turning on their own axes. A thrust arrow can follow steering while the rotor axis stays fixed. |
| [Axial-flux PM motor](https://ahmad-luqman.github.io/torquelab/#lab/axial-flux-motor) | Motors and drives | Medium | Separate the disc rotor and stator to reveal the active faces. Change the inner radius and compare the disc with a drum in the same space. |
| [Scroll air compressor](https://ahmad-luqman.github.io/torquelab/#lab/scroll-compressor) | Turbines and compressors | Higher | Extrude the existing spiral outlines and highlight a shrinking gas pocket. Keep the moving scroll’s orientation fixed as its centre orbits. The changing pocket mesh needs careful handling. |

## Next eight additions

| Current bench | Family | Effort | What the 3D view would show |
| --- | --- | --- | --- |
| [Horizontal-axis wind turbine](https://ahmad-luqman.github.io/torquelab/#lab/wind-turbine) | Turbines and compressors | Lower | Build a tower and three blades, then show the slowing air stream. Use the rotor model’s speed in rotor mode and show the ideal disk in disk mode. |
| [Turbofan thrust and spool response](https://ahmad-luqman.github.io/torquelab/#lab/spool-response) | Propulsion | Lower | Reuse the existing turbofan cutaway. Drive rotation from the bench’s transient speed history so the fan responds gradually to throttle changes. |
| [External gear pump](https://ahmad-luqman.github.io/torquelab/#lab/gear-pump) | Pumps | Medium | Show the counter-rotating gears and a coloured pocket moving around the housing. Use matching tooth profiles across the tooth-count control. |
| [Centrifugal pump](https://ahmad-luqman.github.io/torquelab/#lab/centrifugal-pump) | Pumps | Medium | Open the casing to expose the impeller and spiral outlet. Show the shaft turning even when lift stops delivery. Use the bench flow for arrows. |
| [Opposed-piston engine](https://ahmad-luqman.github.io/torquelab/#lab/opposed-piston) | Heat engines and cycles | Medium | Expose both crankshafts and port rings in one cylinder. Vary exhaust lead and scrub to see which piston uncovers its ports first. |
| [Variable-compression linkage](https://ahmad-luqman.github.io/torquelab/#lab/variable-compression) | Heat engines and cycles | Medium | Show the actuator pivot, rods and piston. Use the linkage solver to compare piston height at the two control extremes. |
| [Marine waterjet](https://ahmad-luqman.github.io/torquelab/#lab/waterjet) | Propulsion | Medium | Expose the intake, impeller, steering nozzle and reverse bucket. Tie the stream arrows to the existing momentum split, including neutral. |
| [Pelton wheel](https://ahmad-luqman.github.io/torquelab/#lab/pelton-wheel) | Turbines and compressors | Medium | Follow the jet into the moving split buckets. Show the exit direction and speed alongside the existing power curve. |

## 24 more machines and physical demonstrations

| Current bench | Family | Effort | What the 3D view would show |
| --- | --- | --- | --- |
| [Peristaltic pump](https://ahmad-luqman.github.io/torquelab/#lab/peristaltic-pump) | Pumps | Higher | Animate a flexible tube closing under each roller. Match the pulses and reversal to the existing pinch model. |
| [Archimedes screw](https://ahmad-luqman.github.io/torquelab/#lab/archimedes-screw) | Pumps | Higher | Build a helix with adjustable pitch and slope. Keep the free surface level as pockets rise, spill or drain. |
| [Hydraulic ram](https://ahmad-luqman.github.io/torquelab/#lab/hydraulic-ram) | Pumps | Medium | Cut through the two valves and air chamber. Show the waste and delivery phases with a labelled pressure pulse. |
| [Cross-flow water turbine](https://ahmad-luqman.github.io/torquelab/#lab/crossflow-turbine) | Turbines and compressors | Medium | Trace one stream through both passes of the runner. A cutaway must keep the second pass visible. |
| [Francis turbine](https://ahmad-luqman.github.io/torquelab/#lab/francis-turbine) | Turbines and compressors | Higher | Reveal the casing, guide vanes and curved runner. Use arrows for modelled inlet and outlet swirl. |
| [Kaplan turbine](https://ahmad-luqman.github.io/torquelab/#lab/kaplan-turbine) | Turbines and compressors | Medium | Show blade pitch responding to the flow setting and compare the fixed and automatic positions. |
| [Wells air turbine](https://ahmad-luqman.github.io/torquelab/#lab/wells-turbine) | Turbines and compressors | Medium | Reverse the air arrows with each wave while the rotor keeps turning in the same direction. |
| [Extended-expansion linkage](https://ahmad-luqman.github.io/torquelab/#lab/exlink) | Heat engines and cycles | Medium | Use the solved joint positions to show the half-speed eccentric over two crank revolutions. |
| [Two-stroke scavenging](https://ahmad-luqman.github.io/torquelab/#lab/two-stroke) | Heat engines and cycles | Medium | Cut through the cylinder ports and colour the retained and escaping charge as the piston moves. |
| [Alternative Stirling linkages](https://ahmad-luqman.github.io/torquelab/#lab/stirling-linkages) | Heat engines and cycles | Higher | Build the three drives and show how the timing of hot and cold volume changes differs across layouts. |
| [Free-piston engine generator](https://ahmad-luqman.github.io/torquelab/#lab/free-piston) | Heat engines and cycles | Medium | Use the calculated displacement history to animate the piston, bounce chamber and generator. |
| [Universal motor](https://ahmad-luqman.github.io/torquelab/#lab/universal-motor) | Motors and drives | Medium | Adapt the brush assembly and add field windings. Show field and current reversing together. |
| [Capacitor-start induction motor](https://ahmad-luqman.github.io/torquelab/#lab/capacitor-start-motor) | Motors and drives | Medium | Adapt the induction rotor and display the two windings and start switch through run-up. |
| [Wound-field synchronous motor](https://ahmad-luqman.github.io/torquelab/#lab/wound-field-synchronous) | Motors and drives | Medium | Add a wound rotor with variable excitation and compare its field with the stator field. |
| [Travelling-wave ultrasonic motor](https://ahmad-luqman.github.io/torquelab/#lab/ultrasonic-motor) | Motors and drives | Higher | Deform a ring using its wave displacement. Label the magnification needed to see surface motion. |
| [Hydraulic motor on a hydrostatic drive](https://ahmad-luqman.github.io/torquelab/#lab/hydraulic-motor) | Motors and drives | Medium | Reuse the swashplate design for the pump and motor. Show the two shaft speeds and pressure paths. |
| [Sliding-vane air motor](https://ahmad-luqman.github.io/torquelab/#lab/vane-air-motor) | Motors and drives | Medium | Use the calculated vane extension around the offset rotor and colour the changing chambers by pressure. |
| [Switched reluctance motor](https://ahmad-luqman.github.io/torquelab/#lab/switched-reluctance) | Motors and drives | Medium | Show the toothed rotor lining up with the active stator poles as the phases switch. |
| [Hybrid stepper motor](https://ahmad-luqman.github.io/torquelab/#lab/stepper-motor) | Motors and drives | Medium | Display commanded and actual rotor positions together so lag and missed steps are visible. |
| [Linear synchronous motor](https://ahmad-luqman.github.io/torquelab/#lab/linear-motor) | Motors and drives | Medium | Move the carriage along the track beside its travelling field and highlight the active conductors. |
| [Flettner rotor sail](https://ahmad-luqman.github.io/torquelab/#lab/flettner-rotor) | Propulsion | Lower | Spin a cylinder on deck. Show the wind, side force and forward assistance as spin reverses. |
| [Flapping-wing aircraft](https://ahmad-luqman.github.io/torquelab/#lab/flapping-wing) | Propulsion | Higher | Animate stroke and spanwise twist separately. Show the two wings and the model’s force arrows. |
| [Electrodynamic tether](https://ahmad-luqman.github.io/torquelab/#lab/electrodynamic-tether) | Propulsion | Medium | Show the satellite, wire, velocity and field vectors together. Label the scale of the wire. |
| [Satellite in eclipse](https://ahmad-luqman.github.io/torquelab/#lab/satellite-eclipse) | Power systems | Lower | Show the spacecraft entering and leaving Earth’s shadow with panel temperature and battery traces alongside. |

## 14 experiments that can share assemblies

| Current bench | Family | Effort | What the 3D view would show |
| --- | --- | --- | --- |
| [Engine block on its mounts](https://ahmad-luqman.github.io/torquelab/#lab/engine-mounts) | Heat engines and cycles | Medium | Move the engine on its supports using calculated vibration and roll. Label any amplification. |
| [Boost after a throttle step](https://ahmad-luqman.github.io/torquelab/#lab/boost-response) | Heat engines and cycles | Higher | Add the compressor, turbine and intake plumbing. Show how turbocharger speed and boost rise after the throttle opens. |
| [Intake closing and exhaust opening](https://ahmad-luqman.github.io/torquelab/#lab/valve-timing) | Heat engines and cycles | Medium | Adapt a single cylinder to show the adjustable valve events. Keep the pressure trace linked to crank angle. |
| [Recuperated microturbine](https://ahmad-luqman.github.io/torquelab/#lab/recuperated-microturbine) | Heat engines and cycles | Higher | Combine the turbine and compressor with a heat exchanger and switchable bypass path. |
| [Salient PM drive](https://ahmad-luqman.github.io/torquelab/#lab/salient-pm-drive) | Motors and drives | Medium | Use a motor cutaway with a rotor-axis overlay. Retain the voltage and current plots for the limit comparison. |
| [Air-gap shear torque](https://ahmad-luqman.github.io/torquelab/#lab/airgap-shear) | Motors and drives | Medium | Uncover the rotor and display tangential stress around the air gap using the winding model. |
| [Governor and mill load](https://ahmad-luqman.github.io/torquelab/#lab/governor-mill-load) | Power systems | Medium | Add a governor and mill load to the beam engine and link the flywheel to the speed history. |
| [Marine engine and propeller](https://ahmad-luqman.github.io/torquelab/#lab/marine-propeller-load) | Power systems | Medium | Connect a marine steam engine and propeller. Show the matched shaft speed, thrust and hull drag. |
| [Cylinder clearance volume](https://ahmad-luqman.github.io/torquelab/#lab/clearance-volume) | Power systems | Lower | Vary the highlighted dead space on a steam cylinder and show trapped steam during compression. |
| [Boiler as an energy store](https://ahmad-luqman.github.io/torquelab/#lab/boiler-storage) | Power systems | Medium | Show the drum water level and steam space as demand changes. Keep the pressure trace visible. |
| [Turbine and generator](https://ahmad-luqman.github.io/torquelab/#lab/turbine-generator) | Power systems | Medium | Connect turbine and generator rotors. Keep the synchronising indicators beside the assembly. |
| [Electric assist and regeneration](https://ahmad-luqman.github.io/torquelab/#lab/hybrid-assist-regen) | Power systems | Higher | Share one vehicle assembly with the launch benches. Reverse the power arrows during regeneration. |
| [Standing start](https://ahmad-luqman.github.io/torquelab/#lab/standing-start) | Power systems | Higher | Animate the clutch, gearbox and driven wheels from the launch trace. Reuse the vehicle for wheelspin. |
| [Wheelspin and load transfer](https://ahmad-luqman.github.io/torquelab/#lab/wheelspin) | Power systems | Higher | Compare wheel motion with road speed. Show axle loads with arrows and avoid implying a suspension model. |

## 13 experiments where diagrams and plots are most useful

| Current bench | Family | Why keep the diagram central? |
| --- | --- | --- |
| [Pump calibration](https://ahmad-luqman.github.io/torquelab/#lab/pump-calibration) | Pumps | The question is about curve fit and withheld measurements. A pump view could illustrate the selected point. |
| [Wind turbine calibration](https://ahmad-luqman.github.io/torquelab/#lab/wind-calibration) | Turbines and compressors | The measured power and model errors are the key comparison. Reuse the wind rotor if an illustration helps. |
| [PM motor calibration](https://ahmad-luqman.github.io/torquelab/#lab/motor-calibration) | Motors and drives | The peak and RMS voltage plot answers the question directly. |
| [Knock onset in iso-octane](https://ahmad-luqman.github.io/torquelab/#lab/knock-onset) | Heat engines and cycles | Keep the cycle traces and onset marker. The model does not resolve a spatial flame front. |
| [Thermoacoustic engine](https://ahmad-luqman.github.io/torquelab/#lab/thermoacoustic-engine) | Heat engines and cycles | A tube could show gas motion. The pressure and flow phase plot makes the work transfer clearer. |
| [Water-vapour heat pump](https://ahmad-luqman.github.io/torquelab/#lab/heat-pump) | Heat engines and cycles | The change in performance across temperature lifts is easiest to compare on the cycle diagram. |
| [Reverse-Brayton cryocooler](https://ahmad-luqman.github.io/torquelab/#lab/cryocooler) | Heat engines and cycles | Keep the exchanger temperatures and cooling curves together. Hardware geometry is secondary. |
| [Real-gas helium refrigerator](https://ahmad-luqman.github.io/torquelab/#lab/real-helium) | Heat engines and cycles | The comparison depends on gas properties and state points. A refrigerator shell would add little. |
| [Supercritical CO₂ cycle](https://ahmad-luqman.github.io/torquelab/#lab/supercritical-co2) | Heat engines and cycles | The cycle and compressor work plots show sensitivity to inlet temperature directly. |
| [Combined cycle](https://ahmad-luqman.github.io/torquelab/#lab/combined-cycle) | Power systems | The heat balance between gas and steam loops is easier to trace in a schematic. |
| [Energy and exergy flow](https://ahmad-luqman.github.io/torquelab/#lab/energy-exergy) | Power systems | The energy and exergy branches need consistent widths and labels to compare losses. |
| [Economy line](https://ahmad-luqman.github.io/torquelab/#lab/economy-line) | Power systems | The feasible operating points and fuel minimum are the point of the exercise. |
| [Mystery fault](https://ahmad-luqman.github.io/torquelab/#lab/mystery-fault) | Diagnosis | Keep the diagnostic measurements central. Highlighting a faulty part too soon could reveal the answer. |

## What the code already supports

The [marine bench](https://ahmad-luqman.github.io/torquelab/#lab/ship-diesel?v=1&view=3d) demonstrates the interaction. Keep **Diagram** and **3D model** in the same bench with common controls, pause and cycle phase. Load each model on demand and keep the diagram available when WebGL 2 is unavailable.

- [The picker](../src/sim/library.ts) and [link checker](../src/sim/workshop/link.ts) recognise only the Marine family as dual-view Workshop benches. Use a list of supported bench IDs so new models can ship individually.
- [Workshop](../src/workshop.tsx) already supplies controls and phase. Generalise the [marine viewer](../src/marineModel.tsx) so it can load other scenes with their own camera framing, moving parts and cover controls. Keep vessel comparisons separate.
- [Saved links](../src/sim/workshop/codec.ts) need to preserve the view for new benches. One existing control in [Energy and exergy flow](../src/sim/workshop/benches/energy-exergy.ts) already uses the key `view`. Preserve that numeric setting in old links.
- Use the [existing 3D parts](../src/scene/parts.ts) and the same numerical models as the diagrams. Some diagrams scale speeds and offsets for clarity. Match those conventions across both views. Flow arrows illustrate the model’s results. Detailed fluid behaviour would require additional physics.

## Evidence from the local project

Reviewed revision `008de3b`. The browser picker test passed for all 104 entries. The library, scene, marine and Workshop suites passed 110 tests. All 39 available 3D scenes produced visible mesh geometry with finite transforms at three sampled phases in a headless check.

| Feasibility check | Result with the existing model |
| --- | --- |
| [Axial piston pump](../src/sim/workshop/benches/swashplate-pump.ts) | At 1,500 rpm, tilting the plate from +12° through 0° to −12° changes port A flow from +45.59 through 0 to −45.59 L/min. Stroke vanishes at neutral. |
| [Radial engine](../src/sim/workshop/benches/radial-engine.ts) | The solver returned all five piston positions and the rod joints at 361 crank angles with the default geometry. |
| [Scroll compressor](../src/sim/workshop/benches/scroll-compressor.ts) | Across 361 samples, the sealed pocket shrank from 101.79 to 22.62 cm³. The code supplies both wall and pocket outlines. |
| [Cycloidal propeller](../src/sim/workshop/benches/cycloidal-propeller.ts) | At 361 sampled rotor angles, the model returned pitch and force for each of the five default blades. |
| [Propeller stand](../src/scene/propeller.ts) | The existing 3D helper generated a two-blade mesh in memory. The blade shape is illustrative. |
| [Axial-flux motor](../src/sim/workshop/benches/axial-flux-motor.ts) | Changing from one active face to two raised model torque from 92.34 to 184.68 N·m with other settings unchanged. |
