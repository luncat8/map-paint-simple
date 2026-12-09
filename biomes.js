// owns: biome table, procedural tiles, thumbnails, and seamless image imports
// edit for: biome look, tile size, crop policy, and seam blending
const BIOME_TILE_SIZE = 256;
const BIOME_INDEX = { water: 0, sand: 1, snow: 2, forest: 3, meadow: 4, mountains: 5 };

function biomeColor(hex) {
	return [
		parseInt(hex.slice(1, 3), 16) / 255,
		parseInt(hex.slice(3, 5), 16) / 255,
		parseInt(hex.slice(5, 7), 16) / 255
	];
}

function biomeClamp01(value) {
	return value < 0 ? 0 : value > 1 ? 1 : value;
}

function biomeMix(out, lo, hi, t) {
	const k = biomeClamp01(t);
	out[0] = lo[0] + (hi[0] - lo[0]) * k;
	out[1] = lo[1] + (hi[1] - lo[1]) * k;
	out[2] = lo[2] + (hi[2] - lo[2]) * k;
	return out;
}

const BIOME_SHADE = [0, 0, 0];

function shadeWater(n, m, r, def) {
	const c = biomeMix(BIOME_SHADE, def.lo, def.hi, n * 1.25 - .1);
	const foam = biomeClamp01((m - .7) * 3.5);
	c[0] += foam * .18;
	c[1] += foam * .2;
	c[2] += foam * .16;
	return c;
}

function shadeSand(n, m, r, def) {
	return biomeMix(BIOME_SHADE, def.lo, def.hi, n * .9 + .1);
}

function shadeSnow(n, m, r, def) {
	const c = biomeMix(BIOME_SHADE, def.lo, def.hi, n * 1.2 + .05);
	const crack = biomeClamp01((.35 - m) * 2.2);
	c[0] -= crack * .12;
	c[1] -= crack * .1;
	c[2] -= crack * .04;
	return c;
}

function shadeForest(n, m, r, def) {
	const c = biomeMix(BIOME_SHADE, def.lo, def.hi, n * 1.1);
	const leaf = r > .86 ? .05 : 0;
	const dark = m < .32 ? .06 : 0;
	c[0] += leaf - dark;
	c[1] += leaf * 1.4 - dark;
	c[2] += leaf * .5 - dark;
	return c;
}

function shadeMeadow(n, m, r, def) {
	const c = biomeMix(BIOME_SHADE, def.lo, def.hi, n * .85 + .15);
	if (r > .9) {
		c[0] += .06;
		c[1] += .03;
	}
	return c;
}

function shadeMountains(n, m, r, def) {
	const ridge = 1 - Math.abs(n * 2 - 1);
	const c = biomeMix(BIOME_SHADE, def.lo, def.hi, ridge * 1.1 - .05);
	const vein = biomeClamp01((.5 - Math.abs(m - .5)) * 4 - .6);
	c[0] -= vein * .18;
	c[1] -= vein * .18;
	c[2] -= vein * .16;
	return c;
}

const BIOME_DEFS = [
	{
		name: 'water', label: 'Water', dot: '#4d91a0', elevation: 20, seed: 11, cells: 4, detail: .08, grain: .03,
		lo: biomeColor('#0b2b4d'), hi: biomeColor('#4a92b3'), shade: shadeWater
	},
	{
		name: 'sand', label: 'Sand', dot: '#c2a978', elevation: 48, seed: 29, cells: 10, detail: .12, grain: .09,
		lo: biomeColor('#c9ad77'), hi: biomeColor('#f1dfae'), shade: shadeSand
	},
	{
		name: 'snow', label: 'Snow', dot: '#d5e3df', elevation: 226, seed: 43, cells: 5, detail: .05, grain: .04,
		lo: biomeColor('#c2d4e6'), hi: biomeColor('#f6fafe'), shade: shadeSnow
	},
	{
		name: 'forest', label: 'Forest hills', dot: '#4f765d', elevation: 133, seed: 61, cells: 9, detail: .22, grain: .08,
		lo: biomeColor('#24401f'), hi: biomeColor('#6f9448'), shade: shadeForest
	},
	{
		name: 'meadow', label: 'Meadow', dot: '#83a872', elevation: 96, seed: 79, cells: 10, detail: .18, grain: .07,
		lo: biomeColor('#6f9c3d'), hi: biomeColor('#b7d074'), shade: shadeMeadow
	},
	{
		name: 'mountains', label: 'Mountains', dot: '#84938b', elevation: 205, seed: 97, cells: 6, detail: .24, grain: .09,
		lo: biomeColor('#6a675f'), hi: biomeColor('#d6d0c4'), shade: shadeMountains
	}
];

