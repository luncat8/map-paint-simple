// owns: OpenRaster fixture generation for archive validation
// edit for: editable layer and metadata checks
const assert = require('assert');
const fs = require('fs');
const { oraEncode, oraDecode, oraUnzip, oraZip, oraCrc32 } = require('../ora.js');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=', 'base64');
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
	toBlob(callback) { callback(new Blob([png], { type: 'image/png' })); }
}
global.document = { createElement: name => { assert.strictEqual(name, 'canvas'); return new Canvas(); } };

async function decodeCheck() {
	const names = ['water', 'sand'];
	const layers = names.map(function (name, index) {
		return '<layer name="Mask — ' + name + '" src="mask' + index + '.png" x="0" y="0"/>';
	});
	layers.push('<layer name="Heightmap" src="height.png" x="0" y="0"/>');
	const encoder = new TextEncoder();
	const entries = [
		{ name: 'mimetype', data: encoder.encode('image/openraster') },
		{ name: 'stack.xml', data: encoder.encode('<image w="2" h="1"><stack>' + layers.join('') + '</stack></image>') },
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
}

(async function () {
	assert.strictEqual(oraCrc32(Buffer.from('123456789')), 0xcbf43926);
	const materials = ['water', 'sand', 'snow', 'forest', 'meadow', 'mountains'].map(function (name, index) {
		return { name: name, label: name.charAt(0).toUpperCase() + name.slice(1), source: Object.assign(new Canvas(), { width: 1, height: 1 }), assetSource: index === 0 ? Object.assign(new Canvas(), { width: 1, height: 1 }) : null };
	});
	const blob = await oraEncode(2, 1, {
		weights: new Uint8Array([255, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0]),
		heights: new Uint8Array([25, 200]),
		tileSize: 1,
		materials: materials
	});
	assert.strictEqual(blob.type, 'image/openraster');
	const files = await oraUnzip(await blob.arrayBuffer());
	assert(files.has('stack.xml'));
	assert(files.has('data/mappaint.json'));
	fs.writeFileSync(process.argv[2], Buffer.from(await blob.arrayBuffer()));
	await decodeCheck();
	console.log('ora_editable_encode=pass');
})().catch(error => { console.error(error); process.exitCode = 1; });
