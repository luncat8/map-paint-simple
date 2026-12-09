// owns: biome border, biome shape, and height refinement filters
// edit for: blur radii, shape filter strength, and land/water rules
function refineCreate(paint) {
	const width = paint.width;
	const height = paint.height;
	const count = width * height;
	const materialCount = paint.materialCount;
	const ids = new Uint8Array(count);
	const idsNext = new Uint8Array(count);
	const counts = new Int32Array(materialCount);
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

	function blurHorizontal(source, target, radius) {
		const scale = 1 / (radius * 2 + 1);
		for (let y = 0; y < height; y++) {
			const row = y * width;
			let sum = 0;
			for (let x = -radius; x <= radius; x++) sum += source[row + (x < 0 ? 0 : x > width - 1 ? width - 1 : x)];
			for (let x = 0; x < width; x++) {
				target[row + x] = sum * scale;
				const add = x + radius + 1;
				const remove = x - radius;
				sum += source[row + (add > width - 1 ? width - 1 : add)] - source[row + (remove < 0 ? 0 : remove)];
			}
		}
	}

	function blurVertical(source, target, radius) {
		const scale = 1 / (radius * 2 + 1);
		for (let x = 0; x < width; x++) {
			let sum = 0;
			for (let y = -radius; y <= radius; y++) sum += source[(y < 0 ? 0 : y > height - 1 ? height - 1 : y) * width + x];
			for (let y = 0; y < height; y++) {
				target[y * width + x] = sum * scale;
				const add = y + radius + 1;
				const remove = y - radius;
				sum += source[(add > height - 1 ? height - 1 : add) * width + x] - source[(remove < 0 ? 0 : remove) * width + x];
			}
		}
	}

	function blurPlane(radius) {
		blurHorizontal(oneHot, horizontal, radius);
		blurVertical(horizontal, blurred, radius);
		blurHorizontal(blurred, horizontal, radius);
		blurVertical(horizontal, oneHot, radius);
	}

	function majorityPass(source, target) {
		for (let y = 0; y < height; y++) {
			const top = y > 0 ? y - 1 : y;
			const bottom = y < height - 1 ? y + 1 : y;
			for (let x = 0; x < width; x++) {
				const left = x > 0 ? x - 1 : x;
				const right = x < width - 1 ? x + 1 : x;
				counts.fill(0);
				for (let py = top; py <= bottom; py++) {
					const row = py * width;
					for (let px = left; px <= right; px++) counts[source[row + px]]++;
				}
				const pixel = y * width + x;
				let best = source[pixel];
				for (let material = 0; material < materialCount; material++) {
					if (counts[material] > counts[best]) best = material;
				}
				target[pixel] = best;
			}
		}
	}

	function smoothBorders(radius) {
		const blurRadius = radius || 14;
		paint.begin();
		dominantInto(ids);
		weightsNext.fill(0);
		for (let material = 0; material < materialCount; material++) {
			for (let pixel = 0; pixel < count; pixel++) oneHot[pixel] = ids[pixel] === material ? 1 : 0;
			blurPlane(blurRadius);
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

	function smoothShape(passes) {
		const rounds = passes || 2;
		paint.begin();
		dominantInto(ids);
		let source = ids;
		let target = idsNext;
		for (let round = 0; round < rounds; round++) {
			majorityPass(source, target);
			const previous = source;
			source = target;
			target = previous;
		}
		weightsNext.fill(0);
		for (let pixel = 0; pixel < count; pixel++) weightsNext[pixel * materialCount + source[pixel]] = 255;
		paint.writeWeights(weightsNext);
		paint.commit();
	}

	function averageHeights(source, target, excludeWater) {
		const weights = paint.weights;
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
				for (let py = top; py <= bottom; py++) {
					for (let px = left; px <= right; px++) {
						const neighbor = py * width + px;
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
		smoothHeight: function () { smoothHeights(false); },
		smoothLand: function () { smoothHeights(true); }
	};
}

if (typeof module !== 'undefined') module.exports = { refineCreate };
