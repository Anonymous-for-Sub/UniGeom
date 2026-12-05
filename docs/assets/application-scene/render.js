import { concreteGrain, epoxyGrain, kraftGrain } from "./scanned-materials.js?v=20261205b";

// The same indexed triangles, camera and light model are used by both backends.
function decode(encoded, Type) {
  return new Type(
    Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0)).buffer,
  );
}

export function unpackMesh(source) {
  const positions = Float32Array.from(
    decode(source.p, Int16Array),
    (v) => v / 4096,
  );
  const normals = Float32Array.from(
    decode(source.n, Int8Array),
    (v) => v / 127,
  );
  const shade = source.s ? decode(source.s, Uint8Array) : null;
  return { positions, normals, shade, indices: decode(source.i, Uint16Array) };
}

// A finish has a grain scale in cycles/metre, perceptual roughness, and metalness.
// Coatings use the dielectric response even when their substrate is steel.
const finishes = {
  plain:    ["", 1, .78, 0],
  concrete: ["concrete", .75, .89, 0],
  epoxy:    ["epoxy", 1.15, .39, 0],
  joint:    ["", 1, .98, 0],
  cabinet:  ["enamel", 3, .33, 0],
  rack:     ["enamel", 4, .51, 0],
  metal:    ["metal", 2.7, .31, .92],
  coupling: ["metal", 16, .23, .96],
  glass:    ["", 1, .16, 0],
  rubber:   ["rubber", 4, .87, 0],
  polymer:  ["polymer", 5, .52, 0],
  shell:    ["enamel", 6, .29, 0],
  cast:     ["metal", 4, .49, .55],
  kraft:    ["kraft", 4, .92, 0],
  paper:    ["paper", 2, .94, 0],
  tape:     ["", 1, .27, 0],
  wood:     ["wood", 1.2, .78, 0],
  plaster:  ["plaster", 1.1, .96, 0],
};
const finishNames = {
  "Warehouse worn concrete": "concrete",
  "Concrete joint": "joint",
  "Satin laboratory epoxy": "epoxy",
  "Powder-coated white cabinet": "cabinet",
  "Powder-coated steel": "rack",
  "Brushed aluminium": "metal",
  "Dark non-emissive monitor glass": "glass",
  "Black rubber": "rubber",
  "Industrial purple polymer": "polymer",
  "UniGeom theme 8080FF": "shell",
  "Unprinted shipping paper": "paper",
  "Kraft corrugated cardboard": "kraft",
  "Translucent packing tape": "tape",
  "Pallet wood": "wood",
  "Birch worktop edge": "wood",
  "Cool industrial plaster": "plaster",
  "Muted blue grey laboratory plaster": "plaster",
  black: "rubber", white: "shell", gray: "cast", metal: "metal",
  Paint_Matte_Black: "polymer", Paint_Metallic_White: "shell",
  "Machined coupling": "coupling", "Identification band": "rubber",
  "Safety bollard polymer": "polymer", "Reflective sleeve": "tape",
};
const SIZE = 128;
const surfaceCache = new Map();
function surfaceTexture(name) {
  const finish = finishNames[name] || "plain";
  if (surfaceCache.has(finish)) return surfaceCache.get(finish);
  const [kind, scale, roughness, metalness] = finishes[finish];
  const scan = kind === "concrete" ? concreteGrain : kind === "epoxy" ? epoxyGrain : null;
  const side = scan ? 2 * SIZE : SIZE;
  const data = new Uint8Array(side * side);
  if (scan) {
    // Rotate and offset a second sample. The pair repeats over twice the
    // scan width, keeping conspicuous blemishes from forming a floor grid.
    const contrast = kind === "concrete" ? .65 : .40;
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const a = scan[(y % SIZE) * SIZE + x % SIZE];
        const b = scan[((2 * x + y + 47) >> 1 & 127) * SIZE +
                       ((x - 2 * y + 31) >> 1 & 127)];
        data[y * side + x] = Math.round(128 + contrast * (.54 * a + .46 * b - 128));
      }
    }
  } else if (kind === "kraft") {
    // Mirror the edges of the photographed sidewall sample for a seamless tile.
    for (let y = 0; y < SIZE; y++) {
      const row = Math.min(y, SIZE - 1 - y) * (SIZE / 2);
      for (let x = 0; x < SIZE; x++) {
        data[y * SIZE + x] = kraftGrain[row + Math.min(x, SIZE - 1 - x)];
      }
    }
  } else fillGrain(data, kind, finish);
  // The software rasterizer uses the same box-filtered mip chain as WebGL.
  const levels = [data];
  for (let width = side; width > 1; width >>= 1) {
    const small = new Uint8Array(width * width / 4);
    const prev = levels.at(-1);
    for (let y = 0; y < width / 2; y++) {
      for (let x = 0; x < width / 2; x++) {
        const i = 2 * (y * width + x);
        small[y * width / 2 + x] = Math.round(
          (prev[i] + prev[i + 1] + prev[i + width] + prev[i + width + 1]) / 4,
        );
      }
    }
    levels.push(small);
  }
  const result = { data, levels, side, scale: scale * SIZE / side, roughness, metalness, active: !!kind };
  surfaceCache.set(finish, result);
  return result;
}

