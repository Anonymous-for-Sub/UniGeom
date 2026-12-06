import { armSurfaceFinishes } from "./arm-finishes.js";
import { go2SurfaceFinishes } from "./go2-finishes.js?v=20261206b";
import { Matrix4 } from "./three-math.js";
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
const robotFinishes = { ...armSurfaceFinishes, ...go2SurfaceFinishes };
const finishes = {
  ...robotFinishes,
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
  cast:     ["enamel", 4, .66, .09],
  jointMetal: ["metal", 4, .56, .48],
  kraft:    ["kraft", 4, .92, 0],
  paper:    ["paper", 2, .94, 0],
  tape:     ["adhesive", 3, .34, 0, .13, .73],
  reflectiveSleeve: ["reflective", 6, .50, 0, .08, .82],
  bollard:  ["polymer", 7, .40, 0, .16, .71],
  satinGlass: ["glass", 4, .27, 0, .26, .54],
  anodized: ["metal", 8, .43, .48, .06, .71],
  laminate: ["laminate", 3, .68, 0, .045, .62],
  galvanized: ["galvanized", 2.4, .57, .49, 0, .68],
  worktop:  ["metal", 4, .42, .68, 0, .75],
  frame:    ["enamel", 5, .48, .24, .10, .76],
  fixturePad: ["rubber", 12, .88, 0, 0, .39],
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
  "Dark non-emissive monitor glass": "satinGlass",
  "Black rubber": "rubber",
  "Industrial purple polymer": "polymer",
  "UniGeom theme 8080FF": "anodized",
  "Door laminate": "laminate",
  "Workbench laminate": "laminate",
  "Door frame": "frame",
  "Brushed threshold": "worktop",
  "Brushed fixture worktop": "worktop",
  "Galvanized shelf deck": "galvanized",
  "Nitrile fixture pad": "fixturePad",
  "Unprinted shipping paper": "paper",
  "Kraft corrugated cardboard": "kraft",
  "Translucent packing tape": "tape",
  "Pallet wood": "wood",
  "Birch worktop edge": "wood",
  "Cool industrial plaster": "plaster",
  "Muted blue grey laboratory plaster": "plaster",
  black: "rubber", white: "shell", gray: "cast", metal: "jointMetal",
  Paint_Matte_Black: "polymer", Paint_Metallic_White: "shell",
  "Machined coupling": "coupling", "Identification band": "rubber",
  "Safety bollard polymer": "bollard", "Reflective sleeve": "reflectiveSleeve",
};
// Broad room surfaces keep their vertex lighting. Smooth hardware, glass and
// sleeves need per-pixel reflections to avoid highlights pinned to vertices.
const pixelLitFinishes = new Set(["satinGlass", "anodized", "worktop", "frame",
  "galvanized", "reflectiveSleeve", "bollard", "tape"]);
