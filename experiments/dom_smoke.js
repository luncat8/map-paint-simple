// owns: jsdom boot and interaction smoke for the editor shell
// edit for: new UI wiring that needs a browser-ish check
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function makeContext(canvas) {
	const context = {
		lastRect: null,
		lastImage: null,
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
	canvas.__context = context;
	return context;
}

const dom = new JSDOM(html, {
	 url: 'file://' + path.join(root, 'index.html'),
	 runScripts: 'dangerously',
	 resources: 'usable',
	 pretendToBeVisual: true,
	beforeParse: function (window) {
		window.HTMLCanvasElement.prototype.getContext = function () {
			if (!this.__context) makeContext(this);
			return this.__context;
		};
		window.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
		window.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,'; };
		window.URL.createObjectURL = function () { return 'blob:stub'; };
		window.TextEncoder = TextEncoder;
		window.URL.revokeObjectURL = function () {};
		const dialogPrototype = window.HTMLDialogElement && window.HTMLDialogElement.prototype;
		if (dialogPrototype && !dialogPrototype.showModal) {
			dialogPrototype.showModal = function () { this.open = true; };
			dialogPrototype.close = function (value) {
				if (value !== undefined) this.returnValue = value;
				this.open = false;
				this.dispatchEvent(new window.Event('close'));
			};
		}
	}
});

const failures = [];
function check(name, condition, detail) {
	if (condition) {
		console.log('pass ' + name + (detail ? ' ' + detail : ''));
		return;
	}
	failures.push(name);
	console.log('FAIL ' + name + (detail ? ' ' + detail : ''));
}

function click(id) {
	dom.window.document.getElementById(id).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}

function press(key) {
	const event = new dom.window.KeyboardEvent('keydown', { key: key, bubbles: true });
	dom.window.document.body.dispatchEvent(event);
}

dom.window.addEventListener('load', function () {
	setTimeout(async function () {
		const document = dom.window.document;
		const canvas = document.getElementById('mapCanvas');
		check('boot.canvasSize', canvas.width === 960 && canvas.height === 640, 'w=' + canvas.width + ' h=' + canvas.height);
		check('boot.rendered', canvas.__context && canvas.__context.lastRect && canvas.__context.lastRect.w === 960, JSON.stringify(canvas.__context && canvas.__context.lastRect));
		check('boot.swatches', document.querySelector('.preset-swatch').classList.contains('is-textured'));
		check('boot.history', document.getElementById('undoButton').disabled === true);
		click('zoomIn');
		check('view.zoomIn', document.getElementById('zoomPercent').textContent === '120%');
		click('zoomReset');
		check('view.zoomReset', document.getElementById('zoomPercent').textContent === '100%');
		const wrap = document.getElementById('wrapXY');
		wrap.checked = true;
		wrap.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
		check('paint.wrapToggle', dom.window.eval('app.paint.wrapsXY()'));

		const frame = document.getElementById('canvasFrame');
		const captures = [];
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 640 });
		frame.setPointerCapture = id => captures.push(id);
		frame.hasPointerCapture = () => true;
		frame.releasePointerCapture = () => {};
		const panStart = new dom.window.MouseEvent('pointerdown', { button: 1, clientX: 20, clientY: 30, bubbles: true });
		Object.defineProperty(panStart, 'pointerId', { value: 12 });
		canvas.dispatchEvent(panStart);
		const panMove = new dom.window.MouseEvent('pointermove', { button: 1, clientX: 36, clientY: 42, bubbles: true });
		Object.defineProperty(panMove, 'pointerId', { value: 12 });
		canvas.dispatchEvent(panMove);
		const panEnd = new dom.window.MouseEvent('pointerup', { button: 1, clientX: 36, clientY: 42, bubbles: true });
		Object.defineProperty(panEnd, 'pointerId', { value: 12 });
		canvas.dispatchEvent(panEnd);
		check('view.panGesture', canvas.style.transform.indexOf('translate(16px, 12px)') === 0);
		click('zoomReset');
		captures.length = 0;
		function pointer(type, id) {
			const event = new dom.window.MouseEvent(type, { button: 0, clientX: 100, clientY: 100, bubbles: true });
			Object.defineProperty(event, 'pointerId', { value: id });
			canvas.dispatchEvent(event);
		}
		pointer('pointerdown', 7);
		pointer('pointerdown', 8);
		pointer('pointerup', 8);
		check('stroke.secondPointerIgnored', captures.join(',') === '7' && document.getElementById('undoButton').disabled);
		pointer('pointerup', 7);
		check('stroke.ownerCommits', !document.getElementById('undoButton').disabled);
		click('undoButton');

		frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 640 });
		Object.defineProperty(frame, 'clientWidth', { value: 960 });
		Object.defineProperty(frame, 'clientHeight', { value: 640 });
		dom.window.eval("app.view.panBy(-800, 0); app.paint.setMode('none'); app.paint.setTarget('height', false); app.paint.setBiome(app.paint.weights[(100 * 960 + 40) * 6 + 4] === 255 ? 2 : 4)");
		function framePointer(type, x, y) {
			const event = new dom.window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
			Object.defineProperty(event, 'pointerId', { value: 19 });
			frame.dispatchEvent(event);
		}
		framePointer('pointerdown', 200, 100);
		framePointer('pointerup', 200, 100);
		check('paint.repeatedTile', dom.window.eval('app.paint.weights[(100 * 960 + 40) * 6 + app.paint.brush.biome] === 255'));
		click('undoButton');
		wrap.checked = false;
		wrap.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
		captures.length = 0;
		framePointer('pointerdown', 900, 100);
		framePointer('pointerup', 900, 100);
		check('paint.outsideMapIgnored', captures.length === 0 && document.getElementById('undoButton').disabled);
		click('zoomReset');
		dom.window.eval("app.paint.setMode('blend'); app.paint.setTarget('height', true)");

		click('clearButton');
		check('clear.undoEnabled', document.getElementById('undoButton').disabled === false);
		check('clear.toast', document.getElementById('toast').textContent === 'Canvas cleared to flat water');

		click('undoButton');
		check('undo.applied', document.getElementById('undoButton').disabled === true && document.getElementById('redoButton').disabled === false);
		click('redoButton');
		check('redo.applied', document.getElementById('undoButton').disabled === false);

		registerClickPreset(document, 'sand');
		check('preset.click', document.getElementById('activeTerrainName').textContent === 'Sand');

		press('3');
		check('preset.key', document.getElementById('activeTerrainName').textContent === 'Snow');

		click('smoothBiomes');
		check('refine.borders', document.getElementById('toast').textContent === 'Biome borders softened');
		click('smoothShape');
		check('refine.shape', document.getElementById('toast').textContent.indexOf('Biome outlines rounded') === 0);
		click('smoothShapeSoft');
		check('refine.shapeSoft', document.getElementById('toast').textContent === 'Biome outlines softened · blends retained');
		click('smoothLand');
		check('refine.land', document.getElementById('toast').textContent.indexOf('Landform smoothed') === 0);
		click('smoothHeight');
		check('refine.height', document.getElementById('toast').textContent === 'Heightmap softened');

		const heightButton = document.querySelector('[data-view="height"]');
		heightButton.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
		check('view.height', document.getElementById('viewStatus').textContent === 'Heightmap view');

		click('exportButton');
		check('export.mapResolution', document.getElementById('toast').textContent.indexOf('Exporting Heightmap view · 960 × 640 map px') === 0);

		const layers = dom.window.eval('app.view.openRasterLayers()');
		check('ora.layers', layers.length === 3 && layers[2].visible && !layers[0].visible && layers.every(layer => layer.canvas.width === 960 && layer.canvas.height === 640));
		check('ora.viewRestored', document.getElementById('viewStatus').textContent === 'Heightmap view');
		dom.window.eval('projectMarkDirty()');
		dom.window.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(new Blob(['png'])); };
		let oraBlob;
		dom.window.URL.createObjectURL = function (blob) { oraBlob = blob; return 'blob:ora'; };
		click('exportOraButton');
		await new Promise(resolve => setTimeout(resolve, 30));
		check('ora.export', oraBlob && oraBlob.type === 'image/openraster' && document.getElementById('toast').textContent.startsWith('Editable OpenRaster exported'));
		check('ora.dirtyUnchanged', dom.window.eval('projectIsDirty()'));
		dom.window.HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
		click('exportOraButton');
		await new Promise(resolve => setTimeout(resolve, 30));
		check('ora.failure', document.getElementById('toast').textContent.startsWith('OpenRaster export failed'));


		press(']');
		check('brush.key', Number(document.getElementById('brushSize').value) === 72, 'size=' + document.getElementById('brushSize').value);

		check('project.buttons', document.getElementById('saveProjectButton') && document.getElementById('openProjectButton'));
		let savedProject = null;
		dom.window.URL.createObjectURL = function (blob) { savedProject = blob; return 'blob:project'; };
		click('resetButton');
		const projectWrap = document.getElementById('wrapXY');
		projectWrap.checked = true;
		projectWrap.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
		const beforeWeights = dom.window.eval('app.paint.weights.slice()');
		const beforeHeights = dom.window.eval('app.paint.heights.slice()');
		click('zoomIn');
		dom.window.document.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.saveToast', document.getElementById('toast').textContent.indexOf('Project saved · ') === 0, document.getElementById('toast').textContent);
		check('project.saveBlob', savedProject && savedProject.size > 4300800 && savedProject.size < 4400000, 'size=' + (savedProject && savedProject.size));

		click('clearButton');
		setProjectFile(savedProject);
		document.getElementById('projectFile').dispatchEvent(new dom.window.Event('change'));
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.promptShown', dom.window.eval('document.getElementById("openConfirm").open') === true);
		dom.window.eval('document.getElementById("openConfirm").close("cancel")');
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.openCancelled', document.getElementById('toast').textContent === 'Canvas cleared to flat water' && !sameBytes(dom.window.eval('app.paint.weights.slice()'), beforeWeights));

		setProjectFile(savedProject);
		document.getElementById('projectFile').dispatchEvent(new dom.window.Event('change'));
		await new Promise(resolve => setTimeout(resolve, 20));
		dom.window.eval('document.getElementById("openConfirm").close("replace")');
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.openToast', document.getElementById('toast').textContent === 'Project opened', document.getElementById('toast').textContent);
		check('project.openRoundTrip', sameBytes(dom.window.eval('app.paint.weights.slice()'), beforeWeights) && sameBytes(dom.window.eval('app.paint.heights.slice()'), beforeHeights));
		check('project.openHistory', document.getElementById('undoButton').disabled === true && document.getElementById('redoButton').disabled === true);
		check('project.openWrap', projectWrap.checked === true && dom.window.eval('app.paint.wrapsXY()'));
		check('project.openView', document.getElementById('zoomPercent').textContent === '100%');

		const picker = document.getElementById('textureFile');
		const library = document.getElementById('textureLibrary');
		const sand = document.querySelector('[data-preset="sand"]');
		const water = document.querySelector('[data-preset="water"]');
		check('textures.multiple', picker.multiple);
		dom.window.createImageBitmap = async function (file) {
			if (file.name === 'bad.png') throw new Error('Invalid image');
			return { width: 32, height: 32, close: function () {} };
		};
		Object.defineProperty(picker, 'files', {
			value: ['water-blue.png', 'dunes.png', 'bad.png'].map(name => new dom.window.File([], name))
		});
		picker.dispatchEvent(new dom.window.Event('change'));
		await new Promise(resolve => setTimeout(resolve, 0));
		check('textures.batch', library.children.length === 2 && !picker.disabled);
		check('textures.partialFailure', document.getElementById('textureStatus').textContent.includes('1 could not be read'));
		check('textures.autoMatch', water.title.includes('water-blue.png') && water.draggable);
		check('textures.missing', sand.classList.contains('is-texture-missing'));
		const dunes = library.children[1].firstElementChild;
		dragTo(dunes, sand);
		check('textures.assign', sand.title.includes('dunes.png') && !sand.classList.contains('is-texture-missing'));
		dragTo(sand, water);
		check('textures.swap', sand.title.includes('water-blue.png') && water.title.includes('dunes.png'));
		dragTo(dunes, library.children[0].firstElementChild);
		check('textures.reorder', library.children[0].textContent === 'dunes.png' && sand.title.includes('water-blue.png'));
		sand.click();
		library.children[0].firstElementChild.click();
		check('textures.clickAssign', sand.title.includes('dunes.png'));

		const presetNames = ['water', 'sand', 'snow', 'forest', 'meadow', 'mountains'];
		const slotTitles = presetNames.map(function (name) { return document.querySelector('[data-preset="' + name + '"]').title; });
		const libraryOrder = Array.prototype.map.call(library.children, function (row) { return row.textContent; });
		dom.window.HTMLCanvasElement.prototype.toBlob = function (callback) {
			callback(new dom.window.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'tile.png'));
		};
		dom.window.createImageBitmap = async function () {
			return { width: 256, height: 256, close: function () {} };
		};
		click('saveProjectButton');
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.textureSave', document.getElementById('toast').textContent.indexOf('Project saved · ') === 0, document.getElementById('toast').textContent);
		setProjectFile(savedProject);
		document.getElementById('projectFile').dispatchEvent(new dom.window.Event('change'));
		await new Promise(resolve => setTimeout(resolve, 20));
		dom.window.eval('document.getElementById("openConfirm").close("replace")');
		await new Promise(resolve => setTimeout(resolve, 20));
		check('project.textureOpen', document.getElementById('toast').textContent === 'Project opened', document.getElementById('toast').textContent);
		check('project.textureSlots', presetNames.every(function (name, index) {
			return document.querySelector('[data-preset="' + name + '"]').title === slotTitles[index];
		}));
		check('project.textureOrder', Array.prototype.map.call(library.children, function (row) { return row.textContent; }).join(',') === libraryOrder.join(','));

		dom.window.close();
		console.log('failures=' + failures.length);
		process.exit(failures.length ? 1 : 0);
	}, 200);
});

function registerClickPreset(document, name) {
	const button = document.querySelector('[data-preset="' + name + '"]');
	button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}

function setProjectFile(blob) {
	const input = dom.window.document.getElementById('projectFile');
	Object.defineProperty(input, 'files', {
		configurable: true,
		value: [new dom.window.File([blob], 'island.mappaint')]
	});
}

function sameBytes(first, second) {
	return first.length === second.length && first.every(function (value, index) { return value === second[index]; });
}

function dragTo(source, target) {
	const dataTransfer = { setData: function () {} };
	for (const [node, type] of [[source, 'dragstart'], [target, 'dragover'], [target, 'drop'], [source, 'dragend']]) {
		const event = new dom.window.Event(type, { bubbles: true, cancelable: true });
		event.dataTransfer = dataTransfer;
		node.dispatchEvent(event);
	}
}
