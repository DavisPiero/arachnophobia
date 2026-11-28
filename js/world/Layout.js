// Shared layout of the world. Every system reads positions from here so the cabin,
// forest, spiders, windows and audio all agree. Units are metres, +Y is up.
//
// Cabin interior: x from -4.5 to 4.5, z from -6 to 6 (9 x 12 m, was 6 x 8 until milestone 4). Floor at y = 0.
// The cabin stands on short posts, so the ground outside is at about y = -0.4.
//
//            north window (z = -6)
//          +-----------[ ]-----------+
//          |                         |
//          |                        [ ]  east window (x = +4.5)
//  west    [ ]                       |
//  window  |                         |
//  (x=-4.5)|                         |
//          |   ammo table            |
//          +----------------[door]---+   south wall (z = +4), door boarded shut
import * as THREE from 'three';
import { PLACEMENT } from './placement.js';   // what the placement tool (dev/place.html) moves

export const CABIN = {
  halfX: 4.5,          // interior half-width (x)
  halfZ: 6,            // interior half-depth (z)
  wallHeight: 3.0,     // interior wall height; ceiling at y = 3.0 (was 2.6; user wanted it a little taller)
  wallThickness: 0.16,
  floorY: 0,
  groundY: -0.4,       // outside ground level right next to the cabin
  eaveOverhang: 0.35,  // roof overhang beyond the outer walls
  ridgeY: 4.9,         // roof ridge height (ridge runs along z); keeps the old roof slope
};

// Window openings. `normal` points OUTWARD (from the cabin into the forest).
// center is the middle of the opening, on the INNER face of the wall; the wall (CABIN.wallThickness)
// runs outward from there, so the outer face is at center + normal * wallThickness.
export const WINDOWS = [
  { id: 'north', label: 'North', center: new THREE.Vector3(0, 1.6, -CABIN.halfZ), normal: new THREE.Vector3(0, 0, -1), width: 1.32, height: 1.2 },
  { id: 'east',  label: 'East',  center: new THREE.Vector3(CABIN.halfX, 1.6, -1.8), normal: new THREE.Vector3(1, 0, 0), width: 1.32, height: 1.2 },
  { id: 'west',  label: 'West',  center: new THREE.Vector3(-CABIN.halfX, 1.6, 2.1), normal: new THREE.Vector3(-1, 0, 0), width: 1.32, height: 1.2 },
];

// The door is boarded shut and cannot be opened (decor + a source of noises).
export const DOOR = { center: new THREE.Vector3(2.55, 1.0, CABIN.halfZ), width: 0.95, height: 2.0 };

// Ammunition table: a long table run along the south wall (session C), far from the north and east windows. Rounds and
// the bandages lie on it; you reload and bandage up here. x and length come from the placement tool.
// position is the floor point under the table centre. Table top at y = 0.8.
export const AMMO_TABLE = {
  position: new THREE.Vector3(PLACEMENT.table.x, 0, CABIN.halfZ - 0.4),
  size: { x: PLACEMENT.table.length, z: 0.7, h: 0.8 },
  interactRadius: 1.8,
};

// Hanging lantern: the main interior light.
export const LANTERN = { position: new THREE.Vector3(PLACEMENT.lantern.x, 2.3, PLACEMENT.lantern.z) };

// Second light: an oil lamp hanging from an iron bracket on the west wall, at the north end of the room
// (the far end from the table, which was the darkest corner). position = centre of the flame.
export const WALL_LAMP = { position: new THREE.Vector3(-CABIN.halfX + 0.34, 1.72, -3.75), wallNormal: new THREE.Vector3(1, 0, 0) };

// Furniture, placed against the walls. Corners are given as distances in from the inner wall faces,
// so the furniture follows the cabin if it is resized again.
export const FURNITURE = {
  cot:     { corner: 'nw', width: 0.8, length: 1.97 },                  // along the west wall, head at the north wall
  stove:   { corner: 'ne', inset: 0.55 },                               // pipe through the roof; firewood along the north wall
  shelves: { wall: 'east', z0: 2.4, z1: 3.9 },                          // south part of the east wall, jars and tins
  crates:  { corner: 'se' },
  rug:     { minX: -1.2, maxX: 1.2, minZ: -1.6, maxZ: 1.9 },            // under the lantern
  hooks:   { wall: 'west', z0: 3.3, z1: 4.1, y: 1.72 },                // coat hooks, rope and bag, south of the west window
};

