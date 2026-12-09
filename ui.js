// owns: terrain palette, control wiring, status feedback, and keyboard shortcuts
// edit for: editor controls, labels, and tool interactions
const MATERIAL_DOT_COLORS = {
	water: '#4d91a0',
	sand: '#c2a978',
	snow: '#d5e3df',
	forest: '#4f765d',
	meadow: '#83a872',
	mountains: '#84938b'
};
const BLEND_HELP = {
	blend: 'Softly mixes new terrain into the existing edge.',
	spread: 'A wider, feathered mark that diffuses beyond the brush.',
	none: 'Replaces terrain with a crisp edge; strength is ignored.'
};
const VIEW_LABELS = {
	preview: 'Composite view',
	texture: 'Texture only',
	height: 'Heightmap view'
};

let presetButtons;
let viewButtons;
let blendButtons;
let undoControl;
let redoControl;
let textureInput;
let textureNameLabel;
let textureHelp;
let activeNameLabel;
let activeMaterialDotElement;
let brushSizeInput;
let brushSizeOutput;
let brushStrengthInput;
let brushStrengthOutput;
let textureTargetInput;
let heightTargetInput;
let blendHelp;
let viewStatusLabel;
let toastElement;
let activePresetName = 'meadow';
let activeView = 'preview';
let importedTextureNames = Object.create(null);
let toastTimer = 0;

function uiInit() {
	presetButtons = document.querySelectorAll('[data-preset]');
	viewButtons = document.querySelectorAll('[data-view]');
	blendButtons = document.querySelectorAll('[data-blend-mode]');
	undoControl = $('undoButton');
	redoControl = $('redoButton');
	textureInput = $('textureFile');
	textureNameLabel = $('textureFileName');
	textureHelp = $('textureStatus');
	activeNameLabel = $('activeTerrainName');
	activeMaterialDotElement = $('activeMaterialDot');
	brushSizeInput = $('brushSize');
	brushSizeOutput = $('brushSizeValue');
	brushStrengthInput = $('brushStrength');
	brushStrengthOutput = $('brushStrengthValue');
	textureTargetInput = $('paintTexture');
	heightTargetInput = $('paintHeight');
	blendHelp = $('blendDescription');
	viewStatusLabel = $('viewStatus');
	toastElement = $('toast');
	presetButtons.forEach(function (button) { button.addEventListener('click', handlePresetClick); });
	viewButtons.forEach(function (button) { button.addEventListener('click', handleViewClick); });
	blendButtons.forEach(function (button) { button.addEventListener('click', handleBlendClick); });
	undoControl.addEventListener('click', handleUndoClick);
	redoControl.addEventListener('click', handleRedoClick);
	$('exportButton').addEventListener('click', handleExportClick);
	$('resetButton').addEventListener('click', handleResetClick);
	$('clearButton').addEventListener('click', handleClearClick);
	$('smoothBiomes').addEventListener('click', handleSmoothBiomes);
	$('smoothLand').addEventListener('click', handleSmoothLand);
	$('smoothHeight').addEventListener('click', handleSmoothHeight);
	textureInput.addEventListener('change', handleTextureFile);
	brushSizeInput.addEventListener('input', handleBrushSizeInput);
	brushStrengthInput.addEventListener('input', handleBrushStrengthInput);
	textureTargetInput.addEventListener('change', handleTextureTargetChange);
	heightTargetInput.addEventListener('change', handleHeightTargetChange);
	window.addEventListener('keydown', handleKeyboardShortcuts);
	app.terrain.setHistoryListener(updateHistoryButtons);
	app.terrain.setBrushSizeListener(syncBrushSize);
	app.terrain.setBrushStrength(brushStrengthInput.value);
	app.terrain.setPaintTarget('texture', textureTargetInput.checked);
	app.terrain.setPaintTarget('height', heightTargetInput.checked);
	updateRangeFill(brushSizeInput);
	updateRangeFill(brushStrengthInput);
	updateSelectedPreset();
}

function handlePresetClick(event) {
	activePresetName = event.currentTarget.dataset.preset;
	app.terrain.setPreset(activePresetName);
	updateSelectedPreset();
}

