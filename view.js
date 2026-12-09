// owns: canvas composition, view modes, dirty-rect redraw, and PNG export
// edit for: shading, tile sampling, and view output
const VIEW_PREVIEW = 'preview';
const VIEW_TEXTURE = 'texture';
const VIEW_HEIGHT = 'height';
const VIEW_ZOOM_MIN = .5;
const VIEW_ZOOM_MAX = 4;

function viewCreate(canvas, paint, biomes, frame) {
	const context = canvas.getContext('2d', { alpha: false });
	const width = paint.width;
	const height = paint.height;
	const materialCount = paint.materialCount;
	const image = context.createImageData(width, height);
	const pixels = image.data;
	const tiles = biomes.tiles;
	const tileSize = biomes.getSize();
	const tileMask = tileSize - 1;
	const point = { x: 0, y: 0 };
	let mode = VIEW_PREVIEW;
	let renderQueued = false;
	let zoom = 1;
	let offsetX = 0;
	let offsetY = 0;
	let zoomListener = null;

	function renderRect(x0, y0, x1, y1) {
		const left = Math.max(0, x0 - 1);
		const top = Math.max(0, y0 - 1);
		const right = Math.min(width - 1, x1 + 1);
		const bottom = Math.min(height - 1, y1 + 1);
		if (right < left || bottom < top) return;
		const weights = paint.weights;
		const heights = paint.heights;
		const tileWater = tiles[0];
		const tileSand = tiles[1];
		const tileSnow = tiles[2];
		const tileForest = tiles[3];
		const tileMeadow = tiles[4];
		const tileMountains = tiles[5];
		const wraps = paint.wrapsXY();
		for (let y = top; y <= bottom; y++) {
			const row = y * width;
			const textureRow = (y & tileMask) * tileSize;
			for (let x = left; x <= right; x++) {
				const pixel = row + x;
				const elevation = heights[pixel];
				const output = pixel * 4;
				if (mode === VIEW_HEIGHT) {
					pixels[output] = elevation;
					pixels[output + 1] = elevation;
					pixels[output + 2] = elevation;
					pixels[output + 3] = 255;
					continue;
				}
				const materialOffset = pixel * materialCount;
				const textureOffset = (textureRow + (x & tileMask)) * 4;
				let red = tileWater[textureOffset] * weights[materialOffset] + tileSand[textureOffset] * weights[materialOffset + 1] + tileSnow[textureOffset] * weights[materialOffset + 2] + tileForest[textureOffset] * weights[materialOffset + 3] + tileMeadow[textureOffset] * weights[materialOffset + 4] + tileMountains[textureOffset] * weights[materialOffset + 5];
				let green = tileWater[textureOffset + 1] * weights[materialOffset] + tileSand[textureOffset + 1] * weights[materialOffset + 1] + tileSnow[textureOffset + 1] * weights[materialOffset + 2] + tileForest[textureOffset + 1] * weights[materialOffset + 3] + tileMeadow[textureOffset + 1] * weights[materialOffset + 4] + tileMountains[textureOffset + 1] * weights[materialOffset + 5];
				let blue = tileWater[textureOffset + 2] * weights[materialOffset] + tileSand[textureOffset + 2] * weights[materialOffset + 1] + tileSnow[textureOffset + 2] * weights[materialOffset + 2] + tileForest[textureOffset + 2] * weights[materialOffset + 3] + tileMeadow[textureOffset + 2] * weights[materialOffset + 4] + tileMountains[textureOffset + 2] * weights[materialOffset + 5];
				if (mode === VIEW_PREVIEW) {
					const leftHeight = heights[x > 0 ? pixel - 1 : wraps ? pixel + width - 1 : pixel];
					const rightHeight = heights[x < width - 1 ? pixel + 1 : wraps ? pixel - width + 1 : pixel];
					const upperHeight = heights[y > 0 ? pixel - width : wraps ? pixel + (height - 1) * width : pixel];
					const lowerHeight = heights[y < height - 1 ? pixel + width : wraps ? pixel - (height - 1) * width : pixel];
					const relief = (leftHeight - rightHeight + upperHeight - lowerHeight) * .028;
					const shade = Math.max(.58, Math.min(1.3, .86 + (elevation - 92) * .0007 + relief));
					red *= shade;
					green *= shade;
					blue *= shade;
				}
				pixels[output] = red / 255;
				pixels[output + 1] = green / 255;
				pixels[output + 2] = blue / 255;
				pixels[output + 3] = 255;
			}
		}
		context.putImageData(image, 0, 0, left, top, right - left + 1, bottom - top + 1);
	}

	function applyTransform() {
		canvas.style.transform = 'translate(' + offsetX + 'px, ' + offsetY + 'px) scale(' + zoom + ')';
		if (zoomListener) zoomListener(Math.round(zoom * 100));
	}

	function setZoomAt(nextZoom, clientX, clientY) {
		const next = Math.max(VIEW_ZOOM_MIN, Math.min(VIEW_ZOOM_MAX, nextZoom));
		if (next === zoom) return;
		const bounds = canvas.getBoundingClientRect();
		if (bounds.width <= 0 || bounds.height <= 0 || frame.clientWidth <= 0 || frame.clientHeight <= 0) {
			zoom = next;
			applyTransform();
			return;
		}
		const frameBounds = frame.getBoundingClientRect();
		const localX = clientX - frameBounds.left - frame.clientLeft;
		const localY = clientY - frameBounds.top - frame.clientTop;
		const mapX = (clientX - bounds.left) / bounds.width;
		const mapY = (clientY - bounds.top) / bounds.height;
		const baseWidth = frame.clientWidth;
		const baseHeight = frame.clientHeight;
		zoom = next;
		offsetX = localX - mapX * baseWidth * zoom;
		offsetY = localY - mapY * baseHeight * zoom;
		applyTransform();
	}

	function renderDirty() {
		const rect = paint.takeDirty();
		if (rect) renderRect(rect.x0, rect.y0, rect.x1, rect.y1);
	}

	function flush() {
		renderQueued = false;
		renderDirty();
	}

	function requestRender() {
		if (renderQueued) return;
		renderQueued = true;
		requestAnimationFrame(flush);
	}

	function renderAll() {
		paint.takeDirty();
		renderRect(0, 0, width - 1, height - 1);
	}

	return {
		renderRect: renderRect,
		renderAll: renderAll,
		requestRender: requestRender,
		flush: flush,
		setZoomListener: function (listener) {
			zoomListener = listener;
			if (zoomListener) zoomListener(Math.round(zoom * 100));
		},
		zoomIn: function (clientX, clientY) {
			const bounds = frame.getBoundingClientRect();
			setZoomAt(zoom * 1.2, clientX === undefined ? bounds.left + bounds.width * .5 : clientX, clientY === undefined ? bounds.top + bounds.height * .5 : clientY);
		},
		zoomOut: function (clientX, clientY) {
			const bounds = frame.getBoundingClientRect();
			setZoomAt(zoom / 1.2, clientX === undefined ? bounds.left + bounds.width * .5 : clientX, clientY === undefined ? bounds.top + bounds.height * .5 : clientY);
		},
		zoomAt: setZoomAt,
		panBy: function (deltaX, deltaY) {
			offsetX += deltaX;
			offsetY += deltaY;
			applyTransform();
		},
		resetView: function () {
			zoom = 1;
			offsetX = 0;
			offsetY = 0;
			applyTransform();
		},
		zoomPercent: function () { return Math.round(zoom * 100); },
		setMode: function (next) {
			if (next !== VIEW_PREVIEW && next !== VIEW_TEXTURE && next !== VIEW_HEIGHT) return;
			if (next === mode) return;
			mode = next;
			renderAll();
		},
		exportPng: function (name) {
			renderDirty();
			canvas.toBlob(function (blob) {
				if (!blob) return;
				const url = URL.createObjectURL(blob);
				const link = document.createElement('a');
				link.href = url;
				link.download = name;
				document.body.appendChild(link);
				link.click();
				link.remove();
				setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
			}, 'image/png');
		},
		toMapPoint: function (clientX, clientY) {
			const bounds = canvas.getBoundingClientRect();
			if (bounds.width <= 0 || bounds.height <= 0) return null;
			const x = (clientX - bounds.left) / bounds.width * width;
			const y = (clientY - bounds.top) / bounds.height * height;
			if (paint.wrapsXY()) {
				point.x = ((x % width) + width) % width;
				point.y = ((y % height) + height) % height;
			} else {
				point.x = x < 0 ? 0 : x > width - 1 ? width - 1 : x;
				point.y = y < 0 ? 0 : y > height - 1 ? height - 1 : y;
			}
			return point;
		}
	};
}

if (typeof module !== 'undefined') module.exports = { viewCreate };
