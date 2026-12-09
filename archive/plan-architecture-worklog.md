plan-architecture

changed:
- noise.js, paint.js, mapgen.js, refine.js, view.js, input.js — new field core split out of the terrain monolith (feature).
- biomes.js — biome table, periodic fbm tiles with detail grain, thumbnails, seamless imports; replaces textures.js (feature).
- main.js, index.html, ui.js — composer wiring, four refine actions, brush hardness, keyboard shortcuts, real texture swatches (feature).
- controls.css, materials.css — hardness control, textured swatches, shape icon (feature).
- terrain.js, textures.js — removed after the split (move).
- AGENTS.md, findings-pitfalls-skills.md — ownership map and reusable notes (docs).
validation: node --check on all nine scripts; experiments/selftest.js 24/24, tile_ms=169 mapgen_ms=102 full_ms=31 stroke_ms=0.93 weights_mb=3.52.
validation: experiments/dom_smoke.js 17/17: 960x640 boot render, clear, undo/redo, preset click and key, four refinements, height view, export, brush key.
validation: experiments/render_preview.js errors=0; inspected composite, texture, height, painted, borders, shape, landform.
decisions: continue main; prototypes stay evidence. Adopt the c55h-cpu2 border model (blurred one-hot masks, radius 14, two passes) because wide transitions are what that prototype won on. CPU fields stay authoritative and GPU stays a deferred render-only backend: stroke render is about 1 ms and a full redraw is a discrete-action cost.
pitfalls: border smoothing rebuilds from dominant ids and flattens preset gradients; shape smoothing removes soft borders by design. vm-context benchmarks distort CPU timings roughly 50x, see findings.
next: manual browser pass at desktop and mobile widths, then JSON save/load and height raise/lower tools.

### Editing correctness
- view.js — raw elevation in Height view; composite pending edits before PNG encoding.
- input.js — keep stroke ownership with the first pointer and skip strokes with no targets.
- experiments/selftest.js, experiments/dom_smoke.js — cover immediate raw-height export and competing pointers.
- plan-architecture.md — prioritize editing and defer editable project files.
- Validation: syntax checks, core self-test and jsdom smoke passed; each suite reported failures=0.
- Decision: port the behavioral fixes from 7d11c501 into the split modules, not the old terrain monolith. Export leaves any scheduled frame in place to handle subsequent edits.
- Next: add a biome-independent flatten brush and validate on desktop and touch devices.
