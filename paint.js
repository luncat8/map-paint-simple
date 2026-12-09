// owns: biome weight and height fields, brush stamping, dirty tracking, and history
// edit for: brush semantics, field invariants, and undo policy
const PAINT_HISTORY_LIMIT = 8;
const PAINT_HISTORY_BYTES = 40 * 1024 * 1024;
const PAINT_SIZE_MIN = 8;
const PAINT_SIZE_MAX = 200;
const PAINT_MODE_BLEND = 'blend';
const PAINT_MODE_SPREAD = 'spread';
const PAINT_MODE_HARD = 'none';

function clampUnit(value) {
	return value < 0 ? 0 : value > 1 ? 1 : value;
}

function clampByte(value) {
	return Math.max(0, Math.min(255, Math.round(value)));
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
	if (sand > maximum) { largest = 1; maximum = sand; }
	if (snow > maximum) { largest = 2; maximum = snow; }
	if (forest > maximum) { largest = 3; maximum = forest; }
	if (meadow > maximum) { largest = 4; maximum = meadow; }
	if (mountains > maximum) largest = 5;
	target[offset] = valueWater + (largest === 0 ? remainder : 0);
	target[offset + 1] = valueSand + (largest === 1 ? remainder : 0);
	target[offset + 2] = valueSnow + (largest === 2 ? remainder : 0);
	target[offset + 3] = valueForest + (largest === 3 ? remainder : 0);
	target[offset + 4] = valueMeadow + (largest === 4 ? remainder : 0);
	target[offset + 5] = valueMountains + (largest === 5 ? remainder : 0);
}

