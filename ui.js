// owns: control wiring, biome palette, feedback, and keyboard shortcuts
// edit for: labels, controls, and shortcuts
const BLEND_HELP = {
	blend: 'Softly mixes new terrain into the existing edge.',
	spread: 'A wider, feathered mark that diffuses beyond the brush.',
	none: 'Replaces terrain with a crisp edge; hardness and flow are ignored.'
};
const BLEND_KEYS = { b: 'blend', s: 'spread', n: 'none' };
const VIEW_LABELS = {
	preview: 'Composite view',
	texture: 'Texture only',
	height: 'Heightmap view'
};
const PRESET_NAMES = ['water', 'sand', 'snow', 'forest', 'meadow', 'mountains'];

let uiApp = null;
let uiRefs = null;
let activePresetName = 'meadow';
let activeView = 'preview';
let toastTimer = 0;
const importedTextureNames = Object.create(null);

function uiInit(app) {
	uiApp = app;
	uiRefs = {
		presets: document.querySelectorAll('[data-preset]'),
		views: document.querySelectorAll('[data-view]'),
		blends: document.querySelectorAll('[data-blend-mode]'),
		undo: $('undoButton'),
		redo: $('redoButton'),
		textureFile: $('textureFile'),
		textureName: $('textureFileName'),
		textureStatus: $('textureStatus'),
		activeName: $('activeTerrainName'),
		activeDot: $('activeMaterialDot'),
		sizeInput: $('brushSize'),
		sizeOutput: $('brushSizeValue'),
		fixedHeight: $('fixedHeight'),
		heightLevelInput: $('heightLevel'),
		heightLevelOutput: $('heightLevelValue'),
		hardnessInput: $('brushHardness'),
		hardnessOutput: $('brushHardnessValue'),
		flowInput: $('brushStrength'),
		flowOutput: $('brushStrengthValue'),
		paintTexture: $('paintTexture'),
		paintHeight: $('paintHeight'),
		blendHelp: $('blendDescription'),
		viewStatus: $('viewStatus'),
		wrapXY: $('wrapXY'),
		zoomPercent: $('zoomPercent'),
		toast: $('toast')
	};

	uiRefs.presets.forEach(function (button) { button.addEventListener('click', handlePresetClick); });
	uiRefs.views.forEach(function (button) { button.addEventListener('click', handleViewClick); });
	uiRefs.blends.forEach(function (button) { button.addEventListener('click', handleBlendClick); });
	uiRefs.undo.addEventListener('click', function () { app.paint.undo(); });
	uiRefs.redo.addEventListener('click', function () { app.paint.redo(); });
	$('exportButton').addEventListener('click', handleExportClick);
	$('zoomIn').addEventListener('click', function () { app.view.zoomIn(); });
	$('zoomOut').addEventListener('click', function () { app.view.zoomOut(); });
	$('zoomReset').addEventListener('click', app.view.resetView);
	uiRefs.wrapXY.addEventListener('change', function () {
		app.paint.setWrapXY(uiRefs.wrapXY.checked);
		app.view.setWrapXY();
	});
	app.view.setZoomListener(function (percent) { uiRefs.zoomPercent.textContent = percent + '%'; });
	$('resetButton').addEventListener('click', handleResetClick);
	$('clearButton').addEventListener('click', handleClearClick);
	$('smoothBiomes').addEventListener('click', handleSmoothBorders);
	$('smoothShape').addEventListener('click', handleSmoothShape);
	$('smoothShapeSoft').addEventListener('click', handleSmoothShapeSoft);
	$('smoothLand').addEventListener('click', handleSmoothLand);
	$('smoothHeight').addEventListener('click', handleSmoothHeight);
	uiRefs.textureFile.addEventListener('change', handleTextureFile);
	uiRefs.sizeInput.addEventListener('input', handleSizeInput);
	uiRefs.fixedHeight.addEventListener('change', handleFixedHeightChange);
	uiRefs.heightLevelInput.addEventListener('input', handleHeightLevelInput);
	uiRefs.hardnessInput.addEventListener('input', handleHardnessInput);
	uiRefs.flowInput.addEventListener('input', handleFlowInput);
	uiRefs.paintTexture.addEventListener('change', function () {
		app.paint.setTarget('texture', uiRefs.paintTexture.checked);
	});
	uiRefs.paintHeight.addEventListener('change', function () {
		app.paint.setTarget('height', uiRefs.paintHeight.checked);
	});
	window.addEventListener('keydown', handleKeydown);

	app.paint.setHistoryListener(updateHistoryButtons);
	app.paint.setBrushListener(syncSize);
	uiRefs.paintTexture.checked = app.paint.brush.texture;
	uiRefs.paintHeight.checked = app.paint.brush.height;
	uiRefs.fixedHeight.checked = app.paint.brush.customHeight;
	uiRefs.heightLevelInput.disabled = !uiRefs.fixedHeight.checked;
	uiRefs.hardnessInput.value = Math.round(app.paint.brush.hardness * 100);
	uiRefs.flowInput.value = Math.round(app.paint.brush.flow * 100);
	syncSize(app.paint.brush.size);
	syncHeightLevel(app.paint.heightTarget());
	syncHardness(uiRefs.hardnessInput.value);
	syncFlow(uiRefs.flowInput.value);
	applyBlendState(app.paint.brush.mode);
	PRESET_NAMES.forEach(refreshSwatch);
	updateSelectedPreset();
}

