// Placement in metres on the original three rack decks. A small number of board
// stocks and different closures distinguish replenished cartons from one another.
const cartons = [
  //   x      y    deck    width depth height   yaw    stock   closure
  [1.17, 1.086, 0.149, 0.3, 0.32, 0.27, -0.016, 0, "seal"],
  [1.67, 1.126, 0.149, 0.44, 0.32, 0.21, -0.042, 2, "seal"],
  [1.18, 1.099, 0.649, 0.38, 0.34, 0.25, -0.035, 1, "seal"],
  [1.93, 1.13, 0.649, 0.26, 0.34, 0.18, -0.035, 2, "mailer"],
  [1.21, 1.117, 1.149, 0.46, 0.33, 0.28, -0.012, 1, "open"],
  [1.86, 1.145, 1.149, 0.3, 0.32, 0.2, -0.045, 0, "seal"],
  [2.72, 1.142, 0.149, 0.35, 0.33, 0.34, -0.026, 1, "seal"],
  [3.21, 1.105, 0.149, 0.28, 0.33, 0.22, 0.047, 0, "cross"],
  [3.58, 1.098, 0.149, 0.24, 0.32, 0.17, 0.012, 3, "mailer"],
  [2.68, 1.118, 0.649, 0.29, 0.35, 0.18, 0.031, 2, "seal"],
  [2.76, 1.107, 1.149, 0.37, 0.33, 0.21, 0.028, 3, "seal"],
  [3.35, 1.145, 1.149, 0.45, 0.32, 0.29, 0.023, 0, "cross"],
];
const kraft = "Kraft corrugated cardboard";
const tape = "Translucent packing tape";
const labelPaper = "Unprinted shipping paper";
const stockColors = ["#b29571", "#a98460", "#bb9c77", "#c3ae8d"];
const tapeColors = ["#bc9f78", "#ab8b61", "#bba482", "#c1ac89"];

// The original export grouped geometry by material. Its 'wood' group contains
// the twelve carton seams. Floor joints share the label-paper group, and the
// barcode strokes share the rack steel group. Preserve the other triangles.
const oldLabels = [
  [1.209, 0.921, 0.284],
  [1.224, 0.92, 0.774],
  [1.892, 0.979, 1.249],
  [2.761, 0.97, 0.319],
  [3.612, 0.931, 0.234],
  [2.813, 0.941, 1.254],
];
export function retainRoomGeometry(material, mesh) {
  if ([kraft, tape, "Pallet wood"].includes(material)) return false;
  if (material !== labelPaper && material !== "Powder-coated steel") return true;
  const retained = [];
  const p = mesh.positions,
    indices = mesh.indices;
  for (let t = 0; t < indices.length; t += 3) {
    const i = indices[t] * 3;
    const insideLabel =
      material === labelPaper
        ? p[i] > 0
        : oldLabels.some(
            ([x, y, z]) =>
              Math.abs(p[i] - x) < 0.052 && Math.abs(p[i + 1] - y) < 0.005 && Math.abs(p[i + 2] - z) < 0.013,
          );
    if (!insideLabel) retained.push(indices[t], indices[t + 1], indices[t + 2]);
  }
  mesh.indices = Uint16Array.from(retained);
  return true;
}