// The stove (FURNITURE.stove, built in Cabin.js): its fire lights the room through the door on its west face.
// You feed it logs standing in front of it. position = floor under its middle; door = middle of the door.
export const STOVE = {
  position: new THREE.Vector3(CABIN.halfX - FURNITURE.stove.inset, 0, -CABIN.halfZ + FURNITURE.stove.inset),
  door: new THREE.Vector3(CABIN.halfX - FURNITURE.stove.inset - 0.27, 0.40, -CABIN.halfZ + FURNITURE.stove.inset),
  interactRadius: 1.9,   // from the door, on the floor
};

// The wood stack along the north wall, west of the stove: take one log at a time from here.
// Moved away from the stove (user: the two prompts were too close), east of the north window.
export const WOODPILE = { position: new THREE.Vector3(1.85, 0, -CABIN.halfZ + 0.3), interactRadius: 1.8 };

// The medical table: small, metal, on the south wall apart from the ammo table; the bandages lie on it.
export const MED_TABLE = { position: new THREE.Vector3(PLACEMENT.med.x, 0, CABIN.halfZ - 0.3), size: { x: 0.8, z: 0.5, h: 0.85 }, interactRadius: 1.5 };

// Ground height outside. Flat (CABIN.groundY) near the cabin, then each side has its own shape:
//  north: dense forest, ground rises gently away from the cabin
//  east:  open clearing, nearly flat, long sightline to a dead tree line at x ~ 32
//  west:  slope falling to a creek at x ~ -18, then rising again
//  south: forest, gentle rise (no window, only sounds come from here)
// Where you stand to rest on the cot (FURNITURE.cot: north-west corner, along the west wall): beside its middle.
export const BED = { position: new THREE.Vector3(-CABIN.halfX + 0.05 + 0.8 + 0.35, 0, -CABIN.halfZ + 0.08 + 1.97 / 2) };

// The wall clock: on the south wall, bigger since session B (was r 0.17 at x -1.65); look at it to see the time left.
export const WALL_CLOCK = { position: new THREE.Vector3(PLACEMENT.clock.x, PLACEMENT.clock.y, CABIN.halfZ - 0.03), radius: PLACEMENT.clock.radius };

// The crater (SURVIVAL.md): a basin ringed by cliffs you cannot climb. The cabin sits south of its centre.
// Inside ~45 m of the cabin the ground is exactly as it was (the window views and the spider routes depend on it);
// further out it rolls, rises toward the rim, and the cliffs stand at CRATER.radius from the centre.
export const CRATER = {
  x: 6, z: -14,          // centre of the basin
  radius: 150,           // to the foot of the cliffs
  walk: 143,             // how far from the centre you can walk (the scree at the cliff foot stops you)
  cliffHeight: 38,
};

// Places to find (SURVIVAL.md "The crater"). Visual for now: what they give comes with S2–S3.
export const PLACES = {
  sheds: [
    { x: 40, z: 50, rot: -0.7, kind: 'plank' },
    { x: -58, z: -52, rot: 2.3, kind: 'tin' },
    { x: 78, z: -62, rot: 0.4, kind: 'collapsed' },
  ],
  tower: { x: 82, z: -92, rot: -0.5 },                 // ranger watchtower on the north-east rise
  truck: { x: 24, z: 98, rot: 0.35 },                  // wrecked convoy truck on the south road
  lab: { x: 8, z: -128, rot: 0, w: 46, d: 28 },        // fenced facility, far north; the fence has a gap
  dens: [ { x: -74, z: 34, rot: 1.9 }, { x: 98, z: 12, rot: -1.6 } ],
  breach: { x: -140, z: -18, rot: Math.PI / 2 },       // a split in the west cliff: where they come from
  camp: { x: -34, z: 58, rot: 0.8 },                   // a hunter's camp: fire ring, torn tent
  falls: { z: -150 },                                  // the creek drops off the north cliff
  pond: { x: -30, z: 112, r: 13 },                     // the creek ends in a reedy pond in the south-west
};

