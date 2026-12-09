OpenRaster editable interchange
changed: ora.js — feature: masked texture layers, grayscale biome/height layers, embedded source-texture metadata, ZIP reader, and staged import.
changed: ui.js, index.html — feature: export layered ORA and open compatible ORA files from Open.
changed: experiments/ora_test.js, experiments/ora_test.py — validation fixtures for layer ordering, metadata, ZIP integrity, and named-mask import.
validation: node --check, `python experiments/ora_test.py`, and `node experiments/selftest.js` passed; DOM smoke could not run because jsdom is not installed.
decisions: visible texture layers retain the weighted map appearance; hidden grayscale Mask — <material> layers are editable inputs on reimport. Heightmap is a hidden grayscale layer. Source tiles are embedded in `data/mappaint.json`-referenced files.
decisions: ORA import supports this app's named terrain masks, heightmap, and optional source-texture metadata; arbitrary ORAs without named masks are rejected rather than flattened into misleading paint data.
pitfalls: OpenRaster has no universally interoperable attachment for these six semantic weights; keeping mask layers named and visible in the layer stack allows edits in common raster editors.
next: manually open an exported ORA in Krita or GIMP, adjust a mask, and import it back to verify editor-specific stack order and visibility.

OpenRaster v2 — whole textures, scene load
changed: ora.js — feature: Texture layers are whole tile-size sources (no map-size tiled layers, no duplicate embedded copies); metadata v2 adds wrapXY and points at the texture layer files; mergedimage.png is composed from whole textures + masks at encode time.
changed: ora.js — feature: decode restores weights/heights/wrapXY and library textures+slots from texture layers or v1/v2 metadata, with cover-crop sizing and texture-layer fallback when metadata is stripped by an editor.
changed: ui.js, index.html — feature: export passes the whole source per material (custom entry source or built-in tile) and wrapXY.
validation: node --check on touched files; python experiments/ora_test.py pass (13 hidden layers, texture PNGs 1×1 tile vs masks 2×1 map at fixture size, metadata v2); experiments/selftest.js failures=0; pixel round-trip harness (weights/heights exact, edited texture layer reloads, v1 slots preserved) pass; dom_smoke not run, jsdom unavailable.
decisions: texture layers are hidden tile-size layers because external editors show mergedimage.png as the preview; making them visible map-size layers would reintroduce cut textures. Loaded built-in tiles become library entries, so re-import seam-blends their margins once — same policy as any texture file import.
pitfalls: editors may strip data/mappaint.json on save; texture resolution falls back to named Texture layers so painted tiles still load.
next: manually open a v2 ORA in Krita/GIMP, paint a whole texture tile and a mask, import back, and confirm both edits land.

Terrain pack — container that fits whole textures (ORA layers cannot tile)
changed: pack.js — feature: terrain-pack.zip with scene.json, textures/<material>.png (whole tiles), masks/<material>.png, heightmap.png, preview.png; packDecode restores weights/heights/wrapXY and textures+slots; packIsPack sniffs scene.json format.
changed: ora.js — refactor: oraMergedCanvas and oraWeightsFromMasks extracted for pack reuse; ORA_MATERIALS exported for Node. No behavior change (ora tests pass unchanged).
changed: ui.js, index.html, AGENTS.md — feature: Export Pack button; Open routes .ora / pack (by scene.json sniff or .zip) / .mappaint; pack.js loaded after ora.js.
validation: node --check touched files; python experiments/ora_test.py pass incl. terrain_pack_zip (scene first entry, texture 1×1 vs masks/preview 2×1 at fixture size, no stack.xml); node fixture pack decode pass; pixel round-trip harness pack weights/heights/textures exact and edited texture file reloads; selftest failures=0; dom_smoke not run, jsdom unavailable.
decisions: ORA layer stack has no tile/repeat/scale attributes (src/name/x/y/opacity/visibility/composite-op only), so editor tiling must be baked bitmaps; tiling stays app-side tileSize semantics over whole texture files. Pack is the reload/engine format; ORA remains the layered-editor interchange; .mappaint remains the native project.
pitfalls: external editors do not open .tpack/.zip packs as layered documents — users unzip and edit the PNGs, then re-zip with the same layout scene.json references.
next: unzip a pack, repaint a mask and a texture PNG, re-zip, open in app and confirm both edits land; consider dropping Export ORA if pack workflow replaces it.
