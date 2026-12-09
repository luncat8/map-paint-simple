// owns: map data, canvas painting, terrain rendering, history, and export
// edit for: map generation, brush semantics, rendering, and terrain actions
const MAP_WIDTH = 960;
const MAP_HEIGHT = 640;
const MAP_PIXEL_COUNT = MAP_WIDTH * MAP_HEIGHT;
const MATERIAL_COUNT = 6;
const HISTORY_LIMIT = 8;
const MATERIAL_HEIGHTS = [20, 48, 226, 133, 96, 205];
const MATERIAL_INDEX = { water: 0, sand: 1, snow: 2, forest: 3, meadow: 4, mountains: 5 };
let terrainCanvas;
let canvasFrameElement;
let brushCursorElement;
let terrainContext;
let terrainWeights;
let weightsScratch;
let heightValues;
let heightScratch;
let mapImage;
let selectedPreset = MATERIAL_INDEX.meadow;
let brushDiameter = 66;
let brushPower = .72;
let blendMode = 'blend';
let textureTargetEnabled = true;
let heightTargetEnabled = true;
let canvasView = 'preview';
let renderingQueued = false;
let drawingStroke = false;
let activePointerId = -1;
let lastBrushX = 0;
let lastBrushY = 0;
let strokeChanged = false;
let pendingHistory = null;
let undoHistory = [];
let redoHistory = [];
let historyChangeListener = null;
let brushDiameterListener = null;
let pointerMapX = 0;
let pointerMapY = 0;

function terrainInit() {
	terrainCanvas = $('mapCanvas');
	canvasFrameElement = $('canvasFrame');
	brushCursorElement = $('brushCursor');
	terrainContext = terrainCanvas.getContext('2d', { alpha: false });
	terrainWeights = new Uint8Array(MAP_PIXEL_COUNT * MATERIAL_COUNT);
	weightsScratch = new Uint8Array(terrainWeights.length);
	heightValues = new Uint8Array(MAP_PIXEL_COUNT);
	heightScratch = new Uint8Array(MAP_PIXEL_COUNT);
	mapImage = terrainContext.createImageData(MAP_WIDTH, MAP_HEIGHT);
	createInitialMap();
	bindCanvasEvents();
	app.terrain = {
		setPreset: setPreset,
		setBrushSize: setBrushSize,
		setBrushStrength: setBrushStrength,
		setBlendMode: setBlendMode,
		setPaintTarget: setPaintTarget,
		setView: setCanvasView,
		smoothBiomes: smoothBiomeBorders,
		smoothLand: smoothLandform,
		smoothHeight: smoothHeightmap,
		reset: resetMap,
		clear: clearMap,
		undo: undoMap,
		redo: redoMap,
		canUndo: canUndo,
		canRedo: canRedo,
		exportPng: exportPng,
		importTexture: importTexture,
		setHistoryListener: setHistoryListener,
		setBrushSizeListener: setBrushSizeListener
	};
	renderMap();
}