// Worn paths and the old road (the ground shows them; no gameplay). Polylines of [x, z].
export const PATHS = [
  { w: 1.2, pts: [[2.55, 7.5], [3.5, 16], [8, 30], [16, 42], [36, 47]] },                     // cabin → plank shed
  { w: 1.0, pts: [[3.5, 16], [-6, 24], [-20, 40], [-32, 56]] },                                // → hunter's camp
  { w: 1.0, pts: [[-6, 24], [-12, 12], [-12, 9]] },                                            // → old shed
  { w: 3.4, pts: [[30, 150], [26, 120], [24, 98], [18, 70], [14, 46], [8, 30]] },             // the old road, from the south
  { w: 1.0, pts: [[16, -12], [13, -40], [6, -70], [8, -100], [8, -112]] },                     // north track to the lab
  { w: 0.9, pts: [[13, -40], [40, -60], [70, -78], [82, -90]] },                               // → watchtower
];

// Level pads under the places that stand on the ground (overhaul): within r the ground is flat at the height of the
// place's middle, then blends back over 7 m. Without them a shed on a slope floats on one side.
const PADS = [
  ...PLACES.sheds.map((s) => [s.x, s.z, 5]),
  [PLACES.truck.x, PLACES.truck.z, 6], [PLACES.camp.x, PLACES.camp.z, 6], [PLACES.tower.x, PLACES.tower.z, 5],
];
export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  for (const [px, pz, r] of PADS) {
    const d = Math.hypot(x - px, z - pz);
    if (d > r + 7) continue;
    const k = 1 - smooth(r, r + 7, d);
    h += (rawHeight(px, pz) - h) * k;
  }
  return h;
}
function rawHeight(x, z) {
  const r = Math.hypot(x, z);
  const nearFade = smooth(8, 12.5, r); // 0 at the cabin, 1 from 12.5 m out
  let h = 0;
  if (z < -8) h += Math.min(-8 - z, 110) * 0.07;
  if (x < -7.5) {
    const d = -7.5 - x; // metres beyond x = -7.5
    h -= Math.min(d, 10.5) * 0.25;
    if (d > 12.5) h += Math.min(d - 12.5, 60) * 0.18;
  }
  if (z > 9) h += Math.min(z - 9, 100) * 0.05;
  h += (Math.sin(x * 0.31 + 1.7) * Math.cos(z * 0.27 - 0.4) * 0.35 + Math.sin(x * 0.83 + z * 0.61) * 0.12);
  h += farTerrain(x, z) * smooth(45, 75, r);
  return CABIN.groundY + h * nearFade;
}

// Rolling ground out in the basin, the rises, and the cliffs (only felt beyond ~45 m from the cabin).
function farTerrain(x, z) {
  let h = Math.sin(x * 0.045 + 0.7) * Math.cos(z * 0.038 - 1.1) * 2.6
        + Math.sin(x * 0.11 - z * 0.07 + 2.0) * 0.9
        + Math.sin(x * 0.021 + z * 0.017) * 3.0;
  const hill = (cx, cz, rad, ht) => { const d = Math.hypot(x - cx, z - cz); return ht * Math.exp(-(d * d) / (rad * rad)); };
  h += hill(PLACES.tower.x, PLACES.tower.z, 28, 9);          // the watchtower's rise
  h += hill(-95, 70, 32, 6) + hill(110, 60, 26, 5) + hill(-60, -100, 30, 7);
  h -= hill(PLACES.pond.x, PLACES.pond.z, PLACES.pond.r * 1.3, 2.2); // the pond's hollow
  // flatten the lab's yard
  const lab = PLACES.lab, lx = Math.abs(x - lab.x) - lab.w / 2 - 6, lz = Math.abs(z - lab.z) - lab.d / 2 - 6;
  const inLab = 1 - smooth(0, 14, Math.max(lx, lz));
  h = h * (1 - inLab) + (Math.sin(lab.x * 0.045 + 0.7) * 2) * inLab;
  return h + cliff(x, z);
}

