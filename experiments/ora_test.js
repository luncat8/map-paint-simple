// owns: OpenRaster archive fixture generation for format validation
// edit for: export metadata and error cases
const assert = require('assert');
const fs = require('fs');
const { oraEncode, oraCrc32 } = require('../ora.js');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=', 'base64');
const canvas = { toBlob: callback => callback(new Blob([png], { type: 'image/png' })) };
(async function () {
	assert.strictEqual(oraCrc32(Buffer.from('123456789')), 0xcbf43926);
	const layers = [{ name: 'A & "B"', visible: false, canvas }, { name: 'Height', visible: true, canvas }];
	const blob = await oraEncode(1, 1, layers);
	assert.strictEqual(blob.type, 'image/openraster');
	fs.writeFileSync(process.argv[2], Buffer.from(await blob.arrayBuffer()));
	await assert.rejects(oraEncode(1, 1, layers.map(layer => ({ ...layer, visible: false }))));
	await assert.rejects(oraEncode(1, 1, [{ name: 'bad', visible: true, canvas: { toBlob: cb => cb(null) } }]));
	console.log('ora_encode=pass');
})().catch(error => { console.error(error); process.exitCode = 1; });