function fillGrain(data, kind, finish) {
  if (!kind) {
    data.fill(128);
    return;
  }
  let seed = 5719;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const grids = [4, 16, 64].map((n) => ({
    n,
    a: Float32Array.from({ length: n * n }, () => rand() * 2 - 1),
  }));
  const noise = (x, y, g) => {
    const fx = (x * g.n) / SIZE,
      fy = (y * g.n) / SIZE,
      ix = Math.floor(fx),
      iy = Math.floor(fy);
    let u = fx - ix,
      v = fy - iy;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const at = (a, b) => g.a[(b % g.n) * g.n + (a % g.n)];
    return (
      (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) +
      (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v
    );
  };
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const broad = noise(x, y, grids[0]),
        mid = noise(x, y, grids[1]),
        fine = noise(x, y, grids[2]),
        grit = rand() * 2 - 1;
      let v = 1;
      if (kind === "enamel")
        v +=
          0.008 * broad + 0.019 * fine + 0.012 * grit;
      if (kind === "metal")
        v +=
          0.025 * mid +
          (finish === "cast" ? .025 : .048) * noise(x >> 3, y, grids[2]) +
          0.017 * Math.sin((y * Math.PI * 54) / SIZE + broad * 0.7);
      if (kind === "rubber") v += .042 * fine + .045 * grit;
      if (kind === "polymer") v += .011 * mid + .017 * fine;
      if (kind === "paper")
        v +=
          0.04 * mid +
          0.045 * fine +
          0.018 * Math.sin((x * Math.PI * 62) / SIZE);
      if (kind === "wood")
        v +=
          0.045 * broad +
          0.055 * Math.sin((y * Math.PI * 20) / SIZE + broad * 2.4) +
          0.018 * grit;
      if (kind === "plaster") v += 0.025 * broad + 0.028 * fine + 0.018 * grit;
      data[y * SIZE + x] = Math.round(v * 128);
    }
}

// The camera is orthographic, so every surface point shares one eye direction.
function eyeDirection(vp) {
  const length = Math.hypot(vp[2], vp[6], vp[10]);
  return [-vp[2] / length, -vp[6] / length, -vp[10] / length];
}