/** The cliff ring: 0 inside the basin, rising sharply at CRATER.radius to a broken plateau. */
export function cliff(x, z) {
  const dx = x - CRATER.x, dz = z - CRATER.z, d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
  const wob = Math.sin(a * 7 + 1.3) * 5 + Math.sin(a * 17 - 0.4) * 2.2 + Math.sin(a * 31 + 2.2) * 0.9;
  const R = CRATER.radius + wob;
  const scree = smooth(R - 14, R, d) * 5;                     // a talus slope at the foot
  const face = smooth(R - 1, R + 7, d);
  const steps = Math.sin(d * 0.9 + a * 3) * 1.2 + Math.sin(d * 2.3 - a * 5) * 0.5;
  const top = CRATER.cliffHeight * (0.85 + 0.15 * Math.sin(a * 5 + 0.5)) + Math.sin(a * 11) * 3;
  return scree + face * (top + steps * face);
}

/** How far you are past the walkable edge of the crater (>0 means push back). */
export function craterOverrun(x, z) { return Math.hypot(x - CRATER.x, z - CRATER.z) - CRATER.walk; }

// The creek runs north-south along x = CREEK_X in the west zone.
export const CREEK_X = -18;

// Roof surface height at a given x (ridge along z). Used by climbers walking on the roof.
export function roofHeight(x) {
  const outer = CABIN.halfX + CABIN.wallThickness + CABIN.eaveOverhang;
  const eaveY = CABIN.wallHeight + 0.2;
  const t = 1 - Math.min(1, Math.abs(x) / outer);
  return eaveY + t * (CABIN.ridgeY - eaveY);
}
export function roofNormal(x) {
  const outer = CABIN.halfX + CABIN.wallThickness + CABIN.eaveOverhang;
  const slope = (CABIN.ridgeY - (CABIN.wallHeight + 0.2)) / outer;
  return new THREE.Vector3(Math.sign(x || 1) * slope, 1, 0).normalize();
}

// Spider approach routes, one set per window. Each route is a list of ground points
// (x, z) from far away to the base of the outside wall under that window.
// The forest must keep these lanes clear of trees and rocks (about 1.2 m either side).
const WB = CABIN.halfX + 0.6, NB = CABIN.halfZ + 0.5; // route end: the ground at the foot of the outside wall
export const ROUTES = {
  north: [
    [[-14, -42], [-9, -30], [-6, -20], [-2.5, -13], [-0.6, -8.5], [0, -NB]],
    [[12, -40], [8, -28], [3.5, -18], [1.5, -10.5], [0.3, -NB]],
    [[-26, -18], [-15, -15], [-8, -10.5], [-1.5, -8], [-0.3, -NB]],
  ],
  east: [
    [[44, -2], [32, -1.8], [20, -1.8], [10, -1.8], [WB, -1.8]],
    [[40, -22], [28, -14], [16, -6.5], [8.5, -3], [WB, -2.2]],
    [[38, 16], [27, 9], [15, 3], [8, 0], [WB, -1.4]],
  ],
  west: [
    [[-30, 2], [-22, 2.5], [-16, 2.3], [-9, 2.1], [-WB, 2.1]],
    [[-26, 20], [-18, 14], [-12, 8.5], [-7.5, 3.6], [-WB, 2.5]],
    [[-24, -14], [-17, -9], [-11, -3], [-7.5, 0.6], [-WB, 1.7]],
  ],
};

// Where a few landmarks sit (the forest builder places them; spiders and eyes use them as cover).
export const LANDMARKS = {
  shed: { position: new THREE.Vector3(-12, 0, 9), rotationY: 0.5 },       // old shed, west zone
  deadTreeLineX: 32,                                                      // east zone
  fallenLogs: [ { x: -10.5, z: -3.5, rot: 0.3, len: 6 }, { x: -14, z: 5.5, rot: -0.6, len: 5 } ],
};

export function smooth(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
