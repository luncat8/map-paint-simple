// owns: OpenRaster archive encoding
// edit for: ZIP packaging and OpenRaster layer metadata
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
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

async function oraEncode(width, height, layers) {
	const encoder = new TextEncoder();
	const entries = [{ name: 'mimetype', data: encoder.encode('image/openraster') }];
	const pngs = await Promise.all(layers.map(function (layer) {
		return new Promise(function (resolve, reject) {
			layer.canvas.toBlob(function (blob) {
				if (!blob) return reject(new Error('A layer could not be encoded as PNG'));
				blob.arrayBuffer().then(function (buffer) { resolve(new Uint8Array(buffer)); }, reject);
			}, 'image/png');
		});
	}));
	const xmlLayers = layers.map(function (layer, index) {
		const src = 'data/layer' + index + '.png';
		entries.push({ name: src, data: pngs[index] });
		return '<layer name="' + oraEscape(layer.name) + '" src="' + src + '" opacity="1.0" visibility="' + (layer.visible ? 'visible' : 'hidden') + '" composite-op="svg:src-over" x="0" y="0"/>';
	});
	const visible = layers.findIndex(function (layer) { return layer.visible; });
	if (visible < 0 || layers.filter(function (layer) { return layer.visible; }).length !== 1) throw new Error('Exactly one layer must be visible');
	entries.push({ name: 'stack.xml', data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?><image version="0.0.3" w="' + width + '" h="' + height + '" name="Terrain"><stack>' + xmlLayers.join('') + '</stack></image>') });
	entries.push({ name: 'mergedimage.png', data: pngs[visible] });
	return oraZip(entries);
}

if (typeof module !== 'undefined') module.exports = { oraEncode, oraZip, oraCrc32 };
