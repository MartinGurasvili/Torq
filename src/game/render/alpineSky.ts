import { Color, Mesh, ShaderMaterial, SphereGeometry, Vector3, BackSide, type Camera, type Scene } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { exp, float, Fn, If, Loop, max, mix, mx_noise_float, positionLocal, smoothstep, uniform, vec3 } from "three/tsl";

// A finite cloud slab above the horizon. Equal-height samples avoid burning
// through the whole ray budget in empty air, especially near the horizon.
export function alpineSky(scene: Scene, low: boolean, legacy: boolean) {
  const horizon = uniform(new Color());
  const zenith = uniform(new Color());
  const light = uniform(new Color());
  const sun = uniform(new Vector3(0, 1, 0));
  const night = uniform(0);
  const wind = uniform(0);
  const budget = uniform(low ? 5 : 10);
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false, toneMapped: false });
  material.colorNode = Fn(() => {
    const ray = positionLocal.normalize();
    const elevation = ray.y;
    const forward = ray.dot(sun).max(0);
    const sky = mix(horizon, zenith, smoothstep(-0.035, 0.8, elevation).pow(0.52)).toVar();
    sky.addAssign(light.mul(forward.pow(16).mul(0.26).add(smoothstep(0.9997, 0.99994, forward).mul(1.6))).mul(night.oneMinus()));
    If(elevation.greaterThan(0.018), () => {
      const step = float(0.73).div(budget);
      const cloud = vec3(0).toVar();
      const transmission = float(1).toVar();
      Loop({ start: 0, end: 10, type: "int", condition: "<" }, ({ i }) => {
        If(float(i).lessThan(budget).and(transmission.greaterThan(0.025)), () => {
          const height = float(i).add(0.5).mul(step);
          const p = ray.mul(height.add(0.84).div(max(elevation, 0.055)))
            .mul(vec3(0.92, 1.65, 0.92)).add(vec3(wind, 2.4, wind.mul(0.31)));
          const base = mx_noise_float(p);
          const detail = mx_noise_float(p.mul(2.8));
          const density = smoothstep(0.03, 0.53, base.add(detail.mul(0.23))
            .sub(height.sub(0.37).abs().mul(0.43)));
          const alpha = exp(density.mul(step).mul(-8)).oneMinus();
          const shade = smoothstep(-0.2, 0.75, height.add(forward.mul(0.25)).sub(density.mul(0.28)));
          const color = mix(zenith.mul(0.51).add(horizon.mul(0.26)), light, shade.mul(float(1).sub(night.mul(0.8))));
          cloud.addAssign(color.mul(transmission).mul(alpha));
          transmission.mulAssign(alpha.oneMinus());
        });
      });
      sky.assign(mix(sky, sky.mul(transmission).add(cloud), smoothstep(0.019, 0.15, elevation)));
    });
    return sky;
  })();
  const fallback = legacy ? new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: Object.fromEntries(Object.entries({ horizon, zenith, light, sun, night, wind, budget })
      .map(([name, node]) => [name, { value: node.value }])),
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 horizon, zenith, light, sun;
      uniform float night, wind, budget;
      float hash(vec3 p) {
        p = fract(p*.3183099+vec3(.11,.47,.74))*17.;
        return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
      }
      float noise(vec3 p) {
        vec3 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
           mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
           mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
           mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.;
      }
      void main() {
        vec3 ray=normalize(direction);
        float s=max(0.,dot(ray,sun)), y=ray.y;
        vec3 sky=mix(horizon,zenith,pow(smoothstep(-.035,.8,y),.52));
        sky+=light*(pow(s,16.)*.26+smoothstep(.9997,.99994,s)*1.6)*(1.-night);
        if (y>.018) {
          float stepSize=.73/budget, transmission=1.;
          vec3 cloud=vec3(0);
          for(int i=0;i<10;i++) {
            if(float(i)>=budget || transmission<.025) break;
            float h=(float(i)+.5)*stepSize;
            vec3 p=ray*((h+.84)/max(y,.055))*vec3(.92,1.65,.92)+vec3(wind,2.4,wind*.31);
            float d=smoothstep(.03,.53,noise(p)+noise(p*2.8)*.23-abs(h-.37)*.43);
            float alpha=1.-exp(-d*stepSize*8.);
            vec3 c=mix(zenith*.51+horizon*.26,light,smoothstep(-.2,.75,h+s*.25-d*.28)*(1.-night*.8));
            cloud+=c*alpha*transmission;
            transmission*=1.-alpha;
          }
          sky=mix(sky,sky*transmission+cloud,smoothstep(.019,.15,y));
        }
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  }) : null;
  const mesh = new Mesh(new SphereGeometry(1050, 32, 18), fallback ?? material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  scene.add(mesh);
  const warm = new Color(0xe6a28d), cold = new Color(0x263e62);
  const dusk = new Color(0x334f7d), midnight = new Color(0x071325);
  const sunlight = new Color(0xffbf89);
  return {
    update(camera: Camera, direction: Vector3, sunset: number, darkness: number, dt: number, low: boolean) {
      mesh.position.copy(camera.position);
      sun.value.copy(direction);
      night.value = darkness;
      wind.value += dt * 0.018;
      budget.value = low ? 5 : 10;
      if (fallback) {
        fallback.uniforms.night!.value = night.value;
        fallback.uniforms.wind!.value = wind.value;
        fallback.uniforms.budget!.value = budget.value;
      }
      horizon.value.setHex(0xbdd8e9).lerp(warm, sunset).lerp(cold, darkness);
      zenith.value.setHex(0x477eae).lerp(dusk, sunset).lerp(midnight, darkness);
      light.value.setHex(0xfff0d7).lerp(sunlight, sunset);
    },
    dispose() {
      scene.remove(mesh);
      mesh.geometry.dispose();
      fallback?.dispose();
      material.dispose();
    },
  };
}
