// owns: OpenRaster fixture generation for archive validation
// edit for: editable layer and metadata checks
const assert = require('assert');
const fs = require('fs');
const { oraEncode, oraDecode, oraUnzip, oraZip, oraCrc32 } = require('../ora.js');
Object.assign(global, require('../ora.js'));
const { packEncode, packDecode, packIsPack } = require('../pack.js');

const zlib = require('zlib');
function pngBytes(width, height) {
	function chunk(type, data) {
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type), data]);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(oraCrc32(body));
		return Buffer.concat([length, body, crc]);
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	const raw = Buffer.alloc(height * (1 + width * 4));
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
class Canvas {
	constructor() { this.width = 0; this.height = 0; }
	getContext() {
		const canvas = this;
		return {
			createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
			getImageData() { return { data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }; },
			putImageData() {},
			drawImage() {}
		};
	}
	toBlob(callback) { callback(new Blob([pngBytes(this.width || 1, this.height || 1)], { type: 'image/png' })); }
}
global.document = { createElement: name => { assert.strictEqual(name, 'canvas'); return new Canvas(); } };

async function decodeCheck() {
	const names = ['water', 'sand'];
	const layers = names.map(function (name, index) {
		return '<layer name="Texture — ' + name + '" src="tex' + index + '.png" x="0" y="0"/>'
			+ '<layer name="Mask — ' + name + '" src="mask' + index + '.png" x="0" y="0"/>';
	});
	layers.push('<layer name="Heightmap" src="height.png" x="0" y="0"/>');
	const encoder = new TextEncoder();
	const entries = [
		{ name: 'mimetype', data: encoder.encode('image/openraster') },
		{ name: 'stack.xml', data: encoder.encode('<image w="2" h="1"><stack>' + layers.join('') + '</stack></image>') },
		{ name: 'tex0.png', data: new Uint8Array([200, 0]) },
		{ name: 'tex1.png', data: new Uint8Array([201, 0]) },
		{ name: 'mask0.png', data: new Uint8Array([120, 0]) },
		{ name: 'mask1.png', data: new Uint8Array([135, 0]) },
		{ name: 'height.png', data: new Uint8Array([25, 201]) }
	];
	global.DOMParser = class {
		parseFromString(source) {
			const parsedLayers = Array.from(source.matchAll(/<layer ([^>]+)>/g), function (match) {
				const attributes = Object.fromEntries(Array.from(match[1].matchAll(/([\w-]+)="([^"]*)"/g), value => [value[1], value[2]]));
				return { tagName: 'layer', children: [], getAttribute: key => attributes[key] || null };
			});
			const stack = { children: parsedLayers };
			return {
				querySelector: () => null,
				documentElement: {
					children: [stack],
					getAttribute: key => ({ w: '2', h: '1' })[key] || null,
					querySelector: name => name === 'stack' ? stack : null
				}
			};
		}
	};
	global.createImageBitmap = async function (source) {
		const bytes = new Uint8Array(await source.arrayBuffer());
		return { width: 2, height: 1, pixels: bytes, close() {} };
	};
	class RasterCanvas extends Canvas {
		getContext() {
			const canvas = this;
			const data = canvas.data || (canvas.data = new Uint8ClampedArray(this.width * this.height * 4));
			return {
				drawImage(bitmap) {
					for (let pixel = 0; pixel < canvas.width * canvas.height; pixel++) {
						const offset = pixel * 4;
						data.fill(bitmap.pixels[pixel] || 0, offset, offset + 3);
						data[offset + 3] = 255;
					}
				},
				getImageData() { return { data: data.slice() }; }
			};
		}
	}
	global.document = { createElement: () => new RasterCanvas() };
	const staged = await oraDecode(await oraZip(entries).arrayBuffer(), { width: 2, height: 1, tileSize: 1 });
	assert.deepStrictEqual(Array.from(staged.weights.slice(0, 6)), [120, 135, 0, 0, 0, 0]);
	assert.deepStrictEqual(Array.from(staged.weights.slice(6, 12)), [255, 0, 0, 0, 0, 0]);
	assert.deepStrictEqual(Array.from(staged.heights), [25, 201]);
	assert.strictEqual(staged.wrapXY, false);
	assert.deepStrictEqual(staged.slots, [0, 1, null, null, null, null]);
	assert.deepStrictEqual(staged.textures.map(function (texture) { return texture.name; }), ['Water', 'Sand']);
	assert.strictEqual(staged.textures[0].source.width, 1);

	const allNames = ['water', 'sand', 'snow', 'forest', 'meadow', 'mountains'];
	const metadata = {
		format: 'terrain-studio-ora', version: 2, width: 2, height: 1, tileSize: 1, wrapXY: true,
		materials: allNames.map(function (name, index) {
			return {
				index: index, name: name, label: name.charAt(0).toUpperCase() + name.slice(1),
				custom: index === 0, assetName: index === 0 ? 'my-water.png' : null,
				texture: index === 0 ? 'embedded0.png' : index === 1 ? 'tex1.png' : null
			};
		})
	};
	entries.push({ name: 'embedded0.png', data: new Uint8Array([222, 0]) });
	entries.push({ name: 'data/mappaint.json', data: encoder.encode(JSON.stringify(metadata)) });
	const stagedV2 = await oraDecode(await oraZip(entries).arrayBuffer(), { width: 2, height: 1, tileSize: 1 });
	assert.strictEqual(stagedV2.wrapXY, true);
	assert.deepStrictEqual(stagedV2.slots, [0, 1, null, null, null, null]);
	assert.deepStrictEqual(stagedV2.textures.map(function (texture) { return texture.name; }), ['my-water.png', 'Sand']);
	assert.strictEqual(stagedV2.textures[0].source.getContext().getImageData(0, 0, 1, 1).data[0], 222);

	const packScene = {
		format: 'terrain-studio-pack', version: 1, width: 2, height: 1, tileSize: 1, wrapXY: true,
		materials: allNames.map(function (name, index) {
			return {
				index: index, name: name, label: name.charAt(0).toUpperCase() + name.slice(1),
				custom: index === 1, assetName: index === 1 ? 'dunes.png' : null,
				texture: 'textures/' + name + '.png', mask: 'masks/' + name + '.png'
			};
		}),
		heightmap: 'heightmap.png', preview: 'preview.png'
	};
	const packEntries = [{ name: 'scene.json', data: encoder.encode(JSON.stringify(packScene)) }];
	allNames.forEach(function (name, index) {
		packEntries.push({ name: 'textures/' + name + '.png', data: new Uint8Array([210 + index, 0]) });
		packEntries.push({ name: 'masks/' + name + '.png', data: new Uint8Array([index === 0 ? 120 : index === 1 ? 135 : 0, 0]) });
	});
	packEntries.push({ name: 'heightmap.png', data: new Uint8Array([25, 201]) });
	const packBuffer = await oraZip(packEntries).arrayBuffer();
	assert.strictEqual(await packIsPack(packBuffer), true);
	assert.strictEqual(await packIsPack(await oraZip(entries).arrayBuffer()), false);
	const stagedPack = await packDecode(packBuffer, { width: 2, height: 1, tileSize: 1 });
	assert.deepStrictEqual(Array.from(stagedPack.weights.slice(0, 6)), [120, 135, 0, 0, 0, 0]);
	assert.deepStrictEqual(Array.from(stagedPack.weights.slice(6, 12)), [255, 0, 0, 0, 0, 0]);
	assert.deepStrictEqual(Array.from(stagedPack.heights), [25, 201]);
	assert.strictEqual(stagedPack.wrapXY, true);
	assert.deepStrictEqual(stagedPack.slots, [0, 1, 2, 3, 4, 5]);
	assert.strictEqual(stagedPack.textures.length, 6);
	assert.strictEqual(stagedPack.textures[1].name, 'dunes.png');
	assert.strictEqual(stagedPack.textures[0].source.getContext().getImageData(0, 0, 1, 1).data[0], 210);
}

(async function () {
	assert.strictEqual(oraCrc32(Buffer.from('123456789')), 0xcbf43926);
	const materials = ['water', 'sand', 'snow', 'forest', 'meadow', 'mountains'].map(function (name, index) {
		return { name: name, label: name.charAt(0).toUpperCase() + name.slice(1), source: Object.assign(new Canvas(), { width: 1, height: 1 }), custom: index === 0, assetName: index === 0 ? 'water.png' : null };
	});
	const blob = await oraEncode(2, 1, {
		weights: new Uint8Array([255, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0]),
		heights: new Uint8Array([25, 200]),
		tileSize: 1,
		wrapXY: true,
		materials: materials
	});
	assert.strictEqual(blob.type, 'image/openraster');
	const files = await oraUnzip(await blob.arrayBuffer());
	assert(files.has('stack.xml'));
	assert(files.has('data/mappaint.json'));
	assert(!files.has('data/mappaint/texture-0.png'));
	const encodedMetadata = JSON.parse(new TextDecoder().decode(files.get('data/mappaint.json')));
	assert.strictEqual(encodedMetadata.version, 2);
	assert.strictEqual(encodedMetadata.wrapXY, true);
	assert.strictEqual(encodedMetadata.materials[0].texture, 'data/layer0.png');
	assert.strictEqual(encodedMetadata.materials[0].custom, true);
	assert.strictEqual(encodedMetadata.materials[0].assetName, 'water.png');
	assert.strictEqual(encodedMetadata.materials[1].texture, 'data/layer2.png');
	assert.strictEqual(encodedMetadata.materials[1].custom, false);
	const packBlob = await packEncode(2, 1, {
		weights: new Uint8Array([255, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0]),
		heights: new Uint8Array([25, 200]),
		tileSize: 1,
		wrapXY: true,
		materials: materials
	});
	const packFiles = await oraUnzip(await packBlob.arrayBuffer());
	assert(packFiles.has('scene.json'));
	assert(packFiles.has('textures/water.png'));
	assert(packFiles.has('masks/water.png'));
	assert(packFiles.has('heightmap.png'));
	assert(packFiles.has('preview.png'));
	assert(!packFiles.has('stack.xml'));
	const packSceneEncoded = JSON.parse(new TextDecoder().decode(packFiles.get('scene.json')));
	assert.strictEqual(packSceneEncoded.format, 'terrain-studio-pack');
	assert.strictEqual(packSceneEncoded.version, 1);
	assert.strictEqual(packSceneEncoded.wrapXY, true);
	assert.strictEqual(packSceneEncoded.materials[0].texture, 'textures/water.png');
	assert.strictEqual(packSceneEncoded.materials[0].mask, 'masks/water.png');
	assert.strictEqual(packSceneEncoded.materials[0].custom, true);
	assert.strictEqual(packSceneEncoded.materials[1].custom, false);
	fs.writeFileSync(process.argv[2], Buffer.from(await blob.arrayBuffer()));
	fs.writeFileSync(process.argv[3], Buffer.from(await packBlob.arrayBuffer()));
	await decodeCheck();
	console.log('ora_editable_encode=pass');
})().catch(error => { console.error(error); process.exitCode = 1; });
