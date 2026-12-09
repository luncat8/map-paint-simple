// owns: OpenRaster archive encoding and import
// edit for: layer layout, ZIP packaging, and OpenRaster metadata
const ORA_MATERIALS = [
	{ name: 'water', label: 'Water' },
	{ name: 'sand', label: 'Sand' },
	{ name: 'snow', label: 'Snow' },
	{ name: 'forest', label: 'Forest' },
	{ name: 'meadow', label: 'Meadow' },
	{ name: 'mountains', label: 'Mountains' }
];
const ORA_FILE_LIMIT = 128 * 1024 * 1024;

function oraCrc32(bytes) {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function oraZip(entries) {
	const encoder = new TextEncoder();
	const parts = [];
	const central = [];
	let offset = 0;
	for (const entry of entries) {
		const name = encoder.encode(entry.name);
		const data = entry.data;
		const crc = oraCrc32(data);
		const local = new Uint8Array(30 + name.length);
		const localView = new DataView(local.buffer);
		localView.setUint32(0, 0x04034b50, true);
		localView.setUint16(4, 20, true);
		localView.setUint16(6, 0x800, true);
		localView.setUint32(14, crc, true);
		localView.setUint32(18, data.length, true);
		localView.setUint32(22, data.length, true);
		localView.setUint16(26, name.length, true);
		local.set(name, 30);
		const directory = new Uint8Array(46 + name.length);
		const dirView = new DataView(directory.buffer);
		dirView.setUint32(0, 0x02014b50, true);
		dirView.setUint16(4, 20, true);
		dirView.setUint16(6, 20, true);
		dirView.setUint16(8, 0x800, true);
		dirView.setUint32(16, crc, true);
		dirView.setUint32(20, data.length, true);
		dirView.setUint32(24, data.length, true);
		dirView.setUint16(28, name.length, true);
		dirView.setUint32(42, offset, true);
		directory.set(name, 46);
		parts.push(local, data);
		central.push(directory);
		offset += local.length + data.length;
	}
	const directorySize = central.reduce(function (sum, part) { return sum + part.length; }, 0);
	const end = new Uint8Array(22);
	const endView = new DataView(end.buffer);
	endView.setUint32(0, 0x06054b50, true);
	endView.setUint16(8, entries.length, true);
	endView.setUint16(10, entries.length, true);
	endView.setUint32(12, directorySize, true);
	endView.setUint32(16, offset, true);
	return new Blob(parts.concat(central, [end]), { type: 'image/openraster' });
}

function oraEscape(value) {
	return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&apos;');
}

function oraPngBytes(source) {
	return new Promise(function (resolve, reject) {
		source.toBlob(function (blob) {
			if (!blob) return reject(new Error('A layer could not be encoded as PNG'));
			blob.arrayBuffer().then(function (buffer) { resolve(new Uint8Array(buffer)); }, reject);
		}, 'image/png');
	});
}

function oraTileLayer(width, height, texture, weights, material) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	const tileSize = texture.width;
	for (let y = 0; y < height; y += tileSize) {
		for (let x = 0; x < width; x += tileSize) context.drawImage(texture, x, y);
	}
	const image = context.getImageData(0, 0, width, height);
	for (let pixel = 0; pixel < width * height; pixel++) {
		const weight = weights[pixel * 6 + material];
		let remaining = 0;
		for (let next = material; next < 6; next++) remaining += weights[pixel * 6 + next];
		image.data[pixel * 4 + 3] = remaining ? Math.round(weight * 255 / remaining) : 0;
	}
	context.putImageData(image, 0, 0);
	return canvas;
}

function oraMaskLayer(width, height, weights, heights, material) {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	const image = context.createImageData(width, height);
	for (let pixel = 0; pixel < width * height; pixel++) {
		const value = material === 6 ? heights[pixel] : weights[pixel * 6 + material];
		const offset = pixel * 4;
		image.data[offset] = value;
		image.data[offset + 1] = value;
		image.data[offset + 2] = value;
		image.data[offset + 3] = 255;
	}
	context.putImageData(image, 0, 0);
	return canvas;
}

function oraMergedCanvas(width, height, state) {
	// preview is composed from whole textures + masks; tile-size texture layers are not composited directly
	const merged = document.createElement('canvas');
	merged.width = width;
	merged.height = height;
	const context = merged.getContext('2d');
	for (let index = state.materials.length - 1; index >= 0; index--) {
		context.drawImage(oraTileLayer(width, height, state.materials[index].source, state.weights, index), 0, 0);
	}
	return merged;
}

