// owns: headless checks and benchmarks for the map core
// edit for: new core assertions or measured budgets
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = ['noise.js', 'biomes.js', 'paint.js', 'mapgen.js', 'refine.js', 'view.js']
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
		drawImage: function () {}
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
	'\nreturn { biomesCreate, paintCreate, mapgenIsland, refineCreate, viewCreate, BIOME_INDEX, biomesBlendSeam };')
	(documentStub, function () {}, function () { return 0; }, { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} });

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
	getBoundingClientRect: function () { return { left: 0, top: 0, width: 160, height: 120 }; }
};
const view = api.viewCreate(viewCanvas, paint, biomes, viewFrame);
view.zoomIn(80, 60);
check('view.zoomTransform', view.zoomPercent() === 120 && viewCanvas.style.transform.indexOf('scale(1.2)') !== -1);
view.resetView();
paint.setWrapXY(true);
const wrappedPoint = view.toMapPoint(-10, 130);
check('view.mapSpaceWrap', wrappedPoint.x === 150 && wrappedPoint.y === 10);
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
console.log('failures=' + failures);
process.exit(failures ? 1 : 0);
