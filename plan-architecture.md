# Architecture

## Product

A dependency-free browser editor for painting a game map. Two independent fields are edited: a six-material biome field and an elevation field. The biome field renders through repeating material tiles; shape operations edit the biome topology without touching texture colour; height operations edit relief without touching materials. The editor runs from `file://` with classic scripts and no build step.

## Decision

Continue `main`. Treat every file under `prototype/` as evidence, never as a base to promote.

The root editor owns the product surface: independent texture and height targets, bounded undo/redo, seamless local texture imports, view modes, PNG export, and a responsive shell. The CPU renderer composites dirty rectangles; separate border and shape filters edit biome transitions and outlines.

Prototype ideas worth retaining:

| Variant | Strong idea to adopt | Why it cannot be the base |
| --- | --- | --- |
| `c55h-cpu2` | Wide separable blur of one-hot biome masks, two passes; **smooth borders** supports broad transitions. Separate **smooth shape** by majority filter keeps edges crisp. | One label per pixel (no soft weights), no height field, no history, no import, 443-line single file. |
| `c55h` | Shader relief and per-material height, smooth brush falloff. | GPU-resident state is the only state; no export of weights, no undo, no CPU fallback. |
| `q4-35` | Per-frame fragment shading with coast foam and animated water. | Same GPU-resident problem plus a full-screen aspect that ignores the map grid. |
| `q4-35-cpu` | Partial composite over a dirty rectangle; four weights packed into one RGBA texture. | Six Float32 fields (2.4 MB per field at 960 × 640), 4th-power weighting crushes small weights, no height field, no history. |
| `DS41f` | The module split: `biomes` / `paint` / `view` / `ui` / `input` / `main`. Dirty-rect texture upload. Biome thumbnails in the palette. | GPU-only composition, no height field, no history, 512 × 512 fixed. |

`smoothBorders` uses the wide separable blur from `c55h-cpu2`. DS41f’s partial texture uploads inform a future GPU renderer, not the document model.

## Why the data stays on the CPU

The prototypes that look best keep the map in GPU textures. That makes every later feature expensive: undo needs `readPixels`, export needs a framebuffer readback, texture import needs a GPU re-upload, height and biome layers must be packed into spare channels, and a lost WebGL context destroys the document. The GPU also cannot be the source of truth under `file://` on machines without WebGL2.

The opposite choice is correct for an editor:

- **CPU owns the document.** Biome weights (`Uint8Array`, six per pixel, sum 255) and height (`Uint8Array`, one per pixel) are the editable map fields. Local imported tiles are separate material assets.
- **The renderer is a leaf.** It reads the fields, writes pixels, and owns no document state. A CPU renderer and a GPU renderer are interchangeable behind one interface.

Byte weights are already GPU-shaped: materials 0–3 pack into one RGBA8 texture, 4–5 into a second. A GPU renderer later becomes an additive backend, not a rewrite.

## Layers and data flow

```
pointer / wheel / keys
        │
        ▼
   input, ui  ──────────────►  paint  (document: weights, height, brush, history)
                                  │  dirty rect + change notification
                                  ▼
                               view  (CPU composite now, GPU backend later)
                                  │
                                  ▼
                              <canvas>
```

Operations are the only writers of fields: brush stamp, border smooth, shape smooth, height smooth, clear, reset, undo/redo. Each operation brackets itself with `paint.begin()` / `paint.commit()` so history is recorded at operation boundaries, never per stamp.

## Data contracts

| Field | Type | Size at 960 × 640 | Invariant |
| --- | --- | --- | --- |
| `weights` | `Uint8Array`, `count * 6` | 3.7 MB | six values sum to 255 for every pixel |
| `heights` | `Uint8Array`, `count` | 0.6 MB | 0–255 elevation; water default 20 |
| dominant biome | derived `Uint8Array` | 0.6 MB, transient | argmax of weights; ties keep the lower index |
| one-hot mask | derived `Float32Array` | 2.4 MB, transient | 1 for the biome, 0 elsewhere |
| blur scratch | three `Float32Array` buffers | 7.2 MB, transient | horizontal pass, vertical pass, and the blurred plane |

Fields are read by the renderer and by refinement filters. Writes go through `paint.writeWeights` / `paint.writeHeights`, which copy, mark the whole map dirty, and notify.

The six-material count is a fixed product contract. The helpers that normalize weights take six values; extending to eight materials is a planned change, not a generic feature.

## Operations

### Brush

One disc stamp, distance-sampled along the pointer path at 22% of the radius.

