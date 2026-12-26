import * as THREE from "three";
import type { WorldView } from "@/contracts/sim";
import { roadPoint } from "./roadFrame";
import { villageAt } from "./routeDetail";
import { spruceMaterial } from "./spruce";
import { winterAt } from "./alpine";

const { smoothstep, euclideanModulo } = THREE.MathUtils;
function random(i: number) {
  const n = Math.sin(i * 71.945 + 3.18) * 48372.961;
  return n - Math.floor(n);
}

// Baked from Swiss elevation tiles. Project as a cylinder with a constant
// angular scale, leaving the real HDR visible above the silhouette.
function massif(map: THREE.Texture) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const cylinder = new THREE.CylinderGeometry(820,820,1020,192,1,true);
  const mountain = new THREE.Mesh(cylinder,new THREE.MeshBasicMaterial({
    map,side:THREE.BackSide,fog:false,alphaTest:0.4,
  }));
  mountain.rotation.y = 0.86;
  return mountain;
}

// One texture for soft lights and a compact flake core, following the
// three.js particle sprite example. Instanced quads also work on WebGPU.
function haloTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const halo = ctx.createRadialGradient(32,32,0,32,32,32);
  halo.addColorStop(0,"#ffffffff");
  halo.addColorStop(0.19,"#ffffffcc");
  halo.addColorStop(0.43,"#ffffff44");
  halo.addColorStop(1,"#ffffff00");
  ctx.fillStyle = halo;
  ctx.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(canvas);
}

