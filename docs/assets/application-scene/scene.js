import { armSurfaceParts } from "./arm-finishes.js";
import { go2SurfaceParts } from "./go2-finishes.js?v=20261206b";
import { Matrix4, Quaternion, Vector3 } from "./three-math.js";
import { unpackMesh } from "./render.js?v=20261206b";
import { fixtureVisibility } from "./fixture-visibility.js";
import { createFloorShadow } from "./floor-shadows.js";
import { shadeWorkshop } from "./workshop-occlusion.js?v=20261205c";
import { finishFurniture } from "./furniture.js";
import { makeCartons, retainRoomGeometry } from "./cartons.js";

const palette = {
  "Satin laboratory epoxy": "#d6d5c9",
  "Warehouse worn concrete": "#626364",
  "Muted blue grey laboratory plaster": "#d7dedb",
  "Cool industrial plaster": "#45484a",
  "Concrete joint": "#363c47",
  "Black rubber": "#282d36",
  "Brushed aluminium": "#8b99ac",
  "Powder-coated steel": "#4b5465",
  "Powder-coated white cabinet": "#eee8dc",
  "Dark non-emissive monitor glass": "#527b94",
  "Industrial purple polymer": "#68639c",
  "Kraft corrugated cardboard": "#927b64",
  "Pallet wood": "#8b715e",
  "Translucent packing tape": "#c7af96",
  "Unprinted shipping paper": "#d4cabb",
  "UniGeom theme 8080FF": "#8080ff",
  black: "#282c37",
  white: "#dee1e7",
  gray: "#a2a3a2",
  metal: "#828687",
  Paint_Matte_Black: "#373c4b",
  Paint_Metallic_White: "#e2e3e8",
};
function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
const units = new Vector3(1, 1, 1);
const vector = (a) => new Vector3(...a);
const rotation = (q) => new Quaternion(q[1], q[2], q[3], q[0]).normalize();
const matrix = (p, q) => new Matrix4().compose(vector(p), rotation(q), units);
const upAxis = new Vector3(0, 0, 1);
const clamp = (x) => Math.max(0, Math.min(1, x));
function ease(x) {
  x = clamp(x);
  return x * x * (3 - 2 * x);
}
function mix(a, b, k) {
  return a + (b - a) * k;
}
function ramp(t, a, b) {
  return ease((t - a) / (b - a));
}
function sampleKeys(t, keys) {
  let i = keys.findIndex(([end]) => end >= t);
  if (i < 1) return keys[i === 0 ? 0 : keys.length - 1][1];
  const [start, a] = keys[i - 1],
    [end, b] = keys[i];
  return mix(a, b, clamp((t - start) / (end - start)));
}
const path = [
  [0, -3.28],
  [12, -1.23],
  [24, 1.32],
  [27, 1.98],
  [29, 2.2],
];
// Smooth acceleration and deceleration while preserving the measured model scale.
function baseX(t) {
  if (t < 1.6) return -3.28 + ((2.05 / 11.2) * t * t) / 3.2;
  if (t < 12) return -3.28 + (2.05 / 11.2) * (t - 0.8);
  if (t < 27) return sampleKeys(t, path);
  if (t < 29) return 2.2 - 0.22 * ((29 - t) / 2) ** 2;
  return 2.2 - 0.46 * ramp(t, 35.8, 38.8);
}
// Ease into the free side of the aisle, pass the bollards, then line up with
// the receiving stand. The base faces the tangent throughout the turn.
function aisleRoute(x) {
  const start = -2.88, enter = -1.36, leave = -0.82, end = 0.9;
  const entering = x < enter;
  const u = entering ? clamp((x - start) / (enter - start))
    : clamp((end - x) / (end - leave));
  const offset = 0.69 * u ** 3 * (10 + u * (-15 + 6 * u));
  const slope = 0.69 * 30 * u ** 2 * (1 - u) ** 2 /
    (entering ? enter - start : leave - end);
  return { y: -0.55 + offset, yaw: Math.atan(slope) };
}
// Arc length drives the foot cycle on the bend and reverses on the way out.
const strideStart = path[0][1], strideStep = 0.025, arcLengths = [0];
const routeSteps = Math.ceil((path.at(-1)[1] - strideStart) / strideStep);
for (let i = 1; i <= routeSteps; i++) {
  const x = strideStart + i * strideStep;
  const dy = aisleRoute(x).y - aisleRoute(x - strideStep).y;
  arcLengths.push(arcLengths[i - 1] + Math.hypot(strideStep, dy));
}
function routeDistance(x) {
  const i = Math.max(0, Math.min(routeSteps, (x - strideStart) / strideStep));
  return mix(arcLengths[Math.floor(i)], arcLengths[Math.ceil(i)], i % 1);
}
// Fold the load in before the doorway, then raise, align, lower and withdraw.
// Times use the 39-second source clock; app.js retains the 26-second loop.
const armTimeline = [
  [0, 0],
  [7, 0],
  [11, 1],
  [20, 1],
  [24, 2],
  [27, 3],
  [29.7, 4],
  [32.35, 5],
  [33.7, 5],
  [35.4, 6],
  [37.6, 7],
];
const placement = {
  contactTime: 32.35,
  releaseTime: 32.65,
  openTime: 33.55,
  supportHeight: 0.548583984375,
};
function armAngles(rig, t) {
  const end = armTimeline.findIndex(([time]) => time >= t);
  if (end <= 0) return rig.arm[end === 0 ? 0 : armTimeline.at(-1)[1]];
  const [ta, ia] = armTimeline[end - 1],
    [tb, ib] = armTimeline[end],
    w = ramp(t, ta, tb);
  return rig.arm[ia].map((a, j) => mix(a, rig.arm[ib][j], w));
}
function gait(distance, weight, diagonal, side, zBase) {
  const phase = (distance / 0.31 + diagonal) % 1;
  const swing = phase > 0.5;
  const u = swing ? (phase - 0.5) * 2 : phase * 2;
  const footX = 0.0775 * (swing ? 2 * ease(u) - 1 : 1 - 2 * u) - 0.0155;
  const footZ = 0.022 + (swing ? 0.067 * Math.sin(Math.PI * u) ** 2 : 0);
  const roll = 0.1 * side;
  const zLocal =
    (footZ - zBase - 0.0955 * side * Math.sin(roll)) / Math.cos(roll);
  const knee = -2 * Math.acos(Math.min(1, Math.hypot(footX, zLocal) / 0.426));
  const hip = Math.atan2(-footX, -zLocal) - knee / 2;
  return [roll, mix(0.8, hip, weight), mix(-1.5, knee, weight)];
}
function cylinder(radius, height, segments = 30) {
  const positions = [],
    normals = [],
    indices = [];
  for (let i = 0; i < segments; i++) {
    const a = (i * Math.PI * 2) / segments,
      b = ((i + 1) * Math.PI * 2) / segments;
    const ca = Math.cos(a),
      sa = Math.sin(a),
      cb = Math.cos(b),
      sb = Math.sin(b),
      j = positions.length / 3;
    const lo = -height / 2,
      hi = height / 2;
    positions.push(
      radius * ca,
      radius * sa,
      lo,
      radius * cb,
      radius * sb,
      lo,
      radius * cb,
      radius * sb,
      hi,
      radius * ca,
      radius * sa,
      hi,
      0,
      0,
      hi,
      radius * ca,
      radius * sa,
      hi,
      radius * cb,
      radius * sb,
      hi,
      0,
      0,
      lo,
      radius * cb,
      radius * sb,
      lo,
      radius * ca,
      radius * sa,
      lo,
    );
    normals.push(
      ca,
      sa,
      0,
      cb,
      sb,
      0,
      cb,
      sb,
      0,
      ca,
      sa,
      0,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      0,
      -1,
      0,
      0,
      -1,
      0,
      0,
      -1,
    );
    indices.push(
      j,
      j + 1,
      j + 2,
      j,
      j + 2,
      j + 3,
      j + 4,
      j + 5,
      j + 6,
      j + 7,
      j + 8,
      j + 9,
    );
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}
// Cross-section of a bored part. Separate faces give the machined rim a
// different normal from the bore while keeping the measured grasp diameter.
function turnedSection(profile, segments = 32) {
  const positions = [], normals = [], indices = [];
  for (let edge = 0; edge < profile.length; edge++) {
    const [r0, z0] = profile[edge];
    const [r1, z1] = profile[(edge + 1) % profile.length];
    const length = Math.hypot(r1 - r0, z1 - z0);
    const radial = (z1 - z0) / length, axial = (r0 - r1) / length;
    const base = positions.length / 3;
    for (let i = 0; i < segments; i++) {
      const theta = i * 2 * Math.PI / segments;
      const x = Math.cos(theta), y = Math.sin(theta);
      positions.push(r0 * x, r0 * y, z0, r1 * x, r1 * y, z1);
      normals.push(radial * x, radial * y, axial, radial * x, radial * y, axial);
      const a = base + 2 * i, b = base + 2 * ((i + 1) % segments);
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint16Array(indices) };
}

const disc = (() => {
  const positions = [0, 0, 0],
    normals = [0, 0, 1],
    indices = [];
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI * 2) / 48;
    positions.push(Math.cos(a), Math.sin(a), 0);
    normals.push(0, 0, 1);
    indices.push(0, i + 1, ((i + 1) % 48) + 1);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
})();
const makeItem = (mesh, hex) => ({
  mesh,
  transform: new Matrix4(),
  rgb: rgb(hex),
});

export function buildScene(meshes, rig) {
  const objects = [];
  for (const [surface, source] of Object.entries(meshes.room)) {
    const mesh = unpackMesh(source);
    if (retainRoomGeometry(surface, mesh)) objects.push({ ...makeItem(mesh, palette[surface]), surface });
  }
  const originalRoomCount = objects.length;
  finishFurniture(objects, makeItem);
  objects.push(...makeCartons(makeItem));
  shadeWorkshop(objects.slice(originalRoomCount));
  shadeWorkshop(objects, fixtureVisibility, .026);
  // Rubber feet and reflective collars identify the blocked section of aisle.
  const bollards = [];
  const bollardX = -1.08;
  for (const y of [-0.54, -0.99]) {
    for (const [radius, low, high, color] of [
      [0.132, 0, 0.045, "#363b44"],
      [0.075, 0.045, 0.31, "#f4a54c"],
      [0.075, 0.31, 0.365, "#fff1ca"],
      [0.075, 0.365, 0.405, "#f4a54c"],
      [0.075, 0.405, 0.46, "#fff1ca"],
      [0.075, 0.46, 0.49, "#f4a54c"],
    ]) {
      const item = makeItem(cylinder(radius, high - low, 24), color);
      item.surface = low === 0 ? "Black rubber" : color === "#fff1ca" ? "Reflective sleeve" : "Safety bollard polymer";
      item.transform.makeTranslation(bollardX, y, (low + high) / 2);
      objects.push(item);
    }
    bollards.push({ x: bollardX, y, radius: 0.132, height: 0.49 });
  }
  const geometry = Object.fromEntries(
    Object.entries(meshes.robot).map(([key, m]) => [key, unpackMesh(m)]),
  );
  const links = rig.body.map((b) => ({
    ...b,
    position: vector(b.p),
    orientation: rotation(b.q),
    axis: b.joint ? vector(b.joint.axis) : null,
    world: new Matrix4(),
  }));
  const robot = rig.geoms.map((g) => {
    const mesh = geometry[g.mesh];
    const parts = armSurfaceParts(g, mesh) ?? go2SurfaceParts(g, mesh) ??
      [{ mesh, color: palette[g.material], surface: g.material }];
    // Every finish on a rigid part follows the original joint transform.
    const transform = new Matrix4();
    for (const part of parts)
      objects.push({ mesh: part.mesh, rgb: rgb(part.color), surface: part.surface, transform });
    return { transform, body: g.body, offset: matrix(g.p, g.q) };
  });
  const part = makeItem(turnedSection([
    [0.0104, -0.0275], [0.0115, -0.0264], [0.0115, 0.0264],
    [0.0104, 0.0275], [0.0062, 0.0275], [0.0055, 0.0268],
    [0.0055, -0.0268], [0.0062, -0.0275],
  ]), "#b08756");
  part.surface = "Machined coupling";
  const band = makeItem(turnedSection([
    [0.0115, -0.008], [0.012, -0.0075], [0.012, 0.0075], [0.0115, 0.008],
  ]), "#373e3b");
  band.surface = "Identification band";
  // Each Go2 lower leg has a separately modelled black foot pad. Keep its
  // contact shading attached to that pad as the gait lifts it off the floor.
  const footShadows = links.flatMap((link, i) => {
    if (!link.name.endsWith("_calf")) return [];
    const pad = rig.geoms.find(g => g.body === i && g.mesh === 30);
    const shadow = makeItem(disc, "#1e2022");
    shadow.surface = "Contact shadow";
    return [{ link, center: vector(pad.p), shadow }];
  });
  const floorShadow = createFloorShadow(makeItem);
  objects.push(floorShadow.item, ...footShadows.map(foot => foot.shadow), part, band);
  const left = vector(rig.pad.p),
    right = vector(rig.otherPad.p);
  const pos = new Vector3(),
    qa = new Quaternion(),
    local = new Matrix4(),
    p2 = new Vector3();
  const delta = new Quaternion(),
    factor = new Vector3();
  const placed = new Matrix4();
  // A side grasp: cylinder axis follows the hand's X axis. Grip 7.6 mm above
  // its center, leaving the fingertips above the flat receiving surface.
  const graspOffset = new Matrix4().compose(
    new Vector3(0.0076, 0, 0),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
    units,
  );
  function pose(t) {
    const x = baseX(t),
      distance = routeDistance(x),
      { y, yaw } = aisleRoute(x);
    const weight = t < 29
      ? ramp(x, -3.28, -3.18) * (1 - ramp(x, 1.97, 2.2))
      : ramp(t, 35.8, 36.3) * (1 - ramp(t, 38.3, 38.8));
    const z =
      rig.baseZ +
      0.009 * weight * Math.sin((2 * Math.PI * distance) / 0.31) ** 2;
    const joints = {};
    for (const [leg, phase, side] of [
      ["FL", 0.5, 1],
      ["FR", 0, -1],
      ["RL", 0, 1],
      ["RR", 0.5, -1],
    ]) {
      const [roll, hip, knee] = gait(distance, weight, phase, side, z);
      joints[leg + "_hip_joint"] = roll;
      joints[leg + "_thigh_joint"] = hip;
      joints[leg + "_calf_joint"] = knee;
    }
    armAngles(rig, t).forEach((q, i) => (joints["joint" + (i + 1)] = q));
    for (let i = 1; i < links.length; i++) {
      const b = links[i];
      pos.copy(b.position);
      qa.copy(b.orientation);
      if (b.name === "base") {
        pos.set(x, y, z);
        qa.setFromAxisAngle(upAxis, yaw);
      } else if (b.joint)
        qa.multiply(delta.setFromAxisAngle(b.axis, joints[b.joint.name] || 0));
      if (i === rig.pad.b || i === rig.otherPad.b)
        pos.y +=
          Math.sign(pos.y) *
          0.013 *
          ramp(t, placement.releaseTime, placement.openTime);
      local.compose(pos, qa, units);
      b.world.multiplyMatrices(links[b.parent].world, local);
    }
    for (const { transform, body, offset } of robot)
      transform.multiplyMatrices(links[body].world, offset);
    if (t <= placement.releaseTime) {
      const hand = links[rig.pad.b].world;
      pos.copy(left).applyMatrix4(hand);
      pos.lerp(p2.copy(right).applyMatrix4(links[rig.otherPad.b].world), 0.5);
      qa.setFromRotationMatrix(hand);
      part.transform.compose(pos, qa, units).multiply(graspOffset);
    } else part.transform.copy(placed);
    band.transform.copy(part.transform);
    for (const { link, center, shadow } of footShadows) {
      pos.copy(center).applyMatrix4(link.world);
      const lift = ramp(pos.z, 0.022, 0.09);
      pos.z = 0.008;
      factor.set(0.037 + 0.016 * lift, 0.026 + 0.015 * lift, 1);
      shadow.transform.compose(pos, qa.setFromAxisAngle(upAxis, yaw), factor);
      shadow.opacity = mix(0.21, 0.02, lift);
    }
    floorShadow.update(t);
  }
  pose(placement.contactTime);
  placed.copy(part.transform);
  const projection = new Matrix4(),
    cameraWorld = new Matrix4(),
    view = new Matrix4();
  const eye = new Vector3(),
    target = new Vector3(),
    couplingScreen = new Vector3(),
    up = new Vector3(0, 0, 1);
  const cameraBack = new Vector3();
  function frame(t, aspect, orbit = 0) {
    pose(t);
    const x = baseX(t);
    const wide = Math.max(1 - ramp(t, 1.2, 4.2), ramp(t, 37.8, 39));
    const filmed = 1 - wide;
    const follow = ramp(t, 8.8, 13.6);
    const factory = ramp(t, 20.5, 27.4);
    const bothRooms = ease((aspect - 1.1) / 0.65);
    const overviewWidth = mix(3.5, 8.4, bothRooms);
    const overviewX = mix(x * 0.76 - 0.08, -0.35, bothRooms);
    // Leave the lab tripod still while the robot walks into and across frame.
    // The next camera move follows it past the door and settles on the fixture.
    const shot = (lab, door, fixture) => mix(lab, mix(door, fixture, factory), follow);
    const frameX = shot(-2.31, x + 0.13, x + mix(0.22, -0.10, bothRooms));
    const frameY = mix(-0.18, aisleRoute(x).y + 0.15, follow);
    const frameZ = shot(mix(0.45, 0.32, bothRooms), 0.47, 0.43);
    target.set(mix(overviewX, frameX, filmed), mix(0.12, frameY, filmed), mix(0.65, frameZ, filmed));
    const angle = mix(0.25, shot(-0.36, 0.46, 0.22), filmed) + orbit;
    const distance = mix(4, shot(2.82, 2.84, 3.08), filmed);
    const lift = mix(1.53, shot(0.69, 1.46, 1.12), filmed);
    const nominalDistance = Math.hypot(distance, lift);
    cameraBack.set(distance * Math.sin(angle), -distance * Math.cos(angle), lift).divideScalar(nominalDistance);
    // The camera always views the open front of the 8.2 m set. Back up
    // along its sightline if an orbit would put a set corner behind the lens.
    const endX = cameraBack.x < 0 ? -4.12 : 4.12;
    const nearestCorner = cameraBack.x * (endX - target.x) +
      cameraBack.y * (-1.37 - target.y) + cameraBack.z * (1.73 - target.z);
    const focusDistance = Math.max(nominalDistance, nearestCorner + 0.20);
    eye.copy(target).addScaledVector(cameraBack, focusDistance);
    cameraWorld.lookAt(eye, target, up).setPosition(eye);
    const filmedHeight = shot(1.35, 1.43, 1.18);
    const minimumWidth = shot(1.89 + 0.23 * Math.abs(orbit), 1.70, 1.65);
    const width = mix(overviewWidth, Math.max(minimumWidth, filmedHeight * aspect), filmed);
    const near = 0.15, far = 18;
    // Interpolate the camera-space homogeneous divisor. Keeping it equal to
    // one at the subject lets perspective emerge continuously from the plan view.
    const k = filmed / focusDistance, c = 1 - filmed;
    const depthScale = (2 * c + k * (far + near)) / (far - near);
    projection.set(
      2 / width, 0, 0, 0,
      0, 2 * aspect / width, 0, 0,
      0, 0, -depthScale, -c - near * (depthScale + k),
      0, 0, -k, c,
    );
    view.multiplyMatrices(projection, local.copy(cameraWorld).invert());
    couplingScreen.setFromMatrixPosition(part.transform).applyMatrix4(view);
    const couplingLabel = t < placement.contactTime ? "Carried coupling"
      : t < placement.openTime ? "Releasing coupling" : "Coupling on fixture";
    return { view, objects, couplingScreen, couplingLabel, tracking: filmed };
  }
  // Read-only snapshots allow CPU geometry checks without coupling the camera.
  function inspect(t) {
    pose(t);
    return {
      bollards,
      armAngles: armAngles(rig, t).slice(),
      partTransform: Array.from(part.transform.elements),
      linkTransforms: links.map((link) => Array.from(link.world.elements)),
      gripperOpening:
        0.013 * ramp(t, placement.releaseTime, placement.openTime),
      released: t > placement.releaseTime,
      supportHeight: placement.supportHeight,
    };
  }
  return { frame, inspect };
}
