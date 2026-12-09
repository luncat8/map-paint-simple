// owns: procedural starting island
// edit for: island shape, ridge placement, and biome distribution
function mapgenSmooth(edge0, edge1, value) {
	const t = clampUnit((value - edge0) / (edge1 - edge0));
	return t * t * (3 - 2 * t);
}

function mapgenIsland(width, height, biomes) {
	const weights = new Uint8Array(width * height * biomes.defs.length);
	const heights = new Uint8Array(width * height);
	const indices = biomes.index;
	const waterElevation = biomes.defs[indices.water].elevation;
	for (let y = 0; y < height; y++) {
		const v = (y / (height - 1) - .5) * 2;
		const row = y * width;
		for (let x = 0; x < width; x++) {
			const u = (x / (width - 1) - .5) * 2;
			const edgeNoise = Math.sin(x * .025) * .026 + Math.cos(y * .031) * .023 + Math.sin((x + y) * .014) * .017 + Math.cos((x * 2 - y) * .009) * .012;
			const islandX = u * .88 + Math.sin(v * 3.2) * .07;
			const islandY = v * 1.05 + Math.sin(u * 3.7) * .055;
			const boundary = .79 + edgeNoise;
			const depth = boundary - Math.sqrt(islandX * islandX + islandY * islandY);
			const ridgeLine = -.11 + Math.sin(v * 3.1) * .17 + v * .12;
			const ridgeDistance = Math.abs(u - ridgeLine);
			const northernReach = 1 - mapgenSmooth(-.52, .24, v);
			let ridge = (1 - mapgenSmooth(.105, .39, ridgeDistance)) * northernReach;
			ridge *= mapgenSmooth(.095, .24, depth);
			const snow = ridge * (1 - mapgenSmooth(.026, .135, ridgeDistance)) * .62;
			const mountain = ridge - snow;
			const forestField = clampUnit(.48 + Math.sin(u * 3.1 + v * 1.9) * .22 + Math.cos(v * 5.2 - u * 1.7) * .16);
			const forestPresence = mapgenSmooth(.34, .66, forestField);
			const forest = (1 - ridge) * forestPresence;
			const meadow = (1 - ridge) * (1 - forestPresence);
			const pixel = row + x;
			let water = 0;
			let sand = 0;
			let finalSnow = snow;
			let finalForest = forest;
			let finalMeadow = meadow;
			let finalMountain = mountain;
			let elevation;
			if (depth <= 0) {
				water = 1;
				finalSnow = 0;
				finalForest = 0;
				finalMeadow = 0;
				finalMountain = 0;
				elevation = 18 + Math.sin(x * .045 + y * .028) * 3 + Math.cos(y * .036) * 2;
			} else if (depth < .035) {
				const shore = depth / .035;
				water = 1 - shore;
				sand = shore;
				finalSnow = 0;
				finalForest = 0;
				finalMeadow = 0;
				finalMountain = 0;
				elevation = waterElevation + shore * 28;
			} else {
				const landMix = depth < .09 ? mapgenSmooth(.035, .09, depth) : 1;
				sand = 1 - landMix;
				finalSnow *= landMix;
				finalForest *= landMix;
				finalMeadow *= landMix;
				finalMountain *= landMix;
				elevation = 45 + depth * 95 + ridge * 103 + snow * 24 + forest * 20 + Math.sin(x * .018 + y * .011) * 4;
			}
			writeNormalizedWeights(weights, pixel * biomes.defs.length, water, sand, finalSnow, finalForest, finalMeadow, finalMountain);
			heights[pixel] = clampByte(elevation);
		}
	}
	return { weights: weights, heights: heights };
}

if (typeof module !== 'undefined') module.exports = { mapgenIsland };
