// The room export groups triangles by finish. The lab drawers, instruments
// and doorway, for example, all share one piece of indexed enamel geometry.
const enamel = "Powder-coated white cabinet";
const steel = "Powder-coated steel";
const metal = "Brushed aluminium";
const timber = "Birch worktop edge";

// Separate by the physical part's measured bounds. Keep original vertex
// normals and baked occlusion on any surfaces that only change finish.
function partition(mesh, classify, onSelected) {
  const { positions, normals, indices, shade } = mesh;
  const keep = [];
  for (let i = 0; i < indices.length; i += 3) {
    const vertices = [indices[i], indices[i + 1], indices[i + 2]];
    if (classify(vertices, positions, normals)) {
      if (onSelected) onSelected(vertices, positions, normals, shade);
    } else keep.push(...vertices);
  }
  mesh.indices = new Uint16Array(keep);
}

function inside(vertices, p, x0, x1, y0, y1, z0, z1) {
  return vertices.every((i) => {
    const k = 3 * i;
    return p[k] >= x0 && p[k] <= x1 && p[k+1] >= y0 && p[k+1] <= y1 &&
      p[k+2] >= z0 && p[k+2] <= z1;
  });
}

function clippedRectangle(x0, x1, y0, y1, clip) {
  return [[x0+clip,y0], [x1-clip,y0], [x1,y0+clip], [x1,y1-clip],
    [x1-clip,y1], [x0+clip,y1], [x0,y1-clip], [x0,y0+clip]];
}

