// owns: .mappaint project container encode/decode and the unsaved-changes flag
// edit for: format version, validation limits, and payload layout
const PROJECT_MAGIC = 'MPNT';
const PROJECT_VERSION = 1;
const PROJECT_TILE_POLICY = 1;
const PROJECT_SLOT_COUNT = 6;
const PROJECT_MATERIAL_COUNT = 6;
const PROJECT_MANIFEST_LIMIT = 1024 * 1024;
const PROJECT_TEXTURE_LIMIT = 128;
const PROJECT_TOTAL_LIMIT = 128 * 1024 * 1024;
const PROJECT_PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let projectDirty = false;

function projectMarkDirty() {
	projectDirty = true;
}

function projectIsDirty() {
	return projectDirty;
}

function projectMarkSaved() {
	projectDirty = false;
}

function projectPngBytes(source) {
	return new Promise(function (resolve, reject) {
		source.toBlob(function (blob) {
			if (!blob) {
				reject(new Error('A texture could not be encoded as PNG'));
				return;
			}
			blob.arrayBuffer().then(resolve, reject);
		}, 'image/png');
	});
}

async function projectEncode(state) {
	const textures = state.textures;
	if (!state.slots || state.slots.length !== PROJECT_SLOT_COUNT) throw new Error('Material slots are missing');
	state.slots.forEach(function (id) {
		if (id !== null && (!Number.isInteger(id) || id < 0 || id >= textures.length)) {
			throw new Error('A material slot references a texture that is not in the library');
		}
	});
	const payloads = [];
	for (const texture of textures) {
		payloads.push(await projectPngBytes(texture.source));
	}
	const manifest = {
		version: PROJECT_VERSION,
		width: state.width,
		height: state.height,
		wrapXY: Boolean(state.wrapXY),
		tileSize: state.tileSize,
		tilePolicy: PROJECT_TILE_POLICY,
		textures: textures.map(function (texture, index) {
			return { id: index, name: texture.name, byteLength: payloads[index].byteLength };
		}),
		slots: state.slots.slice()
	};
	const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
	const header = new Uint8Array(8);
	for (let index = 0; index < 4; index++) header[index] = PROJECT_MAGIC.charCodeAt(index);
	new DataView(header.buffer).setUint32(4, manifestBytes.length, true);
	return new Blob([header, manifestBytes, state.heights, state.weights].concat(payloads), { type: 'application/octet-stream' });
}

async function projectTextureSource(payload, tileSize) {
	if (payload.length < PROJECT_PNG_SIGNATURE.length || PROJECT_PNG_SIGNATURE.some(function (byte, index) { return payload[index] !== byte; })) {
		throw new Error('Project contains a texture that is not a PNG');
	}
	let bitmap;
	try {
		bitmap = await createImageBitmap(new Blob([payload], { type: 'image/png' }));
	} catch {
		throw new Error('Project contains an unreadable texture');
	}
	try {
		if (bitmap.width !== tileSize || bitmap.height !== tileSize) {
			throw new Error('Project texture is ' + bitmap.width + ' × ' + bitmap.height + '; expected ' + tileSize + ' × ' + tileSize);
		}
		const canvas = document.createElement('canvas');
		canvas.width = tileSize;
		canvas.height = tileSize;
		canvas.getContext('2d').drawImage(bitmap, 0, 0);
		return canvas;
	} finally {
		bitmap.close();
	}
}

