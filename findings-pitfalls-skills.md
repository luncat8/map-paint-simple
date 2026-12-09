## Seamless raster tile edge blending

For multi-axis edge feathering, each pass changes only its border bands. Copy the prior pass into the next output buffer before blending the next axis; otherwise untouched pixels revert to the original image and seams remain. Verify opposite-edge pixel equality on every row and column.
## GPU-resident map fields

Putting the document in WebGL textures makes undo, export, imports, and a no-WebGL fallback into readback or re-upload work. Keep the CPU typed arrays authoritative and make the renderer a leaf. A GPU backend then becomes additive: upload the two RGBA weight textures plus height, shade, and read back only for export.

## Node VM benchmark distortion

`node:vm` contexts make typed-array math 30-60x slower than browser script scope, so benchmarks run there falsely condemn CPU paths. Load a concatenated source with `new Function` instead; the same core measured 8.3 s for tile synthesis under `vm` and 169 ms under `new Function`.

## Filter direction matters

Border smoothing (blurred one-hot masks) and shape smoothing (majority filter) are separate operations with opposite outputs: the first creates wide colour gradients, the second restores crisp edges. Rebuilding shape from dominant ids also flattens pre-existing soft gradients; that is intended and must be stated in the UI, not treated as a bug.
