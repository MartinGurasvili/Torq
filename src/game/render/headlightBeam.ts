import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { normalView, positionGeometry, positionView, uniform } from "three/tsl";

export function headlightVolume(legacy = false, colorTint = 0xffe6bf) {
  const geometry = new THREE.CylinderGeometry(1, 0.045, 1, 20, 10, true);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, 0.5);
  const position = geometry.getAttribute("position");
  const color = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    color.set([1, 1, 1, THREE.MathUtils.smoothstep(z, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(z, 0.15, 1))], i * 4);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 4));
  const options = {
    color: colorTint, transparent: true, vertexColors: true, depthWrite: false, fog: false,
    toneMapped: false, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
  };
  const strength = uniform(0);
  const material = legacy ? new THREE.MeshBasicMaterial(options) : new MeshBasicNodeMaterial(options);
  // Fade where the view is tangent to the cone, so its boundary reads like
  // light scattered through air instead of the edge of a solid plastic shell.
  if (material instanceof MeshBasicNodeMaterial) {
    const density = positionGeometry.x.mul(7).add(positionGeometry.z.mul(19)).sin().mul(0.12).add(0.88);
    material.opacityNode = normalView.dot(positionView.normalize()).abs().pow(1.7).mul(strength).mul(density);
  } else {
    material.onBeforeCompile = shader => {
      shader.vertexShader = "varying vec3 beamNormal, beamView, beamLocal;\n" + shader.vertexShader.replace(
        "#include <project_vertex>", `#include <project_vertex>
          vec3 beamN = normal;
          #ifdef USE_INSTANCING
            mat3 beamM = mat3(instanceMatrix);
            beamN = beamM * (beamN / vec3(dot(beamM[0], beamM[0]), dot(beamM[1], beamM[1]), dot(beamM[2], beamM[2])));
          #endif
          beamNormal = normalMatrix * beamN; beamView = mvPosition.xyz; beamLocal = position;`);
      shader.fragmentShader = "varying vec3 beamNormal, beamView, beamLocal;\n" + shader.fragmentShader.replace(
        "#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= pow(abs(dot(normalize(beamNormal), normalize(beamView))), 1.7) * (0.88 + 0.12 * sin(beamLocal.x * 7. + beamLocal.z * 19.));");
    };
  }
  return {
    mesh(length: number, angle: number) {
      const mesh = new THREE.Mesh(geometry, material);
      const spread = Math.tan(angle) * length;
      mesh.scale.set(spread, spread * 0.56, length);
      mesh.renderOrder = 4;
      mesh.name = "headlight-cone";
      return mesh;
    },
    batch(count: number) {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.renderOrder = 4;
      return mesh;
    },
    setStrength(opacity: number) { strength.value = material.opacity = opacity; },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
