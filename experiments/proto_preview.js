// owns: snapshot of the reference prototype for visual comparison
// edit for: prototype states worth comparing against the editor
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { createCanvas } = require('@napi-rs/canvas');
const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'out');
const html = fs.readFileSync(path.join(root, 'prototype/c55h-cpu2.html'), 'utf8');
const errors = [];
const dom = new JSDOM(html, {
	runScripts: 'dangerously',
	pretendToBeVisual: true,
	virtualConsole: new VirtualConsole().on('jsdomError', e => errors.push(e.message)),
	beforeParse: function (window) {
		window.HTMLCanvasElement.prototype.getContext = function (type) {
			if (!this.__napi) this.__napi = createCanvas(this.width || 1, this.height || 1);
			if (this.__napi.width !== this.width) this.__napi.width = this.width;
			if (this.__napi.height !== this.height) this.__napi.height = this.height;
			const context = this.__napi.getContext(type);
			if (!context.__patched) {
				const pattern = context.createPattern.bind(context);
				context.createPattern = function (source) {
					return pattern.apply(null, [ source && source.__napi ? source.__napi : source ].concat(Array.prototype.slice.call(arguments, 1)));
				};
				const draw = context.drawImage.bind(context);
				context.drawImage = function (source) {
					return draw.apply(null, [ source && source.__napi ? source.__napi : source ].concat(Array.prototype.slice.call(arguments, 1)));
				};
				context.__patched = true;
			}
			return context;
		};
		window.HTMLCanvasElement.prototype.getBoundingClientRect = function () {
			return { left: 0, top: 0, right: this.width, bottom: this.height, width: this.width, height: this.height };
		};
		window.HTMLCanvasElement.prototype.setPointerCapture = function () {};
		window.HTMLCanvasElement.prototype.releasePointerCapture = function () {};
		window.HTMLCanvasElement.prototype.hasPointerCapture = function () { return false; };
	}
});
const wait = ms => new Promise(r => setTimeout(r, ms));
function click(sel) { dom.window.document.querySelector(sel).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); }
function pointer(type, x, y) {
	const c = dom.window.document.getElementById('map');
	c.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
}
function stroke(points) {
	pointer('pointerdown', points[0][0], points[0][1]);
	for (let i = 1; i < points.length; i++) pointer('pointermove', points[i][0], points[i][1]);
	dom.window.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true }));
}
function save(name) {
	const c = dom.window.document.getElementById('map');
	fs.writeFileSync(path.join(out, name), c.__napi.toBuffer('image/png'));
}
dom.window.addEventListener('load', async function () {
	await wait(300);
	const size = dom.window.document.getElementById('size');
	size.value = 90; size.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
	click('[data-tex="mountains"]');
	stroke([[250,300],[320,280],[400,330],[480,310]]);
	click('[data-tex="sand"]');
	stroke([[220,380],[320,420],[430,400]]);
	click('[data-tex="water"]');
	stroke([[520,430],[600,450],[680,420]]);
	click('[data-tex="forest"]');
	stroke([[520,240],[600,260],[700,230]]);
	await wait(100);
	save('proto-painted.png');
	click('#smoothBtn');
	await wait(200);
	save('proto-borders.png');
	console.log('errors=' + errors.length); if (errors.length) console.log(errors.join('\n'));
	dom.window.close();
});