function createInitialMap() {
	for (let y = 0; y < MAP_HEIGHT; y++) {
		const v = (y / (MAP_HEIGHT - 1) - .5) * 2;
		const row = y * MAP_WIDTH;
		for (let x = 0; x < MAP_WIDTH; x++) {
			const u = (x / (MAP_WIDTH - 1) - .5) * 2;
			const edgeNoise = Math.sin(x * .025) * .026 + Math.cos(y * .031) * .023 + Math.sin((x + y) * .014) * .017 + Math.cos((x * 2 - y) * .009) * .012;
			const islandX = u * .88 + Math.sin(v * 3.2) * .07;
			const islandY = v * 1.05 + Math.sin(u * 3.7) * .055;
			const boundary = .79 + edgeNoise;
			const depth = boundary - Math.sqrt(islandX * islandX + islandY * islandY);
			const ridgeLine = -.11 + Math.sin(v * 3.1) * .17 + v * .12;
			const ridgeDistance = Math.abs(u - ridgeLine);
			const northernReach = 1 - smoothValue(-.52, .24, v);
			let ridge = (1 - smoothValue(.105, .39, ridgeDistance)) * northernReach;
			ridge *= smoothValue(.095, .24, depth);
			const snow = ridge * (1 - smoothValue(.026, .135, ridgeDistance)) * .62;
			const mountain = ridge - snow;
			const forestField = clampUnit(.48 + Math.sin(u * 3.1 + v * 1.9) * .22 + Math.cos(v * 5.2 - u * 1.7) * .16);
			const forest = (1 - ridge) * forestField;
			const meadow = (1 - ridge) * (1 - forestField);
			const pixel = row + x;
			let water = 0;
			let sand = 0;
			let finalSnow = snow;
			let finalForest = forest;
			let finalMeadow = meadow;
			let finalMountain = mountain;
			let elevation;
			if (depth <= 0) {
				water = 1;
				finalSnow = 0;
				finalForest = 0;
				finalMeadow = 0;
				finalMountain = 0;
				elevation = 18 + Math.sin(x * .045 + y * .028) * 3 + Math.cos(y * .036) * 2;
			} else if (depth < .035) {
				const shore = depth / .035;
				water = 1 - shore;
				sand = shore;
				finalSnow = 0;
				finalForest = 0;
				finalMeadow = 0;
				finalMountain = 0;
				elevation = 20 + shore * 28;
			} else {
				const landMix = depth < .09 ? smoothValue(.035, .09, depth) : 1;
				sand = 1 - landMix;
				finalSnow *= landMix;
				finalForest *= landMix;
				finalMeadow *= landMix;
				finalMountain *= landMix;
				elevation = 45 + depth * 95 + ridge * 103 + snow * 24 + forest * 20 + Math.sin(x * .018 + y * .011) * 4;
			}
			writeNormalizedWeights(terrainWeights, pixel * MATERIAL_COUNT, water, sand, finalSnow, finalForest, finalMeadow, finalMountain);
			heightValues[pixel] = clampByte(elevation);
		}
	}
}

function writeNormalizedWeights(target, offset, water, sand, snow, forest, meadow, mountains) {
	let total = water + sand + snow + forest + meadow + mountains;
	if (total <= 0) {
		meadow = 1;
		total = 1;
	}
	const scale = 255 / total;
	const valueWater = Math.floor(water * scale);
	const valueSand = Math.floor(sand * scale);
	const valueSnow = Math.floor(snow * scale);
	const valueForest = Math.floor(forest * scale);
	const valueMeadow = Math.floor(meadow * scale);
	const valueMountains = Math.floor(mountains * scale);
	const remainder = 255 - valueWater - valueSand - valueSnow - valueForest - valueMeadow - valueMountains;
	let largest = 0;
	let maximum = water;
	if (sand > maximum) {
		largest = 1;
		maximum = sand;
	}
	if (snow > maximum) {
		largest = 2;
		maximum = snow;
	}
	if (forest > maximum) {
		largest = 3;
		maximum = forest;
	}
	if (meadow > maximum) {
		largest = 4;
		maximum = meadow;
	}
	if (mountains > maximum) largest = 5;
	target[offset] = valueWater + (largest === 0 ? remainder : 0);
	target[offset + 1] = valueSand + (largest === 1 ? remainder : 0);
	target[offset + 2] = valueSnow + (largest === 2 ? remainder : 0);
	target[offset + 3] = valueForest + (largest === 3 ? remainder : 0);
	target[offset + 4] = valueMeadow + (largest === 4 ? remainder : 0);
	target[offset + 5] = valueMountains + (largest === 5 ? remainder : 0);
}

function smoothValue(edge0, edge1, value) {
	const t = clampUnit((value - edge0) / (edge1 - edge0));
	return t * t * (3 - 2 * t);
}
function clampUnit(value) {
	return Math.max(0, Math.min(1, value));
}
function clampByte(value) {
	return Math.max(0, Math.min(255, Math.round(value)));
}

function bindCanvasEvents() {
	terrainCanvas.addEventListener('pointerdown', handlePointerDown);
	terrainCanvas.addEventListener('pointermove', handlePointerMove);
	terrainCanvas.addEventListener('pointerup', finishPointerStroke);
	terrainCanvas.addEventListener('pointercancel', finishPointerStroke);
	terrainCanvas.addEventListener('pointerleave', hideBrushCursor);
	terrainCanvas.addEventListener('wheel', handleCanvasWheel, { passive: false });
}

