// Fog that belongs to the land (visual pass). Replaces three.js's fog in every material, once, at start:
//  - the old distance fog stays (scene.fog density and colour, so the night is exactly as dark as it was),
//  - plus a ground fog that pools in low places (the creek, the pond, the basin floor) and thins with height,
//  - broken into slowly drifting patches (from 'medium' up),
//  - and glowing toward the sun or moon when you look that way.
// Lighting.js drives FOGX each frame. Interiors turn fog off (interiorMaterial), so none of this reaches inside.
import * as THREE from 'three';

// Shared by reference with every material (see install()): change the fields, never replace the object.
export const FOGX = {
  sunDir: new THREE.Vector3(0.6, 0.6, -0.4).normalize(),
  sunCol: new THREE.Color(0, 0, 0),   // glow added to the fog colour toward sunDir
  time: 0,
  base: 1,        // x the old distance fog
  height: 0.0,    // ground-fog density at floorY (per metre)
  falloff: 6,     // metres for the ground fog to thin by e
  floorY: -2.5,
  noise: 0,       // 0 = even, 1 = patchy
};

let installed = false;
export function installFog() {
  if (installed) return;
  installed = true;
  const fogX = { value: FOGX };
  THREE.UniformsLib.fog.fogX = fogX;
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms && 'fogDensity' in lib.uniforms) lib.uniforms.fogX = fogX;

  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;
  // world position from the view-space one (works for meshes, instances, sprites and points alike)
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  struct FogX { vec3 sunDir; vec3 sunCol; float time; float base; float height; float falloff; float floorY; float noise; };
  uniform FogX fogX;
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  float fogHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
  float fogNoise( vec3 x ) {
    vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( fogHash( i ), fogHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( fogHash( i + vec3( 0, 1, 0 ) ), fogHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                mix( mix( fogHash( i + vec3( 0, 0, 1 ) ), fogHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( fogHash( i + vec3( 0, 1, 1 ) ), fogHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  }
#endif`;
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
  vec3 fogRay = vFogWorld - cameraPosition;
  float fogDist = length( fogRay );
  #ifdef FOG_EXP2
    float fogOd = fogDensity * fogDist;
    float fogTau = fogX.base * fogOd * fogOd;
  #else
    float fogTau = - log( max( 1.0 - smoothstep( fogNear, fogFar, fogDist ), 1e-4 ) );
  #endif
  if ( fogX.height > 0.0 ) {
    float camH = cameraPosition.y - fogX.floorY;
    float k = fogRay.y / fogX.falloff;
    float hInt = exp( - camH / fogX.falloff ) * ( abs( k ) > 1e-3 ? ( 1.0 - exp( - k ) ) / k : 1.0 - 0.5 * k );
    float hf = fogX.height * min( hInt, 8.0 ) * fogDist;
    if ( fogX.noise > 0.0 ) {
      vec3 q = vFogWorld * vec3( 0.035, 0.08, 0.035 ) + vec3( fogX.time * 0.05, 0.0, fogX.time * 0.021 );
      float n = fogNoise( q ) * 0.65 + fogNoise( q * 2.7 + 3.1 ) * 0.35;
      hf *= mix( 1.0, 0.2 + 1.6 * n, fogX.noise );
    }
    fogTau += hf;
  }
  float fogFactor = 1.0 - exp( - fogTau );
  vec3 fogC = fogColor + fogX.sunCol * pow( max( dot( fogRay / max( fogDist, 1e-3 ), fogX.sunDir ), 0.0 ), 6.0 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogC, fogFactor );
#endif`;
}