const vertex = `
attribute vec3 p, n;
attribute float occlusion;
uniform mat4 camera, model;
uniform vec3 color, eyeDir;
uniform vec2 finish;
varying vec3 lit;
varying vec2 surfaceUV;
void main() {
  vec3 normal = normalize(mat3(model) * n);
  vec3 world = (model * vec4(p, 1.0)).xyz;
  vec3 an = abs(n);
  surfaceUV = an.z >= an.x && an.z >= an.y ? p.xy : (an.x >= an.y ? p.yz : p.xz);

  vec3 keyDir = vec3(-.370, -.566, .736);
  float key = max(0.0, dot(normal, keyDir));
  float fill = max(0.0, dot(normal, vec3(.702, .500, .506)));
  float lab = 1.0 - smoothstep(-.6, .6, world.x);
  float distance2 = (world.x - 2.35) * (world.x - 2.35) +
                    .7 * (world.y + .45) * (world.y + .45);
  float exposure = .72 + .24 * lab + .19 / (1.0 + .62 * distance2);
  float sky = .5 + .5 * normal.z;
  float wallBounce = (1.0 - abs(normal.z)) *
      (.14 * clamp(world.z * .65, 0.0, 1.0) - .07);
  float diffuse = exposure * (.08 + .29 * sky + .64 * key + .20 * fill + wallBounce);

  // Roughness broadens the reflected window and
  // ceiling panel; Schlick Fresnel supplies the angle-dependent reflectance.
  vec3 ray = reflect(-eyeDir, normal);
  float r = finish.x, m = finish.y;
  float window = ray.z - .19;
  float wall = max(0.0, -.72 * ray.y - .69 * ray.x);
  float width = .018 + .23 * r * r;
  float strip = width / (width + window * window);
  float miss = 1.0 - clamp(dot(ray, keyDir), 0.0, 1.0);
  float spread = .019 + .23 * r * r;
  float panel = spread / (spread + miss);
  // Project the reflection onto the finite front window. Large flat panels
  // then pick up a graded reflection even with the orthographic camera.
  float frontDistance = (world.y + 3.2) / max(.12, -ray.y);
  vec2 hit = world.xz + frontDistance * ray.xz;
  float blur = .19 + .64 * r;
  float edgeX = max(0.0, abs(hit.x + 1.7) - 2.1);
  float edgeZ = max(0.0, abs(hit.y - 1.15) - .85);
  float frontWindow = clamp(-ray.y * 2.0, 0.0, 1.0) * blur * blur /
      (blur * blur + edgeX * edgeX + edgeZ * edgeZ);
  float env = exposure * (.08 + m * .32 + (.33 + .32 * m) * max(ray.z, 0.0) +
      (1.0 - .69 * r) * (1.52 * strip * wall + .93 * frontWindow + 3.5 * panel * panel * key));
  float nv = clamp(dot(normal, eyeDir), 0.0, 1.0);
  float edge = 1.0 - nv;
  float fresnel = edge * edge * edge * edge * edge * (1.0 - .72 * r);
  vec3 albedo = color * color;
  vec3 f0 = mix(vec3(.04), albedo, m);
  vec3 reflectance = f0 + (1.0 - f0) * fresnel;
  vec3 irradiance = vec3(diffuse + .027 * key, diffuse, diffuse + .036 * fill);
  vec3 radiance = (1.0 - m) * albedo * irradiance + reflectance * env;
  lit = dot(color,color) > 0.0 ? sqrt(max(radiance, vec3(0.0))) * occlusion : vec3(0.0);
  gl_Position = camera * vec4(world, 1.0);
}`;
const fragment = `precision mediump float;
varying vec3 lit; varying vec2 surfaceUV;
uniform float opacity, surfaceScale;
uniform sampler2D grain;
uniform bool contactShadow;
void main() {
  float textureShade = texture2D(grain, surfaceUV * surfaceScale).r * (255.0 / 128.0);
  float falloff = contactShadow ? max(0.0, 1.0 - dot(surfaceUV, surfaceUV)) : 1.0;
  gl_FragColor = vec4(lit * textureShade, opacity * falloff * falloff);
}`;

