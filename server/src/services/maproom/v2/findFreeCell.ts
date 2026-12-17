import { MapRoom2, Terrain } from "../../../enums/MapRoom.js";
import { generateNoise, getTerrainHeight } from "./generateMap.js";

export type MapPosition = { x: number; y: number };

const { WIDTH, HEIGHT } = MapRoom2;
const FIRST_FLINGER_RANGE = 4;

const wrap = (value: number, size: number) => (value + size) % size;
const indexOf = (x: number, y: number) => wrap(y, HEIGHT) * WIDTH + wrap(x, WIDTH);

/** Finds the closest valid land tile on the same wrapping hex grid the client uses. */
export const findFreeCell = (worldid: string, occupied: MapPosition[], neighbours: MapPosition[]) => {
  const noise = generateNoise(worldid);
  const blocked = new Set(occupied.map(({ x, y }) => indexOf(x, y)));
  blocked.add(0); // Reserved for tribe conquest.

  const homes = new Set(neighbours.map(({ x, y }) => indexOf(x, y)));
  const anchors = neighbours.map(({ x, y }) => {
    const axialY = y - Math.floor(x / 2);
    let nearby = 0;
    for (let dx = -FIRST_FLINGER_RANGE; dx <= FIRST_FLINGER_RANGE; dx++) {
      const minY = Math.max(-FIRST_FLINGER_RANGE, -dx - FIRST_FLINGER_RANGE);
      const maxY = Math.min(FIRST_FLINGER_RANGE, -dx + FIRST_FLINGER_RANGE);
      for (let dy = minY; dy <= maxY; dy++) {
        if (homes.has(indexOf(x + dx, axialY + dy + Math.floor((x + dx) / 2)))) nearby++;
      }
    }
    return { index: indexOf(x, y), nearby };
  });
  // For equally close sites, start from the yards with more neighbours in flinger range.
  anchors.sort((a, b) => b.nearby - a.nearby);

  const queue = anchors.length > 0
    ? [...new Set(anchors.map(({ index }) => index))]
    : [indexOf(Math.floor(WIDTH / 2), Math.floor(HEIGHT / 2))];
  const visited = new Uint8Array(WIDTH * HEIGHT);
  for (const index of queue) visited[index] = 1;

  const enqueue = (x: number, y: number) => {
    const index = indexOf(x, y);
    if (visited[index]) return;
    visited[index] = 1;
    queue.push(index);
  };

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor];
    const x = index % WIDTH;
    const y = Math.floor(index / WIDTH);
    if (!blocked.has(index)) {
      const terrainHeight = getTerrainHeight(noise, x, y);
      if (terrainHeight > Terrain.WATER3) return { x, y, terrainHeight };
    }

    const diagonal = (x & 1) === 0 ? y - 1 : y + 1;
    enqueue(x, y - 1);
    enqueue(x, y + 1);
    enqueue(x - 1, y);
    enqueue(x - 1, diagonal);
    enqueue(x + 1, y);
    enqueue(x + 1, diagonal);
  }

  return null;
};