| Parameter | Range | Effect |
| --- | --- | --- |
| size | 8–200 px | disc diameter in map pixels |
| hardness | 0–95% | fraction of the radius that stays fully opaque; the remainder is a smoothstep feather |
| flow | 10–100% | per-stamp opacity, scaled by 0.18 for blend and 0.14 for spread |
| mode | blend / spread / no blend | normalized lerp; jittered edge radius; one-hot replacement |
| target | texture, height, both | independent toggles |

- **blend** scales every non-selected weight by `1 - opacity` and gives the remainder to the selected biome, which is exactly a normalized lerp and keeps the sum at 255.
- **spread** multiplies the normalized distance by `0.72 + 0.56 * hash(x, y)`, so the outline dissolves into irregular islands. The hash is deterministic: the same stroke is reproducible and undo-safe.
- **hard** writes the one-hot mask inside the disc and ignores hardness and flow.
- **height** moves elevation toward the active target by the same opacity. By default, the target is the selected material's elevation; a fixed-height option instead uses an explicit 0–255 level, independent of material selection. With texture painting disabled, this is a height-only flatten brush. Hard mode assigns the target directly.

The brush cursor is a DOM ring scaled to the map footprint, not drawn into the map. It never pollutes export.

### Biome field operations

Biome and height refinement operates on the current fields, never on individual strokes:

1. **Smooth biome borders** — colour transition. Derive dominant ids, build one-hot masks, run two passes of separable box blur with radius 14, normalize the six blurred planes back to byte weights. This is the `c55h-cpu2` look: wide, soft, painterly transitions. It rewrites the whole biome field but not the height field.
2. **Smooth shape** — derive dominant ids and select the largest radius-4 box-filtered one-hot mask at each pixel; ties favor the original id. Write one-hot weights for crisp edges. Applying it after border smoothing intentionally removes the gradient.
3. **Smooth shape · soft** — apply a radius-4 box filter to each existing weight field and normalize. Existing blends remain, although the filter adds some softness; unlike the crisp action it also softens hard edges.
4. **Smooth landform / Smooth heightmap** — relief only. Two 3 × 3 average passes over height. Landform skips every pixel that has any water weight and skips water neighbours; heightmap filters the whole field.

With Wrap XY enabled, all refinement neighborhoods wrap across both axes. Otherwise biome blur clamps to the edges and height averaging uses the available neighbors. All filters are undoable and biome filters leave heights unchanged.

`clear` writes water-only weights and the water elevation. `reset` regenerates the procedural island through a generator callback registered by the composer, so the field module does not depend on the generator.

### Undo

Snapshots hold one weight array and one height array. History is capped by count (8) and by total bytes (40 MB); the byte cap dominates on large maps. Only one pointer owns a stroke; pointer-down with both targets disabled starts no stroke. A stroke captures once at pointer-down and commits at pointer-up, so a 400-stamp drag is one undo step. Undo and redo restore whole arrays, mark the map dirty, and notify.

## Rendering

### CPU renderer (current)

Composite only the dirty rectangle, expanded by one pixel so relief can read neighbour heights. Per pixel:

- sample the six tiles at `x & (tile - 1)`, `y & (tile - 1)` for seamless repetition;
- weighted sum the six RGB values;
- in preview mode multiply by a relief shade derived from the height gradient;
- put back only the dirty rectangle with `putImageData(image, 0, 0, x, y, w, h)`.

Height view outputs raw elevation as grayscale; only preview applies relief. PNG export composites any pending dirty region before encoding the selected view at map resolution, without the cursor or frame.

A stroke touches roughly the brush footprint, so its cost is independent of map size. Full-map redraw happens only on view change, refinement, reset, and undo, where a one-off 10–30 ms is invisible. This removes the need for GPU painting.

### GPU renderer (deferred)

The deferred backend is a fragment shader that samples the two weight textures, six material tiles, and the height texture, then applies the same relief term. It must satisfy all of the following before it is wired in:

1. the CPU fields remain the only state; GPU memory is rebuilt from them at boot and after undo;
2. `view.renderRect` keeps its contract and export still produces a PNG without `preserveDrawingBuffer` hacks;
3. a CPU backend remains selectable and is the automatic fallback when WebGL2 or float render targets are missing;
4. 100% pixel parity is not required, but palette, relief direction, and water treatment must match closely enough that switching backends is not a visual surprise.

The current CPU dirty-rect renderer already keeps interactive drawing under a frame. GPU becomes worthwhile only when the map grows past roughly 2 megapixels, when full redraws move into an interactive path such as zoom, pan, or animation and exceed 16 ms, or when animated water and per-pixel coast foam are wanted. Until then it is a deferred backend with a fixed interface, not a pending rewrite.

## GUI and drawing feel

The palette shows the real generated tile as each biome's thumbnail, not a flat gradient. The active material keeps a colour dot for quick recognition.

