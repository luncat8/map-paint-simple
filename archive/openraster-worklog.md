OpenRaster export
changed: ora.js — stored ZIP encoder with OpenRaster layer metadata and merged image.
changed: view.js, ui.js, index.html, responsive.css — snapshot views and provide a separate export action.
changed: skills/openraster-export/SKILL.md — reusable format and validation guidance.
changed: experiments/ora_test.js, experiments/ora_test.py, experiments/dom_smoke.js — archive and UI checks.
validation: node syntax checks, selftest, DOM smoke, Python ZIP/XML validation passed.
decisions: export all three full-resolution views as raster layers, with the active view visible; native project remains the editable source.
next: manually open the exported file in an OpenRaster-compatible editor and verify layer toggling.
