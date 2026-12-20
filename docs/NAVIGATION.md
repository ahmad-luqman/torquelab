# TorqueLab navigation review

[Start the simulator](../README.md#start) · [Choose a machine](../README.md#choose-a-machine) · [Add a bench](WORKSHOP.md)

## Start with a machine or a question

A student who wants to try a pump can choose **Machines**. A student who wants to understand why a valve wastes power can choose **Experiments**. Both paths should lead to the same pump. Once it opens, **Simulator**, **Analysis** and **Learn** should continue to refer to that pump.

The original picker already covered all 104 simulations. The friction came from switching between three different sets of navigation, two search interfaces and a separate experiment menu. The most disruptive transition was the Workshop's **Simulator** button. It sent a pump user to the default Inline-4.

| Before, 390 × 844 | Revised, 390 × 844 |
| --- | --- |
| ![The old screen starts with a second machine list. The pump controls are below the plots.](navigation/before-phone-pump.jpg) | ![The revised screen shows the question, pump and speed controls together.](navigation/phone-pump.jpg) |

Both screenshots use [the same pump at 1,080 rpm](http://localhost:5173/#lab/centrifugal-pump?v=1&speed=1080). Its first control group moved **1,046 CSS pixels higher**. The phone page is still roughly 3,200 pixels long. The order of the work changed. The controls are visible as soon as the question and mechanism are on screen.

## What changed and why

### 1. Keep the workspace steady

| Original screen | What changed under the user | Current behavior |
| --- | --- | --- |
| [Inline-4](navigation/before-bench.jpg) | The machine name doubled as the library entrance. **Dyno** and **Learn** changed the view. **Experiments** opened a menu. | [Machines and Experiments](bench.jpg) sit together next to the logo. View changes occupy a separate group in the center. |
| [Hall thruster](navigation/before-space.jpg) | **Lab** replaced **Dyno**. A similar task had a different navigation label. | [Analysis](hall.jpg) stays in place. It opens **Solar lab** for a Hall thruster and **Gas lab** for a liquid rocket. The tool name remains visible on its page and searchable. |
| [Centrifugal pump](navigation/before-pump.jpg) | The view buttons disappeared. A second list of benches occupied the workspace. **Simulator** opened `#i4`. | [Simulator](workshop.jpg) keeps the current bench. **Analysis** brings its plots forward. **Learn** shows the explanation, assumptions, sources and related links. |

Three kinds of choice now have distinct places.

- **Find something** with Machines, Experiments or the current machine name. Press `/` to search from an ordinary workspace. The shortcut leaves text fields, dialogs and focus mode alone.
- **Change the view** with Simulator, Analysis or Learn. The labels and order stay fixed. Analysis shows a dynamometer, flight envelope, pumping-capacity study, gas or solar experiment, or bench plots according to the current machine.
- **Adjust and inspect** with Parameters and Physics. On a phone, Controls jumps to this panel. On the 55 benches with both views, **Diagram** and **3D model** preserve parameter values and cycle position. Guided experiments keep their own controls for the current task.

The common header is present when there is a selected machine. A standalone [Workshop link](http://localhost:5173/#lab) opens the same library with **Experiments → Workshop** selected. An embedded bench keeps the compact view without the application header.

### 2. Put experiments beside the equipment

| Original experiment menu | Revised library |
| --- | --- |
| ![The original experiment menu links to the Workshop as another destination.](navigation/before-phone-experiments.jpg) | ![The new library shows live activities, tools and related Workshop questions together.](navigation/phone-experiments.jpg) |

[Compare the original desktop menu](navigation/before-experiments.jpg) with [the revised desktop library](navigation/experiments.jpg).

The starting lists answer different questions. Their totals overlap.

| Starting list | Scope with the search box empty | What the filters mean |
| --- | --- | --- |
| Machines | 104 distinct entries across 12 families | **3D** lists 91 entries. **Diagram** lists all 68 benches. The 55 benches with both views appear once each in **All**. |
| Experiments | 84 ways to begin a task | **Guided** contains 5 lessons and the marine collection. **Workshop** contains 68 questions. **Tools** contains 10 specialist actions. |

A Workshop question and the matching equipment use the same bench ID. Opening a Workshop question starts the diagram. Selecting a new machine from **All** starts its 3D view when one is available. Inside the marine collection, **All** retains the chosen vessel view. The explicit **3D** and **Diagram** filters override that choice. Selecting a new bench in Machines starts playback. Opening a shared link or reloading a versioned link restores the saved controls and view, paused. See the [3D guide](3D-FEASIBILITY.md) for direct links.

**What is relevant here?** Compatible activities appear under *On your …*. On an Inline-4 this includes engine balance, road load and an operating map. Common tools appear as compact shortcuts. Related bench questions follow. On a pump, the calibration exercise and other pump questions appear first. A guided example that needs different equipment names its destination before launch. [See the guided choices on the Hall thruster](navigation/guided.jpg).

| Start with the current bench | Search from either list | Inspect the result |
| --- | --- | --- |
| ![Pump calibration is the first related question.](navigation/phone-pump-questions.jpg) | ![Neutral buoyancy finds the research submersible by its question.](navigation/phone-search.jpg) | ![The same pump in Analysis, with plots at the top.](navigation/phone-pump-analysis.jpg) |

**What if I only remember a word?** With **All** selected, a query searches both lists. Full names and IDs take precedence over an incidental mention in a question. A single match or unique exact match opens with Enter. Otherwise Enter or ↓ focuses the first result. Tab moves through the list. Escape closes the dialog. Switching lists retains the query and clears incompatible filters. If a filter hides a match, **Search all** widens the search without losing the query. **Reset search** clears a query with no matches.

Try “train”, “diesel ship”, “CO2”, “neutral buoyancy”, “dyno” and “field weakening”. The motor presets and drive diagrams now share **Motors and drives**. The Stirling preset and its related diagrams share **Heat engines and cycles**. Original family names remain search terms.

### 3. Move the index out of the working area

| Original tablet layout, 820 × 660 | Revised tablet layout, 820 × 660 |
| --- | --- |
| ![The old compact list collapses to a thin strip above the title.](navigation/before-tablet-pump.jpg) | ![The question and diagram use the available space, with controls on the right.](navigation/tablet-pump.jpg) |

The compact index had a 9-pixel visible area at this size. Its contents measured 2,830 pixels high. Moving the list into the shared library also eliminates a nested scrolling region on phones. Search and family filters stay in place while results scroll. At narrow widths the family list becomes a select control.

| Measured screen element | Before | Revised |
| --- | ---: | ---: |
| Phone pump title, top edge | 276 px | 131 px |
| Phone pump diagram, top edge | 495 px | 223 px |
| Phone pump first control group, top edge | 1,602 px | 556 px |
| Phone pump sharing entry, top edge | 3,120 px | 10 px |
| Phone Inline-4 comparison entry, top edge | 979 px | 514 px |
| Desktop Inline-4 comparison entry, top edge | 857 px | 349 px |

The positions are rounded CSS pixels from the top of an unscrolled viewport. The phone was 390 × 844 and the desktop 1440 × 900. Sharing formerly had a direct **Copy link** button at the bottom. The header now opens **Share**, followed by **Copy link** or **Embed**. The comparison formerly had an inline form. Its shortcut now opens that form. These two paths trade one extra activation for a reachable entry point.

### 4. Protect the work behind each view

| Action | What to expect |
| --- | --- |
| Change views on a bench | The machine, edited parameters, marine view and cycle position remain available. The animation pauses while hidden. Physics brings readings and live checks into the side panel. |
| Visit Analysis or Learn from a guided experiment | **Return to …** resumes the experiment. A temporary view change preserves its plot selection, local map measurements and unfinished road edits. **Simulator** exits the guided activity. |
| Open a different machine through the library, then use Back | The previous entry restores its versioned settings and last workspace view. Back follows machine and experiment changes. Switching views updates the current history entry. |
| Use My setups | Reopen either kind of setup and import or export JSON from either workspace. Comparisons only offer compatible 3D baselines. Legacy 3D setup records still work. |
| Share an experiment | A versioned link opens the corresponding simulation with its encoded inputs. A shared URL omits transient UI state, imported CSVs, camera position and replay history. Share a marine comparison to include the other vessels' settings. |

A compatible guided launch can still set a prescribed condition. Road load starts with full throttle and field weakening turns on the controller. The firing example always opens a matched pair. **Compare your own cuts** starts from the live engine when compatible.

## Verification and limits

The baseline was repository revision `1932e80`. Chrome captured 24 original and 39 revised states using the project's Playwright harness. The images above are actual browser captures. The original and revised phone images use matching viewport dimensions and the same preset or bench. This was a screen and interaction audit. No participant timings, preference scores or completion-rate improvements were measured.

- The layout sweep checked every simulation at 320, 390 and 820 pixels wide. A pump and an Inline-4 received additional checks across 30 widths from 320 through 1440. The 518 combinations covered view alignment, overflow, control bounds and chart scrubbers. They are viewport checks in Chrome, without a physical-device or cross-browser study.
- [Discovery tests](../tests/discovery.test.ts) cover compatible launches across all 36 presets, exact matches, related questions, filter totals and example targets. [Library tests](../tests/library.ts) cover the 104 entries, filters, keyboard, custom builds and marine transfer.
- [Journey tests](../tests/navigation.ts) check edits, Back and Forward, temporary view changes, saved setups, invalid imports, focus, Controls and header alignment. [Experiment tests](../tests/experiments.ts) also check that visiting Learn keeps imported map measurements local.
- [Workshop checks](../tests/workshop.ts) open all 68 benches. [Workshop 3D checks](../tests/workshop3d.ts) exercise the additional 52 models on desktop and mobile. [Loading checks](../tests/workshopLoading.ts) enforce on-demand solver imports, group reuse and stale-response handling. [Marine checks](../tests/marine.ts) verify vessel framing, shared settings and cutaways.

Run `npm run check` and `npm run test:framing -- --dist` for the packaged workflows and camera checks. Use `npm run test:navigation -- --dist --subpath --sweep` to repeat the 518 viewport checks. Run `npm run gallery -- --dist` to rebuild current guide images. The files beginning with `before-` preserve the original screens.

## Extending this flow

| Change | Start here | Acceptance check |
| --- | --- | --- |
| Add a bench | Follow the [bench contract](WORKSHOP.md). Set `related` for a 3D preset and `companion` for another bench where appropriate. [Vite](../vite.config.ts) extracts the metadata. | The same ID is reachable by name and question. Searching loads no solver. Opening loads only the required group. |
| Add an experiment | Define capabilities in [the registry](../src/sim/registry.ts) and its label, example and starting state in [activities](../src/sim/activities.ts). Add the plot and controls to the workspace. | The advertised target matches the decoded link for every preset. A compatible launch preserves relevant inputs. Back returns to the original setup. |
| Add search vocabulary or change ordering | Keep aliases and displayed families in [library](../src/sim/library.ts). Keep grouping, ranking and filters in [discovery](../src/sim/discovery.ts). | A title or exact ID leads from either entrance. The same bench appears once in a result list. The solver's grouping and URL format stay stable. |
| Add a workspace action | Reuse [the header](../src/navigation.tsx), [inspector](../src/widgets.tsx) or [setup actions](../src/setups.tsx). Keep the [bench loader](../src/benchLoader.ts) independent of React. | Verify keyboard focus, a short phone viewport, a subpath build and the offline cache. |

### Priorities for the next iteration

1. **Test the labels with learners.** Give someone a fresh session and ask them to find neutral buoyancy, compare two cuts, change a pump's speed and return to the original settings. Record first click, wrong turns and whether they can predict a machine switch. Test the meaning of “Analysis” and the difference between “Guided” and “Workshop” first.
2. **Split the remaining launch code when adding a lesson.** The selection logic is shared, but the 3D [application](../src/main.tsx) still chooses plots, panels and dialogs in several branches. Move each lesson's rendering and supported actions into a typed adapter. Keep its solver and codec pure. Require a round-trip test and a visible return action for every adapter.
3. **Make repeat visits easier if people keep searching for the same machines.** Start with an optional local recent list keyed by stable ID. Use one entry for each bench with two views. Provide a clear action and keep the full catalog available without a prior visit.
4. **Decide whether a link should open a specific view.** Today the view is local to browser history. If instructors need a link directly to Learn or Analysis, add an optional presentation parameter outside the solver payload. Test old links, embeds, strict CLI validation and the offline subpath before changing the default.
