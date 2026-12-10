// Compresses blender/tronix_drone.glb (exported by blender/build_drone.py) for the web.
//   node scripts/optimize-drone.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, dedup, prune, quantize, meshopt, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(new URL('../blender/tronix_drone.glb', import.meta.url).pathname);
await doc.transform(
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.75, error: 0.0005 }),
  dedup(), prune(), quantize(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
await io.write(new URL('../public/models/drone-quad.glb', import.meta.url).pathname, doc);
for (const n of doc.getRoot().listNodes()) console.log(n.getName(), n.getTranslation().map((v) => +v.toFixed(2)).join(','), n.getMesh()?.listPrimitives().map((p) => p.getMaterial()?.getName()).join('|'));
