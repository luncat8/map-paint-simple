// owns: headless checks and benchmarks for the map core
// edit for: new core assertions or measured budgets
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = ['noise.js', 'biomes.js', 'paint.js', 'mapgen.js', 'refine.js', 'view.js', 'project.js']
	.map(function (name) { return fs.readFileSync(path.join(root, name), 'utf8'); })
	.join('\n');

function makeCanvas(width, height) {
	const context = {
		lastImage: null,
		lastRect: null,
		createImageData: function (w, h) {
			return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
		},
		putImageData: function (image, dx, dy, dirtyX, dirtyY, dirtyWidth, dirtyHeight) {
			context.lastImage = image;
			context.lastRect = { x: dirtyX, y: dirtyY, w: dirtyWidth, h: dirtyHeight };
		},
		getImageData: function (x, y, w, h) {
			return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
		},
		drawCalls: 0,
		clearRect: function () {},
		drawImage: function () { context.drawCalls++; }
	};
	return {
		width: width || 1,
		height: height || 1,
		style: {},
		context: context,
		getContext: function () { return context; },
		getBoundingClientRect: function () {
			return { left: 0, top: 0, width: this.width, height: this.height };
		},
		toDataURL: function () { return 'data:,'; },
		toBlob: function (callback) { callback(null); }
	};
}

const documentStub = {
	createElement: function (tag) {
		if (tag === 'canvas') return makeCanvas(1, 1);
		return { style: {}, appendChild: function () {}, remove: function () {}, click: function () {} };
	},
	body: { appendChild: function () {}, removeChild: function () {} }
};

const api = new Function('document', 'createImageBitmap', 'requestAnimationFrame', 'URL', source +
	'\nreturn { biomesCreate, paintCreate, mapgenIsland, refineCreate, viewCreate, BIOME_INDEX, biomesBlendSeam, projectEncode, projectDecode, projectDownload, projectMarkDirty, projectIsDirty, projectMarkSaved };')
	(documentStub, function () { return { width: 64, height: 64, close: function () {} }; }, function () { return 0; }, { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} });

let failures = 0;
function check(name, condition, detail) {
	if (condition) {
		console.log('pass ' + name + (detail ? ' ' + detail : ''));
		return;
	}
	failures++;
	console.log('FAIL ' + name + (detail ? ' ' + detail : ''));
}

function sumWeights(weights, pixel) {
	let sum = 0;
	for (let material = 0; material < 6; material++) sum += weights[pixel * 6 + material];
	return sum;
}

function blendedPixels(weights) {
	let blended = 0;
	for (let pixel = 0; pixel < weights.length / 6; pixel++) {
		let ones = 0;
		for (let material = 0; material < 6; material++) if (weights[pixel * 6 + material] === 255) ones++;
		if (ones !== 1) blended++;
	}
	return blended;
}

const biomes = api.biomesCreate(64);
check('biomes.count', biomes.defs.length === 6 && biomes.tiles.length === 6, 'defs=' + biomes.defs.length);
check('biomes.tilePixels', biomes.tiles.every(function (tile) { return tile.length === 64 * 64 * 4; }));

let crossEdge = 0;
let innerEdge = 0;
for (let biome = 0; biome < 6; biome++) {
	const tile = biomes.tiles[biome];
	for (let y = 0; y < 64; y++) {
		const left = (y * 64) * 4;
		const right = (y * 64 + 63) * 4;
		const next = (y * 64 + 1) * 4;
		for (let channel = 0; channel < 3; channel++) {
			crossEdge += Math.abs(tile[left + channel] - tile[right + channel]);
			innerEdge += Math.abs(tile[left + channel] - tile[next + channel]);
		}
	}
}
check('biomes.seam', crossEdge < innerEdge * 4 + 1000, 'cross=' + crossEdge + ' inner=' + innerEdge);

