import RAPIER from '@dimforge/rapier3d-compat';
import type { MeshData } from './track';

export function addTrimesh(world: RAPIER.World, m: MeshData, friction = 0.6): RAPIER.Collider {
  return world.createCollider(
    RAPIER.ColliderDesc.trimesh(new Float32Array(m.positions), new Uint32Array(m.indices)).setFriction(friction),
  );
}