function paintCreate(width, height, biomes) {
	const count = width * height;
	const materialCount = biomes.defs.length;
	const weights = new Uint8Array(count * materialCount);
	const heights = new Uint8Array(count);
	const waterIndex = biomes.index.water;
	const waterElevation = biomes.defs[waterIndex].elevation;
	const brush = {
		size: 66,
		hardness: .3,
		flow: .72,
		mode: PAINT_MODE_BLEND,
		biome: biomes.index.meadow,
		texture: true,
		height: true,
		customHeight: false,
		heightLevel: biomes.defs[biomes.index.meadow].elevation
	};
	const dirty = { x0: 0, y0: 0, x1: 0, y1: 0 };
	const dirtyOut = { x0: 0, y0: 0, x1: 0, y1: 0 };
	let dirtyEmpty = true;
	let pending = null;
	let changed = false;
	let generator = null;
	let fieldListener = null;
	let historyListener = null;
	let brushListener = null;
	let wrapXY = false;
	const undoHistory = [];
	const redoHistory = [];
	const snapshotBytes = count * (materialCount + 1);
	const historyLimit = Math.max(2, Math.min(PAINT_HISTORY_LIMIT, Math.floor(PAINT_HISTORY_BYTES / snapshotBytes)));

	function touch(x0, y0, x1, y1) {
		if (dirtyEmpty) {
			dirty.x0 = x0;
			dirty.y0 = y0;
			dirty.x1 = x1;
			dirty.y1 = y1;
			dirtyEmpty = false;
			return;
		}
		if (x0 < dirty.x0) dirty.x0 = x0;
		if (y0 < dirty.y0) dirty.y0 = y0;
		if (x1 > dirty.x1) dirty.x1 = x1;
		if (y1 > dirty.y1) dirty.y1 = y1;
	}

	function markAllDirty() {
		touch(0, 0, width - 1, height - 1);
	}

	function notifyField() {
		if (fieldListener) fieldListener();
	}

	function notifyHistory() {
		if (historyListener) historyListener(undoHistory.length > 0, redoHistory.length > 0);
	}

	function notifyBrush() {
		if (brushListener) brushListener(brush.size);
	}

	function capture() {
		return { weights: weights.slice(), heights: heights.slice() };
	}

	function restore(snapshot) {
		weights.set(snapshot.weights);
		heights.set(snapshot.heights);
		markAllDirty();
		notifyField();
	}

	function begin() {
		if (pending) return;
		pending = capture();
		changed = false;
	}

	function commit() {
		if (!pending) return;
		undoHistory.push(pending);
		while (undoHistory.length > historyLimit) undoHistory.shift();
		redoHistory.length = 0;
		pending = null;
		notifyHistory();
	}

	function paintMaterial(pixel, opacity) {
		const offset = pixel * materialCount;
		if (brush.mode === PAINT_MODE_HARD) {
			for (let material = 0; material < materialCount; material++) weights[offset + material] = material === brush.biome ? 255 : 0;
			return;
		}
		const retain = 1 - opacity;
		let otherTotal = 0;
		for (let material = 0; material < materialCount; material++) {
			if (material === brush.biome) continue;
			const value = (weights[offset + material] * retain) | 0;
			weights[offset + material] = value;
			otherTotal += value;
		}
		weights[offset + brush.biome] = 255 - otherTotal;
	}

	function paintHeight(pixel, target, opacity) {
		if (brush.mode === PAINT_MODE_HARD) {
			heights[pixel] = target;
			return;
		}
		const current = heights[pixel];
		heights[pixel] = Math.round(current + (target - current) * opacity);
	}

	function wrapIndex(value, limit) {
		return ((value % limit) + limit) % limit;
	}

	function stamp(centerX, centerY) {
		if (!brush.texture && !brush.height) return;
		const radius = brush.size * .5;
		if (radius < .5) return;
		const spread = brush.mode === PAINT_MODE_SPREAD;
		const reach = spread ? radius * 1.38 : radius;
		const reachSquared = reach * reach;
		const rawLeft = Math.floor(centerX - reach);
		const rawRight = Math.ceil(centerX + reach);
		const rawTop = Math.floor(centerY - reach);
		const rawBottom = Math.ceil(centerY + reach);
		const left = wrapXY ? rawLeft : Math.max(0, rawLeft);
		const right = wrapXY ? rawRight : Math.min(width - 1, rawRight);
		const top = wrapXY ? rawTop : Math.max(0, rawTop);
		const bottom = wrapXY ? rawBottom : Math.min(height - 1, rawBottom);
		if (right < left || bottom < top) return;
		const inner = brush.mode === PAINT_MODE_HARD ? 1 : brush.hardness;
		const featherRange = 1 - inner;
		const opacityBase = brush.mode === PAINT_MODE_HARD ? 1 : brush.flow * (spread ? .14 : .18);
		const targetHeight = brush.customHeight ? brush.heightLevel : biomes.defs[brush.biome].elevation;
		for (let y = top; y <= bottom; y++) {
			const dy = y - centerY;
			const mapY = wrapXY ? wrapIndex(y, height) : y;
			const row = mapY * width;
			for (let x = left; x <= right; x++) {
				const dx = x - centerX;
				const distanceSquared = dx * dx + dy * dy;
				if (distanceSquared > reachSquared) continue;
				let distance = Math.sqrt(distanceSquared) / reach;
				const mapX = wrapXY ? wrapIndex(x, width) : x;
				if (spread) distance *= .72 + .56 * noiseRand(mapX, mapY, 991);
				if (distance >= 1) continue;
				let opacity = opacityBase;
				if (brush.mode !== PAINT_MODE_HARD) {
					let edge = 1;
					if (distance > inner) {
						edge = (1 - distance) / featherRange;
						edge = edge * edge * (3 - 2 * edge);
					}
					opacity *= edge;
				}
				if (opacity <= 0) continue;
				const pixel = row + mapX;
				if (brush.texture) paintMaterial(pixel, opacity);
				if (brush.height) paintHeight(pixel, targetHeight, opacity);
				changed = true;
			}
		}
		if (wrapXY && (left < 0 || right >= width || top < 0 || bottom >= height)) markAllDirty();
		else touch(Math.max(0, left), Math.max(0, top), Math.min(width - 1, right), Math.min(height - 1, bottom));
	}

	function strokeTo(fromX, fromY, toX, toY) {
		let dx = toX - fromX;
		let dy = toY - fromY;
		if (wrapXY && dx > width * .5) dx -= width;
		if (wrapXY && dx < -width * .5) dx += width;
		if (wrapXY && dy > height * .5) dy -= height;
		if (wrapXY && dy < -height * .5) dy += height;
		toX = fromX + dx;
		toY = fromY + dy;
		const distance = Math.sqrt(dx * dx + dy * dy);
		const spacing = Math.max(1, brush.size * .11);
		const steps = Math.max(1, Math.ceil(distance / spacing));
		for (let step = 1; step <= steps; step++) {
			const amount = step / steps;
			stamp(fromX + dx * amount, fromY + dy * amount);
		}
		notifyField();
	}

	const api = {
		width: width,
		height: height,
		count: count,
		materialCount: materialCount,
		weights: weights,
		heights: heights,
		brush: brush,
		stamp: stamp,
		strokeTo: strokeTo,
		begin: begin,
		commit: commit,
		beginStroke: function () { begin(); },
		endStroke: function () {
			if (!pending) return;
			if (changed) commit();
			else pending = null;
		},
		undo: function () {
			if (!undoHistory.length) return;
			redoHistory.push(capture());
			restore(undoHistory.pop());
			notifyHistory();
		},
		redo: function () {
			if (!redoHistory.length) return;
			undoHistory.push(capture());
			while (undoHistory.length > historyLimit) undoHistory.shift();
			restore(redoHistory.pop());
			notifyHistory();
		},
		canUndo: function () { return undoHistory.length > 0; },
		canRedo: function () { return redoHistory.length > 0; },
		clearHistory: function () {
			undoHistory.length = 0;
			redoHistory.length = 0;
			pending = null;
			notifyHistory();
		},
		setBrushSize: function (value) {
			const next = Math.max(PAINT_SIZE_MIN, Math.min(PAINT_SIZE_MAX, Math.round(value)));
			if (next === brush.size) return;
			brush.size = next;
			notifyBrush();
		},
		setBrushHardness: function (value) {
			brush.hardness = Math.max(0, Math.min(.95, Number(value) / 100));
		},
		setBrushFlow: function (value) {
			brush.flow = Math.max(.1, Math.min(1, Number(value) / 100));
		},
		setMode: function (mode) {
			if (mode !== PAINT_MODE_BLEND && mode !== PAINT_MODE_SPREAD && mode !== PAINT_MODE_HARD) return;
			brush.mode = mode;
			notifyBrush();
		},
		setBiome: function (index) {
			if (index < 0 || index >= materialCount) return;
			brush.biome = index;
		},
		setTarget: function (target, enabled) {
			if (target === 'texture') brush.texture = enabled;
			if (target === 'height') brush.height = enabled;
		},
		setWrapXY: function (enabled) {
			wrapXY = Boolean(enabled);
		},
		wrapsXY: function () { return wrapXY; },
		setCustomHeight: function (enabled) {
			brush.customHeight = Boolean(enabled);
		},
		setHeightLevel: function (value) {
			brush.heightLevel = Math.max(0, Math.min(255, Math.round(Number(value))));
		},
		heightTarget: function () {
			return brush.customHeight ? brush.heightLevel : biomes.defs[brush.biome].elevation;
		},

		footprint: function () {
			return brush.size * (brush.mode === PAINT_MODE_SPREAD ? 1.38 : 1);
		},
		markAllDirty: markAllDirty,
		takeDirty: function () {
			if (dirtyEmpty) return null;
			dirtyOut.x0 = dirty.x0;
			dirtyOut.y0 = dirty.y0;
			dirtyOut.x1 = dirty.x1;
			dirtyOut.y1 = dirty.y1;
			dirtyEmpty = true;
			return dirtyOut;
		},
		writeWeights: function (source) {
			weights.set(source);
			markAllDirty();
			notifyField();
		},
		writeHeights: function (source) {
			heights.set(source);
			markAllDirty();
			notifyField();
		},
		load: function (fields) {
			if (!fields || fields.weights.length !== weights.length || fields.heights.length !== heights.length) return false;
			weights.set(fields.weights);
			heights.set(fields.heights);
			markAllDirty();
			notifyField();
			return true;
		},
		useGenerator: function (factory) {
			generator = factory;
		},
		reset: function () {
			if (!generator) return;
			begin();
			api.load(generator());
			commit();
		},
		clear: function () {
			begin();
			weights.fill(0);
			for (let offset = waterIndex; offset < weights.length; offset += materialCount) weights[offset] = 255;
			heights.fill(waterElevation);
			markAllDirty();
			notifyField();
			commit();
		},
		setFieldListener: function (listener) { fieldListener = listener; },
		setHistoryListener: function (listener) {
			historyListener = listener;
			notifyHistory();
		},
		setBrushListener: function (listener) {
			brushListener = listener;
			notifyBrush();
		}
	};

	return api;
}

if (typeof module !== 'undefined') module.exports = { paintCreate, writeNormalizedWeights, clampByte };