(function seamCheck() {
	const size = 32;
	const source = new Uint8ClampedArray(size * size * 4);
	for (let i = 0; i < source.length; i++) source[i] = (i * 37) & 255;
	for (let i = 3; i < source.length; i += 4) source[i] = 255;
	const horizontal = new Uint8ClampedArray(source.length);
	horizontal.set(source);
	api.biomesBlendSeam(source, horizontal, size, true);
	const seamless = new Uint8ClampedArray(source.length);
	seamless.set(horizontal);
	api.biomesBlendSeam(horizontal, seamless, size, false);
	let seamBugs = 0;
	for (let y = 0; y < size; y++) {
		for (let c = 0; c < 4; c++) {
			if (seamless[(y * size) * 4 + c] !== seamless[(y * size + size - 1) * 4 + c]) seamBugs++;
			if (seamless[y * 4 + c] !== seamless[((size - 1) * size + y) * 4 + c]) seamBugs++;
		}
	}
	const center = ((size >> 1) * size + (size >> 1)) * 4;
	const interiorKept = seamless[center] === source[center] && seamless[center + 1] === source[center + 1];
	check('biomes.importSeam', seamBugs === 0, 'bad=' + seamBugs);
	check('biomes.importInterior', interiorKept);
})();

const paint = api.paintCreate(160, 120, biomes);
const island = api.mapgenIsland(160, 120, biomes);
check('paint.load', paint.load(island) === true);
let weightBugs = 0;
let landPixels = 0;
let waterPixels = 0;
for (let pixel = 0; pixel < paint.count; pixel++) {
	if (sumWeights(paint.weights, pixel) !== 255) weightBugs++;
	const water = paint.weights[pixel * 6];
	if (water > 200) waterPixels++;
	if (water < 40) landPixels++;
}
check('paint.weightSum', weightBugs === 0, 'bad=' + weightBugs);
check('paint.island', waterPixels > 100 && landPixels > 100, 'water=' + waterPixels + ' land=' + landPixels);

const wrapPaint = api.paintCreate(32, 32, biomes);
wrapPaint.setTarget('height', false);
wrapPaint.setMode('none');
wrapPaint.setBrushSize(8);
wrapPaint.setBiome(api.BIOME_INDEX.snow);
wrapPaint.setWrapXY(true);
wrapPaint.beginStroke();
wrapPaint.stamp(1, 1);
wrapPaint.endStroke();
const wrappedCorner = (31 * 32 + 31) * 6 + api.BIOME_INDEX.snow;
const wrappedDirty = wrapPaint.takeDirty();
check('paint.wrapXYCorner', wrapPaint.weights[wrappedCorner] === 255);
check('paint.wrapXYDirty', wrappedDirty.x0 === 0 && wrappedDirty.y0 === 0 && wrappedDirty.x1 === 31 && wrappedDirty.y1 === 31);

const fixedPaint = api.paintCreate(32, 32, biomes);
const fixedWeights = fixedPaint.weights.slice();
fixedPaint.setTarget('texture', false);
fixedPaint.setBrushSize(8);
fixedPaint.setCustomHeight(true);
fixedPaint.setHeightLevel(300);
check('paint.heightLevelClamp', fixedPaint.heightTarget() === 255);
fixedPaint.setHeightLevel(77);
fixedPaint.setMode('none');
fixedPaint.beginStroke();
fixedPaint.stamp(16, 16);
fixedPaint.endStroke();
check('paint.fixedHeightOnly', fixedPaint.heights[16 * 32 + 16] === 77 && fixedPaint.weights.every(function (value, index) { return value === fixedWeights[index]; }));
fixedPaint.setBiome(api.BIOME_INDEX.snow);
fixedPaint.beginStroke();
fixedPaint.stamp(25, 25);
fixedPaint.endStroke();
check('paint.fixedHeightIndependent', fixedPaint.heights[25 * 32 + 25] === 77);
fixedPaint.undo();
check('paint.fixedHeightUndo', fixedPaint.heights[25 * 32 + 25] === 0 && fixedPaint.heights[16 * 32 + 16] === 77);
fixedPaint.setCustomHeight(false);
fixedPaint.setBiome(api.BIOME_INDEX.mountains);
fixedPaint.beginStroke();
fixedPaint.stamp(8, 8);
fixedPaint.endStroke();
check('paint.materialHeightDefault', fixedPaint.heightTarget() === biomes.defs[api.BIOME_INDEX.mountains].elevation && fixedPaint.heights[8 * 32 + 8] === fixedPaint.heightTarget());
fixedPaint.undo();
check('paint.materialHeightUndo', fixedPaint.heights[8 * 32 + 8] === 0);

