import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {DEFAULT_SPACE_CAMERA,surfaceHeight,validSpaceCamera,type SpaceCamera,type SpaceModel,type SpaceVector3} from '@/domain/space';

export function constrainSpaceCameraPan(camera:SpaceCamera):SpaceCamera|null {
 const {position,target}=camera;
 if(![...position,...target].every(value=>Number.isFinite(value)&&Math.abs(value)<=1_000_000))return null;
 const offset:SpaceVector3=[position[0]-target[0],position[1]-target[1],position[2]-target[2]];
 const distance=Math.hypot(...offset);
 if(distance<2-1e-8||distance>60+1e-8)return null;
 // 在距离极值处留出浮点舍入余量；平移时对相机和目标应用同一位移。
 const safeDistance=Math.min(60-1e-9,Math.max(2+1e-9,distance));
 const scale=safeDistance/distance;
 const bounded:SpaceCamera={position:[0,0,0],target:[0,0,0]};
 for(const axis of [0,1,2] as const){
  const delta=offset[axis]*scale;
  bounded.target[axis]=Math.max(-100-Math.min(0,delta),Math.min(100-Math.max(0,delta),target[axis]));
  bounded.position[axis]=bounded.target[axis]+delta;
 }
 return validSpaceCamera(bounded)?bounded:null;
}

export class SpaceAdapter {
 private scene=new T.Scene();private camera=new T.PerspectiveCamera(45,1,0.1,200);private renderer:T.WebGLRenderer;private controls:OrbitControls;private observer:ResizeObserver;private content=new T.Group();private suppressCameraChange=false;
 constructor(private host:HTMLElement, private onCameraChange?:(camera:SpaceCamera)=>void){
  this.renderer=new T.WebGLRenderer({antialias:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.setClearColor('#f6f7fc');host.append(this.renderer.domElement);this.renderer.domElement.setAttribute('aria-label','三维空间画布');this.renderer.domElement.setAttribute('role','img');
  this.camera.up.set(0,0,1);this.controls=new OrbitControls(this.camera,this.renderer.domElement);this.controls.minDistance=2;this.controls.maxDistance=60;this.controls.addEventListener('change',this.onControlsChange);
  this.scene.add(new T.AmbientLight(0xffffff,2));const light=new T.DirectionalLight(0xffffff,3);light.position.set(4,-5,10);this.scene.add(light);
  const grid=new T.GridHelper(20,20,0x959abb,0xdde0ee);grid.rotation.x=Math.PI/2;this.scene.add(grid);this.scene.add(new T.AxesHelper(10));this.scene.add(this.content);
  this.observer=new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.draw();});this.observer.observe(host);document.addEventListener('visibilitychange',this.draw);this.suppressCameraChange=true;this.camera.position.set(12,-15,11);this.controls.target.set(0,0,0);this.controls.update();this.suppressCameraChange=false;this.draw();
 }
 private draw=():void=>{if(!document.hidden)this.renderer.render(this.scene,this.camera);};
 private onControlsChange=():void=>{if(this.suppressCameraChange){this.draw();return;}const camera=this.getCamera();this.draw();this.onCameraChange?.(camera);};
 getCamera():SpaceCamera{
  const bounded:SpaceCamera=constrainSpaceCameraPan({position:[this.camera.position.x,this.camera.position.y,this.camera.position.z],target:[this.controls.target.x,this.controls.target.y,this.controls.target.z]})??{position:[...DEFAULT_SPACE_CAMERA.position],target:[...DEFAULT_SPACE_CAMERA.target]};
  this.camera.position.set(...bounded.position);this.controls.target.set(...bounded.target);
  return bounded;
 }
 setCamera(camera:SpaceCamera):void{this.suppressCameraChange=true;this.camera.position.set(...camera.position);this.controls.target.set(...camera.target);this.controls.update();this.draw();this.suppressCameraChange=false;}
 reset():void{this.suppressCameraChange=true;this.camera.position.set(12,-15,11);this.controls.target.set(0,0,0);this.controls.update();this.draw();this.suppressCameraChange=false;this.onCameraChange?.(this.getCamera());}
 view(axis:'x'|'y'|'z'):void{this.suppressCameraChange=true;this.camera.position.set(axis==='x'?18:0,axis==='y'?-18:0,axis==='z'?18:0.001);this.controls.target.set(0,0,0);this.controls.update();this.draw();this.suppressCameraChange=false;this.onCameraChange?.(this.getCamera());}
 private clear():void{this.content.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.Line){o.geometry.dispose();const materials=Array.isArray(o.material)?o.material:[o.material];materials.forEach(m=>m.dispose());}});this.content.clear();}
 render(model:SpaceModel):void{
  this.clear();let geometry:T.BufferGeometry;
  if(model.shape==='sphere')geometry=new T.SphereGeometry(model.size,40,24);
  else {geometry=new T.PlaneGeometry(8,8,48,48);const pos=geometry.getAttribute('position');for(let i=0;i<pos.count;i++)pos.setZ(i,surfaceHeight(model.shape,pos.getX(i),pos.getY(i),model.size));geometry.computeVertexNormals();}
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0x7370cb,transparent:true,opacity:0.55,side:T.DoubleSide,wireframe:model.wireframe}));this.content.add(mesh);
  const p=new T.Vector3(...model.point),dot=new T.Mesh(new T.SphereGeometry(0.12,16,12),new T.MeshBasicMaterial({color:0xbd365d}));dot.position.copy(p);this.content.add(dot);if(p.length()>1e-8)this.content.add(new T.ArrowHelper(p.clone().normalize(),new T.Vector3(),p.length(),0xbd365d,0.4,0.2));this.draw();
 }
 destroy():void{this.observer.disconnect();document.removeEventListener('visibilitychange',this.draw);this.controls.removeEventListener('change',this.onControlsChange);this.controls.dispose();this.clear();this.scene.traverse(o=>{if(o instanceof T.LineSegments){o.geometry.dispose();(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose());}});this.renderer.dispose();this.renderer.domElement.remove();}
}
