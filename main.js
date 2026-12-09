// owns: app root, shared terrain API, and boot order
// edit for: script wiring and startup
const $ = id => document.getElementById(id);
const root = $('studio');
const app = { root: root, textures: null, terrain: null };

function boot() {
	textureInit();
	terrainInit();
	uiInit();
}

document.addEventListener('DOMContentLoaded', boot, { once: true });