async function oraEncode(width, height, state) {
	const encoder = new TextEncoder();
	const entries = [{ name: 'mimetype', data: encoder.encode('image/openraster') }];
	const layers = [];
	const textureLayers = [];
	state.materials.forEach(function (material, index) {
		if (!material.source) throw new Error('A material texture is missing');
		const texture = { name: 'Texture — ' + material.label, canvas: material.source, visible: false };
		textureLayers.push(texture);
		layers.push(texture);
		layers.push({ name: 'Mask — ' + material.label, canvas: oraMaskLayer(width, height, state.weights, state.heights, index), visible: false });
	});
	layers.push({ name: 'Heightmap', canvas: oraMaskLayer(width, height, state.weights, state.heights, 6), visible: false });
	const pngs = await Promise.all(layers.map(function (layer) { return oraPngBytes(layer.canvas); }));
	const xmlLayers = layers.map(function (layer, index) {
		layer.src = 'data/layer' + index + '.png';
		entries.push({ name: layer.src, data: pngs[index] });
		return '<layer name="' + oraEscape(layer.name) + '" src="' + layer.src + '" opacity="1.0" visibility="' + (layer.visible ? 'visible' : 'hidden') + '" composite-op="svg:src-over" x="0" y="0"/>';
	});
	const materials = state.materials.map(function (material, index) {
		return {
			index: index,
			name: material.name,
			label: material.label,
			custom: Boolean(material.custom),
			assetName: material.custom ? (material.assetName || null) : null,
			texture: textureLayers[index].src
		};
	});
	entries.push({ name: 'data/mappaint.json', data: encoder.encode(JSON.stringify({ format: 'terrain-studio-ora', version: 2, width: width, height: height, tileSize: state.tileSize, wrapXY: Boolean(state.wrapXY), materials: materials })) });
	entries.push({ name: 'stack.xml', data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?><image version="0.0.3" w="' + width + '" h="' + height + '" name="Terrain"><stack>' + xmlLayers.join('') + '</stack></image>') });
	entries.push({ name: 'mergedimage.png', data: await oraPngBytes(oraMergedCanvas(width, height, state)) });
	return oraZip(entries);
}

async function oraUnzip(buffer) {
	if (buffer.byteLength > ORA_FILE_LIMIT) throw new Error('OpenRaster file is larger than 128 MB');
	const bytes = new Uint8Array(buffer);
	const view = new DataView(buffer);
	let endOffset = -1;
	for (let offset = Math.max(0, bytes.length - 65557); offset <= bytes.length - 22; offset++) {
		if (view.getUint32(offset, true) === 0x06054b50) endOffset = offset;
	}
	if (endOffset < 0) throw new Error('OpenRaster ZIP directory is missing');
	const count = view.getUint16(endOffset + 10, true);
	const directoryOffset = view.getUint32(endOffset + 16, true);
	if (count > 4096) throw new Error('OpenRaster contains too many entries');
	const decoder = new TextDecoder();
	const files = new Map();
	let totalSize = 0;
	let cursor = directoryOffset;
	for (let index = 0; index < count; index++) {
		if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('OpenRaster ZIP directory is corrupt');
		const centralOffset = cursor;
		const method = view.getUint16(cursor + 10, true);
		const compressedSize = view.getUint32(cursor + 20, true);
		const uncompressedSize = view.getUint32(cursor + 24, true);
		const nameLength = view.getUint16(cursor + 28, true);
		const extraLength = view.getUint16(cursor + 30, true);
		const commentLength = view.getUint16(cursor + 32, true);
		const localOffset = view.getUint32(cursor + 42, true);
		const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
		cursor += 46 + nameLength + extraLength + commentLength;
		if (name.indexOf('../') !== -1 || name[0] === '/') throw new Error('OpenRaster contains an invalid path');
		totalSize += uncompressedSize;
		if (totalSize > ORA_FILE_LIMIT) throw new Error('OpenRaster expands beyond 128 MB');
		if (cursor > bytes.length || localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('OpenRaster entry is corrupt');
		const localNameLength = view.getUint16(localOffset + 26, true);
		const localExtraLength = view.getUint16(localOffset + 28, true);
		const dataStart = localOffset + 30 + localNameLength + localExtraLength;
		if (dataStart + compressedSize > bytes.length) throw new Error('OpenRaster entry is truncated');
		const expectedCrc = view.getUint32(centralOffset + 16, true);
		const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
		let content;
		if (method === 0) content = compressed.slice();
		else if (method === 8 && typeof DecompressionStream !== 'undefined') {
			const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
			content = new Uint8Array(await new Response(stream).arrayBuffer());
		} else throw new Error('OpenRaster uses an unsupported ZIP compression method');
		if (content.byteLength !== uncompressedSize || oraCrc32(content) !== expectedCrc) throw new Error('OpenRaster entry data is corrupt');
		if (files.has(name)) throw new Error('OpenRaster contains duplicate entries');
		files.set(name, content);
	}
	return files;
}

function oraMaterialIndex(token) {
	const value = String(token || '').trim().toLowerCase();
	for (let index = 0; index < ORA_MATERIALS.length; index++) {
		if (value === ORA_MATERIALS[index].name || value === ORA_MATERIALS[index].label.toLowerCase()) return index;
	}
	return -1;
}

async function oraLoadImage(bytes, width, height, x, y) {
	if (!bytes) return null;
	let bitmap;
	try {
		bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
	} catch {
		throw new Error('OpenRaster contains an unreadable layer image');
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	canvas.getContext('2d').drawImage(bitmap, x || 0, y || 0);
	bitmap.close();
	return canvas;
}

async function oraTextureCanvas(bytes, tileSize, mapWidth, mapHeight) {
	if (!bytes) return null;
	let bitmap;
	try {
		bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
	} catch {
		throw new Error('OpenRaster contains an unreadable texture image');
	}
	const canvas = document.createElement('canvas');
	canvas.width = tileSize;
	canvas.height = tileSize;
	const context = canvas.getContext('2d');
	// legacy map-size tiled layer: its top-left tile is one whole texture; otherwise cover-crop like a texture file import
	if (bitmap.width === mapWidth && bitmap.height === mapHeight && tileSize < mapWidth) {
		context.drawImage(bitmap, 0, 0, tileSize, tileSize, 0, 0, tileSize, tileSize);
	} else {
		const scale = Math.max(tileSize / bitmap.width, tileSize / bitmap.height);
		const scaledWidth = bitmap.width * scale;
		const scaledHeight = bitmap.height * scale;
		context.drawImage(bitmap, (tileSize - scaledWidth) * .5, (tileSize - scaledHeight) * .5, scaledWidth, scaledHeight);
	}
	bitmap.close();
	return canvas;
}

function oraFlattenLayers(node, result) {
	Array.from(node.children).forEach(function (child) {
		if (child.tagName === 'layer') result.push(child);
		else if (child.tagName === 'stack') oraFlattenLayers(child, result);
	});
}

function oraWeightsFromMasks(masks, width, height) {
	const weights = new Uint8Array(width * height * 6);
	const maskPixels = masks.map(function (canvas) { return canvas ? canvas.getContext('2d').getImageData(0, 0, width, height).data : null; });
	for (let pixel = 0; pixel < width * height; pixel++) {
		let total = 0;
		for (let material = 0; material < 6; material++) total += maskPixels[material] ? maskPixels[material][pixel * 4] : 0;
		if (!total) {
			weights[pixel * 6] = 255;
			continue;
		}
		let written = 0;
		for (let material = 0; material < 6; material++) {
			if (material === 5) {
				weights[pixel * 6 + material] = 255 - written;
				continue;
			}
			const value = maskPixels[material] ? Math.round(maskPixels[material][pixel * 4] * 255 / total) : 0;
			weights[pixel * 6 + material] = Math.min(255 - written, value);
			written += weights[pixel * 6 + material];
		}
	}
	return weights;
}

async function oraDecode(buffer, expect) {
	const files = await oraUnzip(buffer);
	const stackBytes = files.get('stack.xml');
	if (!stackBytes || new TextDecoder().decode(files.get('mimetype') || new Uint8Array()) !== 'image/openraster') throw new Error('This is not an OpenRaster file');
	let xml;
	try { xml = new DOMParser().parseFromString(new TextDecoder().decode(stackBytes), 'application/xml'); }
	catch { throw new Error('OpenRaster layer metadata is invalid'); }
	if (xml.querySelector('parsererror')) throw new Error('OpenRaster layer metadata is invalid');
	const image = xml.documentElement;
	const width = Number(image.getAttribute('w'));
	const height = Number(image.getAttribute('h'));
	if (width !== expect.width || height !== expect.height) throw new Error('OpenRaster map is ' + width + ' × ' + height + '; this editor paints ' + expect.width + ' × ' + expect.height);
	const stack = image.querySelector('stack');
	if (!stack) throw new Error('OpenRaster has no layer stack');
	const layers = [];
	oraFlattenLayers(stack, layers);
	const masks = new Array(6).fill(null);
	const textureLayers = new Array(6).fill(null);
	let heightLayer = null;
	for (const layer of layers) {
		const name = layer.getAttribute('name') || '';
		const maskMatch = name.match(/^mask\s*(?:—|–|-|:)\s*(.+)$/i);
		const maskIndex = maskMatch ? oraMaterialIndex(maskMatch[1]) : -1;
		if (maskIndex >= 0) masks[maskIndex] = await oraLoadImage(files.get(layer.getAttribute('src')), width, height, Number(layer.getAttribute('x')) || 0, Number(layer.getAttribute('y')) || 0);
		const textureMatch = name.match(/^texture\s*(?:—|–|-|:)\s*(.+)$/i);
		const textureIndex = textureMatch ? oraMaterialIndex(textureMatch[1]) : -1;
		if (textureIndex >= 0) textureLayers[textureIndex] = layer.getAttribute('src');
		if (/^heightmap$/i.test(name)) heightLayer = await oraLoadImage(files.get(layer.getAttribute('src')), width, height, Number(layer.getAttribute('x')) || 0, Number(layer.getAttribute('y')) || 0);
	}
	if (!masks.some(Boolean)) throw new Error('No named terrain masks found. Load an OpenRaster exported by Terrain Studio with layers named “Mask — Water”, etc.');
	const weights = oraWeightsFromMasks(masks, width, height);
	let heights = new Uint8Array(width * height);
	heights.fill(96);
	if (heightLayer) {
		const pixels = heightLayer.getContext('2d').getImageData(0, 0, width, height).data;
		for (let pixel = 0; pixel < heights.length; pixel++) heights[pixel] = pixels[pixel * 4];
	}
	let metadata = null;
	let wrapXY = false;
	const metadataBytes = files.get('data/mappaint.json');
	if (metadataBytes) {
		try { metadata = JSON.parse(new TextDecoder().decode(metadataBytes)); }
		catch { throw new Error('Terrain Studio texture metadata is invalid'); }
		if (!metadata || metadata.format !== 'terrain-studio-ora') metadata = null;
		else {
			if (metadata.version !== 1 && metadata.version !== 2) throw new Error('OpenRaster format version ' + String(metadata.version) + ' is not supported');
			if (!Array.isArray(metadata.materials) || metadata.materials.length !== 6) throw new Error('OpenRaster texture metadata does not match this editor');
			wrapXY = Boolean(metadata.wrapXY);
		}
	}
	const textures = [];
	const slots = new Array(6).fill(null);
	for (let index = 0; index < ORA_MATERIALS.length; index++) {
		const row = metadata ? metadata.materials[index] : null;
		if (row && (row.index !== index || row.name !== ORA_MATERIALS[index].name)) throw new Error('OpenRaster texture metadata is corrupt');
		let src = row && row.texture && files.has(row.texture) ? row.texture : null;
		if (!src && textureLayers[index] && files.has(textureLayers[index])) src = textureLayers[index];
		if (row && row.texture && !src) throw new Error('OpenRaster texture is missing');
		// version 1 stored tiled texture layers only as a preview; its whole textures are the embedded files
		if (!src || (metadata && metadata.version === 1 && !(row && row.texture))) continue;
		const source = await oraTextureCanvas(files.get(src), expect.tileSize, width, height);
		if (!source) continue;
		slots[index] = textures.length;
		textures.push({ id: textures.length, name: String((row && (row.assetName || row.label)) || ORA_MATERIALS[index].label), source: source });
	}
	return { width: width, height: height, wrapXY: wrapXY, heights: heights, weights: weights, textures: textures, slots: slots };
}

if (typeof module !== 'undefined') module.exports = { ORA_MATERIALS, oraEncode, oraDecode, oraZip, oraUnzip, oraCrc32, oraPngBytes, oraMaskLayer, oraTileLayer, oraLoadImage, oraTextureCanvas, oraMergedCanvas, oraWeightsFromMasks };