export function winterScene(scene: THREE.Scene, phone: boolean, reduced: boolean, panorama: THREE.Texture) {
  const group = new THREE.Group();
  const mountains = massif(panorama);
  const forest = new THREE.InstancedMesh(new THREE.PlaneGeometry(), spruceMaterial(), phone ? 460 : 740);
  forest.receiveShadow = true;
  group.add(forest);
  const twilight = new THREE.Color(0xffc19e), midnight = new THREE.Color(0x405683);
  group.add(mountains);
  scene.add(group);
  const dummy = new THREE.Object3D();
  const halo = haloTexture();
  const flakes = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    map:halo, color:0xf2faff, transparent:true, depthWrite:false, fog:false,
  }), phone ? 740 : 1850);
  flakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flakes.frustumCulled = false;
  flakes.renderOrder = 6;
  group.add(flakes);
  // Shared by avalanches and tree impacts. Recycle the same draw call instead
  // of constructing a transparent box and a new material every frame.
  const midnightTint = new THREE.Color(0xabbfe0);
  const spray = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
    map: halo, transparent: true, depthWrite: false, opacity: 0.57,
  }), 192);
  spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  spray.frustumCulled = false;
  spray.renderOrder = 5;
  group.add(spray);
  const seeds = Array.from({length:flakes.count}, (_,i) => ({
    x:random(i+19)*34, z:random(i+1073)*34, y:random(i+3720)*19,
    size:0.026 + random(i+2000)**3*0.084, drift:random(i+542)*1.6+0.72,
  }));
  const lamp = new THREE.SpotLight(0xffe4b7, 0, 74, 0.44, 0.82, 1.35);
  const rim = new THREE.DirectionalLight(0xb0ccff, 0);
  group.add(lamp, lamp.target, rim, rim.target);
  const box = new THREE.BoxGeometry();
  const batches = [0x4a2920, 0x8a5335, 0xf3f8ff, 0x272830, 0xffce77, 0xffb144].map((color,index) => {
    const mat = new THREE.MeshStandardMaterial({color,roughness:0.84});
    if (index >= 4) mat.emissive.setHex(color);
    const mesh = new THREE.InstancedMesh(box, mat, 420);
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  });
  const drifts = new THREE.InstancedMesh(new THREE.SphereGeometry(1,10,6),batches[2]!.material, 332);
  drifts.receiveShadow = true;
  const glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({
    color:0xffac50, map:halo, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false,
    side:THREE.DoubleSide, forceSinglePass:true,
  }), 24);
  group.add(drifts, glows);
  const base = new THREE.Matrix4(), transform = new THREE.Matrix4();
  const fixture = (batch: THREE.InstancedMesh, x:number,y:number,z:number,w:number,h:number,d:number, pitch=0) => {
    if (batch.count >= batch.instanceMatrix.count) return;
    dummy.rotation.set(pitch,0,0);
    dummy.position.set(x,y,z);
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    batch.setMatrixAt(batch.count++, transform.multiplyMatrices(base,dummy.matrix));
  };
  const part = (id:number,x:number,y:number,z:number,w:number,h:number,d:number,pitch=0) =>
    fixture(batches[id]!,x,y,z,w,h,d,pitch);
  let previousWorld: WorldView | undefined;
  let sector = -1;
  let time = 0;
  function populate(world: WorldView, key: number) {
    sector = key;
    previousWorld = world;
    for (const mesh of [...batches,drifts,glows,forest]) mesh.count = 0;
    const start = key * 12 - 96;
    for (let metre = start; metre < start + 300; metre += 2) {
      const s = metre * 1000;
      const frame = roadPoint(world,s,0);
      const snow = winterAt(s).snow;
      const wall = -frame.wallSide;
      base.makeRotationY(frame.heading).setPosition(frame.x,frame.y,frame.z);
      for (const side of [-1,1]) {
        const width = side === wall ? 1.4 : 0.41;
        const bank = side === wall ? frame.corridorM : frame.halfWidthM + 0.35;
        const t = random(metre + side * 93);
        fixture(drifts, side * bank,-0.12,0,width*(0.74+t*0.37),0.25+(0.22+t)*snow*(side === wall ? 0.78 : 0.39),1.9+t);
      }
      if (metre % 4 === 0) {
        for (const side of [-1,1]) {
          const near = side === wall;
          if (near && (villageAt(s,frame.biome) || (s>200000 && s<280000))) continue;
          const branches = phone ? 1 : 2;
          for (let j=0; j<branches; j++) {
            const pick = metre + side * 233 + j * 109;
            const x = side * (near ? frame.corridorM + j*4.4 + random(pick) : frame.halfWidthM + 2 + random(pick)*3 + j*6);
            const floor = near ? j*2 - 0.9 : -6 - j*6;
            const height = (near ? 5 : 8) + random(pick+67)*9;
            const centre = new THREE.Vector3(x,floor+height/2,random(pick+2)*4-2).applyMatrix4(base);
            dummy.position.copy(centre);
            dummy.scale.set(height*(0.4+random(pick+3)*0.16),height,1);
            for (const yaw of [0.42, -0.92]) {
              dummy.rotation.set(0,frame.heading+yaw+random(pick+5)*0.49,0);
              dummy.updateMatrix();
              forest.setMatrixAt(forest.count++,dummy.matrix);
            }
          }
        }
      }
      if (metre % 26 === 0 && !(s > 201000 && s < 279000)) {
        const x = wall * (frame.corridorM - 0.19);
        part(3,x,2.63,0,0.105,5.4,0.105);
        part(3,x-wall*0.76,5.27,0,1.64,0.11,0.16);
        part(3,x-wall*1.5,5.2,0,0.7,0.18,0.36);
        part(4,x-wall*1.5,5.08,0,0.58,0.1,0.31);
        fixture(glows,x-wall*1.5,5,0,3.8,3.8,1);
      }
      if (metre % 12 !== 6 || !villageAt(s,frame.biome)) continue;
      const x = wall * (frame.corridorM + 2.6);
      const level = 5.5 + random(metre)*1.4;
      part(0,x,level/2-0.15,0,5,level+0.3,7.5);
      for (let j=0;j<13;j++) part(1,x-wall*2.51,0.28+j*level/13,0,0.09,level/14,7.5);
      for (let i=0;i<9;i++) part(1,x,level+i*0.23,0,5,0.24,7.55-i*0.83);
      for (const side of [-1,1]) {
        part(0,x,level+0.9,side*2.2,6.55,0.29,5.05,side*0.51);
        part(2,x,level+1.17,side*2.2,6.7,0.34,5.18,side*0.51);
        for (let j=0;j<10;j++) part(5,x-wall*3.3,level+1.8-j*0.25,side*(j*0.45+0.19),0.1,0.105,0.1);
        for (const y of [1.44,level-1.56]) {
          const face=x-wall*2.6, z=side*1.97;
          part(3,face,y,z,0.16,1.84,1.64);
          for (const col of [-1,1]) part(4,face-wall*0.1,y,z+col*0.37,0.04,1.56,0.63);
          part(0,face-wall*0.15,y+0.22,z,0.11,0.07,1.52);
          part(2,face-wall*0.14,y-0.88,z,0.36,0.115,1.84);
          part(4,x+side*1.27,y,-3.77,1.1,1.4,0.06);
        }
      }
      part(3,x+wall*1.5,level+2,1.44,0.63,3.1,0.69);
      part(0,x-wall*3,level-2.6,0,1.15,0.22,7.9);
      part(2,x-wall*3.52,level-1.49,0,0.18,0.14,7.9);
      for (let j=-10;j<=10;j++) part(1,x-wall*3.49,level-2,j*0.38,0.13,1.06,0.22);
    }
    for (const mesh of [...batches,drifts,glows,forest]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
  return {
    needles: forest.material,
    tyreSpray(rear: THREE.Object3D[], camera: THREE.Camera, station: number, speed: number, cover: number) {
      if (reduced || !cover || !speed) return 0;
      // Travel, not wall time, advances the spray so a paused frame stays still.
      const count = Math.round((phone ? 18 : 32) * cover * speed);
      dummy.quaternion.copy(camera.quaternion);
      for (const wheel of rear) {
        for (let i = 0; i < count; i++) {
          const seed = i + (wheel.position.x > 0 ? 127 : 0);
          const age = euclideanModulo(station / 4200 + random(seed + 29), 1);
          const kick = Math.sign(wheel.position.x) * (0.08 + age * (0.3 + random(seed) * 0.9));
          const lift = age * (1 - age) * (0.5 + random(seed + 91) * 2.3);
          dummy.position.set(kick, 0.12 + lift * speed, -0.23 - age * 4.2);
          wheel.localToWorld(dummy.position);
          const size = (0.09 + random(seed + 61) ** 2 * 0.68) * (1 - age ** 2);
          dummy.scale.set(size, size * 0.78, 1);
          dummy.updateMatrix();
          spray.setMatrixAt(spray.count++, dummy.matrix);
        }
      }
      spray.instanceMatrix.needsUpdate = true;
      return spray.count;
    },
    plume(point: ReturnType<typeof roadPoint>, width: number, height: number, depth: number,
      camera: THREE.PerspectiveCamera, impactAge?: number) {
      const impact = impactAge !== undefined;
      if (impact && (reduced || impactAge < 0 || impactAge >= 1)) return;
      const age = impactAge ?? 0;
      const size = impact ? (1 - age) * (0.5 + 2 * age) : 1;
      const n = impact ? 22 : 48;
      dummy.quaternion.copy(camera.quaternion);
      for (let i = 0; i < n && spray.count < spray.instanceMatrix.count; i++) {
        const x = (random(i+56)-0.5) * width;
        const z = (random(i+94)-0.5) * depth;
        const y = height * (0.05 + random(i+449) * (impact ? age : 0.64));
        const sway = Math.sin(time*2+i) * 0.24;
        dummy.position.set(point.x + Math.cos(point.heading)*x + Math.sin(point.heading)*z + sway,
          point.y + y, point.z - Math.sin(point.heading)*x + Math.cos(point.heading)*z);
        const d = height * size * (0.75 + 0.65 * random(i+73));
        dummy.scale.set(d, d * 0.77, 1);
        dummy.updateMatrix();
        spray.setMatrixAt(spray.count++, dummy.matrix);
      }
      spray.instanceMatrix.needsUpdate = true;
    },
    update(world:WorldView, station:number, camera:THREE.PerspectiveCamera, car:ReturnType<typeof roadPoint>, dt:number, speed:number) {
      spray.count = 0;
      const key = Math.floor(station / 12000);
      if (sector !== key || previousWorld !== world) populate(world,key);
      const {snow,night,sunset} = winterAt(station);
      spray.material.color.setHex(0xfcfaff).lerp(midnightTint, night);
      const p = camera.position;
      mountains.position.set(p.x,p.y+95,p.z);
      mountains.material.color.setHex(0xe5efff).lerp(twilight,sunset).lerp(midnight,night);
      const warmth = 0.25 + 0.75*sunset;
      batches[4]!.material.emissiveIntensity = warmth*2.5;
      batches[5]!.material.emissiveIntensity = warmth*5;
      glows.material.opacity = warmth;
      const aim = roadPoint(world,station+21000,0);
      lamp.position.set(car.x+Math.sin(car.heading)*2.2, car.y+1.18,car.z+Math.cos(car.heading)*2.2);
      lamp.target.position.set(aim.x,aim.y-0.52,aim.z);
      lamp.intensity = 15 + night*455;
      // Keep the dark tailgate legible against the headlight pool on snow.
      rim.position.set(car.x - Math.sin(car.heading + 0.48) * 7, car.y + 2.1,
        car.z - Math.cos(car.heading + 0.48) * 7);
      rim.target.position.set(car.x, car.y + 1, car.z);
      rim.intensity = 0.34 + 1.35 * night;
      if (!reduced) time += dt;
      flakes.count = Math.floor(seeds.length * snow * (reduced ? 0.22 : 1));
      flakes.material.opacity = 0.64 + night*0.28;
      dummy.quaternion.copy(camera.quaternion);
      for (let i=0; i<flakes.count; i++) {
        const f = seeds[i]!;
        const dx = euclideanModulo(f.x - p.x + time*0.91 + Math.sin(f.y+time)*0.43,34)-17;
        const dz = euclideanModulo(f.z - p.z + time*0.26,34)-17;
        const dy = euclideanModulo(f.y - p.y - time*f.drift,19)-9.5;
        dummy.position.set(p.x+dx,p.y+dy,p.z+dz);
        const r = f.size * smoothstep(dx*dx+dz*dz+dy*dy,0.4,5);
        dummy.scale.set(r,r*(reduced ? 1 : 1+speed*0.45),1);
        dummy.updateMatrix();
        flakes.setMatrixAt(i,dummy.matrix);
      }
      flakes.instanceMatrix.needsUpdate=true;
    },
    dispose() {
      scene.remove(group);
      forest.material.map?.dispose();
      forest.material.dispose();
      forest.geometry.dispose();
      forest.dispose();
      panorama.dispose();
      for (const obj of [...batches,glows,flakes,spray,drifts]) obj.dispose();
      for (const obj of [...batches,glows,flakes,spray,mountains]) obj.material.dispose();
      for (const obj of [drifts,glows,flakes,spray,mountains]) obj.geometry.dispose();
      halo.dispose();
      box.dispose();
      lamp.dispose();
      rim.dispose();
    },
  };
}