Controls are grouped by the field they edit:

- **Materials** — six biome cards, texture import, clear, reset.
- **Brush** — texture and height targets, size, hardness, flow, and an optional fixed 0–255 elevation target. Material elevation remains the default; disable texture to flatten height alone.
- **Edge behaviour** — blend, spread, no blend, with one-line explanations.
- **Refine** — smooth biome borders, crisp and soft smooth shape, smooth landform, smooth heightmap.
- **Canvas** — preview, texture, height views; undo, redo, export.

Shortcuts: `1`–`6` biome, `B`/`S`/`N` edge mode, `[`/`]` brush size, `M` smooth borders, `H` smooth shape, `Ctrl/⌘ Z`, `Ctrl/⌘ Shift Z`, `Ctrl/⌘ Y`.

## Module map

| File | Owns | Edit for |
| --- | --- | --- |
| `index.html` | document structure and script order | shell, controls, load order |
| `main.js` | root, `$`, `app`, boot wiring | startup composition |
| `noise.js` | deterministic hash, periodic value noise, fbm | noise quality and seeding |
| `biomes.js` | biome table, procedural tiles, thumbnails, seamless imports | biome look, tile size, crop and seam policy |
| `paint.js` | weight and height fields, brush, dirty rect, history | brush semantics, field invariants, undo policy |
| `mapgen.js` | procedural starting island | island shape and biome distribution |
| `refine.js` | border, shape, and height filters | filter radii and land/water rules |
| `view.js` | composition, view modes, dirty-rect redraw, PNG export | shading and output |
| `project.js` | `.mappaint` container codec, staging validation, unsaved-changes flag | format version, limits, payload layout |
| `ui.js` | control wiring, palette, feedback, shortcuts | labels, controls, keys |
| `input.js` | pointer, wheel, brush cursor | stroke sampling and pointer handling |

## Validation

- `node --check` on every touched script.
- `experiments/selftest.js` loads `noise`, `biomes`, `paint`, `mapgen`, `refine`, `view`, and `project` in one script scope with a stub canvas: tile seam, weight invariant, material and fixed-height brush isolation, target clamping, undo/redo, border smooth, shape smooth, landform water preservation, dirty-rect render, and project encode/decode round-trip plus rejection of malformed files.
- `experiments/dom_smoke.js` boots the real page under jsdom: canvas size and first render, clear, undo/redo, preset click and key, five refinements, view switch, export, brush shortcuts, and project save → cancel → open.
- Benchmarks log `full_ms`, `stroke_ms`, and `tile_ms` from the same harness; the CPU budget is full render ≤ 40 ms and stroke render ≤ 4 ms. Measured at 960 × 640: `tile_ms=169`, `mapgen_ms=102`, `full_ms=31`, `stroke_ms=0.93`, weights 3.52 MB. Full render runs only on discrete actions, so the stroke figure is the interactive budget.
- Manual pass: paint each material with both targets, each edge mode, hardness extremes, fixed-height-only painting at low/high levels, all five refinements, including borders followed by both shape actions, undo/redo, import, all views, export immediately after painting (including raw height), reset and clear at desktop and mobile widths. Pan and zoom with Wrap XY on and off; paint and refine across each seam and verify the repeated view and exported single tile. Save and reopen a project with imported textures; try both buttons and both shortcuts.

## Roadmap

1. **Performance and game export** — measure small and maximum strokes, full redraws, refinement and export on desktop and mobile. Report median and tail latencies before considering larger maps or a GPU renderer. Add per-layer PNGs and a compact runtime weight export as needed; neither is a project format.
2. **Compressed project variant** — record typical `.mappaint` sizes from real sessions and add a deflate layer to the container only if downloads justify the extra code path.


## Editable project format

### What belongs in the file

A project stores **elevation and all six material weights**, not a rendered map. Both fields are painted independently and every view is derived from them, so the file must carry both exactly.

Smaller candidates were evaluated as the project format:

| Candidate | Keeps | Loses |
| --- | --- | --- |
| heightmap + border image | relief, coastline outline | borders are derived from the weights, not a stored field: no material identity on either side, no blend width, junctions collapse to a line |
| heightmap + transparency mask | relief, one soft or binary edge | a single alpha channel cannot name the two materials at a blend, so every mixed pixel is ambiguous, and three- or four-way overlaps have no encoding at all |
| dominant label + alpha | relief, labels, two-way blends approximately | exact weights; decode quantizes, so every save/load cycle drifts and later painting or refinement operates on an approximation |

