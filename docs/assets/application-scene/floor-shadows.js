// The static room and animated robot were ray-projected from the same finite
// emitters. Moving masks store only light that reaches the empty floor.
import {floor, frames, masks, roomShadow} from "./floor-visibility.js";

function decodeBlock(encoded, size) {
  const bytes = atob(encoded);
  const pixels = new Uint8Array(size);
  let source = 0, target = 0;
  function length(run) {
    if (run === 15) {
      let extra;
      do {
        extra = bytes.charCodeAt(source++);
        run += extra;
      } while (extra === 255);
    }
    return run;
  }
  // Independent LZ4 blocks, with a bounded chain of local frame differences.
  while (source < bytes.length) {
    const token = bytes.charCodeAt(source++);
    const literals = length(token >> 4);
    for (let i = 0; i < literals; i++) pixels[target++] = bytes.charCodeAt(source++);
    if (source === bytes.length) break;
    const offset = bytes.charCodeAt(source++) + 256 * bytes.charCodeAt(source++);
    const count = 4 + length(token & 15);
    for (let i = 0; i < count; i++, target++) pixels[target] = pixels[target - offset];
  }
  return pixels;
}

export function createFloorShadow(makeItem) {
  const background = decodeBlock(roomShadow, floor.width * floor.height);
  const shadowMask = {width: floor.width, height: floor.height, pixels: background.slice(), revision: 0};
  const item = makeItem({
    positions: new Float32Array([0,0,0, 1,0,0, 1,1,0, 0,1,0]),
    normals: new Float32Array([0,0,1, 0,0,1, 0,0,1, 0,0,1]),
    indices: new Uint16Array([0,1,2, 0,2,3]),
    shadowMask,
  }, "#000000");
  item.surface = "Projected shadow";
  item.opacity = .99;
  item.transform.makeScale(floor.pitch * floor.width, floor.pitch * floor.height, 1)
    .setPosition(floor.x, floor.y, .0035);

  const recent = new Map();
  function framePixels(index) {
    if (recent.has(index)) return recent.get(index);
    const [, , w, h, block, delta] = frames[index];
    const pixels = decodeBlock(masks[block], w*h);
    if (delta) {
      const previous = framePixels(index-1);
      for (let i = 0; i < pixels.length; i++) pixels[i] += previous[i];
    }
    recent.set(index, pixels);
    if (recent.size > 8) recent.delete(recent.keys().next().value);
    return pixels;
  }
  function accumulate(index, weight) {
    if (!weight) return;
    const [left, bottom, width, height] = frames[index];
    const frame = framePixels(index);
    for (let y = 0; y < height; y++) {
      let src = y * width;
      let dst = (bottom+y)*floor.width + left;
      for (let x = 0; x < width; x++) shadowMask.pixels[dst++] += Math.round(frame[src++] * weight);
    }
  }
  let lastTime = -1;
  function update(seconds) {
    const time = Math.max(0, Math.min(frames.length-1, seconds * floor.hz));
    if (time === lastTime) return;
    const first = Math.floor(time), blend = time-first;
    shadowMask.pixels.set(background);
    accumulate(first, 1-blend);
    if (blend) accumulate(first+1, blend);
    shadowMask.revision++;
    lastTime = time;
  }
  return {item, update};
}