function handlePointerDown(event) {
	if (event.button !== 0 || (!textureTargetEnabled && !heightTargetEnabled)) return;
	event.preventDefault();
	terrainCanvas.setPointerCapture(event.pointerId);
	activePointerId = event.pointerId;
	drawingStroke = true;
	strokeChanged = false;
	pendingHistory = captureMap();
	readPointerPosition(event);
	lastBrushX = pointerMapX;
	lastBrushY = pointerMapY;
	stampBrush(pointerMapX, pointerMapY);
	positionBrushCursor(event);
	scheduleRender();
}

function handlePointerMove(event) {
	if (drawingStroke && event.pointerId === activePointerId) {
		readPointerPosition(event);
		paintBetween(lastBrushX, lastBrushY, pointerMapX, pointerMapY);
		lastBrushX = pointerMapX;
		lastBrushY = pointerMapY;
		scheduleRender();
	}
	positionBrushCursor(event);
}

function finishPointerStroke(event) {
	if (!drawingStroke || event.pointerId !== activePointerId) return;
	drawingStroke = false;
	activePointerId = -1;
	if (strokeChanged) commitHistory();
	else pendingHistory = null;
	if (terrainCanvas.hasPointerCapture(event.pointerId)) terrainCanvas.releasePointerCapture(event.pointerId);
}

function readPointerPosition(event) {
	const bounds = terrainCanvas.getBoundingClientRect();
	pointerMapX = (event.clientX - bounds.left) / bounds.width * MAP_WIDTH;
	pointerMapY = (event.clientY - bounds.top) / bounds.height * MAP_HEIGHT;
	pointerMapX = Math.max(0, Math.min(MAP_WIDTH - 1, pointerMapX));
	pointerMapY = Math.max(0, Math.min(MAP_HEIGHT - 1, pointerMapY));
}
function positionBrushCursor(event) {
	const canvasBounds = terrainCanvas.getBoundingClientRect();
	const frameBounds = canvasFrameElement.getBoundingClientRect();
	const scale = canvasBounds.width / MAP_WIDTH;
	const diameter = brushDiameter * scale;
	brushCursorElement.style.width = diameter + 'px';
	brushCursorElement.style.height = diameter + 'px';
	brushCursorElement.style.left = (event.clientX - frameBounds.left - canvasFrameElement.clientLeft) + 'px';
	brushCursorElement.style.top = (event.clientY - frameBounds.top - canvasFrameElement.clientTop) + 'px';
	brushCursorElement.classList.add('is-visible');
}

function hideBrushCursor() {
	if (!drawingStroke) brushCursorElement.classList.remove('is-visible');
}

function handleCanvasWheel(event) {
	event.preventDefault();
	setBrushSize(brushDiameter + (event.deltaY < 0 ? 6 : -6));
}

function paintBetween(fromX, fromY, toX, toY) {
	const dx = toX - fromX;
	const dy = toY - fromY;
	const distance = Math.sqrt(dx * dx + dy * dy);
	const spacing = Math.max(2, brushDiameter * (blendMode === 'spread' ? .15 : .18));
	const steps = Math.max(1, Math.ceil(distance / spacing));
	for (let step = 1; step <= steps; step++) {
		const amount = step / steps;
		stampBrush(fromX + dx * amount, fromY + dy * amount);
	}
}

function stampBrush(centerX, centerY) {
	const spread = blendMode === 'spread';
	const radius = brushDiameter * .5 * (spread ? 1.38 : 1);
	const radiusSquared = radius * radius;
	const left = Math.max(0, Math.floor(centerX - radius));
	const right = Math.min(MAP_WIDTH - 1, Math.ceil(centerX + radius));
	const top = Math.max(0, Math.floor(centerY - radius));
	const bottom = Math.min(MAP_HEIGHT - 1, Math.ceil(centerY + radius));
	const strength = brushPower * (spread ? .13 : .18);
	for (let y = top; y <= bottom; y++) {
		const dy = y - centerY;
		const row = y * MAP_WIDTH;
		for (let x = left; x <= right; x++) {
			const dx = x - centerX;
			const distanceSquared = dx * dx + dy * dy;
			if (distanceSquared > radiusSquared) continue;
			const pixel = row + x;
			let opacity = 1;
			if (blendMode !== 'none') {
				const distance = Math.sqrt(distanceSquared) / radius;
				const inner = spread ? .12 : .3;
				const edge = clampUnit((1 - distance) / (1 - inner));
				const feather = edge * edge * (3 - 2 * edge);
				opacity = feather * strength;
			}
			if (textureTargetEnabled) applyMaterialPaint(pixel, opacity);
			if (heightTargetEnabled) applyHeightPaint(pixel, opacity);
			strokeChanged = true;
		}
	}
}

