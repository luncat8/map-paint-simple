# Experiments

Node-only checks. Nothing here is loaded by the page.

- `node experiments/selftest.js` — core assertions and benchmarks, no dependencies. Logs fixed keys: `tile_ms`, `mapgen_ms`, `full_ms`, `stroke_ms`, `weights_mb`, `failures`.
- `node experiments/dom_smoke.js` — jsdom boot and control wiring. Requires `npm install --no-save jsdom`.
- `node experiments/render_preview.js` — writes PNGs of each view and refinement state to `experiments/out/`. Requires `npm install --no-save jsdom @napi-rs/canvas`.
- `node experiments/proto_preview.js` — renders `prototype/c55h-cpu2.html` for a visual comparison. Same dependencies.

Generated images stay out of git; `experiments/out/` is ignored.
- `python3 experiments/ora_test.py` — validates the OpenRaster ZIP/XML and the terrain pack ZIP/scene.json using Python's standard library and Node.
