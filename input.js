// owns: pointer painting, wheel brush sizing, and the brush cursor
// edit for: stroke driving, pointer sampling, and cursor placement
function inputAttach(app) {
	const canvas = app.canvas;
	const frame = $('canvasFrame');
	const cursor = $('brushCursor');
	let drawing = false;
	let activePointer = -1;
	let lastX = 0;
	let lastY = 0;

	function paintAt(event) {
		const point = app.view.toMapPoint(event.clientX, event.clientY);
		if (!point) return false;
		if (drawing) app.paint.strokeTo(lastX, lastY, point.x, point.y);
		lastX = point.x;
		lastY = point.y;
		return true;
	}

	function positionCursor(event) {
		const canvasBounds = canvas.getBoundingClientRect();
		const frameBounds = frame.getBoundingClientRect();
		const diameter = app.paint.footprint() * canvasBounds.width / app.paint.width;
		cursor.style.width = diameter + 'px';
		cursor.style.height = diameter + 'px';
		cursor.style.left = event.clientX - frameBounds.left - frame.clientLeft + 'px';
		cursor.style.top = event.clientY - frameBounds.top - frame.clientTop + 'px';
		cursor.classList.add('is-visible');
	}

	function hideCursor() {
		if (!drawing) cursor.classList.remove('is-visible');
	}

	function handlePointerDown(event) {
		if (drawing || event.button !== 0 || (!app.paint.brush.texture && !app.paint.brush.height)) return;
		event.preventDefault();
		canvas.setPointerCapture(event.pointerId);
		activePointer = event.pointerId;
		drawing = true;
		app.paint.beginStroke();
		const point = app.view.toMapPoint(event.clientX, event.clientY);
		if (point) {
			lastX = point.x;
			lastY = point.y;
			app.paint.stamp(point.x, point.y);
		}
		positionCursor(event);
	}

	function handlePointerMove(event) {
		positionCursor(event);
		if (!drawing || event.pointerId !== activePointer) return;
		if (event.getCoalescedEvents) {
			const samples = event.getCoalescedEvents();
			for (let index = 0; index < samples.length; index++) paintAt(samples[index]);
			return;
		}
		paintAt(event);
	}

	function handlePointerUp(event) {
		if (!drawing || event.pointerId !== activePointer) return;
		drawing = false;
		activePointer = -1;
		app.paint.endStroke();
		if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
	}

	function handleWheel(event) {
		event.preventDefault();
		app.paint.setBrushSize(app.paint.brush.size + (event.deltaY < 0 ? 6 : -6));
		positionCursor(event);
	}

	canvas.addEventListener('pointerdown', handlePointerDown);
	canvas.addEventListener('pointermove', handlePointerMove);
	canvas.addEventListener('pointerup', handlePointerUp);
	canvas.addEventListener('pointercancel', handlePointerUp);
	canvas.addEventListener('pointerleave', hideCursor);
	canvas.addEventListener('wheel', handleWheel, { passive: false });
}