function glRenderer(gl) {
  const shaders = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((type, i) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, [vertex, fragment][i]);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    return shader;
  });
  const program = gl.createProgram();
  shaders.forEach((shader) => gl.attachShader(program, shader));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  shaders.forEach((shader) => gl.deleteShader(shader));
  const p = gl.getAttribLocation(program, "p"),
    n = gl.getAttribLocation(program, "n");
  const ao = gl.getAttribLocation(program, "occlusion");
  const camera = gl.getUniformLocation(program, "camera");
  const model = gl.getUniformLocation(program, "model"),
    color = gl.getUniformLocation(program, "color");
  const contactShadow = gl.getUniformLocation(program, "contactShadow");
  const alpha = gl.getUniformLocation(program, "opacity");
  const eyeDir = gl.getUniformLocation(program, "eyeDir");
  const finish = gl.getUniformLocation(program, "finish");
  const surfaceScale = gl.getUniformLocation(program, "surfaceScale");
  gl.uniform1i(gl.getUniformLocation(program, "grain"), 0);
  const textures = new Map();
  function bindSurface(name) {
    const t = surfaceTexture(name);
    if (!textures.has(t)) {
      const id = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, id);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.LUMINANCE,
        t.side,
        t.side,
        0,
        gl.LUMINANCE,
        gl.UNSIGNED_BYTE,
        t.data,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      textures.set(t, id);
    }
    gl.bindTexture(gl.TEXTURE_2D, textures.get(t));
    gl.uniform1f(surfaceScale, t.scale);
    gl.uniform2f(finish, t.roughness, t.metalness);
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(
    gl.SRC_ALPHA,
    gl.ONE_MINUS_SRC_ALPHA,
    gl.ONE,
    gl.ONE_MINUS_SRC_ALPHA,
  );
  gl.enableVertexAttribArray(p);
  gl.enableVertexAttribArray(n);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const meshes = new Map();
  const buffer = (array, target) => {
    const id = gl.createBuffer();
    gl.bindBuffer(target, id);
    gl.bufferData(target, array, gl.STATIC_DRAW);
    return id;
  };
  return {
    name: "webgl",
    pixelRatio: () => Math.min(2, devicePixelRatio || 1),
    draw(view, items) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(camera, false, view.elements);
      gl.uniform3fv(eyeDir, eyeDirection(view.elements));
      for (const { mesh, transform, rgb, opacity = 1, surface } of items) {
        if (!meshes.has(mesh))
          meshes.set(mesh, [
            buffer(mesh.positions, gl.ARRAY_BUFFER),
            buffer(mesh.normals, gl.ARRAY_BUFFER),
            buffer(mesh.indices, gl.ELEMENT_ARRAY_BUFFER),
            mesh.shade ? buffer(mesh.shade, gl.ARRAY_BUFFER) : null,
          ]);
        const [pos, norm, indices, shade] = meshes.get(mesh);
        if (shade) {
          gl.enableVertexAttribArray(ao);
          gl.bindBuffer(gl.ARRAY_BUFFER, shade);
          gl.vertexAttribPointer(ao, 1, gl.UNSIGNED_BYTE, true, 0, 0);
        } else {
          gl.disableVertexAttribArray(ao);
          gl.vertexAttrib1f(ao, 1);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, pos);
        gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, norm);
        gl.vertexAttribPointer(n, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
        gl.uniformMatrix4fv(model, false, transform.elements);
        gl.uniform3fv(color, rgb);
        gl.uniform1f(alpha, opacity);
        gl.uniform1i(contactShadow, surface === "Contact shadow");
        bindSurface(surface);
        // Transparent contact shadows test against solid geometry; each soft
        // layer must still blend even when its depth quantizes to the same bin.
        gl.depthMask(opacity >= 1);
        gl.drawElements(
          gl.TRIANGLES,
          mesh.indices.length,
          gl.UNSIGNED_SHORT,
          0,
        );
      }
    },
    dispose() {
      for (const buffers of meshes.values())
        buffers.forEach((id) => gl.deleteBuffer(id));
      for (const id of textures.values()) gl.deleteTexture(id);
      gl.deleteProgram(program);
    },
  };
}

