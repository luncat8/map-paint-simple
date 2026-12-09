// owns: terrain pack ZIP container (whole textures, masks, heightmap, preview, scene.json)
// edit for: pack layout and scene metadata
const PACK_FORMAT = 'terrain-studio-pack';
const PACK_VERSION = 1;

async function packEncode(width, height, state) {
	const entries = [];
	const materials = [];
	for (let index = 0; index < state.materials.length; index++) {
		const material = state.materials[index];
		if (!material.source) throw new Error('A material texture is missing');
		const texture = 'textures/' + material.name + '.png';
		const mask = 'masks/' + material.name + '.png';
		entries.push({ name: texture, data: await oraPngBytes(material.source) });
		entries.push({ name: mask, data: await oraPngBytes(oraMaskLayer(width, height, state.weights, state.heights, index)) });
		materials.push({
			index: index,
			name: material.name,
			label: material.label,
			custom: Boolean(material.custom),
			assetName: material.custom ? (material.assetName || null) : null,
			texture: texture,
			mask: mask
		});
	}
	entries.push({ name: 'heightmap.png', data: await oraPngBytes(oraMaskLayer(width, height, state.weights, state.heights, 6)) });
	entries.push({ name: 'preview.png', data: await oraPngBytes(oraMergedCanvas(width, height, state)) });
	const scene = {
		format: PACK_FORMAT,
		version: PACK_VERSION,
		width: width,
		height: height,
		tileSize: state.tileSize,
		wrapXY: Boolean(state.wrapXY),
		materials: materials,
		heightmap: 'heightmap.png',
		preview: 'preview.png'
	};
	entries.unshift({ name: 'scene.json', data: new TextEncoder().encode(JSON.stringify(scene)) });
	return oraZip(entries);
}

async function packIsPack(buffer) {
	try {
		const files = await oraUnzip(buffer);
		const sceneBytes = files.get('scene.json');
		if (!sceneBytes) return false;
		const scene = JSON.parse(new TextDecoder().decode(sceneBytes));
		return Boolean(scene && scene.format === PACK_FORMAT);
	} catch {
		return false;
	}
}

async function packDecode(buffer, expect) {
	const files = await oraUnzip(buffer);
	const sceneBytes = files.get('scene.json');
	if (!sceneBytes) throw new Error('This is not a Terrain Studio pack');
	let scene;
	try { scene = JSON.parse(new TextDecoder().decode(sceneBytes)); }
	catch { throw new Error('Terrain Studio pack scene data is invalid'); }
	if (!scene || scene.format !== PACK_FORMAT) throw new Error('This is not a Terrain Studio pack');
	if (scene.version !== PACK_VERSION) throw new Error('Terrain pack format version ' + String(scene.version) + ' is not supported');
	if (scene.width !== expect.width || scene.height !== expect.height) throw new Error('Terrain pack map is ' + scene.width + ' × ' + scene.height + '; this editor paints ' + expect.width + ' × ' + expect.height);
	if (!Array.isArray(scene.materials) || scene.materials.length !== 6) throw new Error('Terrain pack scene data is corrupt');
	const masks = new Array(6).fill(null);
	for (let index = 0; index < 6; index++) {
		const row = scene.materials[index];
		if (!row || row.index !== index || row.name !== ORA_MATERIALS[index].name) throw new Error('Terrain pack scene data is corrupt');
		if (!row.mask) continue;
		if (!files.has(row.mask)) throw new Error('Terrain pack mask is missing');
		masks[index] = await oraLoadImage(files.get(row.mask), expect.width, expect.height, 0, 0);
	}
	if (!masks.some(Boolean)) throw new Error('Terrain pack has no terrain masks');
	const weights = oraWeightsFromMasks(masks, expect.width, expect.height);
	const heights = new Uint8Array(expect.width * expect.height);
	heights.fill(96);
	if (scene.heightmap) {
		if (!files.has(scene.heightmap)) throw new Error('Terrain pack heightmap is missing');
		const heightLayer = await oraLoadImage(files.get(scene.heightmap), expect.width, expect.height, 0, 0);
		if (heightLayer) {
			const pixels = heightLayer.getContext('2d').getImageData(0, 0, expect.width, expect.height).data;
			for (let pixel = 0; pixel < heights.length; pixel++) heights[pixel] = pixels[pixel * 4];
		}
	}
	const textures = [];
	const slots = new Array(6).fill(null);
	for (let index = 0; index < 6; index++) {
		const row = scene.materials[index];
		if (!row.texture || !files.has(row.texture)) throw new Error('Terrain pack texture is missing');
		const source = await oraTextureCanvas(files.get(row.texture), expect.tileSize, expect.width, expect.height);
		if (!source) continue;
		slots[index] = textures.length;
		textures.push({ id: textures.length, name: String(row.assetName || row.label || ORA_MATERIALS[index].label), source: source });
	}
	return { width: expect.width, height: expect.height, wrapXY: Boolean(scene.wrapXY), heights: heights, weights: weights, textures: textures, slots: slots };
}

if (typeof module !== 'undefined') module.exports = { packEncode, packDecode, packIsPack };
