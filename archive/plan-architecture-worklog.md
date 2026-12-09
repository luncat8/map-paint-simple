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

### Canvas navigation and seam wrapping
- view.js, input.js, ui.js, main.js — zoom/pan navigation, pointer-to-map projection, and view status wiring (feature).
- paint.js — optional toroidal stamps and shortest-path strokes; view.js — wrap-aware relief edges (feature).
- index.html, canvas.css — wrap toggle, zoom controls, and navigation hints (feature).
- experiments/selftest.js, experiments/dom_smoke.js — wrap edge, zoom, pan gesture, and map-resolution checks.
- validation: syntax checks, selftest and jsdom smoke passed; failures=0; git diff --check clean.
- decision: transform only the displayed canvas; its 960 × 640 backing store remains the authoritative export and painting coordinate space.
- pitfall: wrapped boundary edits redraw the full map because the dirty rectangle crosses both map edges.
- next: manually verify zoom anchoring and wrapped strokes at desktop and touch widths.

### Shape refinement and periodic view
- refine.js — prototype-scale one-hot shape filter, separate soft weight filter, and periodic filter neighborhoods.
- view.js, input.js, ui.js, canvas.css, index.html — port 0d60b50 repeat view and frame input; keep crisp action and add soft action.
- experiments/selftest.js, experiments/dom_smoke.js, experiments/render_preview.js — outline geometry, blends, undo, periodic translation, repeated-tile input, and snapshots.
- plan-architecture.md — field filter and manual pass design.
- validation: core selftest, jsdom smoke, and rendered snapshots passed; errors=0.
- decision: retain field-only architecture; no strokes are stored. Soft filtering retains blends but increases their width; crisp filtering deliberately removes them.
- pitfall: repeated view makes the whole frame interactive; reject initial non-wrapped strokes outside the map and update relief on wrap toggles and edge edits.
- next: manually assess shape strength and repeated-tile painting on desktop and touch devices.

### Texture library
- Changed: `index.html`, `materials.css`, `ui.js` — batch picker, texture library and terrain slot drag/drop.
- Changed: `biomes.js` — reusable cropped sources and slot-specific seamless compositing over built-in tiles.
- Validation: syntax checks, `selftest.js` and `dom_smoke.js` passed (`failures=0`); DOM tests cover partial failures, missing slots, assignment, swap and reorder.
- Decisions: only unambiguous biome names auto-fill empty slots; other files stay available for manual assignment. Missing slots retain their procedural tile.
- Next: verify native drag and drop on desktop and click-to-assign on touch.
