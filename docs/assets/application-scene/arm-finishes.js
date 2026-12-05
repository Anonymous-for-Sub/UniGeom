import { armSurfaceData } from './arm-surface-data.js';

// The pale inserts are metallic paint. The motor covers and collars use darker
// finishes, with bare steel on the two guide shafts between the fingers.
const materials = [
  ['AIRBOT graphite housing', '#333638', ['enamel', 7, .47, .06, .12, .71]],
  ['AIRBOT satin silver insert', '#c9ccce', ['metal', 11, .40, .40, .17, .76]],
  ['AIRBOT motor cover', '#36393b', ['enamel', 9, .42, .14, .10, .73]],
  ['AIRBOT machined collar', '#515658', ['metal', 12, .39, .58, .03, .71]],
  ['AIRBOT guide hardware', '#82898c', ['metal', 16, .31, .78, .02, .79]],
  ['AIRBOT gripper finger', '#383c3e', ['metal', 11, .48, .27, .04, .71]],
  ['AIRBOT finger pad', '#232628', ['rubber', 12, .82, 0, 0, .58]],
  ['AIRBOT mounting bracket', '#353839', ['enamel', 6, .56, .06, .06, .68]],
];
export const armSurfaceFinishes = Object.fromEntries(
  materials.map(([surface, , finish]) => [surface, finish]),
);

const bytes = encoded => Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));

// The CAD export stores adjacent index differences as signed, variable-length
// integers. That keeps repeated positions shared across the material groups.
function unpackIndices(encoded, length) {
  const packed = bytes(encoded), out = new Uint16Array(length);
  let index = 0, previous = 0, value = 0, shift = 0;
  for (const byte of packed) {
    value |= (byte & 127) << shift;
    if (byte & 128) {
      shift += 7;
    } else {
      previous += (value >>> 1) ^ -(value & 1);
      out[index++] = previous;
      value = shift = 0;
    }
  }
  return index === length ? out : out.subarray(0, index);
}

function unpackPart(part, points) {
  const [material, pointOrder, attributes, faces] = part;
  const packed = bytes(attributes), count = packed.length / 3;
  const rows = unpackIndices(pointOrder, count);
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const shade = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const j = i * 3, p = rows[i] * 3;
    positions[j] = points[p]; positions[j + 1] = points[p + 1]; positions[j + 2] = points[p + 2];
    // Octahedral unit vectors preserve CAD crease normals in two signed bytes.
    let x = (packed[j] << 24 >> 24) / 127, y = (packed[j + 1] << 24 >> 24) / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) {
      const u = x;
      x = (1 - Math.abs(y)) * (u < 0 ? -1 : 1);
      y = (1 - Math.abs(u)) * (y < 0 ? -1 : 1);
    }
    const scale = 1 / Math.hypot(x, y, z);
    normals[j] = x * scale; normals[j + 1] = y * scale; normals[j + 2] = z * scale;
    shade[i] = packed[j + 2];
  }
  // At most one index per packed byte. All draw groups fit in uint16.
  const indices = unpackIndices(faces, Math.ceil(faces.length * .75));
  const [surface, color] = materials[material];
  return { mesh: { positions, normals, shade, indices }, surface, color };
}

export function armSurfaceParts(geom, originalMesh) {
  const source = armSurfaceData[geom.mesh];
  if (!source) return null;
  // Upper-arm and forearm inserts sit close to their housings. Higher precision
  // keeps both independently manufactured surfaces visible at grazing angles.
  const points = source.points
    ? Float32Array.from(new Int16Array(bytes(source.points).buffer), v => v / 65536)
    : originalMesh.positions;
  return source.parts.map(part => unpackPart(part, points));
}
