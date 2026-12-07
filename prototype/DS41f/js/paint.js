// owns: biome weight field, brush stamping, mask smoothing, gpu packing
// edit for: brush falloff, paint mode semantics, smoothing filters

const paintModes = { blend: 0, spread: 1, hard: 2 };

function paintCreate(size) {
	const n = size * size;
	const w = new Float32Array(n * 6);
	const tmp = new Float32Array(n * 6);
	const bufA = new Uint8Array(n * 4);
	const bufB = new Uint8Array(n * 4);
	const ids = new Uint8Array(n);
	const ids2 = new Uint8Array(n);
	const counts = new Int32Array(8);
	const dirty = { x0: size, y0: size, x1: 0, y1: 0 };
	const out = { x0: 0, y0: 0, x1: 0, y1: 0 };

	const touch = (x0, y0, x1, y1) => {
		if (x0 < dirty.x0) dirty.x0 = x0;
		if (y0 < dirty.y0) dirty.y0 = y0;
		if (x1 > dirty.x1) dirty.x1 = x1;
		if (y1 > dirty.y1) dirty.y1 = y1;
	};

	const api = { size, bufA, bufB };

	api.fill = biome => {
		w.fill(0);
		for (let i = biome; i < n * 6; i += 6) w[i] = 1;
		touch(0, 0, size, size);
	};

	// blend: normalized lerp toward one biome, weight sum stays 1
	// spread: same, with jittered edge so the border bleeds organically
	// hard: writes the one-hot mask inside the brush disc, crisp shape
	api.stamp = (cx, cy, radius, flow, biome, mode) => {
		const r = Math.max(1, radius);
		const x0 = Math.max(0, Math.floor(cx - r));
		const x1 = Math.min(size, Math.ceil(cx + r));
		const y0 = Math.max(0, Math.floor(cy - r));
		const y1 = Math.min(size, Math.ceil(cy + r));
		if (x1 <= x0 || y1 <= y0) return;
		const inv = 1 / r;
		const spread = mode === paintModes.spread;
		const hard = mode === paintModes.hard;
		for (let y = y0; y < y1; y++) {
			const dy = y + 0.5 - cy;
			for (let x = x0; x < x1; x++) {
				const dx = x + 0.5 - cx;
				let d = Math.sqrt(dx * dx + dy * dy);
				if (spread) d *= 0.72 + 0.56 * biomesRand(x, y, 991);
				const o = (y * size + x) * 6;
				if (hard) {
					if (d * inv > 0.94) continue;
					for (let c = 0; c < 6; c++) w[o + c] = c === biome ? 1 : 0;
					continue;
				}
				const edge = 1 - d * inv;
				if (edge <= 0) continue;
				const f = edge * edge * (3 - 2 * edge) * flow;
				for (let c = 0; c < 6; c++) {
					const target = c === biome ? 1 : 0;
					w[o + c] += (target - w[o + c]) * f;
				}
			}
		}
		touch(x0, y0, x1, y1);
	};

	api.smoothBorders = times => {
		for (let t = 0; t < times; t++) paintBlur(w, tmp, size);
		touch(0, 0, size, size);
	};

	api.smoothShape = times => {
		paintDominant(w, ids, n);
		for (let t = 0; t < times; t++) {
			ids2.set(ids);
			paintMajority(ids, ids2, counts, size);
			for (let i = 0; i < n; i++) {
				if (ids[i] === ids2[i]) continue;
				const o = i * 6;
				w.fill(0, o, o + 6);
				w[o + ids[i]] = 1;
			}
		}
		touch(0, 0, size, size);
	};

	api.takeDirty = () => {
		if (dirty.x1 <= dirty.x0 || dirty.y1 <= dirty.y0) return null;
		for (let y = dirty.y0; y < dirty.y1; y++) {
			let i = (y * size + dirty.x0) * 6;
			let o = (y * size + dirty.x0) * 4;
			for (let x = dirty.x0; x < dirty.x1; x++) {
				bufA[o] = (w[i] * 255 + 0.5) | 0;
				bufA[o + 1] = (w[i + 1] * 255 + 0.5) | 0;
				bufA[o + 2] = (w[i + 2] * 255 + 0.5) | 0;
				bufA[o + 3] = (w[i + 3] * 255 + 0.5) | 0;
				bufB[o] = (w[i + 4] * 255 + 0.5) | 0;
				bufB[o + 1] = (w[i + 5] * 255 + 0.5) | 0;
				bufB[o + 2] = 0;
				bufB[o + 3] = 255;
				i += 6;
				o += 4;
			}
		}
		out.x0 = dirty.x0;
		out.y0 = dirty.y0;
		out.x1 = dirty.x1;
		out.y1 = dirty.y1;
		dirty.x0 = size; dirty.y0 = size; dirty.x1 = 0; dirty.y1 = 0;
		return out;
	};

	return api;
}

function paintBlur(a, b, size) {
	const stride = size * 6;
	for (let c = 0; c < 6; c++) {
		for (let y = 0; y < size; y++) {
			let row = y * stride + c;
			for (let x = 0; x < size; x++) {
				const l = x > 0 ? row - 6 : row;
				const r = x < size - 1 ? row + 6 : row;
				b[row] = a[l] * 0.25 + a[row] * 0.5 + a[r] * 0.25;
				row += 6;
			}
		}
		for (let y = 0; y < size; y++) {
			let row = y * stride + c;
			let up = y > 0 ? row - stride : row;
			let dn = y < size - 1 ? row + stride : row;
			for (let x = 0; x < size; x++) {
				a[row] = b[up] * 0.25 + b[row] * 0.5 + b[dn] * 0.25;
				row += 6;
				up += 6;
				dn += 6;
			}
		}
	}
}

function paintDominant(w, ids, n) {
	for (let i = 0; i < n; i++) {
		const o = i * 6;
		let best = 0;
		for (let c = 1; c < 6; c++) if (w[o + c] > w[o + best]) best = c;
		ids[i] = best;
	}
}

function paintMajority(ids, src, counts, size) {
	for (let y = 0; y < size; y++) {
		const ya = y > 0 ? y - 1 : y;
		const yb = y < size - 1 ? y + 1 : y;
		for (let x = 0; x < size; x++) {
			const xa = x > 0 ? x - 1 : x;
			const xb = x < size - 1 ? x + 1 : x;
			counts.fill(0);
			for (let yy = ya; yy <= yb; yy++) {
				const row = yy * size;
				for (let xx = xa; xx <= xb; xx++) counts[src[row + xx]]++;
			}
			let best = 0;
			for (let k = 1; k < 6; k++) if (counts[k] > counts[best]) best = k;
			ids[y * size + x] = best;
		}
	}
}

if (typeof module !== 'undefined') module.exports = { paintCreate, paintModes };
