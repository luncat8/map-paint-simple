// owns: procedural terrain textures and seamless imported material tiles
// edit for: texture synthesis, crop policy, and tile edge blending
const TEXTURE_SIZE = 128;
const TEXTURE_PIXEL_COUNT = TEXTURE_SIZE * TEXTURE_SIZE;
const TEXTURE_MATERIAL_COUNT = 6;
const TEXTURE_BASES = [
	[57, 119, 139],
	[184, 158, 112],
	[224, 233, 226],
	[57, 91, 66],
	[120, 155, 100],
	[112, 128, 119]
];

let materialTiles;

function textureInit() {
	materialTiles = new Array(TEXTURE_MATERIAL_COUNT);
	createMaterialTextures();
	app.textures = { getTile: getMaterialTexture, getSize: getTextureSize, importFor: importMaterialTexture };
}

function createMaterialTextures() {
	for (let material = 0; material < TEXTURE_MATERIAL_COUNT; material++) {
		const texture = new Uint8ClampedArray(TEXTURE_PIXEL_COUNT * 4);
		const base = TEXTURE_BASES[material];
		let offset = 0;
		for (let y = 0; y < TEXTURE_SIZE; y++) {
			const v = y * Math.PI * 2 / TEXTURE_SIZE;
			for (let x = 0; x < TEXTURE_SIZE; x++) {
				const u = x * Math.PI * 2 / TEXTURE_SIZE;
				const broad = Math.sin(u * 3 + Math.sin(v * 2) * .7);
				const cross = Math.sin(v * 4 - u * 2 + Math.cos(u * 2) * .4);
				const grain = Math.sin(u * 13 + Math.cos(v * 7)) * Math.sin(v * 11 + Math.cos(u * 5));
				let variation = broad * .09 + cross * .035 + grain * .025;
				if (material === 0) variation = Math.sin(u * 2 + Math.sin(v * 3) * .65) * .13 + cross * .055 + grain * .015;
				if (material === 1) variation = broad * .045 + cross * .025 + grain * .065;
				if (material === 2) variation = broad * .055 + cross * .025 + grain * .018;
				if (material === 3) variation = broad * .14 + cross * .05 + grain * .055;
				if (material === 4) variation = broad * .07 + Math.sin(u * 8 + v * 2) * .045 + grain * .04;
				if (material === 5) variation = Math.sin(v * 5 + Math.sin(u * 2) * .6) * .1 + cross * .045 + grain * .04;
				const tint = material === 0 ? cross * 5 : material === 2 ? -Math.max(0, -broad) * 5 : 0;
				texture[offset] = clampTextureByte(base[0] * (1 + variation) + tint * .45);
				texture[offset + 1] = clampTextureByte(base[1] * (1 + variation) + tint * .7);
				texture[offset + 2] = clampTextureByte(base[2] * (1 + variation) + tint);
				texture[offset + 3] = 255;
				offset += 4;
			}
		}
		materialTiles[material] = texture;
	}
}

function clampTextureByte(value) {
	return Math.max(0, Math.min(255, Math.round(value)));
}

function getMaterialTexture(material) {
	return materialTiles[material];
}

function getTextureSize() {
	return TEXTURE_SIZE;
}

async function importMaterialTexture(file, material) {
	const bitmap = await createImageBitmap(file);
	const sourceCanvas = document.createElement('canvas');
	sourceCanvas.width = TEXTURE_SIZE;
	sourceCanvas.height = TEXTURE_SIZE;
	const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
	const backing = sourceContext.createImageData(TEXTURE_SIZE, TEXTURE_SIZE);
	backing.data.set(materialTiles[material]);
	sourceContext.putImageData(backing, 0, 0);
	const scale = Math.max(TEXTURE_SIZE / bitmap.width, TEXTURE_SIZE / bitmap.height);
	const width = bitmap.width * scale;
	const height = bitmap.height * scale;
	sourceContext.drawImage(bitmap, (TEXTURE_SIZE - width) * .5, (TEXTURE_SIZE - height) * .5, width, height);
	const source = sourceContext.getImageData(0, 0, TEXTURE_SIZE, TEXTURE_SIZE).data;
	const horizontal = new Uint8ClampedArray(source.length);
	const seamless = new Uint8ClampedArray(source.length);
	horizontal.set(source);
	blendTextureEdges(source, horizontal, true);
	seamless.set(horizontal);
	blendTextureEdges(horizontal, seamless, false);
	materialTiles[material].set(seamless);
	bitmap.close();
}

function blendTextureEdges(source, target, horizontal) {
	const margin = 24;
	for (let distance = 0; distance < margin; distance++) {
		const blend = 1 - distance / margin;
		for (let position = 0; position < TEXTURE_SIZE; position++) {
			const first = horizontal ? (position * TEXTURE_SIZE + distance) * 4 : (distance * TEXTURE_SIZE + position) * 4;
			const opposite = horizontal ? (position * TEXTURE_SIZE + TEXTURE_SIZE - distance - 1) * 4 : ((TEXTURE_SIZE - distance - 1) * TEXTURE_SIZE + position) * 4;
			for (let channel = 0; channel < 4; channel++) {
				const middle = (source[first + channel] + source[opposite + channel]) * .5;
				target[first + channel] = source[first + channel] * (1 - blend) + middle * blend;
				target[opposite + channel] = source[opposite + channel] * (1 - blend) + middle * blend;
			}
		}
	}
}