const center = 60 * 160 + 80;
const meadowBefore = paint.weights[center * 6 + api.BIOME_INDEX.meadow];
const heightBefore = paint.heights[center];
const snapshot = paint.weights.slice();
const heightSnapshot = paint.heights.slice();
paint.beginStroke();
paint.stamp(80, 60);
paint.endStroke();
const meadowAfter = paint.weights[center * 6 + api.BIOME_INDEX.meadow];
const heightAfter = paint.heights[center];
check('paint.stampDirty', paint.takeDirty() !== null);
check('paint.stampHistory', paint.canUndo() === true);
check('paint.stampBiome', meadowAfter > meadowBefore + 20, 'before=' + meadowBefore + ' after=' + meadowAfter);
check('paint.stampHeight', heightAfter !== heightBefore && Math.abs(heightAfter - 96) <= Math.abs(heightBefore - 96), 'before=' + heightBefore + ' after=' + heightAfter);

paint.undo();
check('paint.undo', paint.weights.every(function (value, index) { return value === snapshot[index]; }) && paint.heights.every(function (value, index) { return value === heightSnapshot[index]; }));
paint.redo();
check('paint.redo', paint.weights[center * 6 + api.BIOME_INDEX.meadow] > meadowBefore + 20);

const hardPixel = 20 * 160 + 20;
paint.setMode('none');
paint.beginStroke();
paint.stamp(20, 20);
paint.endStroke();
const hardWeight = paint.weights[hardPixel * 6 + api.BIOME_INDEX.meadow];
check('paint.hardHeight', paint.heights[hardPixel] === 96, 'height=' + paint.heights[hardPixel]);
check('paint.hardWeight', hardWeight === 255, 'weight=' + hardWeight);
paint.undo();
paint.setMode('blend');

const refine = api.refineCreate(paint);
const blendedBefore = blendedPixels(paint.weights);
refine.smoothBorders();
const blendedAfter = blendedPixels(paint.weights);
check('refine.bordersBlend', blendedAfter > blendedBefore * 1.5 + 100, 'before=' + blendedBefore + ' after=' + blendedAfter);
weightBugs = 0;
for (let pixel = 0; pixel < paint.count; pixel++) if (sumWeights(paint.weights, pixel) !== 255) weightBugs++;
check('refine.bordersSum', weightBugs === 0, 'bad=' + weightBugs);

refine.smoothShape();
let hardPixels = 0;
for (let pixel = 0; pixel < paint.count; pixel++) {
	let ones = 0;
	for (let material = 0; material < 6; material++) if (paint.weights[pixel * 6 + material] === 255) ones++;
	if (ones === 1) hardPixels++;
}
check('refine.shapeHard', hardPixels === paint.count, 'hard=' + hardPixels + '/' + paint.count);

// Test real outlines and blends, not only whether a filter writes valid bytes.
(function shapeChecks() {
	const size = 64;
	const p = api.paintCreate(size, size, biomes);
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
		const offset = (y * size + x) * 6;
		const land = (x >= 16 && x < 48 && y >= 16 && y < 48) || (x >= 48 && x < 50 && y >= 29 && y < 35);
		p.weights[offset + (land ? 4 : 0)] = 255;
		p.heights[y * size + x] = (x * 3 + y) % 256;
	}
	const original = p.weights.slice();
	const elevations = p.heights.slice();
	const f = api.refineCreate(p);
	f.smoothShape();
	const hard = p.weights.slice();
	check('refine.shapeRoundsCorner', hard[(16 * size + 16) * 6] === 255);
	check('refine.shapeRemovesBump', hard[(31 * size + 49) * 6] === 255);
	check('refine.shapeKeepsInterior', hard[(30 * size + 30) * 6 + 4] === 255);
	check('refine.shapeHeightUnchanged', p.heights.every((v, i) => v === elevations[i]));
	p.undo();
	check('refine.shapeUndo', p.weights.every((v, i) => v === original[i]));
	p.redo();
	check('refine.shapeRedo', p.weights.every((v, i) => v === hard[i]));
	p.undo();
	f.smoothShapeSoft();
	check('refine.softRoundsCorner', p.weights[(16 * size + 16) * 6] > 128);
	check('refine.softRemovesBump', p.weights[(31 * size + 49) * 6] > 128);
	p.undo();
	f.smoothBorders(5);
	const softBefore = p.weights.slice();
	f.smoothShapeSoft();
	let bad = 0;
	for (let i = 0; i < p.count; i++) if (sumWeights(p.weights, i) !== 255) bad++;
	check('refine.softKeepsBlends', blendedPixels(p.weights) > 0 && bad === 0);
	check('refine.softChangesShape', p.weights.some((v, i) => v !== softBefore[i]));
	check('refine.softHeightUnchanged', p.heights.every((v, i) => v === elevations[i]));
	p.undo();
	check('refine.softUndo', p.weights.every((v, i) => v === softBefore[i]));
	f.smoothShape();
	check('refine.crispAfterBorders', blendedPixels(p.weights) === 0 && p.weights.some((v, i) => v !== original[i]));
	check('refine.crispAfterBordersRoundsCorner', p.weights[(16 * size + 16) * 6] === 255);
})();

