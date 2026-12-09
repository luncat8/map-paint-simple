// owns: app root, shared objects, map configuration, and boot order
// edit for: startup wiring and map dimensions
const $ = id => document.getElementById(id);
const MAP_WIDTH = 960;
const MAP_HEIGHT = 640;
const BIOME_TILE_RESOLUTION = 256;

const app = {
	root: null,
	canvas: null,
	biomes: null,
	paint: null,
	refine: null,
	view: null
};

function boot() {
	app.root = $('studio');
	app.canvas = $('mapCanvas');
	app.biomes = biomesCreate(BIOME_TILE_RESOLUTION);
	app.paint = paintCreate(MAP_WIDTH, MAP_HEIGHT, app.biomes);
	app.paint.useGenerator(function () {
		return mapgenIsland(MAP_WIDTH, MAP_HEIGHT, app.biomes);
	});
	app.paint.load(mapgenIsland(MAP_WIDTH, MAP_HEIGHT, app.biomes));
	app.refine = refineCreate(app.paint);
	app.view = viewCreate(app.canvas, app.paint, app.biomes, $('canvasFrame'));
	app.paint.setFieldListener(function () {
		app.view.requestRender();
		projectMarkDirty();
	});
	app.view.renderAll();
	uiInit(app);
	inputAttach(app);
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', boot, { once: true });
