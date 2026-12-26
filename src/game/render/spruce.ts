import * as THREE from "three";

// Compile one cutout from layered branch fans, not a triangle per needle.
// The same canopy fits the physical fir model and distant treeline cards.
export function spruceMaterial() {
  const atlas = document.createElement("canvas");
  atlas.width = 512;
  atlas.height = 1024;
  const ink = atlas.getContext("2d")!;
  let seed = 327;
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
  for (let row=66;row>=0;row--) {
    const t=row/66, y=11+t*890;
    for (const side of [-1,1]) {
      const spread=(12 + t**0.72 * 205)*(0.45+r()*0.6);
      const drop=12+spread*(0.27+r()*0.31);
      const lift=r()*36;
      const snow=r()>0.29;
      for (let i=0;i<37;i++) {
        const k=i/36, x=256+side*spread*k;
        const z=y+drop*k**0.7-lift*k**4;
        const len=(1-k*0.72)*(0.23+t**0.5)*(26+r()*48);
        stroke(x,z,x+side*len*0.44,z+len,4+r()*8,r()<0.6?"#132729":"#1b3836");
        for (let j=0;j<5;j++) {
          const ty=z+r()*len;
          stroke(x,ty,x+side*(2+r()*15),ty+r()*24,1+r()*3,r()<0.45?"#38514b":"#254139");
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
