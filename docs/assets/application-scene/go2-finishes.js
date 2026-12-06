import { go2VertexShading } from "./go2-vertex-shading.js?v=20261206b";

// The mesh IDs follow the visual submeshes in UniLab's Go2 + AIRBOT Play rig.
// Each row describes [grain, cycles/metre, roughness, metalness, clearcoat, environment].
export const go2SurfaceFinishes = {
  "Go2 satin shell":       ["enamel", 8, .42, .21, .08, .78],
  "Go2 motor alloy":       ["metal", 10, .40, .56, 0, .78],
  "Go2 molded cap":        ["polymer", 9, .45, .03, .07, .68],
  "Go2 shin fairing":      ["polymer", 9, .48, .04, .04, .68],
  "Go2 nose housing":      ["polymer", 10, .48, .02, .04, .68],
  "Go2 sensor surround":   ["enamel", 10, .36, .28, .04, .74],
  "Go2 front panel":       ["", 1, .26, .03, .07, .75],
  "Go2 white marking":     ["", 1, .50, .04, 0, .63],
  "Go2 rubber":            ["rubber", 13, .89, 0, 0, .40],
  "Go2 adapter":           ["metal", 9, .48, .48, 0, .72],
};

const finishByMesh = {
  13: ["Go2 adapter", "#8a8d92"],
  15: ["Go2 nose housing", "#262a30"],
  16: ["Go2 sensor surround", "#35383d"],
  17: ["Go2 front panel", "#1e2328"],
  18: ["Go2 white marking", "#e5e6e7"],
  19: ["Go2 satin shell", "#b3b5b7"],
  20: ["Go2 motor alloy", "#b9bec2"],
  21: ["Go2 molded cap", "#9fa2a5"],
  22: ["Go2 motor alloy", "#b9bec2"],
  23: ["Go2 molded cap", "#9fa2a5"],
  24: ["Go2 motor alloy", "#b9bec2"],
  25: ["Go2 molded cap", "#9fa2a5"],
  26: ["Go2 shin fairing", "#acaeb1"],
  27: ["Go2 rubber", "#272a2e"],
  28: ["Go2 shin fairing", "#acaeb1"],
  29: ["Go2 rubber", "#272a2e"],
  30: ["Go2 rubber", "#25272a"],
};

const shadedMeshes = new WeakMap();
function applyVertexShading(meshId, baseMesh) {
  const baked = go2VertexShading[meshId];
  if (!baked) return baseMesh;
  if (shadedMeshes.has(baseMesh)) return shadedMeshes.get(baseMesh);

  const [normalBytes, visibilityBytes] = baked.map(bytes => atob(bytes));
  if (normalBytes.length !== baseMesh.normals.length ||
      visibilityBytes.length * 3 !== baseMesh.positions.length) return baseMesh;

  // MuJoCo centers and rotates each mesh independently; these CAD normals
  // have already been transformed back into its local coordinate system.
  const signed = new Int8Array(Uint8Array.from(normalBytes, ch => ch.charCodeAt(0)).buffer);
  const normals = Float32Array.from(signed, n => n / 127);
  const shade = Uint8Array.from(visibilityBytes, ch => ch.charCodeAt(0));
  const mesh = { ...baseMesh, normals, shade };
  shadedMeshes.set(baseMesh, mesh);
  return mesh;
}

export function go2SurfaceParts(g, baseMesh) {
  const finish = finishByMesh[g.mesh];
  if (!finish) return null;
  const [surface, color] = finish;
  const mesh = applyVertexShading(g.mesh, baseMesh);
  if (g.mesh !== 18) return [{ mesh, color, surface }];

  // The CAD combines the side lettering and nose markings in one mesh.
  // Its local Z axis runs forward; the two sets of faces lie on opposite
  // sides of this empty interval. Preserve the original lettering normals.
  const letters = [], nose = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = mesh.indices.subarray(i, i + 3);
    const group = mesh.positions[3 * a + 2] < .10 ? letters : nose;
    group.push(a, b, c);
  }
  return [
    { mesh: { ...baseMesh, indices: new Uint16Array(letters) }, color: "#dee1e7", surface: "white" },
    { mesh: { ...mesh, indices: new Uint16Array(nose) }, color, surface },
  ];
}