// A periodic filter must give the same result after translating a feature over either seam.
(function wrapFilterChecks() {
	const size = 24;
	function setup(dx, dy) {
		const p = api.paintCreate(size, size, biomes);
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
			const sx = (x - dx + size) % size;
			const sy = (y - dy + size) % size;
			const pixel = y * size + x;
			const land = sx < 8 && sy < 9;
			p.weights[pixel * 6 + (land ? 4 : 0)] = 255;
			p.heights[pixel] = land ? 160 : 0;
		}
		p.setWrapXY(true);
		return p;
	}
	const edge = setup(0, 0);
	edge.setWrapXY(false);
	api.refineCreate(edge).smoothShapeSoft(2);
	check('refine.noWrapAtEdges', edge.weights[(4 * size + size - 1) * 6 + 4] === 0);
	for (const operation of ['smoothShape', 'smoothShapeSoft', 'smoothBorders', 'smoothHeight', 'smoothLand']) {
		const a = setup(0, 0);
		const b = setup(11, 12);
		api.refineCreate(a)[operation]();
		api.refineCreate(b)[operation]();
		let mismatch = 0;
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
			const i = y * size + x;
			const j = ((y + 12) % size) * size + (x + 11) % size;
			if (a.heights[i] !== b.heights[j]) mismatch++;
			for (let m = 0; m < 6; m++) if (a.weights[i * 6 + m] !== b.weights[j * 6 + m]) mismatch++;
		}
		check('refine.wrap.' + operation, mismatch === 0, 'mismatch=' + mismatch);
	}
})();

const waterHeights = paint.heights.slice();
refine.smoothLand();
let waterChanged = 0;
for (let pixel = 0; pixel < paint.count; pixel++) {
	if (paint.weights[pixel * 6] > 0 && paint.heights[pixel] !== waterHeights[pixel]) waterChanged++;
}
check('refine.landWater', waterChanged === 0, 'changed=' + waterChanged);

const viewCanvas = makeCanvas(160, 120);
const viewFrame = {
	clientWidth: 160,
	clientHeight: 120,
	clientLeft: 0,
	clientTop: 0,
	insertBefore: function (layer) { this.layer = layer; },
	getBoundingClientRect: function () { return { left: 0, top: 0, width: 160, height: 120 }; }
};
const view = api.viewCreate(viewCanvas, paint, biomes, viewFrame);
view.zoomIn(80, 60);
check('view.zoomTransform', view.zoomPercent() === 120 && viewCanvas.style.transform.indexOf('scale(1.2)') !== -1);
view.resetView();
paint.setWrapXY(true);
view.setWrapXY();
const wrappedPoint = view.toMapPoint(-10, 130);
check('view.mapSpaceWrap', wrappedPoint.x === 150 && wrappedPoint.y === 10);
view.panBy(-80, -30);
check('view.wrapTileCopies', viewFrame.layer.context.drawCalls >= 4);
view.resetView();
paint.setWrapXY(false);
view.renderAll();
const image = viewCanvas.context.lastImage;
check('view.fullRect', viewCanvas.context.lastRect.w === 160 && viewCanvas.context.lastRect.h === 120, 'w=' + viewCanvas.context.lastRect.w + ' h=' + viewCanvas.context.lastRect.h);
let opaque = 0;
for (let pixel = 0; pixel < paint.count; pixel++) if (image.data[pixel * 4 + 3] === 255) opaque++;
check('view.alpha', opaque === paint.count, 'opaque=' + opaque);

