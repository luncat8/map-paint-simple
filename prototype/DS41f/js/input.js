// owns: brush pointer driving, cursor ring, hotkeys
// edit for: stroke sampling, key bindings

function inputAttach(app) {
	const canvas = app.canvas;
	const cursor = $('cursor');
	let down = false;
	let fresh = true;
	let lastX = 0;
	let lastY = 0;

	const radius = () => app.brushSize / 2;

	const stroke = (x, y) => {
		const mode = paintModes[app.mode];
		const r = radius();
		if (fresh) {
			app.paint.stamp(x, y, r, app.flow, app.biome, mode);
			fresh = false;
		} else {
			const dx = x - lastX;
			const dy = y - lastY;
			const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / Math.max(1, r * 0.25)));
			for (let i = 1; i <= steps; i++) {
				app.paint.stamp(lastX + (dx * i) / steps, lastY + (dy * i) / steps, r, app.flow, app.biome, mode);
			}
		}
		lastX = x;
		lastY = y;
	};

	const moveCursor = e => {
		const box = canvas.getBoundingClientRect();
		const scale = (app.view.rect.side * (box.width / canvas.width)) / app.paint.size;
		const size = Math.max(6, app.brushSize * scale);
		cursor.style.width = size + 'px';
		cursor.style.height = size + 'px';
		cursor.style.left = e.clientX - box.left + 'px';
		cursor.style.top = e.clientY - box.top + 'px';
		cursor.style.display = 'block';
	};

	const paint = e => {
		const p = app.view.mapPoint(e.clientX, e.clientY);
		if (!p) return;
		stroke(p.x, p.y);
	};

	canvas.addEventListener('pointerdown', e => {
		if (e.button !== 0) return;
		down = true;
		fresh = true;
		canvas.setPointerCapture(e.pointerId);
		moveCursor(e);
		paint(e);
	});

	canvas.addEventListener('pointermove', e => {
		moveCursor(e);
		if (down) paint(e);
	});

	const end = e => {
		down = false;
		if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
	};

	canvas.addEventListener('pointerup', end);
	canvas.addEventListener('pointercancel', end);
	canvas.addEventListener('pointerleave', () => { if (!down) cursor.style.display = 'none'; });

	window.addEventListener('keydown', e => {
		if (e.target.tagName === 'INPUT') return;
		const id = Number(e.key) - 1;
		if (id >= 0 && id < app.biomes.defs.length) app.selectBiome(id);
	});
}