function updateSelectedPreset() {
	presetButtons.forEach(function (button) {
		const active = button.dataset.preset === activePresetName;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	const activeButton = document.querySelector('[data-preset="' + activePresetName + '"]');
	const name = activeButton.querySelector('.preset-name').textContent;
	activeNameLabel.textContent = name;
	activeMaterialDotElement.style.backgroundColor = MATERIAL_DOT_COLORS[activePresetName];
	textureNameLabel.textContent = importedTextureNames[activePresetName] || 'Import texture';
	textureHelp.textContent = importedTextureNames[activePresetName] ? 'Repeats seamlessly on ' + name + '.' : 'Adds a repeating texture to the active terrain.';
}

function handleViewClick(event) {
	const view = event.currentTarget.dataset.view;
	activeView = view;
	viewButtons.forEach(function (button) {
		const active = button === event.currentTarget;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	viewStatusLabel.textContent = VIEW_LABELS[view];
	app.terrain.setView(view);
}

function handleBlendClick(event) {
	const mode = event.currentTarget.dataset.blendMode;
	blendButtons.forEach(function (button) {
		const active = button === event.currentTarget;
		button.classList.toggle('is-active', active);
		button.setAttribute('aria-pressed', String(active));
	});
	blendHelp.textContent = BLEND_HELP[mode];
	app.terrain.setBlendMode(mode);
}

function handleBrushSizeInput(event) {
	app.terrain.setBrushSize(event.currentTarget.value);
	syncBrushSize(event.currentTarget.value);
}

function syncBrushSize(value) {
	const size = Math.round(value);
	brushSizeInput.value = size;
	brushSizeOutput.textContent = size + ' px';
	updateRangeFill(brushSizeInput);
}

function handleBrushStrengthInput(event) {
	const value = Number(event.currentTarget.value);
	brushStrengthOutput.textContent = value + '%';
	updateRangeFill(brushStrengthInput);
	app.terrain.setBrushStrength(value);
}

function updateRangeFill(input) {
	const minimum = Number(input.min);
	const maximum = Number(input.max);
	const value = Number(input.value);
	const percent = (value - minimum) / (maximum - minimum) * 100;
	input.style.setProperty('--range-fill', percent + '%');
}

function handleTextureTargetChange() {
	app.terrain.setPaintTarget('texture', textureTargetInput.checked);
}

function handleHeightTargetChange() {
	app.terrain.setPaintTarget('height', heightTargetInput.checked);
}

function handleSmoothBiomes() {
	app.terrain.smoothBiomes();
	showToast('Biome borders softened');
}

function handleSmoothLand() {
	app.terrain.smoothLand();
	showToast('Landform smoothed · water left untouched');
}

function handleSmoothHeight() {
	app.terrain.smoothHeight();
	showToast('Heightmap softened');
}

function handleResetClick() {
	app.terrain.reset();
	showToast('Island reset to its starting shape');
}

function handleClearClick() {
	app.terrain.clear();
	showToast('Canvas cleared to flat water');
}

function handleExportClick() {
	app.terrain.exportPng();
	showToast('Exporting ' + VIEW_LABELS[activeView] + ' PNG');
}

function handleUndoClick() {
	app.terrain.undo();
}

function handleRedoClick() {
	app.terrain.redo();
}

function updateHistoryButtons(canUndo, canRedo) {
	undoControl.disabled = !canUndo;
	redoControl.disabled = !canRedo;
}

function handleTextureFile(event) {
	const file = event.currentTarget.files[0];
	if (!file) return;
	const fileName = file.name;
	const targetPreset = activePresetName;
	textureInput.disabled = true;
	textureHelp.textContent = 'Making a seamless tile…';
	app.terrain.importTexture(file, targetPreset).then(function () {
		importedTextureNames[targetPreset] = fileName;
		if (activePresetName === targetPreset) updateSelectedPreset();
		textureInput.disabled = false;
		textureInput.value = '';
		const button = document.querySelector('[data-preset="' + targetPreset + '"]');
		showToast('Texture added to ' + button.querySelector('.preset-name').textContent);
	}, function () {
		textureInput.disabled = false;
		textureInput.value = '';
		textureHelp.textContent = 'Could not read that image. Try a PNG, JPG or WebP file.';
		showToast('Texture could not be imported');
	});
}

function handleKeyboardShortcuts(event) {
	if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
	if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
	const key = event.key.toLowerCase();
	if (key === 'z' && event.shiftKey) {
		event.preventDefault();
		app.terrain.redo();
		return;
	}
	if (key === 'z') {
		event.preventDefault();
		app.terrain.undo();
		return;
	}
	if (key === 'y') {
		event.preventDefault();
		app.terrain.redo();
	}
}

function showToast(message) {
	toastElement.textContent = message;
	toastElement.classList.add('is-visible');
	clearTimeout(toastTimer);
	toastTimer = setTimeout(hideToast, 2200);
}

function hideToast() {
	toastElement.classList.remove('is-visible');
}
