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
const textureEntries = [];
const textureSlots = new Map();
let textureDrag = null;

function uiInit(app) {
	uiApp = app;
	uiRefs = {
		presets: document.querySelectorAll('[data-preset]'),
		views: document.querySelectorAll('[data-view]'),
		blends: document.querySelectorAll('[data-blend-mode]'),
		saveProject: $('saveProjectButton'),
		openProject: $('openProjectButton'),
		projectFile: $('projectFile'),
		openConfirm: $('openConfirm'),
		undo: $('undoButton'),
		redo: $('redoButton'),
		textureFile: $('textureFile'),
		textureLibrary: $('textureLibrary'),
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

	uiRefs.presets.forEach(function (button) {
		const name = button.dataset.preset;
		button.addEventListener('click', handlePresetClick);
		button.addEventListener('dragstart', function (event) {
			startTextureDrag(event, { slot: name });
		});
		bindTextureDrop(button, function (drag) {
			if (drag.slot === name) return;
			const entry = drag.entry || textureSlots.get(drag.slot);
			if (drag.slot) setTextureSlot(drag.slot, textureSlots.get(name));
			setTextureSlot(name, entry);
			uiApp.view.renderAll();
		});
	});
	uiRefs.views.forEach(function (button) { button.addEventListener('click', handleViewClick); });
	uiRefs.blends.forEach(function (button) { button.addEventListener('click', handleBlendClick); });
	uiRefs.undo.addEventListener('click', function () { app.paint.undo(); });
	uiRefs.redo.addEventListener('click', function () { app.paint.redo(); });
	$('exportButton').addEventListener('click', handleExportClick);
	$('exportOraButton').addEventListener('click', handleExportOra);
	$('exportPackButton').addEventListener('click', handleExportPack);
	uiRefs.saveProject.addEventListener('click', handleSaveProject);
	uiRefs.openProject.addEventListener('click', function () { uiRefs.projectFile.click(); });
	uiRefs.projectFile.addEventListener('change', handleProjectFile);
	$('zoomIn').addEventListener('click', function () { app.view.zoomIn(); });
	$('zoomOut').addEventListener('click', function () { app.view.zoomOut(); });
	$('zoomReset').addEventListener('click', app.view.resetView);
	uiRefs.wrapXY.addEventListener('change', function () {
		app.paint.setWrapXY(uiRefs.wrapXY.checked);
		app.view.setWrapXY();
		projectMarkDirty();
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

function exportMaterials() {
	return PRESET_NAMES.map(function (name, index) {
		const entry = textureSlots.get(name);
		return {
			name: name,
			label: ORA_MATERIALS[index].label,
			source: entry ? entry.source : uiApp.biomes.canvases[index],
			custom: Boolean(entry),
			assetName: entry && entry.name
		};
	});
}

async function handleExportOra() {
	try {
		const blob = await oraEncode(uiApp.paint.width, uiApp.paint.height, {
			weights: uiApp.paint.weights,
			heights: uiApp.paint.heights,
			tileSize: uiApp.biomes.getSize(),
			wrapXY: uiApp.paint.wrapsXY(),
			materials: exportMaterials()
		});
		projectDownload(blob, 'terrain.ora');
		showToast('Editable OpenRaster exported · whole textures + masks · ' + (blob.size / 1048576).toFixed(1) + ' MB');
	} catch (error) {
		showToast('OpenRaster export failed · ' + error.message);
	}
}

async function handleExportPack() {
	try {
		const blob = await packEncode(uiApp.paint.width, uiApp.paint.height, {
			weights: uiApp.paint.weights,
			heights: uiApp.paint.heights,
			tileSize: uiApp.biomes.getSize(),
			wrapXY: uiApp.paint.wrapsXY(),
			materials: exportMaterials()
		});
		projectDownload(blob, 'terrain-pack.zip');
		showToast('Terrain pack exported · whole textures + masks · ' + (blob.size / 1048576).toFixed(1) + ' MB');
	} catch (error) {
		showToast('Terrain pack export failed · ' + error.message);
	}
}

async function handleSaveProject() {
	try {
		const slots = PRESET_NAMES.map(function (name) {
			const entry = textureSlots.get(name);
			return entry ? textureEntries.indexOf(entry) : null;
		});
		const blob = await projectEncode({
			width: uiApp.paint.width,
			height: uiApp.paint.height,
			wrapXY: uiApp.paint.wrapsXY(),
			tileSize: uiApp.biomes.getSize(),
			weights: uiApp.paint.weights,
			heights: uiApp.paint.heights,
			slots: slots,
			textures: textureEntries.map(function (entry) { return { name: entry.name, source: entry.source }; })
		});
		projectDownload(blob, 'terrain-project.mappaint');
		projectMarkSaved();
		showToast('Project saved · ' + (blob.size / 1048576).toFixed(1) + ' MB');
	} catch (error) {
		showToast('Save failed · ' + error.message);
	}
}

function isOraFile(file) {
	return /\.ora$/i.test(file.name) || file.type === 'image/openraster';
}

function isPackFile(file) {
	return /\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
}

async function handleProjectFile(event) {
	const input = event.currentTarget;
	const file = input.files && input.files[0];
	input.value = '';
	if (!file) return;
	try {
		const expect = {
			width: uiApp.paint.width,
			height: uiApp.paint.height,
			tileSize: uiApp.biomes.getSize()
		};
		const buffer = await file.arrayBuffer();
		const kind = isOraFile(file) ? 'ora' : (isPackFile(file) || await packIsPack(buffer)) ? 'pack' : 'project';
		const staged = kind === 'ora' ? await oraDecode(buffer, expect) : kind === 'pack' ? await packDecode(buffer, expect) : await projectDecode(buffer, expect);
		if (projectIsDirty() && !(await confirmReplace())) return;
		applyProject(staged);
		showToast(kind === 'ora' ? 'OpenRaster opened' : kind === 'pack' ? 'Terrain pack opened' : 'Project opened');
	} catch (error) {
		showToast('Could not open · ' + error.message);
	}
}

function confirmReplace() {
	return new Promise(function (resolve) {
		const dialog = uiRefs.openConfirm;
		function handleClose() {
			dialog.removeEventListener('close', handleClose);
			resolve(dialog.returnValue === 'replace');
		}
		dialog.addEventListener('close', handleClose);
		dialog.returnValue = '';
		dialog.showModal();
	});
}

function applyProject(staged) {
	restoreTextureSlots(staged.textures, staged.slots);
	uiApp.paint.load({ weights: staged.weights, heights: staged.heights });
	uiApp.paint.setWrapXY(staged.wrapXY);
	uiRefs.wrapXY.checked = staged.wrapXY;
	uiApp.paint.clearHistory();
	uiApp.view.resetView();
	uiApp.view.renderAll();
	projectMarkSaved();
}

function restoreTextureSlots(textures, slots) {
	const byId = new Map();
	textureEntries.length = 0;
	textures.forEach(function (texture) {
		const entry = { name: texture.name, source: texture.source };
		byId.set(texture.id, entry);
		textureEntries.push(entry);
	});
	textureSlots.clear();
	PRESET_NAMES.forEach(function (name, index) {
		setTextureSlot(name, byId.get(slots[index]));
	});
	renderTextureLibrary();
	if (!textureEntries.length) PRESET_NAMES.forEach(function (name) {
		document.querySelector('[data-preset="' + name + '"]').classList.remove('is-texture-missing');
	});
}

async function handleTextureFile(event) {
	const input = event.currentTarget;
	const files = Array.from(input.files);
	if (!files.length) return;
	input.disabled = true;
	uiRefs.textureStatus.textContent = 'Loading textures…';
	let loaded = 0;
	let assigned = false;
	for (const file of files) {
		let source;
		try {
			source = await uiApp.biomes.decodeTexture(file);
		} catch {
			continue;
		}
		const entry = { name: file.name, source };
		textureEntries.push(entry);
		loaded++;
		const words = file.name.replace(/\.[^.]+$/, '').toLowerCase().split(/[^a-z0-9]+/);
		const matches = PRESET_NAMES.filter(function (name) { return words.includes(name); });
		if (matches.length !== 1 || textureSlots.has(matches[0])) continue;
		setTextureSlot(matches[0], entry);
		assigned = true;
	}
	if (assigned) uiApp.view.renderAll();
	if (loaded) projectMarkDirty();
	if (textureEntries.length) PRESET_NAMES.forEach(updateTextureSlot);
	renderTextureLibrary();
	input.value = '';
	input.disabled = false;
	const failed = files.length - loaded;
	uiRefs.textureStatus.textContent = loaded + ' loaded' + (failed ? ' · ' + failed + ' could not be read' : '')
		+ (textureEntries.length ? '. Red labels use the built-in texture.' : '.');
}

function setTextureSlot(name, entry) {
	if (entry) textureSlots.set(name, entry);
	else textureSlots.delete(name);
	uiApp.biomes.setTexture(BIOME_INDEX[name], entry && entry.source);
	refreshSwatch(name);
	updateTextureSlot(name);
	projectMarkDirty();
}

function updateTextureSlot(name) {
	const button = document.querySelector('[data-preset="' + name + '"]');
	const entry = textureSlots.get(name);
	const label = uiApp.biomes.defs[BIOME_INDEX[name]].label;
	button.draggable = Boolean(entry);
	button.classList.toggle('is-texture-missing', !entry);
	button.title = label + ' (' + (BIOME_INDEX[name] + 1) + '): ' + (entry ? entry.name : 'No custom texture; using built-in');
}

function renderTextureLibrary() {
	uiRefs.textureLibrary.replaceChildren();
	textureEntries.forEach(function (entry) {
		const row = document.createElement('li');
		const button = document.createElement('button');
		const preview = entry.source;
		preview.setAttribute('aria-hidden', 'true');
		const label = document.createElement('span');
		label.textContent = entry.name;
		button.type = 'button';
		button.draggable = true;
		button.title = 'Apply ' + entry.name + ' to the active terrain';
		button.append(preview, label);
		button.addEventListener('click', function () {
			setTextureSlot(activePresetName, entry);
			uiApp.view.renderAll();
			showToast(entry.name + ' applied to ' + uiApp.biomes.defs[BIOME_INDEX[activePresetName]].label);
		});
		button.addEventListener('dragstart', function (event) {
			startTextureDrag(event, { entry });
		});
		bindTextureDrop(button, function (drag) {
			if (!drag.entry || drag.entry === entry) return;
			const destination = textureEntries.indexOf(entry);
			textureEntries.splice(textureEntries.indexOf(drag.entry), 1);
			textureEntries.splice(destination, 0, drag.entry);
			projectMarkDirty();
			renderTextureLibrary();
		});
		row.append(button);
		uiRefs.textureLibrary.append(row);
	});
}

function startTextureDrag(event, drag) {
	if (drag.slot && !textureSlots.has(drag.slot)) {
		event.preventDefault();
		return;
	}
	textureDrag = drag;
	event.dataTransfer.setData('text/plain', drag.slot || drag.entry.name);
	event.currentTarget.addEventListener('dragend', function () { textureDrag = null; }, { once: true });
}

function bindTextureDrop(node, apply) {
	node.addEventListener('dragover', function (event) {
		if (textureDrag) event.preventDefault();
	});
	node.addEventListener('drop', function (event) {
		if (!textureDrag) return;
		event.preventDefault();
		const drag = textureDrag;
		textureDrag = null;
		apply(drag);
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
			return;
		}
		if (key === 's') {
			event.preventDefault();
			handleSaveProject();
			return;
		}
		if (key === 'o') {
			event.preventDefault();
			uiRefs.projectFile.click();
			return;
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