// All additions sharing one finish and colour form a single draw call.
export function finishFurniture(objects, makeItem) {
  const batches = new Map();
  function batch(surface, color) {
    const key = surface + color;
    if (!batches.has(key))
      batches.set(key, { surface, color, positions: [], normals: [], indices: [], shade: [] });
    return batches.get(key);
  }
  function face(b, points, ao = 255) {
    const [a, c, d] = points;
    const u = c.map((v, j) => v-a[j]), v = d.map((n, j) => n-a[j]);
    const norm = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const len = Math.hypot(...norm);
    const unit = norm.map(n => n/len);
    const start = b.shade.length;
    for (const point of points) {
      b.positions.push(...point);
      b.normals.push(...unit);
      b.shade.push(ao);
    }
    for (let i = 2; i < points.length; i++) b.indices.push(start, start+i-1, start+i);
  }
  function strip(b, a, c, ao) {
    for (let i = 0; i < a.length; i++) {
      const j = (i+1) % a.length;
      face(b, [a[i], a[j], c[j], c[i]], ao);
    }
  }
  function block(b, x0, x1, y0, y1, z0, z1, clip = .003) {
    const outline = clippedRectangle(x0, x1, y0, y1, clip);
    const low = outline.map(([x,y]) => [x,y,z0]);
    const high = outline.map(([x,y]) => [x,y,z1]);
    strip(b, low, high);
    face(b, high);
    face(b, low.reverse());
  }
  const cabinet = objects.find(o => o.surface === enamel).mesh;
  const hardware = objects.find(o => o.surface === metal).mesh;
  // Remove the three original drawer faces and the three bars with their
  // six standoffs. The case front between the drawer backs lies on the quantized y = 3174/4096 plane.
  partition(cabinet, (v,p) => inside(v,p,-3.647,-3.193,.749,.7755,.152,.625) &&
    v.some(i => p[3*i+1] !== 3174/4096));
  partition(hardware, (v,p) => inside(v,p,-3.552,-3.288,.720,.755,.238,.580));

  const edge = batch(timber, "#b69b78");
  partition(cabinet, (v,p,n) => {
    if (!inside(v,p,-3.886,-1.934,.709,1.332,.6474,.6925)) return false;
    const i = 3*v[0];
    const atRim = p[i] < -3.873 || p[i] > -1.947 || p[i+1] < .721 || p[i+1] > 1.319;
    return atRim && v.some(j => Math.abs(n[3*j+2]) < .98);
  }, (verts,p,n,s) => {
    for (const i of verts) {
      edge.indices.push(edge.shade.length);
      edge.positions.push(p[3*i],p[3*i+1],p[3*i+2]);
      edge.normals.push(n[3*i],n[3*i+1],n[3*i+2]);
      edge.shade.push(s ? s[i] : 255);
    }
  });

  // Two darker veneer laminations wrap continuously around the exposed core,
  // between the rounded shoulders of the original work surface.
  const ply = batch(timber, "#967b60");
  const perimeter = clippedRectangle(-3.8855,-1.9345,.7094,1.3306,.007);
  for (const z of [.662,.674]) {
    strip(ply, perimeter.map(([x,y]) => [x,y,z]), perimeter.map(([x,y]) => [x,y,z+.0022]));
  }

  const frame = batch(steel,"#687679");
  const shadow = batch(steel,"#4c5758");
  const drawer = batch(enamel,"#c5cbc5");
  const well = batch(steel,"#565e60");
  const lip = batch(metal,"#acb6b6");
  block(shadow,-3.643,-3.197,.816,1.285,.002,.129,.008);
  block(shadow,-3.652,-3.188,.772,.781,.147,.635);
  // Square-section rails immediately below the top tie the four bench legs.
  block(frame,-3.758,-2.058,.752,.777,.589,.648);
  block(frame,-3.758,-2.058,1.25,1.275,.589,.648);
  for (const x of [-3.791,-2.051])
    block(frame,x,x+.022,.779,1.265,.589,.648);

  for (const z of [.151,.313,.475]) {
    const front = (x0,x1,z0,z1,y,c) =>
      clippedRectangle(x0,x1,z+z0,z+z1,c).map(([x,h]) => [x,y,h]);
    const back = front(-3.643,-3.197,.002,.151,.774,.005);
    const hem = front(-3.645,-3.195,0,.153,.748,.0045);
    const field = front(-3.642,-3.198,.003,.150,.745,.003);
    const mouth = front(-3.575,-3.265,.089,.133,.745,.007);
    const throat = front(-3.571,-3.269,.093,.129,.751,.005);
    const inner = front(-3.566,-3.274,.100,.138,.768,.004);
    strip(drawer, back, hem);
    strip(drawer, hem, field);
    strip(drawer, field, mouth);
    strip(lip, mouth, throat);
    strip(well, throat, inner, 210);
    face(well, inner, 166);
  }

  // The receiving fixture sits on a welded frame. Its existing machined
  // tabletop, elastomer layer, bolts and three contact pads stay in place.
  const weldment = batch(steel,"#566471");
  for (const y of [-.762,-.362])
    block(weldment,2.508,2.974,y,y+.024,.425,.473);
  for (const x of [2.487,2.967]) {
    block(weldment,x,x+.026,-.742,-.359,.425,.473);
    block(weldment,x,x+.026,-.742,-.359,.107,.131);
  }
  block(weldment,2.51,2.971,-.361,-.339,.107,.131);
  // Front beam connectors couple the shelf beams to the uprights. A pair of
  // round rivet heads sits on each plate, aligned with the upright behind it.
  const connector = batch(steel,"#78858c");
  const rivet = batch(metal,"#a9afb2");
  for (const x of [.91,2.23,2.45,3.77]) {
    for (const z of [.120,.620,1.120]) {
      block(connector,x-.025,x+.025,.833,.856,z-.044,z+.043,.002);
      for (const h of [z-.028,z+.027]) {
        const circle = Array.from({length:8}, (_,i) => {
          const a = i*Math.PI/4;
          return [x+.0055*Math.cos(a),.831,h+.0055*Math.sin(a)];
        });
        face(rivet,circle);
      }
    }
  }

  for (const { surface, color, positions, normals, indices, shade } of batches.values()) {
    const mesh = { positions: new Float32Array(positions), normals: new Float32Array(normals),
      indices: new Uint16Array(indices), shade: new Uint8Array(shade) };
    objects.push({ ...makeItem(mesh, color), surface });
  }
}