function refreshSwatch(name) {
	const button = document.querySelector('[data-preset="' + name + '"]');
	if (!button) return;
	const swatch = button.querySelector('.preset-swatch');
	const index = BIOME_INDEX[name];
	swatch.style.backgroundImage = 'url("' + uiApp.biomes.thumbnail(index, 128) + '")';
	swatch.classList.add('is-textured');
}

function handlePresetClick(event) {
	selectPreset(event.currentTarget.dataset.preset);
}

function selectPreset(name) {
	if (!Object.prototype.hasOwnProperty.call(BIOME_INDEX, name)) return;
	activePresetName = name;
	uiApp.paint.setBiome(BIOME_INDEX[name]);
	updateSelectedPreset();
}

function updateSelectedPreset() {
	const index = BIOME_INDEX[activePresetName];
	uiRefs.presets.forEach(function (button) {
		const active = button.dataset.preset === activePresetName;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	uiRefs.activeName.textContent = uiApp.biomes.defs[index].label;
	uiRefs.activeDot.style.backgroundColor = uiApp.biomes.defs[index].dot;
	const imported = importedTextureNames[activePresetName];
	uiRefs.textureName.textContent = imported || 'Import texture';
	uiRefs.textureStatus.textContent = imported
		? 'Repeats seamlessly on ' + uiApp.biomes.defs[index].label + '.'
		: 'Adds a repeating texture to the active terrain.';
	if (!uiRefs.fixedHeight.checked) {
		uiApp.paint.setHeightLevel(uiApp.paint.heightTarget());
		syncHeightLevel(uiApp.paint.heightTarget());
	}
}

function handleViewClick(event) {
	const view = event.currentTarget.dataset.view;
	activeView = view;
	uiRefs.views.forEach(function (button) {
		const active = button === event.currentTarget;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	uiRefs.viewStatus.textContent = VIEW_LABELS[view];
	uiApp.view.setMode(view);
}

function handleBlendClick(event) {
	applyBlendState(event.currentTarget.dataset.blendMode);
}

function applyBlendState(mode) {
	uiApp.paint.setMode(mode);
	uiRefs.blends.forEach(function (button) {
		const active = button.dataset.blendMode === mode;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	uiRefs.blendHelp.textContent = BLEND_HELP[mode];
}

function handleSizeInput(event) {
	uiApp.paint.setBrushSize(event.currentTarget.value);
	syncSize(event.currentTarget.value);
}

function syncSize(value) {
	const size = Math.round(value);
	uiRefs.sizeInput.value = size;
	uiRefs.sizeOutput.textContent = size + ' px';
	updateRangeFill(uiRefs.sizeInput);
}

function handleFixedHeightChange(event) {
	const enabled = event.currentTarget.checked;
	uiApp.paint.setCustomHeight(enabled);
	uiRefs.heightLevelInput.disabled = !enabled;
	if (!enabled) uiApp.paint.setHeightLevel(uiApp.paint.heightTarget());
	syncHeightLevel(enabled ? uiApp.paint.heightTarget() : uiApp.paint.brush.heightLevel);
}

function handleHeightLevelInput(event) {
	uiApp.paint.setHeightLevel(event.currentTarget.value);
	syncHeightLevel(uiApp.paint.heightTarget());
}

function syncHeightLevel(value) {
	const level = Math.round(value);
	uiRefs.heightLevelInput.value = level;
	uiRefs.heightLevelOutput.textContent = String(level);
	updateRangeFill(uiRefs.heightLevelInput);
}

function handleHardnessInput(event) {
	uiApp.paint.setBrushHardness(event.currentTarget.value);
	syncHardness(event.currentTarget.value);
}

function syncHardness(value) {
	uiRefs.hardnessOutput.textContent = Math.round(value) + '%';
	updateRangeFill(uiRefs.hardnessInput);
}

function handleFlowInput(event) {
	uiApp.paint.setBrushFlow(event.currentTarget.value);
	syncFlow(event.currentTarget.value);
}

function syncFlow(value) {
	uiRefs.flowOutput.textContent = Math.round(value) + '%';
	updateRangeFill(uiRefs.flowInput);
}

function updateRangeFill(input) {
	const minimum = Number(input.min);
	const maximum = Number(input.max);
	const percent = (Number(input.value) - minimum) / (maximum - minimum) * 100;
	input.style.setProperty('--range-fill', percent + '%');
}

function handleSmoothBorders() {
	uiApp.refine.smoothBorders();
	showToast('Biome borders softened');
}

function handleSmoothShape() {
	uiApp.refine.smoothShape();
	showToast('Biome outlines rounded · edges kept crisp');
}

function handleSmoothShapeSoft() {
	uiApp.refine.smoothShapeSoft();
	showToast('Biome outlines softened · blends retained');
}

function handleSmoothLand() {
	uiApp.refine.smoothLand();
	showToast('Landform smoothed · water left untouched');
}

function handleSmoothHeight() {
	uiApp.refine.smoothHeight();
	showToast('Heightmap softened');
}

function handleResetClick() {
	uiApp.paint.reset();
	showToast('Island reset to its starting shape');
}

function handleClearClick() {
	uiApp.paint.clear();
	showToast('Canvas cleared to flat water');
}

function handleExportClick() {
	uiApp.view.exportPng('terrain-' + activeView + '.png');
	showToast('Exporting ' + VIEW_LABELS[activeView] + ' · ' + uiApp.paint.width + ' × ' + uiApp.paint.height + ' map px');
}

function handleTextureFile(event) {
	const file = event.currentTarget.files[0];
	if (!file) return;
	const target = activePresetName;
	const index = BIOME_INDEX[target];
	uiRefs.textureFile.disabled = true;
	uiRefs.textureStatus.textContent = 'Making a seamless tile…';
	uiApp.biomes.importFor(file, index).then(function () {
		importedTextureNames[target] = file.name;
		refreshSwatch(target);
		if (activePresetName === target) updateSelectedPreset();
		uiRefs.textureFile.disabled = false;
		uiRefs.textureFile.value = '';
		uiApp.view.renderAll();
		showToast('Texture added to ' + uiApp.biomes.defs[index].label);
	}, function () {
		uiRefs.textureFile.disabled = false;
		uiRefs.textureFile.value = '';
		uiRefs.textureStatus.textContent = 'Could not read that image. Try a PNG, JPG or WebP file.';
		showToast('Texture could not be imported');
	});
}

function updateHistoryButtons(canUndo, canRedo) {
	uiRefs.undo.disabled = !canUndo;
	uiRefs.redo.disabled = !canRedo;
}

function handleKeydown(event) {
	const target = event.target;
	if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) return;
	if (event.altKey) return;
	if (event.ctrlKey || event.metaKey) {
		const key = event.key.toLowerCase();
		if (key === 'z' && event.shiftKey) {
			event.preventDefault();
			uiApp.paint.redo();
			return;
		}
		if (key === 'z') {
			event.preventDefault();
			uiApp.paint.undo();
			return;
		}
		if (key === 'y') {
			event.preventDefault();
			uiApp.paint.redo();
		}
		return;
	}
	if (event.key >= '1' && event.key <= '6') {
		selectPreset(PRESET_NAMES[Number(event.key) - 1]);
		return;
	}
	const key = event.key.toLowerCase();
	if (BLEND_KEYS[key]) {
		applyBlendState(BLEND_KEYS[key]);
		return;
	}
	if (key === '[' || key === ']') {
		uiApp.paint.setBrushSize(uiApp.paint.brush.size + (key === '[' ? -6 : 6));
		return;
	}
	if (key === 'm') {
		handleSmoothBorders();
		return;
	}
	if (key === 'h') handleSmoothShape();
}

function showToast(message) {
	uiRefs.toast.textContent = message;
	uiRefs.toast.classList.add('is-visible');
	clearTimeout(toastTimer);
	toastTimer = setTimeout(function () { uiRefs.toast.classList.remove('is-visible'); }, 2200);
}
