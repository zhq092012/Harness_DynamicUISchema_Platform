import {
  BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, SphereGeometry, Texture,
} from "three";

/** Original, low-poly civil airliner. Mesh coordinates are body FRD (+X nose, +Y right, +Z down). */
export function buildCivilAircraft(): Group {
  const group = new Group();
  const body = new MeshStandardMaterial({ color: "#e2ecf6", metalness: 0.16, roughness: 0.46 });
  const wings = new MeshStandardMaterial({ color: "#a6bdd4", metalness: 0.22, roughness: 0.56 });
  const accent = new MeshStandardMaterial({ color: "#247bc2", roughness: 0.48 });
  const glass = new MeshStandardMaterial({ color: "#132d46", metalness: 0.35, roughness: 0.28 });
  const fuselage = new Mesh(new SphereGeometry(1, 32, 20), body);
  fuselage.scale.set(4.75, 0.64, 0.62);
  group.add(fuselage);

  function surface(top: number[][], thickness: number, material = wings) {
    const vertices = [...top, ...top.map(([x, y, z]) => [x, y, z + thickness])];
    const triangles = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      triangles.push(side, side + 4, next + 4, side, next + 4, next);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(triangles.flatMap(i => vertices[i])), 3));
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  }

  for (const side of [-1, 1]) {
    const wing = surface([[1.75, 0.42, 0.07], [-1.00, 0.4, 0.07], [-2.2, 5.05, -0.4], [-1.8, 5.18, -0.42]], 0.12);
    wing.scale.y = side;
    const stabilizer = surface([[-2.65, 0.3, -0.02], [-4.08, 0.28, -0.02], [-4.48, 2.0, -0.19], [-4.13, 2.06, -0.2]], 0.08);
    stabilizer.scale.y = side;
    const engine = new Mesh(new CylinderGeometry(0.38, 0.27, 1.35, 20), body);
    engine.rotation.z = -Math.PI / 2;
    engine.position.set(0.16, 2.22 * side, 0.46);
    group.add(engine);
    const intake = new Mesh(new CylinderGeometry(0.32, 0.32, 0.035, 20), glass);
    intake.rotation.z = -Math.PI / 2;
    intake.position.set(0.84, 2.22 * side, 0.46);
    group.add(intake);
  }
  const tail = surface([[-2.28, 0.28, 0], [-4.04, 0.28, 0], [-4.35, 2.22, 0], [-3.83, 2.28, 0]], 0.12, accent);
  tail.rotation.x = -Math.PI / 2;
  const cockpit = new Mesh(new SphereGeometry(1, 20, 12), glass);
  cockpit.position.set(3.47, 0, -0.36);
  cockpit.scale.set(0.77, 0.45, 0.13);
  group.add(cockpit);
  return group;
}

export function disposeSceneObject(root: Object3D) {
  const seen = new Set<object>();
  root.traverse(child => {
    if (!(child instanceof Mesh)) return;
    if (!seen.has(child.geometry)) {
      child.geometry.dispose();
      seen.add(child.geometry);
    }
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (seen.has(material)) continue;
      seen.add(material);
      for (const resource of Object.values(material)) {
        if (!(resource instanceof Texture) || seen.has(resource)) continue;
        seen.add(resource);
        resource.source?.data?.close?.();
        resource.dispose();
      }
      material.dispose();
    }
  });
}