async function projectDecode(buffer, expect) {
	const bytes = new Uint8Array(buffer);
	if (bytes.byteLength > PROJECT_TOTAL_LIMIT) throw new Error('Project file is larger than 128 MB');
	if (bytes.byteLength < 8) throw new Error('Project file is truncated');
	for (let index = 0; index < 4; index++) {
		if (bytes[index] !== PROJECT_MAGIC.charCodeAt(index)) throw new Error('This is not a Terrain Studio project file');
	}
	const manifestLength = new DataView(buffer).getUint32(4, true);
	if (manifestLength > PROJECT_MANIFEST_LIMIT) throw new Error('Project manifest is larger than 1 MB');
	if (8 + manifestLength > bytes.byteLength) throw new Error('Project file is truncated');
	let manifest;
	try {
		manifest = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + manifestLength)));
	} catch {
		throw new Error('Project manifest is not valid JSON');
	}
	if (!manifest || typeof manifest !== 'object') throw new Error('Project manifest is corrupt');
	if (manifest.version !== PROJECT_VERSION) throw new Error('Project format version ' + String(manifest.version) + ' is not supported');
	if ([manifest.width, manifest.height, manifest.tileSize, manifest.tilePolicy].some(function (value) { return typeof value !== 'number'; })) {
		throw new Error('Project manifest is corrupt');
	}
	if (manifest.width !== expect.width || manifest.height !== expect.height) {
		throw new Error('Project map is ' + manifest.width + ' × ' + manifest.height + '; this editor paints ' + expect.width + ' × ' + expect.height);
	}
	if (manifest.tileSize !== expect.tileSize) throw new Error('Project textures are ' + manifest.tileSize + ' px; this editor uses ' + expect.tileSize + ' px');
	if (manifest.tilePolicy !== PROJECT_TILE_POLICY) throw new Error('Project tile policy ' + manifest.tilePolicy + ' is not supported');
	const textures = manifest.textures;
	if (!Array.isArray(textures) || textures.length > PROJECT_TEXTURE_LIMIT) throw new Error('Project texture list is corrupt');
	const ids = new Set();
	let payloadBytes = 0;
	for (const entry of textures) {
		if (!entry || !Number.isInteger(entry.id) || entry.id < 0 || typeof entry.name !== 'string' || !Number.isInteger(entry.byteLength) || entry.byteLength < 0) {
			throw new Error('Project texture list is corrupt');
		}
		if (ids.has(entry.id)) throw new Error('Project texture ids are not unique');
		ids.add(entry.id);
		payloadBytes += entry.byteLength;
	}
	const slots = manifest.slots;
	if (!Array.isArray(slots) || slots.length !== PROJECT_SLOT_COUNT) throw new Error('Project material slots are corrupt');
	for (const id of slots) {
		if (id !== null && !ids.has(id)) throw new Error('Project references a texture that is not in the file');
	}
	const count = expect.width * expect.height;
	const expected = 8 + manifestLength + count + count * PROJECT_MATERIAL_COUNT + payloadBytes;
	if (bytes.byteLength !== expected) throw new Error(bytes.byteLength < expected ? 'Project file is truncated' : 'Project file has trailing data');
	const offset = 8 + manifestLength;
	const heights = bytes.slice(offset, offset + count);
	const weights = bytes.slice(offset + count, offset + count + count * PROJECT_MATERIAL_COUNT);
	for (let pixel = 0; pixel < count; pixel++) {
		let sum = 0;
		const base = pixel * PROJECT_MATERIAL_COUNT;
		for (let material = 0; material < PROJECT_MATERIAL_COUNT; material++) sum += weights[base + material];
		if (sum !== 255) throw new Error('Project weight data is corrupt near pixel ' + pixel);
	}
	const staged = [];
	let cursor = offset + count + count * PROJECT_MATERIAL_COUNT;
	for (const entry of textures) {
		const payload = bytes.subarray(cursor, cursor + entry.byteLength);
		cursor += entry.byteLength;
		staged.push({ id: entry.id, name: entry.name, source: await projectTextureSource(payload, expect.tileSize) });
	}
	return {
		width: manifest.width,
		height: manifest.height,
		wrapXY: Boolean(manifest.wrapXY),
		heights: heights,
		weights: weights,
		textures: staged,
		slots: slots.slice()
	};
}

function projectDownload(blob, name) {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

if (typeof module !== 'undefined') module.exports = { projectEncode, projectDecode, projectDownload, projectMarkDirty, projectIsDirty, projectMarkSaved };
