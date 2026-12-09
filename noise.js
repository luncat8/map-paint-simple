// owns: deterministic hash, periodic value noise, and fbm
// edit for: noise quality, periodicity, and seeding
function noiseRand(x, y, seed) {
	let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967295;
}

function noiseValue(x, y, period, seed) {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const sx = fx * fx * (3 - 2 * fx);
	const sy = fy * fy * (3 - 2 * fy);
	const xa = ((x0 % period) + period) % period;
	const ya = ((y0 % period) + period) % period;
	const xb = (xa + 1) % period;
	const yb = (ya + 1) % period;
	const a = noiseRand(xa, ya, seed);
	const b = noiseRand(xb, ya, seed);
	const c = noiseRand(xa, yb, seed);
	const d = noiseRand(xb, yb, seed);
	const top = a + (b - a) * sx;
	const bottom = c + (d - c) * sx;
	return top + (bottom - top) * sy;
}

function noiseFbm(u, v, cells, octaves, seed) {
	let sum = 0;
	let amplitude = .5;
	let normal = 0;
	for (let octave = 0; octave < octaves; octave++) {
		sum += amplitude * noiseValue(u * cells, v * cells, cells, seed + octave * 31);
		normal += amplitude;
		cells *= 2;
		amplitude *= .5;
	}
	return sum / normal;
}
