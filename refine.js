// owns: biome border, biome shape, and height refinement filters
// edit for: blur radii, shape filter strength, and land/water rules
function refineCreate(paint) {
	const width = paint.width;
	const height = paint.height;
	const count = width * height;
	const materialCount = paint.materialCount;
	const ids = new Uint8Array(count);
	const shapeIds = new Uint8Array(count);
	const bestScores = new Float32Array(count);
	const oneHot = new Float32Array(count);
	const horizontal = new Float32Array(count);
	const blurred = new Float32Array(count);
	const weightsNext = new Uint8Array(count * materialCount);
	const heightsNext = new Uint8Array(count);
	const heightsScratch = new Uint8Array(count);

	function dominantInto(target) {
		const weights = paint.weights;
		for (let pixel = 0; pixel < count; pixel++) {
			const offset = pixel * materialCount;
			let best = 0;
			let bestValue = weights[offset];
			for (let material = 1; material < materialCount; material++) {
				const value = weights[offset + material];
				if (value > bestValue) {
					bestValue = value;
					best = material;
				}
			}
			target[pixel] = best;
		}
	}

	function coordinate(value, limit, wraps) {
		if (wraps) return ((value % limit) + limit) % limit;
		return Math.max(0, Math.min(limit - 1, value));
	}

	function blurHorizontal(source, target, radius, wraps) {
		const scale = 1 / (radius * 2 + 1);
		for (let y = 0; y < height; y++) {
			const row = y * width;
			let sum = 0;
			for (let x = -radius; x <= radius; x++) sum += source[row + coordinate(x, width, wraps)];
			for (let x = 0; x < width; x++) {
				target[row + x] = sum * scale;
				const add = x + radius + 1;
				const remove = x - radius;
				sum += source[row + coordinate(add, width, wraps)] - source[row + coordinate(remove, width, wraps)];
			}
		}
	}

	function blurVertical(source, target, radius, wraps) {
		const scale = 1 / (radius * 2 + 1);
		for (let x = 0; x < width; x++) {
			let sum = 0;
			for (let y = -radius; y <= radius; y++) sum += source[coordinate(y, height, wraps) * width + x];
			for (let y = 0; y < height; y++) {
				target[y * width + x] = sum * scale;
				const add = y + radius + 1;
				const remove = y - radius;
				sum += source[coordinate(add, height, wraps) * width + x] - source[coordinate(remove, height, wraps) * width + x];
			}
		}
	}

	function blurPlane(radius, wraps) {
		blurHorizontal(oneHot, horizontal, radius, wraps);
		blurVertical(horizontal, blurred, radius, wraps);
		blurHorizontal(blurred, horizontal, radius, wraps);
		blurVertical(horizontal, oneHot, radius, wraps);
	}

	function smoothBorders(radius) {
		const blurRadius = radius || 14;
		paint.begin();
		dominantInto(ids);
		weightsNext.fill(0);
		for (let material = 0; material < materialCount; material++) {
			for (let pixel = 0; pixel < count; pixel++) oneHot[pixel] = ids[pixel] === material ? 1 : 0;
			blurPlane(blurRadius, paint.wrapsXY());
			for (let pixel = 0; pixel < count; pixel++) weightsNext[pixel * materialCount + material] = Math.round(oneHot[pixel] * 255);
		}
		for (let pixel = 0; pixel < count; pixel++) {
			const offset = pixel * materialCount;
			writeNormalizedWeights(
				weightsNext,
				offset,
				weightsNext[offset], weightsNext[offset + 1], weightsNext[offset + 2],
				weightsNext[offset + 3], weightsNext[offset + 4], weightsNext[offset + 5]
			);
		}
		paint.writeWeights(weightsNext);
		paint.commit();
	}

	function smoothShape(radius) {
		const shapeRadius = radius === undefined ? 4 : radius;
		const wraps = paint.wrapsXY();
		paint.begin();
		dominantInto(ids);
		bestScores.fill(-1);
		// A wider neighborhood rounds brush-scale bumps instead of only isolated pixels.
		for (let material = 0; material < materialCount; material++) {
			for (let pixel = 0; pixel < count; pixel++) oneHot[pixel] = ids[pixel] === material ? 1 : 0;
			blurHorizontal(oneHot, horizontal, shapeRadius, wraps);
			blurVertical(horizontal, blurred, shapeRadius, wraps);
			for (let pixel = 0; pixel < count; pixel++) {
				const score = blurred[pixel];
				if (score > bestScores[pixel] || (score === bestScores[pixel] && material === ids[pixel])) {
					bestScores[pixel] = score;
					shapeIds[pixel] = material;
				}
			}
		}
		weightsNext.fill(0);
		for (let pixel = 0; pixel < count; pixel++) weightsNext[pixel * materialCount + shapeIds[pixel]] = 255;
		paint.writeWeights(weightsNext);
		paint.commit();
	}

	function smoothShapeSoft(radius) {
		const shapeRadius = radius === undefined ? 4 : radius;
		const wraps = paint.wrapsXY();
		paint.begin();
		// Filter the weight fields themselves: existing blends survive, with a little extra softness.
		for (let material = 0; material < materialCount; material++) {
			for (let pixel = 0; pixel < count; pixel++) oneHot[pixel] = paint.weights[pixel * materialCount + material];
			blurHorizontal(oneHot, horizontal, shapeRadius, wraps);
			blurVertical(horizontal, blurred, shapeRadius, wraps);
			for (let pixel = 0; pixel < count; pixel++) weightsNext[pixel * materialCount + material] = Math.round(blurred[pixel]);
		}
		for (let pixel = 0; pixel < count; pixel++) {
			const offset = pixel * materialCount;
			writeNormalizedWeights(weightsNext, offset,
				weightsNext[offset], weightsNext[offset + 1], weightsNext[offset + 2],
				weightsNext[offset + 3], weightsNext[offset + 4], weightsNext[offset + 5]);
		}
		paint.writeWeights(weightsNext);
		paint.commit();
	}

	function averageHeights(source, target, excludeWater) {
		const weights = paint.weights;
		const wraps = paint.wrapsXY();
		for (let y = 0; y < height; y++) {
			const top = y > 0 ? y - 1 : y;
			const bottom = y < height - 1 ? y + 1 : y;
			for (let x = 0; x < width; x++) {
				const pixel = y * width + x;
				if (excludeWater && weights[pixel * materialCount] > 0) {
					target[pixel] = source[pixel];
					continue;
				}
				const left = x > 0 ? x - 1 : x;
				const right = x < width - 1 ? x + 1 : x;
				let sum = 0;
				let samples = 0;
				for (let py = wraps ? y - 1 : top; py <= (wraps ? y + 1 : bottom); py++) {
					for (let px = wraps ? x - 1 : left; px <= (wraps ? x + 1 : right); px++) {
						const neighbor = coordinate(py, height, wraps) * width + coordinate(px, width, wraps);
						if (excludeWater && weights[neighbor * materialCount] > 0) continue;
						sum += source[neighbor];
						samples++;
					}
				}
				target[pixel] = samples ? Math.round(sum / samples) : source[pixel];
			}
		}
	}

	function smoothHeights(excludeWater) {
		paint.begin();
		averageHeights(paint.heights, heightsNext, excludeWater);
		averageHeights(heightsNext, heightsScratch, excludeWater);
		paint.writeHeights(heightsScratch);
		paint.commit();
	}

	return {
		smoothBorders: smoothBorders,
		smoothShape: smoothShape,
		smoothShapeSoft: smoothShapeSoft,
		smoothHeight: function () { smoothHeights(false); },
		smoothLand: function () { smoothHeights(true); }
	};
}

if (typeof module !== 'undefined') module.exports = { refineCreate };