export function makeCartons(makeItem) {
  // Batch by finish and tint so labels, cut edges and tape cost no draw call
  // per parcel. Face normals follow deformed panels in both renderers.
  const batches = new Map();
  function quad(surface, color, a, b, c, d, ambient = [1, 1, 1, 1]) {
    const key = surface + color;
    if (!batches.has(key)) batches.set(key, { surface, color, p: [], n: [], s: [], i: [] });
    const batch = batches.get(key),
      start = batch.p.length / 3;
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = d[0] - a[0],
      vy = d[1] - a[1],
      vz = d[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    for (const point of [a, b, c, d]) {
      batch.p.push(...point);
      batch.n.push(nx / length, ny / length, nz / length);
    }
    batch.s.push(...ambient.map((value) => Math.round(value * 255)));
    batch.i.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  cartons.forEach(([cx, cy, base, width, depth, height, yaw, stock, closure], id) => {
    const color = stockColors[stock],
      adhesive = tapeColors[stock];
    const w = width / 2,
      d = depth / 2,
      cs = Math.cos(yaw),
      sn = Math.sin(yaw);
    // Compression is strongest on two lower cartons. The bottom stays on the
    // shelf. All paper and tape details use the same deformed coordinates.
    const crush = id === 6 ? 0.013 : id === 0 ? 0.009 : 0.0028;
    const creaseX = id % 2 === 0 ? 0.68 : -0.69;
    function point(u, v, h, lift = 0) {
      const creaseCenter = creaseX + 0.24 * (h - 0.78);
      const fold = Math.max(0, 1 - Math.abs(u - creaseCenter) / 0.41);
      const contact = Math.max(0, 1 - Math.abs(h - 0.78) / 0.3);
      const y = v * d + (1 - v) * 0.5 * fold * contact * crush;
      const x = u * w + 0.0025 * v * h + 0.0015 * ((id % 3) - 1) * h;
      const z = base + height * h - crush * 0.61 * fold * Math.max(0, -v) * h * h + lift;
      return [cx + x * cs - y * sn, cy + x * sn + y * cs, z];
    }
    const xs = [-1, -0.86, creaseX - 0.12, creaseX, creaseX + 0.15, 0.93, 1].sort((a, b) => a - b);
    const hs = [0, 0.035, 0.5, 0.78, 0.94, 1];
    for (let i = 1; i < xs.length; i++) {
      const a = xs[i - 1],
        b = xs[i];
      for (let j = 1; j < hs.length; j++) {
        const lo = hs[j - 1],
          hi = hs[j];
        const occlusion = (h) => 0.79 + 0.21 * Math.min(h / 0.072, 1);
        quad(kraft, color, point(a, -1, lo), point(b, -1, lo), point(b, -1, hi), point(a, -1, hi), [
          occlusion(lo),
          occlusion(lo),
          occlusion(hi),
          occlusion(hi),
        ]);
      }
      quad(kraft, color, point(b, 1, 0), point(a, 1, 0), point(a, 1, 1), point(b, 1, 1));
    }
    for (const side of [-1, 1]) {
      quad(
        kraft,
        color,
        point(side, -side, 0),
        point(side, side, 0),
        point(side, side, 1),
        point(side, -side, 1),
        [0.81, 0.81, 0.96, 0.96],
      );
    }
    // Two major flaps meet above a narrow, dark view of the inner board.
    // A partially opened top shows the short inner flaps and raw cut edges.
    const open = closure === "open",
      mailer = closure === "mailer";
    const gap = open ? 0.15 : 0.007 / w;
    const lip = open ? 0.048 : 0.0015;
    const inner = "#836241",
      edge = "#98734b";
    const ys = [-1, -0.71, 0, 0.72, 1];
    const flapPoint = (side, u, v) =>
      point(u, v, 1, (1 - Math.abs(u)) * (lip * (side < 0 ? 1 : 0.57) - 0.003 * v * v));
    if (!mailer) {
      quad(kraft, inner, point(-0.45, -1, 0.8), point(0.45, -1, 0.8), point(0.45, 1, 0.8), point(-0.45, 1, 0.8));
      for (const side of [-1, 1]) {
        const end = side * gap;
        for (let j = 1; j < ys.length; j++) {
          const a = ys[j - 1],
            b = ys[j],
            l = Math.min(end, side),
            r = Math.max(end, side);
          quad(
            kraft,
            color,
            flapPoint(side, l, a),
            flapPoint(side, r, a),
            flapPoint(side, r, b),
            flapPoint(side, l, b),
          );
          const p = flapPoint(side, end, a),
            q = flapPoint(side, end, b);
          const lower = (point) => [point[0], point[1], point[2] - 0.003];
          if (side < 0) quad(kraft, edge, p, lower(p), lower(q), q);
          else quad(kraft, edge, q, lower(q), lower(p), p);
        }
      }
      if (open)
        for (const sign of [-1, 1]) {
          const v = sign * 0.28;
          const a = Math.min(v, sign),
            b = Math.max(v, sign);
          quad(
            kraft,
            color,
            point(-0.98, a, 0.985),
            point(0.98, a, 0.985),
            point(0.98, b, 0.985),
            point(-0.98, b, 0.985),
          );
        }
    } else {
      quad(
        kraft,
        color,
        point(-1, -1, 1, 0.002),
        point(1, -1, 1, 0.002),
        point(1, 1, 1, 0.002),
        point(-1, 1, 1, 0.002),
      );
    }

    function frontPanel(surface, tint, a, b, lo, hi, offset = 0.0018) {
      const v = -1 - offset / d;
      quad(surface, tint, point(a, v, lo), point(b, v, lo), point(b, v, hi), point(a, v, hi));
    }
    if (id === 6 || id === 0) {
      // Two tapered folds fan out from the compressed corner of these boxes.
      const crease = (u, h) => point(u, -1 - 0.0015 / d, h);
      for (const [u, h, end] of [
        [0.41, 0.87, 0.91],
        [0.57, 0.74, 0.86],
      ]) {
        quad(
          kraft,
          color,
          crease(u, h),
          crease(u + 0.009, h - 0.005),
          crease(0.93, end - 0.017),
          crease(0.93, end),
          [1, 0.99, 0.8, 0.93],
        );
      }
    }
    if (mailer) {
      // The hinged lid folds over the front and ends in a tuck tab.
      frontPanel(kraft, inner, -1, 1, 0.736, 0.762);
      frontPanel(kraft, color, -1, 1, 0.753, 1.004, 0.0027);
      const f = (u, h) => point(u, -1 - 0.003 / d, h);
      quad(kraft, edge, f(-0.25, 0.745), f(0.25, 0.745), f(0.33, 0.79), f(-0.33, 0.79));
    } else if (!open) {
      const half = 0.023 / w;
      const shift = id % 2 === 0 ? -0.012 : 0.018;
      const sealHeight = (u) => (1 - Math.abs(u)) * (lip - 0.003);
      const top = (u, v) => flapPoint(u < 0 ? -1 : 1, u, v).map((value, i) => value + (i === 2 ? 0.0011 : 0));
      for (let j = 1; j < ys.length; j++) {
        const a = ys[j - 1],
          b = ys[j];
        const skew = (v) => shift * v;
        quad(
          tape,
          adhesive,
          top(-half + skew(a), a),
          top(half + skew(a), a),
          top(half + skew(b), b),
          top(-half + skew(b), b),
        );
        // The narrow joint remains visible beneath the translucent adhesive.
        const joint = (u, v) => {
          const p = top(u, v);
          p[2] += 0.00035;
          return p;
        };
        quad(
          tape,
          "#947448",
          joint(-0.0015 / w, a),
          joint(0.0015 / w, a),
          joint(0.0015 / w, b),
          joint(-0.0015 / w, b),
        );
      }
      const lo = 0.6 + 0.07 * (id % 4);
      const v = -1 - 0.0012 / d;
      quad(
        tape,
        adhesive,
        point(-half - shift - 0.02, v, lo),
        point(half - shift - 0.01, v, lo + 0.02),
        point(half - shift, v, 1, sealHeight(half - shift)),
        point(-half - shift, v, 1, sealHeight(-half - shift)),
      );
      if (closure === "cross") {
        const f = (u, v) => point(u, v, 1, 0.0027);
        quad(tape, adhesive, f(-1, 0.25), f(1, 0.25), f(1, 0.25 + 0.036 / d), f(-1, 0.25 + 0.036 / d));
      }
    }

    if ([0, 2, 5, 6, 8, 10].includes(id)) {
      const a = id % 3 === 0 ? -0.79 : 0.13,
        b = a + 0.097 / w;
      const lo = id === 6 ? 0.29 : 0.36,
        hi = lo + 0.056 / height;
      frontPanel(labelPaper, "#e5ddc6", a, b, lo, hi, 0.0032);
      const ink = "#5f5648";
      const mark = (x, y, ww, hh) =>
        frontPanel(
          labelPaper,
          ink,
          a + (b - a) * x,
          a + (b - a) * (x + ww),
          lo + (hi - lo) * y,
          lo + (hi - lo) * (y + hh),
          0.0038,
        );
      mark(0.07, 0.74, 0.43, 0.08);
      mark(0.07, 0.59, 0.27, 0.045);
      for (let k = 0; k < 13; k++) mark(0.08 + 0.047 * k, 0.15, k % 4 === 0 ? 0.033 : 0.016, 0.29);
      mark(0.77, 0.58, 0.14, 0.25);
    }
    if (id === 1 || id === 7 || id === 11) {
      // Paired upright arrows are printed directly onto the kraft liner.
      const f = (u, h) => point(u, -1 - 0.0024 / d, h);
      for (const start of [-0.76, -0.58]) {
        frontPanel(labelPaper, "#67543d", start, start + 0.027, 0.28, 0.43, 0.0024);
        quad(
          labelPaper,
          "#67543d",
          f(start - 0.05, 0.41),
          f(start + 0.076, 0.41),
          f(start + 0.015, 0.49),
          f(start + 0.013, 0.49),
        );
      }
    }
  });
  return [...batches.values()].map((batch) => ({
    ...makeItem(
      {
        positions: Float32Array.from(batch.p),
        normals: Float32Array.from(batch.n),
        shade: Uint8Array.from(batch.s),
        indices: Uint16Array.from(batch.i),
      },
      batch.color,
    ),
    surface: batch.surface,
  }));
}
