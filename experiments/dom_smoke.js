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
	setTimeout(function () {
		const document = dom.window.document;
		const canvas = document.getElementById('mapCanvas');
		check('boot.canvasSize', canvas.width === 960 && canvas.height === 640, 'w=' + canvas.width + ' h=' + canvas.height);
		check('boot.rendered', canvas.__context && canvas.__context.lastRect && canvas.__context.lastRect.w === 960, JSON.stringify(canvas.__context && canvas.__context.lastRect));
		check('boot.swatches', document.querySelector('.preset-swatch').classList.contains('is-textured'));
		check('boot.history', document.getElementById('undoButton').disabled === true);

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
		click('smoothLand');
		check('refine.land', document.getElementById('toast').textContent.indexOf('Landform smoothed') === 0);
		click('smoothHeight');
		check('refine.height', document.getElementById('toast').textContent === 'Heightmap softened');

		const heightButton = document.querySelector('[data-view="height"]');
		heightButton.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
		check('view.height', document.getElementById('viewStatus').textContent === 'Heightmap view');

		click('exportButton');
		check('export.toast', document.getElementById('toast').textContent.indexOf('Exporting Heightmap view') === 0);

		press(']');
		check('brush.key', Number(document.getElementById('brushSize').value) === 72, 'size=' + document.getElementById('brushSize').value);

		dom.window.close();
		console.log('failures=' + failures.length);
		process.exit(failures.length ? 1 : 0);
	}, 200);
});

function registerClickPreset(document, name) {
	const button = document.querySelector('[data-preset="' + name + '"]');
	button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}