The first two are the right shape for **game exports** — a grayscale height PNG and a mask PNG per layer — and stay separate commands. As the editable project they are lossy: blend and spread brushes plus the border filter write wide soft gradients, and junctions of three or four materials are ordinary, so a reload would hand back a different document. The packed fields below round-trip byte-for-byte at 4.1 MiB uncompressed — small enough that version 1 ships no container compression; measure typical files before adding a deflate layer.

Also persist Wrap XY, the ordered custom texture library (including unassigned entries), and its assignments to biome slots. The source is the cropped square image used to build the tile, with alpha preserved; the slot-specific procedural backing and seam blend are regenerated with the versioned tile policy. Use the cropped sources, not the original files or paths: the project stays portable offline and does not retain unused full-resolution images. Reset targets the procedural starting island as it does in a new session. Undo/redo, zoom, pan, brush settings and view mode are session state, not project data.

### Version 1 container: `.mappaint`

Use a single binary `Blob`: no zip dependency, no base64 expansion, and no canvas color conversion for numeric fields. All fields are row-major from the top left, with no stride padding.

| Order | Encoding |
| --- | --- |
| Header | ASCII `MPNT`, then a little-endian unsigned 32-bit UTF-8 manifest byte length |
| Manifest | JSON with `version: 1`, `width`, `height`, `wrapXY`, `tileSize`, `tilePolicy: 1`, `textures`, and `slots` |
| Elevation | `width × height` raw unsigned bytes, one per pixel |
| Weights | `width × height × 6` raw unsigned bytes, interleaved in `water`, `sand`, `snow`, `forest`, `meadow`, `mountains` order; each pixel sums to 255 |
| Texture payloads | One PNG per texture entry, concatenated in manifest order |

`textures` is an ordered array of `{id, name, byteLength}` entries; `id` is the entry's zero-based position in that array, and names are display text, not paths. `slots` is an array of six entries in `water`, `sand`, `snow`, `forest`, `meadow`, `mountains` order, each a texture ID or `null` for built-in. Several slots may share an ID; reordering the library does not change assignments. PNGs carry straight color and alpha as supported by Canvas; the numeric terrain fields round-trip byte-for-byte. The default terrain payload is 4,300,800 bytes (about 4.1 MiB) before metadata and textures. Start uncompressed; measure typical files before adding a compressed variant.

### Save and open behavior

- Ownership: `project.js` owns the container codec, staging validation, and the unsaved-changes flag; `ui.js` owns the Save/Open buttons, the file picker, and the commit into the editor. `paint.clearHistory()` gives a loaded document a fresh undo stack.
- **Save Project** captures one coherent snapshot after the current stroke commits, then downloads it as `.mappaint`. **Open Project** uses a local file picker and replaces the document only after successful validation and confirmation if there are unsaved changes. PNG export remains a separate command. Shortcuts: `Ctrl/⌘ S` and `Ctrl/⌘ O`.
- Any change to the fields — stroke, refine, undo, redo, clear, reset — the Wrap XY toggle, and any edit to the texture library marks the document dirty; a completed save or open clears the flag. While dirty, Open asks first in an in-page dialog: window modals are unreliable inside sandboxed frames, and an inline prompt cannot be blocked.
- Read the header and bound the manifest before parsing. Reject unsupported versions, dimensions and tile policy; first release accepts only the editor's 960 × 640 map and 256 × 256 texture sources. Check safe lengths and exact file consumption, valid weight sums, slot references, and PNG dimensions before decoding. Use the same limits on both paths: at most 1 MiB manifest, 128 texture entries and 128 MiB total; report an actionable error rather than saving an unreadable file.
- Decode and stage every asset and both fields before changing editor state. Commit the replacement together — fields, Wrap XY, texture library and slots, history, navigation — and redraw once. An invalid or canceled open leaves the current map, textures and history intact. Tile policy 1 fixes the procedural defaults and seam rules for version 1; do not silently reinterpret old projects if those rules change.

### Acceptance checks

- Round-trip a map with independent height edits, a transition mixing three or more materials, Wrap XY, reordered textures, shared assignments, an unassigned texture and a built-in slot. Compare both terrain buffers byte-for-byte and verify texture assignment, library order, and rendered appearance.
- Reject truncated files, unknown versions, unsupported map or tile dimensions, invalid weight sums, missing texture IDs and corrupt or oversized assets without modifying the open project, and report which check failed.
- Canceling the replace prompt leaves the map, textures and history untouched; accepting applies the project with a fresh undo stack and reset navigation.
- Manually save and reopen under `file://` with no network, verify the loaded map is editable with a fresh undo stack, verify Save/Open buttons and `Ctrl/⌘ S` / `Ctrl/⌘ O` at desktop and mobile widths, and verify PNG export still produces the same single map tile.
