---
name: openraster-export
description: Export layered raster images as portable OpenRaster (.ora) files in browser applications without a build step.
---

# OpenRaster export

OpenRaster is a ZIP archive, not a renamed PNG. For a standalone browser implementation, adapt `ora.js` from this project. It writes stored ZIP entries with CRC-32, local headers, a central directory and an end record; it needs no network or dependencies and works from `file://`.

- Put an uncompressed `mimetype` entry first, containing exactly `image/openraster` (no newline or extra fields).
- Include UTF-8 `stack.xml` with `<image w="…" h="…" version="0.0.3"><stack>`, and `<layer>` elements ordered top to bottom. Escape XML attribute values. Each layer references a PNG under `data/` and specifies name, visibility, opacity, blend mode (`svg:src-over`) and offsets.
- Include full-canvas `mergedimage.png` matching the visible layer composite. An optional `Thumbnails/thumbnail.png` improves file browser previews. PNG payloads can remain stored in the ZIP because PNG is already compressed.
- Capture a consistent snapshot before asynchronous encoding. Composite multiple visible layers in stack order for the merged image; this project's encoder intentionally accepts exactly one visible full-canvas layer. Adapt that constraint if the application needs real layered compositing.
- Keep native project save separate: rendered raster layers do not preserve editable app-specific data, textures, masks, undo history or procedural settings. Export should not clear the unsaved-project indicator.
- Test with a standard ZIP reader: first entry and storage method, CRCs, PNG payloads, XML escaping, dimensions, stack order, visibility and merged image. Also open the result in an OpenRaster-compatible editor and check appearance and layer toggling.
