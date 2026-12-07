// owns: control panel bindings and png export
// edit for: controls, presets, save behaviour

function uiCreate(app) {
	const biomeBox = $('ui-biomes');
	const modeBox = $('ui-mode');

	const selectBiome = id => {
		app.biome = id;
		for (let i = 0; i < biomeBox.children.length; i++) {
			biomeBox.children[i].classList.toggle('on', i === id);
		}
	};

	const selectMode = mode => {
		app.mode = mode;
		for (const b of modeBox.children) b.classList.toggle('on', b.dataset.mode === mode);
	};

	for (let i = 0; i < app.biomes.canvases.length; i++) {
		const b = document.createElement('button');
		b.className = 'biome';
		const img = document.createElement('img');
		img.src = app.biomes.canvases[i].toDataURL();
		img.alt = app.biomes.defs[i].name;
		const label = document.createElement('span');
		label.textContent = app.biomes.defs[i].name;
		b.append(img, label);
		b.addEventListener('click', () => selectBiome(i));
		biomeBox.append(b);
	}

	for (const b of modeBox.children) b.addEventListener('click', () => selectMode(b.dataset.mode));

	const slider = (id, apply) => {
		const el = $(id);
		const out = $(id + '-v');
		const sync = () => {
			apply(Number(el.value));
			out.textContent = el.value;
		};
		el.addEventListener('input', sync);
		sync();
	};

	slider('ui-size', v => { app.brushSize = v; });
	slider('ui-flow', v => { app.flow = v / 100; });
	slider('ui-relief', v => { app.view.relief = v / 100; });

	$('ui-smooth-borders').addEventListener('click', () => app.paint.smoothBorders(2));
	$('ui-smooth-shape').addEventListener('click', () => app.paint.smoothShape(2));
	$('ui-fill').addEventListener('click', () => app.paint.fill(app.biome));
	$('ui-reset').addEventListener('click', () => app.paint.fill(0));

	$('ui-save').addEventListener('click', () => {
		app.canvas.toBlob(blob => {
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = 'map.png';
			a.click();
			URL.revokeObjectURL(a.href);
		});
	});

	selectBiome(app.biome);
	selectMode(app.mode);
	app.selectBiome = selectBiome;
	app.selectMode = selectMode;
}