function applyMaterialPaint(pixel, opacity) {
	const offset = pixel * MATERIAL_COUNT;
	if (blendMode === 'none') {
		for (let material = 0; material < MATERIAL_COUNT; material++) terrainWeights[offset + material] = material === selectedPreset ? 255 : 0;
		return;
	}
	const retain = 1 - opacity;
	let otherTotal = 0;
	for (let material = 0; material < MATERIAL_COUNT; material++) {
		if (material === selectedPreset) continue;
		const value = Math.floor(terrainWeights[offset + material] * retain);
		terrainWeights[offset + material] = value;
		otherTotal += value;
	}
	terrainWeights[offset + selectedPreset] = 255 - otherTotal;
}
function applyHeightPaint(pixel, opacity) {
	if (blendMode === 'none') {
		heightValues[pixel] = MATERIAL_HEIGHTS[selectedPreset];
		return;
	}
	const current = heightValues[pixel];
	heightValues[pixel] = Math.round(current + (MATERIAL_HEIGHTS[selectedPreset] - current) * opacity);
}

function scheduleRender() {
	if (renderingQueued) return;
	renderingQueued = true;
	requestAnimationFrame(renderMap);
}

function renderMap() {
	renderingQueued = false;
	const pixels = mapImage.data;
	const textureSize = app.textures.getSize();
	const textureMask = textureSize - 1;
	const textureWater = app.textures.getTile(0);
	const textureSand = app.textures.getTile(1);
	const textureSnow = app.textures.getTile(2);
	const textureForest = app.textures.getTile(3);
	const textureMeadow = app.textures.getTile(4);
	const textureMountains = app.textures.getTile(5);
	let outputOffset = 0;
	for (let y = 0; y < MAP_HEIGHT; y++) {
		const row = y * MAP_WIDTH;
		const textureRow = (y & textureMask) * textureSize;
		for (let x = 0; x < MAP_WIDTH; x++) {
			const pixel = row + x;
			let red;
			let green;
			let blue;
			const height = heightValues[pixel];
			const leftHeight = heightValues[pixel - (x > 0 ? 1 : 0)];
			const rightHeight = heightValues[pixel + (x < MAP_WIDTH - 1 ? 1 : 0)];
			const upperHeight = heightValues[pixel - (y > 0 ? MAP_WIDTH : 0)];
			const lowerHeight = heightValues[pixel + (y < MAP_HEIGHT - 1 ? MAP_WIDTH : 0)];
			const relief = (leftHeight - rightHeight + upperHeight - lowerHeight) * .015;
			if (canvasView === 'height') {
				const value = clampByte(height + relief * 32);
				red = value;
				green = value;
				blue = value;
			} else {
				const materialOffset = pixel * MATERIAL_COUNT;
				const textureOffset = (textureRow + (x & textureMask)) * 4;
				red = textureWater[textureOffset] * terrainWeights[materialOffset] + textureSand[textureOffset] * terrainWeights[materialOffset + 1] + textureSnow[textureOffset] * terrainWeights[materialOffset + 2] + textureForest[textureOffset] * terrainWeights[materialOffset + 3] + textureMeadow[textureOffset] * terrainWeights[materialOffset + 4] + textureMountains[textureOffset] * terrainWeights[materialOffset + 5];
				green = textureWater[textureOffset + 1] * terrainWeights[materialOffset] + textureSand[textureOffset + 1] * terrainWeights[materialOffset + 1] + textureSnow[textureOffset + 1] * terrainWeights[materialOffset + 2] + textureForest[textureOffset + 1] * terrainWeights[materialOffset + 3] + textureMeadow[textureOffset + 1] * terrainWeights[materialOffset + 4] + textureMountains[textureOffset + 1] * terrainWeights[materialOffset + 5];
				blue = textureWater[textureOffset + 2] * terrainWeights[materialOffset] + textureSand[textureOffset + 2] * terrainWeights[materialOffset + 1] + textureSnow[textureOffset + 2] * terrainWeights[materialOffset + 2] + textureForest[textureOffset + 2] * terrainWeights[materialOffset + 3] + textureMeadow[textureOffset + 2] * terrainWeights[materialOffset + 4] + textureMountains[textureOffset + 2] * terrainWeights[materialOffset + 5];
				if (canvasView === 'preview') {
					const shade = Math.max(.64, Math.min(1.22, .88 + (height - 92) * .00065 + relief));
					red *= shade;
					green *= shade;
					blue *= shade;
				}
				red /= 255;
				green /= 255;
				blue /= 255;
			}
			pixels[outputOffset] = red;
			pixels[outputOffset + 1] = green;
			pixels[outputOffset + 2] = blue;
			pixels[outputOffset + 3] = 255;
			outputOffset += 4;
		}
	}
	terrainContext.putImageData(mapImage, 0, 0);
}

