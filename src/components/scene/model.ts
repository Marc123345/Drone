// The featured component: an original, illustrative 3D-printed FPV quadcopter, modelled by
// blender/build_drone.py and compressed by scripts/optimize-drone.mjs.
// glTF space, millimetres: x = left/right, y = up (ground at 0), z = toward the front.
// No real defense part or specification is depicted.

export const MODEL_URL = '/models/drone-quad.glb';

/** Millimetres → scene units (220 mm motor-to-motor ≈ 3.7 units). */
export const MODEL_SCALE = 0.017;

// Build-height range in root space; refined at load time from the printed meshes.
export const MODEL_MIN_Y = 0;
export const MODEL_MAX_Y = 1;

export type V3 = [number, number, number];

/** Motor / prop hub centres. */
export const ROTORS: Record<'FL' | 'FR' | 'BL' | 'BR', { x: number; z: number; dir: 1 | -1 }> = {
  FL: { x: 77.78, z: 77.78, dir: 1 },
  FR: { x: -77.78, z: 77.78, dir: -1 },
  BL: { x: 77.78, z: -77.78, dir: -1 },
  BR: { x: -77.78, z: -77.78, dir: 1 },
};
export const PROP_Y = 34;
export const PROP_R = 63.5;

/** Bought-in hardware: where it starts before assembly, where it goes in the exploded view, and when it fits. */
export type HardwarePart = { away: V3; explode: V3; delay: number };
export const HARDWARE: Record<string, HardwarePart> = {
  Screws_Hardware: { away: [0, -45, 0], explode: [0, -32, 0], delay: 0 },
  Flight_Controller_Stack: { away: [0, 150, 0], explode: [0, 52, 0], delay: 0.06 },
  Wires: { away: [0, 0, 0], explode: [0, 0, 0], delay: 0.06 },
  Motor_FL: { away: [0, 70, 0], explode: [22, 42, 22], delay: 0.14 },
  Motor_FR: { away: [0, 70, 0], explode: [-22, 42, 22], delay: 0.18 },
  Motor_BL: { away: [0, 70, 0], explode: [22, 42, -22], delay: 0.22 },
  Motor_BR: { away: [0, 70, 0], explode: [-22, 42, -22], delay: 0.26 },
  Camera: { away: [0, 0, 90], explode: [0, 0, 58], delay: 0.3 },
  Battery: { away: [0, 130, 0], explode: [0, 92, 0], delay: 0.38 },
  Antenna_Stub: { away: [0, 45, -60], explode: [0, 30, -42], delay: 0.44 },
  Prop_FL: { away: [0, 120, 0], explode: [30, 92, 30], delay: 0.5 },
  Prop_FR: { away: [0, 120, 0], explode: [-30, 92, 30], delay: 0.54 },
  Prop_BL: { away: [0, 120, 0], explode: [30, 92, -30], delay: 0.58 },
  Prop_BR: { away: [0, 120, 0], explode: [-30, 92, -30], delay: 0.62 },
};

export type Hotspot = {
  id: string;
  /** Hardware part it rides with (exploded view), or 'Body' for the printed frame. */
  part: string;
  pos: V3;
  title: string;
  body: string;
  side?: 'left';
};

export const HOTSPOTS: Hotspot[] = [
  { id: 'frame', part: 'Body', pos: [24, 31, 34], title: 'One-piece printed frame', body: 'Arms, camera cage and mounts printed as a single part. No plates, no joints to work loose.' },
  { id: 'lattice', part: 'Body', pos: [52, 14, 57], title: 'Lattice-filled arms', body: 'Hollow arms with an internal lattice and wiring channel: stiff where the loads run, light everywhere else.' },
  { id: 'cage', part: 'Body', side: 'left', pos: [-12, 31, 57], title: 'Printed camera cage', body: 'Protects the FPV camera in a hard landing, printed with the frame.' },
  { id: 'pads', part: 'Body', side: 'left', pos: [-77.8, 15, 93], title: 'Finish-machined motor pads', body: 'Printed, then machined flat so every motor sits true.' },
];

export const EXPLODED_SPOTS: Hotspot[] = [
  { id: 'x-frame', part: 'Body', side: 'left', pos: [-62, 12, 62], title: 'Printed titanium frame', body: '' },
  { id: 'x-motor', part: 'Motor_BR', pos: [-78, 26, -78], title: 'Brushless motors', body: '' },
  { id: 'x-prop', part: 'Prop_BL', pos: [120, 34, -78], title: 'Propellers', body: '' },
  { id: 'x-battery', part: 'Battery', pos: [18, 52, -20], title: 'Battery', body: '' },
  { id: 'x-fc', part: 'Flight_Controller_Stack', side: 'left', pos: [-14, 16, 0], title: 'Flight controller', body: '' },
];
