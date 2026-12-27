import * as THREE from "three";

// Compile one cutout from layered branch fans, not a triangle per needle.
// Full spruce, narrow fir and a thin, open larch share the same drawing.
const SPECIES = [
  { rows: 67, spread: 205, gap: 0, droop: 1, needles: ["#132729", "#1b3836", "#38514b", "#254139"], snow: 0.29 },
  { rows: 46, spread: 176, gap: 0.05, droop: 1.45, needles: ["#16261f", "#22392c", "#465c47", "#2d4836"], snow: 0.42 },
  { rows: 34, spread: 214, gap: 0.24, droop: 0.55, needles: ["#2b2f25", "#3d4231", "#66684c", "#4b5239"], snow: 0.5 },
] as const;

export function spruceMaterial(species = 0) {
  const { rows, spread: reach, gap, droop, needles, snow: bare } = SPECIES[species]!;
  const atlas = document.createElement("canvas");
  atlas.width = 512;
  atlas.height = 1024;
  const ink = atlas.getContext("2d")!;
  let seed = 327 + species * 911;
  const r = () => ((seed = (Math.imul(1664525,seed)+1013904223) >>> 0) / 4294967296);
  ink.fillStyle="#3c281d";
  ink.beginPath();
  ink.moveTo(244,1024); ink.lineTo(268,1024); ink.lineTo(256,0); ink.fill();
  ink.lineCap="round";
  const stroke = (x:number,y:number,a:number,b:number,size:number,paint:string) => {
    ink.strokeStyle=paint;
    ink.lineWidth=size;
    ink.beginPath(); ink.moveTo(x,y); ink.lineTo(a,b); ink.stroke();
  };
  for (let row=rows-1;row>=0;row--) {
    const t=row/(rows-1), y=11+t*890;
    for (const side of [-1,1]) {
      if (gap && r() < gap) continue;
      const spread=(12 + t**0.72 * reach)*(0.45+r()*0.6);
      const drop=12+spread*(0.27+r()*0.31)*droop;
      const lift=r()*36;
      const snow=r()>bare;
      for (let i=0;i<37;i++) {
        const k=i/36, x=256+side*spread*k;
        const z=y+drop*k**0.7-lift*k**4;
        const len=(1-k*0.72)*(0.23+t**0.5)*(26+r()*48);
        stroke(x,z,x+side*len*0.44,z+len,4+r()*8,r()<0.6?needles[0]:needles[1]);
        for (let j=0;j<5;j++) {
          const ty=z+r()*len;
          stroke(x,ty,x+side*(2+r()*15),ty+r()*24,1+r()*3,r()<0.45?needles[2]:needles[3]);
        }
        if(snow && i>3) {
          const width=3+r()*12;
          stroke(x,z,x+side*width,z+width*0.73,4+width*.78,"#92a9c6");
          stroke(x,z-4,x+side*width,z+width*.42,3+width*.63,r()<0.3?"#d2e2f4":"#f4fbff");
        }
      }
    }
  }
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy=4;
  return new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide,alphaTest:0.36});
}