function canvasRenderer(canvas) {
  const ctx = canvas.getContext("2d", { alpha: true });
  let image,
    depth,
    pixels,
    projected = new Float32Array(0);
  return {
    name: "canvas2d",
    pixelRatio: (width) => Math.min(1.25, 1000 / width),
    draw(view, items) {
      const { width, height } = canvas;
      if (!image || image.width !== width || image.height !== height) {
        image = ctx.createImageData(width, height);
        depth = new Float32Array(width * height);
        pixels = new Uint32Array(image.data.buffer);
      }
      depth.fill(Infinity);
      pixels.fill(0);
      const vp = view.elements;
      const [ex, ey, ez] = eyeDirection(vp);
      for (const { mesh, transform, rgb, opacity = 1, surface } of items) {
        const m = transform.elements;
        const tile = surfaceTexture(surface);
        const { roughness, metalness } = tile;
        const stripWidth = .018 + .23 * roughness * roughness;
        const panelWidth = .019 + .23 * roughness * roughness;
        const contactShadow = surface === "Contact shadow";
        const shadow = !rgb[0] && !rgb[1] && !rgb[2];
        const base = rgb.map(c => c * c * (1 - metalness));
        const f0 = rgb.map(c => .04 * (1 - metalness) + c * c * metalness);
        const { positions, normals, indices } = mesh;
        const count = positions.length / 3;
        if (count * 8 > projected.length)
          projected = new Float32Array(count * 8);
        for (let i = 0; i < count; i++) {
          const a = i * 3,
            b = i * 8;
          const x = positions[a],
            y = positions[a + 1],
            z = positions[a + 2];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12],
            wy = m[1] * x + m[5] * y + m[9] * z + m[13],
            wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          projected[b] =
            (1 + vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12]) * width * 0.5;
          projected[b + 1] =
            (1 - vp[1] * wx - vp[5] * wy - vp[9] * wz - vp[13]) * height * 0.5;
          projected[b + 2] = vp[2] * wx + vp[6] * wy + vp[10] * wz + vp[14];
          const u = normals[a],
            v = normals[a + 1],
            w = normals[a + 2];
          let nx = m[0] * u + m[4] * v + m[8] * w,
            ny = m[1] * u + m[5] * v + m[9] * w,
            nz = m[2] * u + m[6] * v + m[10] * w;
          const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          nx *= inv;
          ny *= inv;
          nz *= inv;
          const axn = Math.abs(u), ayn = Math.abs(v), azn = Math.abs(w);
          projected[b + 6] = (axn > azn && axn >= ayn ? y : x) * tile.scale * tile.side;
          projected[b + 7] = (azn >= axn && azn >= ayn ? y : z) * tile.scale * tile.side;

          if (shadow) {
            projected[b + 3] = projected[b + 4] = projected[b + 5] = 0;
            continue;
          }
          const ao = mesh.shade ? mesh.shade[i] / 255 : 1;
          const edge = Math.max(0, Math.min(1, (wx + .6) / 1.2));
          const lab = 1 - edge * edge * (3 - 2 * edge);
          const distance2 = (wx - 2.35) ** 2 + .7 * (wy + .45) ** 2;
          const exposure = .72 + .24 * lab + .19 / (1 + .62 * distance2);
          const key = Math.max(0, -.370 * nx - .566 * ny + .736 * nz);
          const fill = Math.max(0, .702 * nx + .500 * ny + .506 * nz);
          const wallBounce = (1 - Math.abs(nz)) * (.14 * Math.max(0, Math.min(1, wz * .65)) - .07);
          const diffuse = exposure * (.08 + .29 * (.5 + .5 * nz) + .64 * key + .20 * fill + wallBounce);
          const nv = nx * ex + ny * ey + nz * ez;
          const rx = 2 * nv * nx - ex, ry = 2 * nv * ny - ey, rz = 2 * nv * nz - ez;
          const strip = stripWidth / (stripWidth + (rz - .19) ** 2);
          const wall = Math.max(0, -.72 * ry - .69 * rx);
          const miss = 1 - Math.max(0, Math.min(1, -.370 * rx - .566 * ry + .736 * rz));
          const panel = panelWidth / (panelWidth + miss);
          const frontDistance = (wy + 3.2) / Math.max(.12, -ry);
          const edgeX = Math.max(0, Math.abs(wx + frontDistance * rx + 1.7) - 2.1);
          const edgeZ = Math.max(0, Math.abs(wz + frontDistance * rz - 1.15) - .85);
          const blur = .19 + .64 * roughness;
          const frontWindow = Math.max(0, Math.min(1, -2 * ry)) * blur * blur /
            (blur * blur + edgeX * edgeX + edgeZ * edgeZ);
          const env = exposure * (.08 + metalness * .32 + (.33 + .32 * metalness) * Math.max(rz, 0) +
            (1 - .69 * roughness) * (1.52 * strip * wall + .93 * frontWindow + 3.5 * panel * panel * key));
          const grazing = 1 - Math.max(0, Math.min(1, nv));
          const fr = grazing * grazing * grazing * grazing * grazing * (1 - .72 * roughness);
          for (let ch = 0; ch < 3; ch++) {
            const irradiance = diffuse + (ch === 0 ? .027 * key : ch === 2 ? .036 * fill : 0);
            projected[b + 3 + ch] = ao * Math.sqrt(
              base[ch] * irradiance + (f0[ch] + (1 - f0[ch]) * fr) * env,
            );
          }
        }
        for (let k = 0; k < indices.length; k += 3) {
          const a = indices[k] * 8,
            b = indices[k + 1] * 8,
            c = indices[k + 2] * 8;
          const ax = projected[a],
            ay = projected[a + 1],
            bx = projected[b],
            by = projected[b + 1],
            cx = projected[c],
            cy = projected[c + 1];
          const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
            x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
          const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
            y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
          if (x0 > x1 || y0 > y1) continue;
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          if (Math.abs(area) < 0.015) continue;
          const ux = (cy - ay) / area,
            uy = (ax - cx) / area,
            vx = (ay - by) / area,
            vy = (bx - ax) / area;
          const az = projected[a + 2],
            bz = projected[b + 2] - az,
            cz = projected[c + 2] - az;
          const red0 = projected[a + 3], redU = projected[b + 3] - red0, redV = projected[c + 3] - red0;
          const green0 = projected[a + 4], greenU = projected[b + 4] - green0, greenV = projected[c + 4] - green0;
          const blue0 = projected[a + 5], blueU = projected[b + 5] - blue0, blueV = projected[c + 5] - blue0;
          const tx = projected[a + 6], ty = projected[a + 7];
          const txb = projected[b + 6] - tx, txc = projected[c + 6] - tx;
          const tyb = projected[b + 7] - ty, tyc = projected[c + 7] - ty;
          const footprint = Math.max(
            Math.abs(ux * txb + vx * txc), Math.abs(uy * txb + vy * txc),
            Math.abs(ux * tyb + vx * tyc), Math.abs(uy * tyb + vy * tyc), 1,
          );
          const mip = Math.min(tile.levels.length - 1, Math.round(Math.log2(footprint)));
          const level = tile.levels[mip], side = tile.side >> mip, mask = side - 1;
          for (let py = y0; py <= y1; py++) {
            const dy = py + 0.5 - ay,
              dx = x0 + 0.5 - ax;
            let u = ux * dx + uy * dy,
              v = vx * dx + vy * dy;
            for (let px = x0; px <= x1; px++, u += ux, v += vx) {
              if (u < 0 || v < 0 || u + v > 1) continue;
              const z = az + u * bz + v * cz,
                j = py * width + px;
              if (z >= depth[j]) continue;
              if (opacity >= 1) depth[j] = z;
              const grain = tile.active
                ? level[((Math.floor(ty + u * tyb + v * tyc) >> mip) & mask) * side +
                    ((Math.floor(tx + u * txb + v * txc) >> mip) & mask)] / 128
                : 1;
              const gain = 255 * grain;
              let red = Math.min(255, Math.round((red0 + u * redU + v * redV) * gain));
              let green = Math.min(255, Math.round((green0 + u * greenU + v * greenV) * gain));
              let blue = Math.min(255, Math.round((blue0 + u * blueU + v * blueV) * gain));
              if (opacity < 1) {
                let alpha = opacity;
                if (contactShadow) {
                  const sx = (tx + u * txb + v * txc) / tile.side;
                  const sy = (ty + u * tyb + v * tyc) / tile.side;
                  const falloff = Math.max(0, 1 - sx * sx - sy * sy);
                  alpha *= falloff * falloff;
                }
                const below = pixels[j], inv = 1 - alpha;
                red = Math.round(red * alpha + (below & 255) * inv);
                green = Math.round(
                  green * alpha + ((below >>> 8) & 255) * inv,
                );
                blue = Math.round(
                  blue * alpha + ((below >>> 16) & 255) * inv,
                );
              }
              pixels[j] = 0xff000000 | (blue << 16) | (green << 8) | red;
            }
          }
        }
      }
      ctx.putImageData(image, 0, 0);
    },
    dispose() {},
  };
}

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  return gl ? glRenderer(gl) : canvasRenderer(canvas);
}