function captureMap() {
	return { weights: terrainWeights.slice(), heights: heightValues.slice() };
}
function commitHistory() {
	if (!pendingHistory) return;
	undoHistory.push(pendingHistory);
	if (undoHistory.length > HISTORY_LIMIT) undoHistory.shift();
	redoHistory.length = 0;
	pendingHistory = null;
	notifyHistoryChange();
}

function restoreMap(snapshot) {
	terrainWeights.set(snapshot.weights);
	heightValues.set(snapshot.heights);
	scheduleRender();
}
function undoMap() {
	if (!canUndo()) return;
	redoHistory.push(captureMap());
	restoreMap(undoHistory.pop());
	notifyHistoryChange();
}
function redoMap() {
	if (!canRedo()) return;
	undoHistory.push(captureMap());
	if (undoHistory.length > HISTORY_LIMIT) undoHistory.shift();
	restoreMap(redoHistory.pop());
	notifyHistoryChange();
}

function canUndo() {
	return undoHistory.length > 0;
}
function canRedo() {
	return redoHistory.length > 0;
}

function setHistoryListener(listener) {
	historyChangeListener = listener;
	notifyHistoryChange();
}
function notifyHistoryChange() {
	if (historyChangeListener) historyChangeListener(canUndo(), canRedo());
}

function setBrushSizeListener(listener) {
	brushDiameterListener = listener;
	if (brushDiameterListener) brushDiameterListener(brushDiameter);
}
function setPreset(name) {
	if (Object.prototype.hasOwnProperty.call(MATERIAL_INDEX, name)) selectedPreset = MATERIAL_INDEX[name];
}

function setBrushSize(value) {
	const nextSize = Math.max(16, Math.min(180, Math.round(value)));
	if (nextSize === brushDiameter) return;
	brushDiameter = nextSize;
	if (brushCursorElement.classList.contains('is-visible')) resizeBrushCursor();
	if (brushDiameterListener) brushDiameterListener(brushDiameter);
}

function resizeBrushCursor() {
	const bounds = terrainCanvas.getBoundingClientRect();
	const diameter = brushDiameter * bounds.width / MAP_WIDTH;
	brushCursorElement.style.width = diameter + 'px';
	brushCursorElement.style.height = diameter + 'px';
}

function setBrushStrength(value) {
	brushPower = Math.max(.1, Math.min(1, Number(value) / 100));
}

function setBlendMode(mode) {
	if (mode === 'blend' || mode === 'spread' || mode === 'none') blendMode = mode;
}
function setPaintTarget(target, enabled) {
	if (target === 'texture') textureTargetEnabled = enabled;
	if (target === 'height') heightTargetEnabled = enabled;
}

function setCanvasView(mode) {
	if (mode !== 'preview' && mode !== 'texture' && mode !== 'height') return;
	canvasView = mode;
	scheduleRender();
}