function biomesCreate(size) {
	const tileSize = size || BIOME_TILE_SIZE;
	const count = BIOME_DEFS.length;
	const tiles = new Array(count);
	const defaults = new Array(count);
	const canvases = new Array(count);
	const contexts = new Array(count);

	for (let index = 0; index < count; index++) {
		defaults[index] = biomesSynthesize(BIOME_DEFS[index], tileSize);
		tiles[index] = defaults[index].slice();
		const canvas = document.createElement('canvas');
		canvas.width = tileSize;
		canvas.height = tileSize;
		const context = canvas.getContext('2d');
		biomesPaintTile(context, tiles[index], tileSize);
		canvases[index] = canvas;
		contexts[index] = context;
	}

	return {
		defs: BIOME_DEFS,
		index: BIOME_INDEX,
		tiles: tiles,
		canvases: canvases,
		getSize: function () { return tileSize; },
		thumbnail: function (index, side) { return biomesThumbnail(canvases[index], side); },
		decodeTexture: function (file) { return biomesDecodeTexture(file, tileSize); },
		setTexture: function (index, source) {
			const pixels = source ? biomesMakeTile(source, defaults[index], tileSize) : defaults[index];
			tiles[index].set(pixels);
			biomesPaintTile(contexts[index], pixels, tileSize);
		}
	};
}

function biomesSynthesize(def, size) {
	const pixels = new Uint8ClampedArray(size * size * 4);
	let offset = 0;
	for (let y = 0; y < size; y++) {
		const v = y / size;
		for (let x = 0; x < size; x++) {
			const u = x / size;
			const n = noiseFbm(u, v, def.cells, 4, def.seed);
			const m = noiseFbm(u, v, def.cells * 2, 3, def.seed + 733);
			const detail = noiseFbm(u, v, def.cells * 5, 3, def.seed + 401) - .5;
			const grain = (noiseRand(x, y, def.seed + 29) - .5) * def.grain;
			const variation = detail * def.detail + grain;
			const color = def.shade(n, m, noiseRand(x, y, def.seed + 17), def);
			pixels[offset] = 255 * biomeClamp01(color[0] + variation);
			pixels[offset + 1] = 255 * biomeClamp01(color[1] + variation);
			pixels[offset + 2] = 255 * biomeClamp01(color[2] + variation);
			pixels[offset + 3] = 255;
			offset += 4;
		}
	}
	return pixels;
}

function biomesPaintTile(context, pixels, size) {
	const image = context.createImageData(size, size);
	image.data.set(pixels);
	context.putImageData(image, 0, 0);
}

function biomesThumbnail(source, size) {
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const context = canvas.getContext('2d');
	context.drawImage(source, 0, 0, size, size);
	return canvas.toDataURL('image/png');
}

async function biomesDecodeTexture(file, tileSize) {
	const bitmap = await createImageBitmap(file);
	try {
		const source = document.createElement('canvas');
		source.width = source.height = tileSize;
		const scale = Math.max(tileSize / bitmap.width, tileSize / bitmap.height);
		const width = bitmap.width * scale;
		const height = bitmap.height * scale;
		source.getContext('2d').drawImage(bitmap, (tileSize - width) * .5, (tileSize - height) * .5, width, height);
		return source;
	} finally {
		bitmap.close();
	}
}

function biomesMakeTile(source, backing, tileSize) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = tileSize;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	biomesPaintTile(context, backing, tileSize);
	context.drawImage(source, 0, 0);
	const cropped = context.getImageData(0, 0, tileSize, tileSize).data;
	const horizontal = cropped.slice();
	biomesBlendSeam(cropped, horizontal, tileSize, true);
	const seamless = horizontal.slice();
	biomesBlendSeam(horizontal, seamless, tileSize, false);
	return seamless;
}

function biomesBlendSeam(source, target, size, horizontal) {
	const margin = Math.max(8, size >> 3);
	for (let distance = 0; distance < margin; distance++) {
		const blend = 1 - distance / margin;
		for (let position = 0; position < size; position++) {
			const first = horizontal ? (position * size + distance) * 4 : (distance * size + position) * 4;
			const opposite = horizontal ? (position * size + size - distance - 1) * 4 : ((size - distance - 1) * size + position) * 4;
			for (let channel = 0; channel < 4; channel++) {
				const middle = (source[first + channel] + source[opposite + channel]) * .5;
				target[first + channel] = source[first + channel] * (1 - blend) + middle * blend;
				target[opposite + channel] = source[opposite + channel] * (1 - blend) + middle * blend;
			}
		}
	}
}

if (typeof module !== 'undefined') module.exports = { BIOME_DEFS, BIOME_INDEX, biomesCreate, biomesBlendSeam };
