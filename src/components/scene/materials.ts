import * as THREE from 'three';
import { MODEL_MAX_Y, MODEL_MIN_Y } from './state';

const NOISE = /* glsl */ `
float t3Hash(vec3 p){p=fract(p*.3183099+vec3(.71,.113,.419));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float t3Noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(t3Hash(i),t3Hash(i+vec3(1,0,0)),f.x),mix(t3Hash(i+vec3(0,1,0)),t3Hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(t3Hash(i+vec3(0,0,1)),t3Hash(i+vec3(1,0,1)),f.x),mix(t3Hash(i+vec3(0,1,1)),t3Hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;

/** Uniforms shared by every printed part (solid + ghost), so one update drives all meshes. */
export function createSharedUniforms() {
  return {
    uRootInv: { value: new THREE.Matrix4() },
    uReveal: { value: 0 },
    uBuild: { value: 1 },
    uLayers: { value: 0 },
    uGhost: { value: 1 },
    uSlice: { value: 0 },
    uTime: { value: 0 },
    uMinY: { value: MODEL_MIN_Y },
    uMaxY: { value: MODEL_MAX_Y },
    uLayerCount: { value: 140 },
    uScan: { value: new THREE.Vector3(0, -9, 0) }, // laser melt-pool position (model space)
    uBump: { value: 0.16 },
    uHot: { value: new THREE.Color('#ff5722').convertSRGBToLinear().multiplyScalar(5.5) },
  };
}
export type SharedUniforms = ReturnType<typeof createSharedUniforms>;

/**
 * Physically based titanium with three extra behaviours injected into three's own
 * MeshPhysicalMaterial shader:
 *  - uReveal: a noisy sweep that dissolves the part in/out with a hot leading edge
 *  - uBuild:  a clipping plane that forms the part layer by layer from the build plate
 *  - uLayers: visible layer lines + powder-grain roughness, as printed
 * Interior back faces read as a molten / sectioned surface in Signal Orange.
 */
export function createSolidMaterial(u: SharedUniforms) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#b9bdc2'),
    metalness: 1,
    roughness: 0.3,
    clearcoat: 0.05,
    side: THREE.DoubleSide,
    envMapIntensity: 1,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uRootInv;\nvarying vec3 vRoot;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvRoot=(uRootInv*modelMatrix*vec4(transformed,1.)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uReveal,uBuild,uLayers,uMinY,uMaxY,uLayerCount,uTime,uBump;uniform vec3 uHot,uScan;varying vec3 vRoot;
${NOISE}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
float h=(vRoot.y-uMinY)/(uMaxY-uMinY);
float sweep=h*.82+t3Noise(vRoot*3.1)*.18;
float rv=uReveal*1.12-.06;
if(sweep>rv) discard;
if(h>uBuild) discard;
float revealEdge=1.-smoothstep(0.,.03,rv-sweep);
revealEdge*=step(.001,uReveal)*step(uReveal,.999);
float buildEdge=(1.-smoothstep(0.,.012,uBuild-h))*step(uBuild,.999);
float grain=t3Noise(vRoot*90.)*.6+t3Noise(vRoot*23.)*.4;
float layerLine=smoothstep(.28,.5,abs(fract(h*uLayerCount)-.5));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor+(grain-.5)*.14+layerLine*.22*uLayers,.04,1.);
diffuseColor.rgb*=(.95+.06*grain)*(1.-.16*layerLine*uLayers);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{ // As-printed surface relief: powder grain + faint layer stepping, as a derivative bump.
  float bh=t3Noise(vRoot*150.)*.55+t3Noise(vRoot*52.)*.45+.22*abs(fract(h*uLayerCount*.5)-.5);
  float fade=1.-smoothstep(.35,.95,length(fwidth(vRoot*150.)));
  vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition);
  float bx=dFdx(bh),by=dFdy(bh);
  vec3 r1=cross(dpy,normal),r2=cross(normal,dpx);
  float det=dot(dpx,r1);
  vec3 grad=sign(det)*(bx*r1+by*r2);
  vec3 bumped=normalize(abs(det)*normal-grad*uBump);
  normal=normalize(mix(normal,bumped,fade*step(1e-9,abs(det))));
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float back=gl_FrontFacing?0.:1.;
float molten=back*exp(-max(uBuild-h,0.)*28.)*step(uBuild,.999);
vec2 dScan=vRoot.xz-uScan.xz;
float pool=buildEdge*exp(-dot(dScan,dScan)*70.);
totalEmissiveRadiance+=uHot*(revealEdge*.9+buildEdge*.45+pool*5.+molten*.55);
totalEmissiveRadiance+=vec3(1.,.85,.6)*pool*6.;
if(back>.5){diffuseColor.rgb=vec3(.95,.24,.08);totalEmissiveRadiance+=uHot*.04;}`,
      );
  };
  m.customProgramCacheKey = () => 't3-solid';
  return m;
}

