// owns: pointer painting, navigation gestures, wheel brush sizing, and the brush cursor
// edit for: stroke driving, pointer sampling, and cursor placement
function inputAttach(app) {
	const canvas = app.canvas;
	const frame = $('canvasFrame');
	const cursor = $('brushCursor');
	let drawing = false;
	let panning = false;
	let activePointer = -1;
	let panPointer = -1;
	let spaceHeld = false;
	let lastX = 0;
	let lastY = 0;
	let panX = 0;
	let panY = 0;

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
		if (!drawing && !panning) cursor.classList.remove('is-visible');
	}

	function capture(event) {
		canvas.setPointerCapture(event.pointerId);
	}

	function startPan(event) {
		event.preventDefault();
		capture(event);
		panning = true;
		panPointer = event.pointerId;
		panX = event.clientX;
		panY = event.clientY;
		frame.classList.add('is-panning');
		canvas.classList.add('is-panning');
		cursor.classList.remove('is-visible');
	}

	function handlePointerDown(event) {
		if (panning || drawing) return;
		if (event.button === 1 || event.button === 2 || (event.button === 0 && spaceHeld)) {
			startPan(event);
			return;
		}
		if (event.button !== 0 || (!app.paint.brush.texture && !app.paint.brush.height)) return;
		event.preventDefault();
		capture(event);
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
		if (panning && event.pointerId === panPointer) {
			app.view.panBy(event.clientX - panX, event.clientY - panY);
			panX = event.clientX;
			panY = event.clientY;
			return;
		}
		positionCursor(event);
		if (!drawing || event.pointerId !== activePointer) return;
		if (event.getCoalescedEvents) {
			const samples = event.getCoalescedEvents();
			for (let index = 0; index < samples.length; index++) paintAt(samples[index]);
			return;
		}
		paintAt(event);
	}

	function release(event) {
		if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
	}

	function handlePointerUp(event) {
		if (panning && event.pointerId === panPointer) {
			panning = false;
			panPointer = -1;
			frame.classList.remove('is-panning');
			canvas.classList.remove('is-panning');
			release(event);
			return;
		}
		if (!drawing || event.pointerId !== activePointer) return;
		drawing = false;
		activePointer = -1;
		app.paint.endStroke();
		release(event);
	}

	function handleWheel(event) {
		event.preventDefault();
		if (event.ctrlKey || event.metaKey) {
			app.view.zoomAt(app.view.zoomPercent() / 100 * (event.deltaY < 0 ? 1.12 : 1 / 1.12), event.clientX, event.clientY);
			return;
		}
		app.paint.setBrushSize(app.paint.brush.size + (event.deltaY < 0 ? 6 : -6));
		positionCursor(event);
	}

	function handleKeyDown(event) {
		if (event.code !== 'Space' || event.repeat) return;
		const target = event.target;
		if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) return;
		spaceHeld = true;
		frame.classList.add('can-pan');
		canvas.classList.add('can-pan');
		event.preventDefault();
	}

	function handleKeyUp(event) {
		if (event.code !== 'Space') return;
		spaceHeld = false;
		frame.classList.remove('can-pan');
		canvas.classList.remove('can-pan');
	}

	function handleBlur() {
		spaceHeld = false;
		frame.classList.remove('can-pan', 'is-panning');
		canvas.classList.remove('can-pan', 'is-panning');
		panning = false;
		panPointer = -1;
	}

	canvas.addEventListener('pointerdown', handlePointerDown);
	canvas.addEventListener('pointermove', handlePointerMove);
	canvas.addEventListener('pointerup', handlePointerUp);
	canvas.addEventListener('pointercancel', handlePointerUp);
	canvas.addEventListener('pointerleave', hideCursor);
	canvas.addEventListener('wheel', handleWheel, { passive: false });
	canvas.addEventListener('contextmenu', function (event) { event.preventDefault(); });
	window.addEventListener('keydown', handleKeyDown);
	window.addEventListener('keyup', handleKeyUp);
	window.addEventListener('blur', handleBlur);
}
