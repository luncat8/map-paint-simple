## Seamless raster tile edge blending

For multi-axis edge feathering, each pass changes only its border bands. Copy the prior pass into the next output buffer before blending the next axis; otherwise untouched pixels revert to the original image and seams remain. Verify opposite-edge pixel equality on every row and column.