const SIZE = 128;
const surfaceCache = new Map();
function surfaceTexture(name) {
  const finish = Object.hasOwn(robotFinishes, name) ? name : finishNames[name] || "plain";
  if (surfaceCache.has(finish)) return surfaceCache.get(finish);
  const [kind, scale, roughness, metalness, clearcoat = 0, reflection = 1] = finishes[finish];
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
  const result = { data, levels, side, scale: scale * SIZE / side, roughness, metalness, clearcoat, reflection, pixelLighting: Object.hasOwn(robotFinishes, name) || pixelLitFinishes.has(finish), active: !!kind };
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
          (finish === "jointMetal" ? .018 : .048) * noise(x >> 3, y, grids[2]) +
          0.017 * Math.sin((y * Math.PI * 54) / SIZE + broad * 0.7);
      if (kind === "adhesive") v += .032 * broad + .024 * fine + .022 * grit;
      if (kind === "reflective") v += .016 * mid + .06 * grit;
      if (kind === "laminate") v += .021 * broad + .028 * mid + .029 * fine;
      if (kind === "glass") v += .015 * broad + .01 * mid;
      if (kind === "galvanized") v += .045 * broad + .044 * mid + .035 * fine;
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

// The inverse image of (0, 0, 1, 0) is the optical center in homogeneous
// world coordinates. Its w goes smoothly to zero for the orthographic view.
const inverseView = new Matrix4();
function opticalCenter(view) {
  const m = inverseView.copy(view).invert().elements;
  return [-m[8], -m[9], -m[10], -m[11]];
}

// Interpolate normals on polished hardware before evaluating reflections.
// The same lighting function also serves the less expensive room vertex pass.
const roomLighting = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define LIGHT_PRECISION highp
#else
#define LIGHT_PRECISION mediump
#endif
uniform LIGHT_PRECISION vec3 color;
uniform LIGHT_PRECISION vec4 viewer;
uniform LIGHT_PRECISION vec2 finish, coating;
float panel(vec3 ray, vec3 world, vec3 center, vec2 size, float blur) {
  float t = (center.z - world.z) / max(.035, ray.z);
  vec2 miss = max(abs(world.xy + t * ray.xy - center.xy) - size, vec2(0.0));
  return clamp(ray.z * 5.0, 0.0, 1.0) * blur / (blur + dot(miss, miss));
}
vec3 roomLighting(vec3 normal, vec3 world) {
  vec3 key = vec3(-4.3, -3.0, 3.4) - world;
  vec3 lab = vec3(-2.35, .35, 2.95) - world;
  vec3 task = vec3(2.2, -1.35, 2.5) - world;
  float kd = dot(key,key), ld = dot(lab,lab), td = dot(task,task);
  key *= inversesqrt(kd); lab *= inversesqrt(ld); task *= inversesqrt(td);
  // Broad window at camera-left, diffuse lab panel, aimed warehouse work light.
  // Source size softens the terminator; the work light's cone also lights
  // the front of the shelves behind the stand.
  float day = 23.0 / (4.5 + kd) * max(0.0, (dot(normal,key) + .23) / 1.23);
  float ceiling = 5.3 / (2.3 + ld) * max(0.0, (dot(normal,lab) + .11) / 1.11);
  float cone = smoothstep(.61,.96,dot(task,vec3(-.251,-.365,.896)));
  float lamp = 8.0 / (2.0 + td) * (.08 + .92 * cone) * max(0.0,dot(normal,task));
  float sky = .5 + .5 * normal.z;
  float ambient = .032 + .126 * sky + .031 * clamp(world.z,0.0,1.6);
  vec3 daylight = vec3(1.11,1.01,.87), cool = vec3(.76,.92,1.14), warm = vec3(1.29,1.02,.71);
  vec3 irradiance = ambient * vec3(.91,.96,1.04) + day * daylight + ceiling * cool + lamp * warm;

  vec3 eye = normalize(viewer.xyz - viewer.w * world);
  vec3 ray = reflect(-eye,normal);
  float r = finish.x, m = finish.y;
  float blur = .10 + 1.65*r*r;
  float t = (world.y + 3.0) / max(.035, -ray.y);
  vec2 miss = max(abs(world.xz + t * ray.xz - vec2(-4.3,3.4)) - vec2(1.7,1.12),vec2(0.0));
  float window = clamp(-ray.y * 5.0,0.0,1.0) * blur / (blur + dot(miss,miss));
  float labStrip = panel(ray,world,vec3(-2.35,.35,2.95),vec2(1.04,.22),blur);
  float workStrip = panel(ray,world,vec3(2.2,-1.35,2.5),vec2(.44,.20),blur);
  // Dark floor reflection, brighter upper hemisphere, and finite luminaires
  // give bare metal both dark bands and localized highlights on turning parts.
  vec3 environment = vec3(.09 + .30 * max(ray.z,0.0) + .15 * max(-ray.y,0.0))
    + (1.0-.78*r) * (3.3*window*daylight + 3.9*labStrip*cool + 3.5*workStrip*warm);
  float edge = 1.0 - clamp(dot(normal,eye),0.0,1.0);
  float fresnel = edge*edge*edge*edge*edge * (1.0-.82*r);
  vec3 albedo = color * color;
  vec3 f0 = mix(vec3(.038),albedo,m);
  // A thin dielectric top coat follows the room highlights on painted shells.
  float coatF = coating.x * (.04 + .96 * fresnel);
  vec3 radiance = (1.0 - coatF) * ((1.0-m)*albedo*irradiance)
    + ((1.0-coatF)*(f0+(1.0-f0)*fresnel) + coatF) * environment * coating.y;
  // A gentle highlight shoulder keeps the pale shell's texture inside the
  // display range even when it passes directly beneath the receiving light.
  vec3 highlight = max(radiance - .80, vec3(0.0));
  return sqrt(min(radiance, .80) + .20 * highlight / (.20 + highlight));
}`;

const vertex = `
attribute vec3 p, n;
attribute float occlusion;
uniform mat4 camera, model;
${roomLighting}
uniform bool pixelLighting;
varying LIGHT_PRECISION vec3 interpolatedNormal;
varying LIGHT_PRECISION vec3 lit;
varying LIGHT_PRECISION vec2 surfaceUV;
varying LIGHT_PRECISION vec3 groundPoint;

void main() {
  interpolatedNormal = vec3(0.0);
  vec3 normal = normalize(mat3(model) * n);
  vec3 world = (model * vec4(p, 1.0)).xyz;
  groundPoint = world;
  vec3 an = abs(n);
  surfaceUV = an.z >= an.x && an.z >= an.y ? p.xy : (an.x >= an.y ? p.yz : p.xz);
  gl_Position = camera * vec4(world, 1.0);
  if (dot(color, color) == 0.0) { lit = vec3(0.0); return; }

  if (pixelLighting) {
    interpolatedNormal = normal;
    lit = vec3(occlusion);
  } else {
    lit = roomLighting(normal, world) * occlusion;
  }
}`;
const fragment = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
${roomLighting}
uniform bool pixelLighting;
varying LIGHT_PRECISION vec3 interpolatedNormal;
varying LIGHT_PRECISION vec3 lit; varying LIGHT_PRECISION vec2 surfaceUV;
uniform float opacity, surfaceScale;
uniform sampler2D grain;
uniform bool contactShadow, groundShadow;
uniform vec4 floorUV;
varying LIGHT_PRECISION vec3 groundPoint;
uniform sampler2D shadowMap;
void main() {
  float textureShade = texture2D(grain, surfaceUV * surfaceScale).r * (255.0 / 128.0);
  float falloff = contactShadow ? max(0.0, 1.0 - dot(surfaceUV, surfaceUV)) : 1.0;
  float factor = 1.0;
  if (groundShadow && groundPoint.z >= -.0001 && groundPoint.z <= .003) {
    vec2 uv = (groundPoint.xy - floorUV.xy) * floorUV.zw;
    factor -= .99 * texture2D(shadowMap, uv).r;
  }
  vec3 reflected = lit;
  if (pixelLighting)
    reflected *= roomLighting(normalize(interpolatedNormal), groundPoint);
  gl_FragColor = vec4(reflected * textureShade * factor, opacity * falloff * falloff);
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
  const viewer = gl.getUniformLocation(program, "viewer");
  const groundShadow = gl.getUniformLocation(program, "groundShadow");
  const floorUV = gl.getUniformLocation(program, "floorUV");
  gl.uniform1i(gl.getUniformLocation(program, "shadowMap"), 1);
  const finish = gl.getUniformLocation(program, "finish");
  const coating = gl.getUniformLocation(program, "coating");
  const pixelLighting = gl.getUniformLocation(program, "pixelLighting");
  const surfaceScale = gl.getUniformLocation(program, "surfaceScale");
  gl.uniform1i(gl.getUniformLocation(program, "grain"), 0);
  const textures = new Map(), shadowMaps = new Map();
  function bindShadowMap(mask) {
    gl.activeTexture(gl.TEXTURE1);
    let entry = shadowMaps.get(mask);
    if (!entry) {
      entry = { id: gl.createTexture(), revision: -1 };
      shadowMaps.set(mask, entry);
      gl.bindTexture(gl.TEXTURE_2D, entry.id);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, mask.width, mask.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    } else gl.bindTexture(gl.TEXTURE_2D, entry.id);
    if (entry.revision !== mask.revision) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, mask.width, mask.height, gl.LUMINANCE, gl.UNSIGNED_BYTE, mask.pixels);
      entry.revision = mask.revision;
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  // Keep the second sampler complete even before the first shadow is drawn.
  bindShadowMap({ width: 1, height: 1, revision: 0, pixels: new Uint8Array(1) });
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
    gl.uniform2f(coating, t.clearcoat, t.reflection);
    gl.uniform1i(pixelLighting, t.pixelLighting);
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
      gl.uniform4fv(viewer, opticalCenter(view));
      // Sampling on the receiver itself avoids depth contention at grazing angles.
      const ground = items.find(item => item.mesh.shadowMask);
      gl.uniform1i(groundShadow, !!ground);
      if (ground) {
        const m = ground.transform.elements;
        gl.uniform4f(floorUV, m[12], m[13], 1 / m[0], 1 / m[5]);
        bindShadowMap(ground.mesh.shadowMask);
      }
      for (const { mesh, transform, rgb, opacity = 1, surface } of items) {
        if (mesh.shadowMask) continue;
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
      for (const { id } of shadowMaps.values()) gl.deleteTexture(id);
      gl.deleteProgram(program);
    },
  };
}

const ambientTint = [.91,.96,1.04], dayTint = [1.11,1.01,.87];
const labTint = [.76,.92,1.14], taskTint = [1.29,1.02,.71];

function sampleMask(mask, u, v) {
  const x = Math.min(mask.width - 1, Math.max(0, u * mask.width - .5));
  const y = Math.min(mask.height - 1, Math.max(0, v * mask.height - .5));
  const i = Math.floor(x), j = Math.floor(y), fx = x-i, fy = y-j;
  const b = Math.min(i+1,mask.width-1), k = Math.min(j+1,mask.height-1);
  const row = j*mask.width, next = k*mask.width, p = mask.pixels;
  return ((1-fy)*((1-fx)*p[row+i]+fx*p[row+b]) + fy*((1-fx)*p[next+i]+fx*p[next+b]))/255;
}

function reflectedPanel(t, x, y, rx, ry, halfX, halfY, upper, blur) {
  const mx = Math.max(0,Math.abs(x+t*rx)-halfX);
  const my = Math.max(0,Math.abs(y+t*ry)-halfY);
  return upper*blur/(blur+mx*mx+my*my);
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
      const [eyeX, eyeY, eyeZ, eyeW] = opticalCenter(view);
      for (const { mesh, transform, rgb, opacity = 1, surface } of items) {
        const m = transform.elements;
        const tile = surfaceTexture(surface);
        const { roughness, metalness, clearcoat, reflection } = tile;
        const blur = .10 + 1.65 * roughness * roughness;
        const contactShadow = surface === "Contact shadow";
        const shadow = !rgb[0] && !rgb[1] && !rgb[2];
        const base = rgb.map(c => c * c * (1 - metalness));
        const f0 = rgb.map(c => .038 * (1 - metalness) + c * c * metalness);
        const { positions, normals, indices } = mesh;
        const count = positions.length / 3;
        if ((count + 2) * 10 > projected.length)
          projected = new Float32Array((count + 2) * 10);
        for (let i = 0; i < count; i++) {
          const a = i * 3,
            b = i * 10;
          const x = positions[a],
            y = positions[a + 1],
            z = positions[a + 2];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12],
            wy = m[1] * x + m[5] * y + m[9] * z + m[13],
            wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          const clipW = vp[3]*wx + vp[7]*wy + vp[11]*wz + vp[15];
          const clipZ = vp[2]*wx + vp[6]*wy + vp[10]*wz + vp[14];
          const reciprocal = 1 / (Math.abs(clipW) < 1e-9 ? (clipW < 0 ? -1e-9 : 1e-9) : clipW);
          projected[b] = (1 + (vp[0]*wx + vp[4]*wy + vp[8]*wz + vp[12])*reciprocal) * width * .5;
          projected[b+1] = (1 - (vp[1]*wx + vp[5]*wy + vp[9]*wz + vp[13])*reciprocal) * height * .5;
          projected[b+2] = clipZ * reciprocal;
          projected[b+8] = reciprocal;
          projected[b+9] = clipZ + clipW;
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
          projected[b + 6] = (axn > azn && axn >= ayn ? y : x) * tile.scale * tile.side * reciprocal;
          projected[b + 7] = (azn >= axn && azn >= ayn ? y : z) * tile.scale * tile.side * reciprocal;

          if (shadow) {
            projected[b + 3] = projected[b + 4] = projected[b + 5] = 0;
            continue;
          }
          const ao = mesh.shade ? mesh.shade[i] / 255 : 1;
          const kx = -4.3 - wx, ky = -3.0 - wy, kz = 3.4 - wz;
          const lx = -2.35 - wx, ly = .35 - wy, lz = 2.95 - wz;
          const tx = 2.2 - wx, ty = -1.35 - wy, tz = 2.5 - wz;
          const kd = kx*kx + ky*ky + kz*kz, ld = lx*lx + ly*ly + lz*lz, td = tx*tx + ty*ty + tz*tz;
          const ti = 1 / Math.sqrt(td);
          const day = 23 / (4.5 + kd) * Math.max(0, ((nx*kx+ny*ky+nz*kz)/Math.sqrt(kd)+.23)/1.23);
          const ceiling = 5.3 / (2.3 + ld) * Math.max(0, ((nx*lx+ny*ly+nz*lz)/Math.sqrt(ld)+.11)/1.11);
          const cone = Math.min(1,Math.max(0, ((-.251*tx-.365*ty+.896*tz)*ti-.61)/.35));
          const lamp = 8 / (2 + td) * (.08 + .92*cone*cone*(3-2*cone)) * Math.max(0,(nx*tx+ny*ty+nz*tz)*ti);
          const ambient = .032 + .126*(.5+.5*nz) + .031*Math.min(1.6,Math.max(0,wz));
          let ex = eyeX - eyeW*wx, ey = eyeY - eyeW*wy, ez = eyeZ - eyeW*wz;
          const ei = 1 / Math.sqrt(ex*ex + ey*ey + ez*ez);
          ex *= ei; ey *= ei; ez *= ei;
          const nv = nx*ex + ny*ey + nz*ez;
          const rx = 2*nv*nx-ex, ry = 2*nv*ny-ey, rz = 2*nv*nz-ez;
          const windowT = (wy + 3) / Math.max(.035,-ry);
          const missX = Math.max(0,Math.abs(wx+windowT*rx+4.3)-1.7);
          const missZ = Math.max(0,Math.abs(wz+windowT*rz-3.4)-1.12);
          const window = Math.min(1,Math.max(0,-ry*5)) * blur / (blur+missX*missX+missZ*missZ);
          const upper = Math.min(1,Math.max(0,rz*5));
          const zi = 1 / Math.max(.035,rz);
          const spec = 1-.78*roughness;
          const win = spec*3.3*window;
          const labStrip = spec*3.9*reflectedPanel(lz*zi, -lx, -ly, rx, ry, 1.04, .22, upper, blur);
          const taskStrip = spec*3.5*reflectedPanel(tz*zi, -tx, -ty, rx, ry, .44, .20, upper, blur);
          const room = .09+.30*Math.max(rz,0)+.15*Math.max(-ry,0);
          const edge = 1-Math.min(1,Math.max(0,nv));
          const fr = edge*edge*edge*edge*edge*(1-.82*roughness);
          const coatF = clearcoat * (.04 + .96 * fr);
          for (let ch = 0; ch < 3; ch++) {
            const irradiance = ambient*ambientTint[ch]+day*dayTint[ch]+ceiling*labTint[ch]+lamp*taskTint[ch];
            const env = room + win*dayTint[ch]+labStrip*labTint[ch]+taskStrip*taskTint[ch];
            const specular = f0[ch] + (1-f0[ch])*fr;
            const light = (1-coatF)*base[ch]*irradiance + ((1-coatF)*specular+coatF)*env*reflection;
            const highlight = Math.max(0, light-.80);
            projected[b+3+ch] = reciprocal*ao*Math.sqrt(Math.min(light,.80)+.20*highlight/(.20+highlight));
          }
        }
        function raster(a, b, c) {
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
          if (x0 > x1 || y0 > y1) return;
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          if (Math.abs(area) < 0.015) return;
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
          const ra = projected[a+8], rb = projected[b+8], rc = projected[c+8];
          const du = rb-ra, dv = rc-ra;
          // Estimate the texture derivative at the triangle center with the
          // quotient rule; per-pixel colour and UV use the exact divisor.
          const midW = 3 / (ra+rb+rc);
          const midX = (3*tx+txb+txc)*midW/3, midY = (3*ty+tyb+tyc)*midW/3;
          const dxU = (txb-midX*du)*midW, dxV = (txc-midX*dv)*midW;
          const dyU = (tyb-midY*du)*midW, dyV = (tyc-midY*dv)*midW;
          const footprint = Math.max(
            Math.abs(ux * dxU + vx * dxV), Math.abs(uy * dxU + vy * dxV),
            Math.abs(ux * dyU + vx * dyV), Math.abs(uy * dyU + vy * dyV), 1,
          );
          const mip = Math.min(tile.levels.length - 1, Math.round(Math.log2(footprint)));
          const level = tile.levels[mip], side = tile.side >> mip, mask = side - 1;
          // Walk the two silhouette edges so clipped floor quads only visit
          // covered samples, even when the camera approaches the floor.
          let low = a, mid = b, high = c;
          if (projected[low+1] > projected[mid+1]) { const t=low; low=mid; mid=t; }
          if (projected[mid+1] > projected[high+1]) { const t=mid; mid=high; high=t; }
          if (projected[low+1] > projected[mid+1]) { const t=low; low=mid; mid=t; }
          const lowY = projected[low+1], middleY = projected[mid+1], highY = projected[high+1];
          const longSlope = (projected[high] - projected[low]) / (highY-lowY);
          const lowerSlope = (projected[mid]-projected[low]) / (middleY-lowY || 1);
          const upperSlope = (projected[high]-projected[mid]) / (highY-middleY || 1);
          const shadowMask = mesh.shadowMask;
          for (let py = y0; py <= y1; py++) {
            const centerY = py + .5;
            const left = projected[low] + (centerY-lowY)*longSlope;
            const right = centerY < middleY
              ? projected[low] + (centerY-lowY)*lowerSlope
              : projected[mid] + (centerY-middleY)*upperSlope;
            const start = Math.max(x0, Math.ceil(Math.min(left,right)-.5));
            const end = Math.min(x1, Math.floor(Math.max(left,right)-.5));
            const dy = centerY - ay, dx = start + .5 - ax;
            let u = ux * dx + uy * dy,
              v = vx * dx + vy * dy;
            for (let px = start; px <= end; px++, u += ux, v += vx) {
              const z = az + u * bz + v * cz,
                j = py * width + px;
              if (z >= depth[j] || z > 1 || z < -1.000001) continue;
              const w = 1 / (ra + u*du + v*dv);
              if (shadowMask) {
                const sx = (tx + u*txb + v*txc)*w / tile.side;
                const sy = (ty + u*tyb + v*tyc)*w / tile.side;
                const shade = opacity * sampleMask(shadowMask, sx, sy);
                if (shade < .5/255) continue;
                const below = pixels[j], light = 1 - shade;
                const red = Math.round((below & 255)*light);
                const green = Math.round(((below >>> 8) & 255)*light);
                const blue = Math.round(((below >>> 16) & 255)*light);
                pixels[j] = 0xff000000 | (blue << 16) | (green << 8) | red;
                continue;
              }
              if (opacity >= 1) depth[j] = z;
              const grain = tile.active
                ? level[((Math.floor((ty + u * tyb + v * tyc)*w) >> mip) & mask) * side +
                    ((Math.floor((tx + u * txb + v * txc)*w) >> mip) & mask)] / 128
                : 1;
              const gain = 255 * grain * w;
              let red = Math.min(255, Math.round((red0 + u * redU + v * redV) * gain));
              let green = Math.min(255, Math.round((green0 + u * greenU + v * greenV) * gain));
              let blue = Math.min(255, Math.round((blue0 + u * blueU + v * blueV) * gain));
              if (opacity < 1) {
                let alpha = opacity;
                if (contactShadow) {
                  const sx = (tx + u * txb + v * txc) * w / tile.side;
                  const sy = (ty + u * tyb + v * tyc) * w / tile.side;
                  const falloff = Math.max(0, 1 - sx * sx - sy * sy);
                  alpha *= falloff * falloff;
                  if (alpha < .5/255) continue;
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
        // Cut near-plane crossings in homogeneous space. Two scratch
        // vertices suffice for a clipped triangle, including either winding.
        const first = count*10, second = first+10;
        function intersect(out, a, b) {
          const da = projected[a+9], db = projected[b+9], t = da/(da-db);
          const wa = 1/projected[a+8], wb = 1/projected[b+8];
          const q = 1 / ((1-t)*wa+t*wb);
          const u = (1-t)*wa*q, v = t*wb*q;
          for (let j = 0; j < 8; j++) projected[out+j] = u*projected[a+j] + v*projected[b+j];
          projected[out+2] = -1;
          projected[out+8] = q;
        }
        for (let k = 0; k < indices.length; k += 3) {
          let a = indices[k]*10, b = indices[k+1]*10, c = indices[k+2]*10;
          const aIn = projected[a+9] >= 0, bIn = projected[b+9] >= 0, cIn = projected[c+9] >= 0;
          if (aIn && bIn && cIn) { raster(a,b,c); continue; }
          if (!aIn && !bIn && !cIn) continue;
          // Rotate indexing until b and c are on the same side.
          if (aIn === bIn) { const tmp = c; c=b; b=a; a=tmp; }
          else if (aIn === cIn) { const tmp = a; a=b; b=c; c=tmp; }
          intersect(first,a,b); intersect(second,a,c);
          if (projected[a+9] >= 0) raster(a,first,second);
          else { raster(first,b,c); raster(first,c,second); }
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
