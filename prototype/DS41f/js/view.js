// owns: WebGL2 composition, mask upload, map framing
// edit for: shader look, relief lighting, texture tiling

const viewVert = `#version 300 es
out vec2 vUv;
void main() {
	vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
	vUv = vec2(p.x, 1.0 - p.y);
	gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const viewFrag = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D maskA;
uniform sampler2D maskB;
uniform sampler2D tex0;
uniform sampler2D tex1;
uniform sampler2D tex2;
uniform sampler2D tex3;
uniform sampler2D tex4;
uniform sampler2D tex5;
uniform float hBase[6];
uniform float hAmp[6];
uniform float tile;
uniform float relief;
uniform vec2 screen;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
	vec4 ma = texture(maskA, vUv);
	vec2 mb = texture(maskB, vUv).rg;
	float w0 = ma.r, w1 = ma.g, w2 = ma.b, w3 = ma.a, w4 = mb.r, w5 = mb.g;
	float total = w0 + w1 + w2 + w3 + w4 + w5;
	if (total < 0.002) {
		outColor = vec4(0.06, 0.07, 0.08, 1.0);
		return;
	}
	vec2 uv = vUv * tile;
	vec3 c0 = texture(tex0, uv).rgb;
	vec3 c1 = texture(tex1, uv).rgb;
	vec3 c2 = texture(tex2, uv).rgb;
	vec3 c3 = texture(tex3, uv).rgb;
	vec3 c4 = texture(tex4, uv).rgb;
	vec3 c5 = texture(tex5, uv).rgb;
	vec3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3 + c4 * w4 + c5 * w5) / total;

	vec3 g0 = textureLod(tex0, uv, 5.0).rgb;
	vec3 g1 = textureLod(tex1, uv, 5.0).rgb;
	vec3 g2 = textureLod(tex2, uv, 5.0).rgb;
	vec3 g3 = textureLod(tex3, uv, 5.0).rgb;
	vec3 g4 = textureLod(tex4, uv, 5.0).rgb;
	vec3 g5 = textureLod(tex5, uv, 5.0).rgb;
	float h = (hBase[0] + hAmp[0] * luma(g0)) * w0
		+ (hBase[1] + hAmp[1] * luma(g1)) * w1
		+ (hBase[2] + hAmp[2] * luma(g2)) * w2
		+ (hBase[3] + hAmp[3] * luma(g3)) * w3
		+ (hBase[4] + hAmp[4] * luma(g4)) * w4
		+ (hBase[5] + hAmp[5] * luma(g5)) * w5;

	vec2 slope = vec2(dFdx(h), dFdy(h)) * screen;
	vec3 n = normalize(vec3(-slope * relief * 0.5, 1.0));
	float lit = 0.43 + 0.9 * dot(n, normalize(vec3(-0.55, 0.55, 0.63)));
	col *= mix(1.0, lit, relief);
	outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function viewShader(gl, type, src) {
	const s = gl.createShader(type);
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
	return s;
}

function viewProgram(gl) {
	const p = gl.createProgram();
	gl.attachShader(p, viewShader(gl, gl.VERTEX_SHADER, viewVert));
	gl.attachShader(p, viewShader(gl, gl.FRAGMENT_SHADER, viewFrag));
	gl.linkProgram(p);
	if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
	return p;
}

function viewMask(gl, size) {
	const t = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, t);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	return t;
}

function viewBiomeTex(gl, canvas) {
	const t = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, t);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
	gl.generateMipmap(gl.TEXTURE_2D);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
	return t;
}

function viewCreate(canvas, biomes, paint) {
	const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
	if (!gl) throw new Error('webgl2 not available');

	const program = viewProgram(gl);
	const masks = [viewMask(gl, paint.size), viewMask(gl, paint.size)];
	const texs = biomes.canvases.map(cv => viewBiomeTex(gl, cv));
	const hBase = new Float32Array(6);
	const hAmp = new Float32Array(6);
	for (let i = 0; i < 6; i++) {
		hBase[i] = biomes.defs[i].relief;
		hAmp[i] = biomes.defs[i].amp;
	}

	const u = {};
	for (const name of ['maskA', 'maskB', 'tex0', 'tex1', 'tex2', 'tex3', 'tex4', 'tex5',
		'hBase', 'hAmp', 'tile', 'relief', 'screen']) {
		u[name] = gl.getUniformLocation(program, name);
	}

	gl.useProgram(program);
	gl.uniform1i(u.maskA, 0);
	gl.uniform1i(u.maskB, 1);
	for (let i = 0; i < 6; i++) gl.uniform1i(u['tex' + i], 2 + i);
	gl.uniform1fv(u.hBase, hBase);
	gl.uniform1fv(u.hAmp, hAmp);
	gl.uniform1f(u.tile, 6);

	const vao = gl.createVertexArray();
	gl.bindVertexArray(vao);

	const rect = { x: 0, y: 0, side: 1 };
	const point = { x: 0, y: 0 };
	const api = { rect, relief: 0.55 };

	const upload = () => {
		const d = paint.takeDirty();
		if (!d) return;
		const w = d.x1 - d.x0;
		const h = d.y1 - d.y0;
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, paint.size);
		gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, d.x0);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, d.y0);
		gl.bindTexture(gl.TEXTURE_2D, masks[0]);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, d.x0, d.y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, paint.bufA);
		gl.bindTexture(gl.TEXTURE_2D, masks[1]);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, d.x0, d.y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, paint.bufB);
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
		gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
	};

	const layout = () => {
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
		const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		const pad = 16 * dpr;
		rect.side = Math.max(1, Math.min(w, h) - pad * 2);
		rect.x = Math.round((w - rect.side) / 2);
		rect.y = Math.round((h - rect.side) / 2);
	};

	api.draw = () => {
		layout();
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.clearColor(0.078, 0.082, 0.094, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		upload();
		gl.viewport(rect.x, rect.y, rect.side, rect.side);
		gl.useProgram(program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, masks[0]);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, masks[1]);
		for (let i = 0; i < 6; i++) {
			gl.activeTexture(gl.TEXTURE2 + i);
			gl.bindTexture(gl.TEXTURE_2D, texs[i]);
		}
		gl.uniform2f(u.screen, canvas.width, canvas.height);
		gl.uniform1f(u.relief, api.relief);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	};

	api.mapPoint = (clientX, clientY) => {
		const box = canvas.getBoundingClientRect();
		const px = (clientX - box.left) * (canvas.width / box.width);
		const py = (clientY - box.top) * (canvas.height / box.height);
		const x = (px - rect.x) / rect.side;
		const y = (py - rect.y) / rect.side;
		if (x < 0 || x > 1 || y < 0 || y > 1) return null;
		point.x = x * paint.size;
		point.y = y * paint.size;
		return point;
	};

	let raf = 0;
	const frame = () => {
		api.draw();
		raf = requestAnimationFrame(frame);
	};

	api.start = () => {
		if (!raf) raf = requestAnimationFrame(frame);
	};

	return api;
}