function averageWeightPass(source, target) {
	for (let y = 0; y < MAP_HEIGHT; y++) {
		const top = Math.max(0, y - 1);
		const bottom = Math.min(MAP_HEIGHT - 1, y + 1);
		for (let x = 0; x < MAP_WIDTH; x++) {
			const left = Math.max(0, x - 1);
			const right = Math.min(MAP_WIDTH - 1, x + 1);
			let sumWater = 0;
			let sumSand = 0;
			let sumSnow = 0;
			let sumForest = 0;
			let sumMeadow = 0;
			let sumMountains = 0;
			let samples = 0;
			for (let py = top; py <= bottom; py++) {
				let offset = (py * MAP_WIDTH + left) * MATERIAL_COUNT;
				for (let px = left; px <= right; px++) {
					sumWater += source[offset];
					sumSand += source[offset + 1];
					sumSnow += source[offset + 2];
					sumForest += source[offset + 3];
					sumMeadow += source[offset + 4];
					sumMountains += source[offset + 5];
					samples++;
					offset += MATERIAL_COUNT;
				}
			}
			const scale = 1 / samples;
			writeNormalizedWeights(target, (y * MAP_WIDTH + x) * MATERIAL_COUNT, sumWater * scale, sumSand * scale, sumSnow * scale, sumForest * scale, sumMeadow * scale, sumMountains * scale);
		}
	}
}

function smoothBiomeBorders() {
	pendingHistory = captureMap();
	let source = terrainWeights;
	let target = weightsScratch;
	for (let pass = 0; pass < 2; pass++) {
		averageWeightPass(source, target);
		const previous = source;
		source = target;
		target = previous;
	}
	terrainWeights = source;
	weightsScratch = target;
	scheduleRender();
	commitHistory();
}

function averageHeightPass(excludeWater) {
	for (let y = 0; y < MAP_HEIGHT; y++) {
		const top = Math.max(0, y - 1);
		const bottom = Math.min(MAP_HEIGHT - 1, y + 1);
		for (let x = 0; x < MAP_WIDTH; x++) {
			const pixel = y * MAP_WIDTH + x;
			const water = terrainWeights[pixel * MATERIAL_COUNT];
			if (excludeWater && water > 0) {
				heightScratch[pixel] = heightValues[pixel];
				continue;
			}
			const left = Math.max(0, x - 1);
			const right = Math.min(MAP_WIDTH - 1, x + 1);
			let sum = 0;
			let samples = 0;
			for (let py = top; py <= bottom; py++) {
				for (let px = left; px <= right; px++) {
					const neighbor = py * MAP_WIDTH + px;
					if (excludeWater && terrainWeights[neighbor * MATERIAL_COUNT] > 0) continue;
					sum += heightValues[neighbor];
					samples++;
				}
			}
			heightScratch[pixel] = samples ? Math.round(sum / samples) : heightValues[pixel];
		}
	}
	heightValues.set(heightScratch);
}

function smoothLandform() {
	pendingHistory = captureMap();
	averageHeightPass(true);
	averageHeightPass(true);
	scheduleRender();
	commitHistory();
}
function smoothHeightmap() {
	pendingHistory = captureMap();
	averageHeightPass(false);
	averageHeightPass(false);
	scheduleRender();
	commitHistory();
}

function resetMap() {
	pendingHistory = captureMap();
	createInitialMap();
	scheduleRender();
	commitHistory();
}

// blank water floor: every pixel water-only, flat at the water height (20); texture tiles untouched, so painting starts from open sea
function clearMap() {
	pendingHistory = captureMap();
	terrainWeights.fill(0);
	for (let offset = 0; offset < terrainWeights.length; offset += MATERIAL_COUNT) terrainWeights[offset] = 255;
	heightValues.fill(MATERIAL_HEIGHTS[MATERIAL_INDEX.water]);
	scheduleRender();
	commitHistory();
}

function exportPng() {
	terrainCanvas.toBlob(handlePngExport, 'image/png');
}

function handlePngExport(blob) {
	if (!blob) return;
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = 'terrain-' + canvasView + '.png';
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

async function importTexture(file, materialName) {
	const targetMaterial = Object.prototype.hasOwnProperty.call(MATERIAL_INDEX, materialName) ? MATERIAL_INDEX[materialName] : selectedPreset;
	await app.textures.importFor(file, targetMaterial);
	scheduleRender();
}