paint.beginStroke();
paint.stamp(70, 50);
paint.endStroke();
view.flush();
const strokeRect = viewCanvas.context.lastRect;
check('view.dirtyRect', strokeRect.w <= paint.brush.size + 4 && strokeRect.h <= paint.brush.size + 4, 'w=' + strokeRect.w + ' h=' + strokeRect.h);

view.setMode('height');
paint.setFieldListener(view.requestRender);
paint.setMode('hard');
paint.stamp(70, 50);
let exportedRawHeight = false;
viewCanvas.toBlob = function (callback, type) {
	const image = viewCanvas.context.lastImage;
	exportedRawHeight = type === 'image/png' && paint.heights.every(function (height, pixel) {
		const offset = pixel * 4;
		return image.data[offset] === height && image.data[offset + 1] === height && image.data[offset + 2] === height;
	});
};
const exportPixel = 50 * paint.width + 70;
check('view.pendingHeight', image.data[exportPixel * 4] !== paint.heights[exportPixel]);
view.exportPng('height.png');
check('view.exportRawHeight', exportedRawHeight);
check('view.exportMapResolution', viewCanvas.width === 160 && viewCanvas.height === 120);

async function projectChecks() {
	const small = api.paintCreate(48, 32, biomes);
	small.load(api.mapgenIsland(48, 32, biomes));
	const pngStub = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
	function textureSource() {
		return { toBlob: function (callback) { callback(new Blob([pngStub])); } };
	}
	const slots = [0, null, null, 1, null, null];
	const encoded = await api.projectEncode({
		width: 48,
		height: 32,
		wrapXY: true,
		tileSize: 64,
		weights: small.weights,
		heights: small.heights,
		slots: slots,
		textures: [{ name: 'dunes.png', source: textureSource() }, { name: 'rock.png', source: textureSource() }]
	});
	const buffer = await encoded.arrayBuffer();
	const count = 48 * 32;
	check('project.size', buffer.byteLength > count * 7 && buffer.byteLength < count * 7 + 2000, 'bytes=' + buffer.byteLength);
	const staged = await api.projectDecode(buffer, { width: 48, height: 32, tileSize: 64 });
	check('project.weightsRoundTrip', staged.weights.every(function (value, index) { return value === small.weights[index]; }));
	check('project.heightsRoundTrip', staged.heights.every(function (value, index) { return value === small.heights[index]; }));
	check('project.wrapXY', staged.wrapXY === true);
	check('project.slots', JSON.stringify(staged.slots) === JSON.stringify(slots));
	check('project.textureList', staged.textures.length === 2 && staged.textures[0].name === 'dunes.png' && staged.textures[0].id === 0 && staged.textures[1].id === 1);
	check('project.textureSource', staged.textures[0].source.width === 64 && staged.textures[1].source.height === 64);
	api.projectDownload(encoded, 'selftest.mappaint');

	try {
		await api.projectEncode({ width: 48, height: 32, wrapXY: false, tileSize: 64, weights: small.weights, heights: small.heights, slots: [-1, null, null, null, null, null], textures: [] });
		check('project.encodeSlotGuard', false, 'accepted');
	} catch (error) {
		check('project.encodeSlotGuard', error.message.indexOf('not in the library') !== -1, error.message);
	}

	const zeroHeights = new Uint8Array(count);
	function validWeights() {
		const data = new Uint8Array(count * 6);
		for (let pixel = 0; pixel < count; pixel++) data[pixel * 6] = 255;
		return data;
	}
	const baseManifest = {
		version: 1, width: 48, height: 32, wrapXY: false, tileSize: 64, tilePolicy: 1,
		textures: [], slots: [null, null, null, null, null, null]
	};
	function rawProject(manifest, heights, weights, payloads) {
		const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
		const header = new Uint8Array(8);
		for (let index = 0; index < 4; index++) header[index] = 'MPNT'.charCodeAt(index);
		new DataView(header.buffer).setUint32(4, manifestBytes.length, true);
		return new Blob([header, manifestBytes, heights, weights].concat(payloads)).arrayBuffer();
	}
	async function expectReject(bytes, fragment, name) {
		try {
			await api.projectDecode(bytes, { width: 48, height: 32, tileSize: 64 });
			check(name, false, 'accepted');
		} catch (error) {
			check(name, error.message.indexOf(fragment) !== -1, error.message);
		}
	}
	const good = new Uint8Array(await rawProject(baseManifest, zeroHeights, validWeights(), []));
	const badMagic = good.slice();
	badMagic[0] = 0;
	await expectReject(badMagic.buffer, 'not a Terrain Studio', 'project.rejectMagic');
	await expectReject(good.buffer.slice(0, good.byteLength - 1), 'truncated', 'project.rejectTruncated');
	const trailing = new Uint8Array(good.length + 1);
	trailing.set(good);
	await expectReject(trailing.buffer, 'trailing data', 'project.rejectTrailing');
	const corrupt = good.slice();
	corrupt[8 + new DataView(good.buffer).getUint32(4, true) + count] = 1;
	await expectReject(corrupt.buffer, 'corrupt', 'project.rejectWeights');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { version: 2 }), zeroHeights, validWeights(), [])).buffer, 'version 2', 'project.rejectVersion');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { width: 49 }), zeroHeights, validWeights(), [])).buffer, '49 × 32', 'project.rejectSize');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { tileSize: 32 }), zeroHeights, validWeights(), [])).buffer, 'this editor uses 64 px', 'project.rejectTileSize');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { tilePolicy: 2 }), zeroHeights, validWeights(), [])).buffer, 'tile policy 2', 'project.rejectPolicy');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { slots: [3, null, null, null, null, null] }), zeroHeights, validWeights(), [])).buffer, 'not in the file', 'project.rejectSlot');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { textures: [{ id: 0, name: 'a.png', byteLength: 11 }, { id: 0, name: 'b.png', byteLength: 11 }] }), zeroHeights, validWeights(), [new Uint8Array(11), new Uint8Array(11)])).buffer, 'not unique', 'project.rejectDuplicateIds');
	await expectReject(new Uint8Array(await rawProject(Object.assign({}, baseManifest, { textures: [{ id: 0, name: 'x.png', byteLength: 4 }] }), zeroHeights, validWeights(), [new Uint8Array([1, 2, 3, 4])])).buffer, 'not a PNG', 'project.rejectPayload');
	const badHeader = new Uint8Array(12);
	for (let index = 0; index < 4; index++) badHeader[index] = 'MPNT'.charCodeAt(index);
	new DataView(badHeader.buffer).setUint32(4, 4, true);
	badHeader.set([111, 111, 111, 115], 8);
	await expectReject(badHeader.buffer, 'not valid JSON', 'project.rejectJson');

	api.projectMarkDirty();
	check('project.dirtyFlag', api.projectIsDirty() === true);
	api.projectMarkSaved();
	check('project.savedFlag', api.projectIsDirty() === false);
	small.beginStroke();
	small.stamp(10, 10);
	small.endStroke();
	check('project.historyBefore', small.canUndo() === true);
	small.clearHistory();
	check('project.clearHistory', small.canUndo() === false && small.canRedo() === false);
}

let start = Date.now();
const wideBiomes = api.biomesCreate(256);
console.log('tile_ms=' + (Date.now() - start));
start = Date.now();
const wide = api.paintCreate(960, 640, wideBiomes);
wide.load(api.mapgenIsland(960, 640, wideBiomes));
console.log('mapgen_ms=' + (Date.now() - start) + ' map_px=' + wide.count);
const wideCanvas = makeCanvas(960, 640);
const wideView = api.viewCreate(wideCanvas, wide, wideBiomes);
start = Date.now();
wideView.renderAll();
console.log('full_ms=' + (Date.now() - start));
start = Date.now();
for (let i = 0; i < 40; i++) {
	wide.stamp(480 + i, 320);
	wideView.flush();
}
console.log('stroke_ms=' + ((Date.now() - start) / 40).toFixed(2));
console.log('weights_mb=' + (wide.weights.length / 1048576).toFixed(2));

projectChecks().catch(function (error) {
	console.log('FAIL project.unexpected ' + (error && error.stack));
	process.exit(1);
}).then(function () {
	console.log('failures=' + failures);
	process.exit(failures ? 1 : 0);
});