/** Hardware (bushings, fasteners) — plain PBR, no build effects. */
export function createHardwareMaterials() {
  return {
    bushing: new THREE.MeshPhysicalMaterial({ color: '#8f8a80', metalness: 1, roughness: 0.22, envMapIntensity: 1.2 }),
    fastener: new THREE.MeshPhysicalMaterial({ color: '#2a2d30', metalness: 0.9, roughness: 0.42, envMapIntensity: 1 }),
  };
}

/** The digital model: a translucent blueprint hologram with iso-lines and slicing contours. */
export function createGhostMaterial(u: SharedUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
uniform mat4 uRootInv;varying vec3 vRoot;varying vec3 vN;varying vec3 vV;
void main(){vec4 w=modelMatrix*vec4(position,1.);vRoot=(uRootInv*w).xyz;
vN=normalize(normalMatrix*normal);vec4 mv=viewMatrix*w;vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: /* glsl */ `
uniform float uGhost,uSlice,uBuild,uMinY,uMaxY,uTime;uniform vec3 uHot;varying vec3 vRoot;varying vec3 vN;varying vec3 vV;
float line(float x,float w){float d=abs(fract(x-.5)-.5)/max(fwidth(x),1e-4);return 1.-min(d/w,1.);}
void main(){
  if(uGhost<.002) discard;
  float h=(vRoot.y-uMinY)/(uMaxY-uMinY);
  if(h<uBuild-.004) discard; // below the build front the real metal takes over
  float rim=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.2);
  vec3 g=vRoot*5.;
  float grid=max(max(line(g.x,1.),line(g.y,1.)),line(g.z,1.));
  float slices=line(h*64.,1.2)*uSlice;
  float scan=exp(-abs(h-uBuild)*90.)*step(uBuild,.999)*uSlice;
  vec3 ti=vec3(.42,.47,.52);
  vec3 c=ti*(.025+rim*.6+grid*.2)+vec3(.6,.65,.7)*slices*.45+uHot*.12*scan;
  gl_FragColor=vec4(c*uGhost,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** Build plate: precision grid with radial fade. */
export function createPlateMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uHot: { value: new THREE.Color('#ff5722').convertSRGBToLinear() } },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv;varying vec3 vP;void main(){vUv=uv;vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float uOpacity;uniform vec3 uHot;varying vec2 vUv;varying vec3 vP;
float line(float x,float w){float d=abs(fract(x-.5)-.5)/max(fwidth(x),1e-4);return 1.-min(d/w,1.);}
void main(){if(uOpacity<.002)discard;vec2 p=vP.xy;
float minor=max(line(p.x*4.,1.),line(p.y*4.,1.));float major=max(line(p.x,1.2),line(p.y,1.2));
float fade=1.-smoothstep(1.2,3.6,length(p));
float cross=(1.-smoothstep(0.,.012,abs(p.y)))*step(abs(p.x),.25)+(1.-smoothstep(0.,.012,abs(p.x)))*step(abs(p.y),.25);
vec3 c=vec3(.55,.6,.65)*(minor*.18+major*.42)+uHot*cross*.8;
gl_FragColor=vec4(c,(minor*.25+major*.5+cross)*fade*uOpacity);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
}

/** Full-screen backdrop: precision-lit falloff instead of a flat void. */
export function createBackdropMaterial() {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uCenter: { value: new THREE.Vector2(0.62, 0.52) },
      uAspect: { value: 1 },
      uMap: { value: null as THREE.Texture | null },
      uImgAspect: { value: 16 / 9 },
      uMix: { value: 0 },
      uStrength: { value: 0.6 },
    },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}`,
    fragmentShader: `uniform vec2 uCenter;uniform float uAspect;uniform sampler2D uMap;uniform float uImgAspect;uniform float uMix;uniform float uStrength;varying vec2 vUv;
void main(){vec2 d=vUv-uCenter;d.x*=uAspect;float r=length(d);
vec3 core=vec3(.085,.096,.108);vec3 edge=vec3(.031,.039,.047);
vec3 c=pow(max(mix(core,edge,smoothstep(.0,.85,r)),0.),vec3(2.2)); // authored in sRGB, output linear
// Photo backdrop, scaled to cover the viewport like CSS background-size: cover.
vec2 uv=vUv-.5;
if(uAspect>uImgAspect) uv.y*=uImgAspect/uAspect; else uv.x*=uAspect/uImgAspect;
vec3 img=texture2D(uMap,uv+.5).rgb*uStrength;
c=mix(c,img,uMix);
float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
c+=(n-.5)*.002;
gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`,
  });
}
