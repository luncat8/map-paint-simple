// owns: browser-headed PNG snapshots of the editor views
// edit for: new visual states worth inspecting by eye
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { createCanvas } = require('@napi-rs/canvas');

const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const errors = [];

const dom = new JSDOM(html, {
	url: 'file://' + path.join(root, 'index.html'),
	runScripts: 'dangerously',
	resources: 'usable',
	pretendToBeVisual: true,
	virtualConsole: new (require('jsdom').VirtualConsole)().on('jsdomError', function (error) {
		errors.push(error.message);
	}),
	beforeParse: function (window) {
		window.HTMLCanvasElement.prototype.getContext = function (type) {
			if (!this.__napi) this.__napi = createCanvas(this.width || 1, this.height || 1);
			if (this.__napi.width !== this.width) this.__napi.width = this.width;
			if (this.__napi.height !== this.height) this.__napi.height = this.height;
			const context = this.__napi.getContext(type);
			if (!context.__patched) {
				const draw = context.drawImage.bind(context);
				context.drawImage = function (source) {
					const args = Array.prototype.slice.call(arguments, 1);
					return draw.apply(null, [ source && source.__napi ? source.__napi : source ].concat(args));
				};
				context.__patched = true;
			}
			return context;
		};
		window.HTMLCanvasElement.prototype.toDataURL = function () {
			return this.__napi ? this.__napi.toDataURL('image/png') : 'data:,';
		};
		window.HTMLCanvasElement.prototype.toBlob = function (callback) {
			if (!this.__napi) {
				callback(null);
				return;
			}
			Promise.resolve(this.__napi.toBuffer('image/png')).then(function (buffer) {
				callback(new window.Blob([buffer], { type: 'image/png' }));
			}, function () { callback(null); });
		};
		window.HTMLCanvasElement.prototype.getBoundingClientRect = function () {
			return { left: 0, top: 0, right: this.width, bottom: this.height, width: this.width, height: this.height };
		};
		window.HTMLElement.prototype.setPointerCapture = function () {};
		window.HTMLElement.prototype.releasePointerCapture = function () {};
		window.HTMLElement.prototype.hasPointerCapture = function () { return false; };
	}
});

function save(name) {
	const canvas = dom.window.document.getElementById('mapCanvas');
	fs.writeFileSync(path.join(out, name), canvas.__napi.toBuffer('image/png'));
}

function click(selector) {
	const element = typeof selector === 'string' ? dom.window.document.querySelector(selector) : selector;
	element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}

function pointer(type, x, y) {
	const canvas = dom.window.document.getElementById('mapCanvas');
	canvas.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
}

function stroke() {
	pointer('pointerdown', 280, 330);
	for (let step = 1; step <= 14; step++) pointer('pointermove', 280 + step * 24, 330 + Math.sin(step * .5) * 40);
	pointer('pointerup', 616, 330);
}

function wait(ms) {
	return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

dom.window.addEventListener('load', async function () {
	await wait(300);
	save('composite.png');
	click('[data-view="texture"]');
	await wait(120);
	save('texture.png');
	click('[data-view="height"]');
	await wait(120);
	save('height.png');
	click('[data-view="preview"]');
	await wait(120);

	click('[data-preset="mountains"]');
	const size = dom.window.document.getElementById('brushSize');
	size.value = 120;
	size.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
	const hardness = dom.window.document.getElementById('brushHardness');
	hardness.value = 55;
	hardness.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
	stroke();
	await wait(160);
	save('painted.png');

	click('#smoothBiomes');
	await wait(120);
	save('borders.png');
	click('#smoothShapeSoft');
	await wait(120);
	save('shape-soft.png');
	click('#undoButton');
	click('#smoothShape');
	await wait(120);
	save('shape.png');
	click('#smoothLand');
	await wait(120);
	save('landform.png');

	console.log('errors=' + errors.length);
	if (errors.length) console.log(errors.slice(0, 5).join('\n'));
	dom.window.close();
	process.exit(errors.length ? 1 : 0);
});
