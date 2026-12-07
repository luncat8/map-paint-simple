// owns: biome table and seamless procedural textures
// edit for: palettes, noise look, per-biome relief height

const biomesHex = hex => [
	parseInt(hex.slice(1, 3), 16) / 255,
	parseInt(hex.slice(3, 5), 16) / 255,
	parseInt(hex.slice(5, 7), 16) / 255,
];

const biomesMix = (a, b, t) => [
	a[0] + (b[0] - a[0]) * t,
	a[1] + (b[1] - a[1]) * t,
	a[2] + (b[2] - a[2]) * t,
];

const biomesClamp01 = t => (t < 0 ? 0 : t > 1 ? 1 : t);

function biomesRand(x, y, seed) {
	let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967295;
}

function biomesNoise(x, y, period, seed) {
	const x0 = Math.floor(x), y0 = Math.floor(y);
	const fx = x - x0, fy = y - y0;
	const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
	const xa = ((x0 % period) + period) % period;
	const ya = ((y0 % period) + period) % period;
	const xb = (xa + 1) % period, yb = (ya + 1) % period;
	const a = biomesRand(xa, ya, seed), b = biomesRand(xb, ya, seed);
	const c = biomesRand(xa, yb, seed), d = biomesRand(xb, yb, seed);
	const top = a + (b - a) * sx;
	const bottom = c + (d - c) * sx;
	return top + (bottom - top) * sy;
}

function biomesFbm(u, v, cells, octaves, seed) {
	let sum = 0, amp = 0.5, norm = 0;
	for (let o = 0; o < octaves; o++) {
		sum += amp * biomesNoise(u * cells, v * cells, cells, seed + o * 31);
		norm += amp;
		cells *= 2;
		amp *= 0.5;
	}
	return sum / norm;
}

// relief: height of the biome floor; amp: how much texture luma adds on top
const biomesDefs = [
	{
		name: 'water', seed: 11, relief: 0.04, amp: 0.04,
		lo: biomesHex('#0b2b4d'), hi: biomesHex('#4a92b3'),
		shade(n, m) {
			const c = biomesMix(this.lo, this.hi, biomesClamp01(n * 1.25 - 0.1));
			const foam = biomesClamp01((m - 0.7) * 3.5);
			c[0] += foam * 0.18; c[1] += foam * 0.2; c[2] += foam * 0.16;
			return c;
		},
	},
	{
		name: 'sand', seed: 29, relief: 0.1, amp: 0.05,
		lo: biomesHex('#c9ad77'), hi: biomesHex('#f1dfae'),
		shade(n) {
			const c = biomesMix(this.lo, this.hi, biomesClamp01(n * 0.9 + 0.1));
			return c;
		},
	},
	{
		name: 'snow', seed: 43, relief: 0.42, amp: 0.3,
		lo: biomesHex('#c2d4e6'), hi: biomesHex('#f6fafe'),
		shade(n, m) {
			const c = biomesMix(this.lo, this.hi, biomesClamp01(n * 1.2 + 0.05));
			const crack = biomesClamp01((0.35 - m) * 2.2);
			c[0] -= crack * 0.12; c[1] -= crack * 0.1; c[2] -= crack * 0.04;
			return c;
		},
	},
	{
		name: 'forest', seed: 61, relief: 0.28, amp: 0.34,
		lo: biomesHex('#24401f'), hi: biomesHex('#6f9448'),
		shade(n, m, r) {
			const c = biomesMix(this.lo, this.hi, biomesClamp01(n * 1.1));
			const leaf = r > 0.86 ? 0.05 : 0;
			const dark = m < 0.32 ? 0.06 : 0;
			c[0] += leaf - dark; c[1] += leaf * 1.4 - dark; c[2] += leaf * 0.5 - dark;
			return c;
		},
	},
	{
		name: 'meadow', seed: 79, relief: 0.16, amp: 0.16,
		lo: biomesHex('#6f9c3d'), hi: biomesHex('#b7d074'),
		shade(n, m, r) {
			const c = biomesMix(this.lo, this.hi, biomesClamp01(n * 0.85 + 0.15));
			if (r > 0.9) { c[0] += 0.06; c[1] += 0.03; }
			return c;
		},
	},
	{
		name: 'mountains', seed: 97, relief: 0.62, amp: 0.9,
		lo: biomesHex('#6a675f'), hi: biomesHex('#d6d0c4'),
		shade(n, m) {
			const ridge = 1 - Math.abs(n * 2 - 1);
			const c = biomesMix(this.lo, this.hi, biomesClamp01(ridge * 1.1 - 0.05));
			const vein = biomesClamp01((0.5 - Math.abs(m - 0.5)) * 4 - 0.6);
			c[0] -= vein * 0.18; c[1] -= vein * 0.18; c[2] -= vein * 0.16;
			return c;
		},
	},
];

function biomesCreate(size) {
	const s = size || 256;
	const canvases = [];
	for (const def of biomesDefs) {
		const cv = document.createElement('canvas');
		cv.width = s;
		cv.height = s;
		const ctx = cv.getContext('2d');
		const img = ctx.createImageData(s, s);
		const px = img.data;
		for (let y = 0; y < s; y++) {
			for (let x = 0; x < s; x++) {
				const n = biomesFbm(x / s, y / s, 6, 4, def.seed);
				const m = biomesFbm(x / s, y / s, 12, 3, def.seed + 733);
				const c = def.shade(n, m, biomesRand(x, y, def.seed + 17));
				const grain = (biomesRand(x, y, def.seed + 29) - 0.5) * 0.05;
				const i = (y * s + x) * 4;
				px[i] = 255 * biomesClamp01(c[0] + grain);
				px[i + 1] = 255 * biomesClamp01(c[1] + grain);
				px[i + 2] = 255 * biomesClamp01(c[2] + grain);
				px[i + 3] = 255;
			}
		}
		ctx.putImageData(img, 0, 0);
		canvases.push(cv);
	}
	return { defs: biomesDefs, canvases };
}

if (typeof module !== 'undefined') module.exports = { biomesDefs, biomesRand, biomesNoise, biomesFbm };
