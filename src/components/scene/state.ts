// Mutable per-frame state shared between GSAP (DOM side) and the R3F scene.
// GSAP tweens these plain objects; useFrame reads them. No React re-renders per frame.

export type Vec3 = [number, number, number];

/** Camera + part state animated by the hero build timeline (GSAP). */
export const scroll = {
  camX: 0, camY: 0.5, camZ: 11.8,
  tX: -2.2, tY: 0.05, tZ: 0,
  yaw: -0.55, pitch: 0.18, roll: -0.08,
  reveal: 1, // 1 = solid metal visible, 0 = only the digital model
  ghost: 0, // blueprint hologram opacity
  slice: 0, // slicing contours on the hologram
  plate: 0, // build-plate grid
  build: 1, // 0..1 build height for layer formation
  layers: 0, // visible layer lines on the solid
  spin: 0, // auto turntable speed
};

/** Values driven by the load-in animation. */
export const intro = { reveal: 0, ghost: 1, dolly: 4 };

/** Pointer + drag inspection. */
export const input = { px: 0, py: 0, dragYaw: 0, dragPitch: 0, dragging: false, explode: 0 };

/** 0 = motor/fasteners away, 1 = fitted to the finished part. */
export const assembly = { fit: 0 };

/** Drone comes alive after assembly: props spin up (0..1) and it lifts into a hover (0..1). */
export const flight = { spin: 0, hover: 0 };

/** Camera push-in toward a point of interest (root space), e.g. the lattice cut-away. */
export const focus = { want: 0, amount: 0, x: 0, y: 0, z: 0 };

export const BUILD_LAYERS = 1430; // illustrative layer count for the readout

export { MODEL_MIN_Y, MODEL_MAX_Y } from './model';
