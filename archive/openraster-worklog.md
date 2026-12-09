OpenRaster editable interchange
changed: ora.js — feature: masked texture layers, grayscale biome/height layers, embedded source-texture metadata, ZIP reader, and staged import.
changed: ui.js, index.html — feature: export layered ORA and open compatible ORA files from Open.
changed: experiments/ora_test.js, experiments/ora_test.py — validation fixtures for layer ordering, metadata, ZIP integrity, and named-mask import.
validation: node --check, `python experiments/ora_test.py`, and `node experiments/selftest.js` passed; DOM smoke could not run because jsdom is not installed.
decisions: visible texture layers retain the weighted map appearance; hidden grayscale Mask — <material> layers are editable inputs on reimport. Heightmap is a hidden grayscale layer. Source tiles are embedded in `data/mappaint.json`-referenced files.
decisions: ORA import supports this app's named terrain masks, heightmap, and optional source-texture metadata; arbitrary ORAs without named masks are rejected rather than flattened into misleading paint data.
pitfalls: OpenRaster has no universally interoperable attachment for these six semantic weights; keeping mask layers named and visible in the layer stack allows edits in common raster editors.
next: manually open an exported ORA in Krita or GIMP, adjust a mask, and import it back to verify editor-specific stack order and visibility.
