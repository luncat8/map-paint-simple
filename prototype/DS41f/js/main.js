// owns: boot, app state, module wiring
// edit for: initial settings, boot order

const $ = id => document.getElementById(id);

const app = {
	canvas: null,
	biomes: null,
	paint: null,
	view: null,
	biome: 0,
	mode: 'blend',
	brushSize: 56,
	flow: 0.4,
	relief: 0.55,
};

function boot() {
	app.canvas = $('canv');
	app.biomes = biomesCreate(256);
	app.paint = paintCreate(512);
	app.paint.fill(0);
	app.view = viewCreate(app.canvas, app.biomes, app.paint);
	uiCreate(app);
	inputAttach(app);
	app.view.start();
}

boot();
