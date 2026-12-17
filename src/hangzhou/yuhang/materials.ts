import { Color, Matrix4, MeshStandardMaterial, Vector3, type Texture } from 'three'
import { weatherFunctions } from '../rendering/environment'

export function createUniforms() {
  return {
    dusk: { value: 0 }, darkness: { value: 0 }, wet: { value: 0 }, elapsed: { value: 0 },
    solar: { value: new Vector3() }, skylight: { value: new Color() },
    reflectionStrength: { value: 0 }, reflectionMap: { value: null as Texture | null },
    mirrorProjection: { value: new Matrix4() },
  }
}
export type CityUniforms = ReturnType<typeof createUniforms>

export const declarations = /* glsl */ `
  uniform float dusk, darkness, wet, elapsed;
  uniform vec3 solar, skylight;
  varying vec3 world;
  flat varying vec3 data;
  varying vec2 meters;
`

// Keep Three's shadow, fog and tone mapping stages, and shade the district in linear space.
export function surface(uniforms: CityUniforms, name: string, color: string, shading: string) {
  const material = new MeshStandardMaterial({ color, roughness: .84 })
  material.customProgramCacheKey = () => 'yuhang-' + name
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = 'attribute vec3 info;\n' + declarations + shader.vertexShader.replace(
      '#include <project_vertex>',
      'world = position; data = info; meters = uv;\n#include <project_vertex>',
    )
    shader.fragmentShader = declarations + weatherFunctions + '\nuniform sampler2D reflectionMap; uniform mat4 mirrorProjection; uniform float reflectionStrength;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', shading + '\n#include <opaque_fragment>',
    )
  }
  return material
}

export const facade = /* glsl */ `
  float height = data.x;
  float seed = data.z;
  vec3 viewRay = normalize(world - cameraPosition);
  float grain = noise(world.xz * .37);
  float low = smoothstep(0.,12.,world.y);
  vec3 lightColor = vec3(1.,.54,.21);
  if (data.y < -1.5) {
    outgoingLight *= vec3(1.,.82,.59);
    outgoingLight += vec3(.088,.045,.019)*(darkness+dusk*.35);
  } else if (data.y < 0.) {
    // Roof membrane, expansion joints, pale coping and warm edge lights on the service blocks.
    vec2 tiles = abs(fract(world.xz * .39) - .5);
    float seam = smoothstep(.45,.5,max(tiles.x,tiles.y)) * (1.-smoothstep(1.,3.,length(fwidth(world.xz))));
    outgoingLight *= vec3(.69,.74,.76) * (.79 + grain * .16 - seam * .18);
    outgoingLight += vec3(.009,.015,.023) * darkness;
  } else {
    bool park = data.y > .5;
    float storeys = max(1.,floor(height / 3.75 + .5));
    vec2 grid = vec2(meters.x / (park ? 2.1 : 3.1), meters.y / height * storeys);
    vec2 cell = floor(grid);
    vec2 edge = abs(fract(grid)-.5);
    vec2 footprint = fwidth(grid);
    vec2 aa = clamp(.5*footprint,.002,.24);
    vec2 pane = 1.-smoothstep(vec2(park ? .467 : .38,park ? .39 : .31)-aa,
                             vec2(park ? .467 : .38,park ? .39 : .31)+aa,edge);
    float distant = smoothstep(.58,1.7,max(footprint.x,footprint.y));
    float windowArea = mix(pane.x*pane.y,park ? .73 : .46,distant);
    float room = hash(floor(cell/vec2(3.,1.)) + seed * 80.);
    float glass = hash(cell + seed * 640.);
    vec3 n = inverseTransformDirection(normal,viewMatrix);
    vec3 reflection = reflect(viewRay,n);
    float cloud = noise(reflection.xz * 7. + vec2(reflection.y * 4.,0.));
    float skyline = smoothstep(.12,.15,reflection.y + .28*low - .12*noise(reflection.xz * 45.));
    float shine = pow(max(0.,dot(solar,reflection)),54.);
    float fresnel = pow(1.-abs(dot(n,viewRay)),3.);
    vec3 skyGlass = mix(vec3(.055,.15,.22),skylight,.23 + .32 * cloud);
    vec3 tint = mix(vec3(.4,.62,.76),vec3(.82,.86,.9),seed);
    vec3 glazing = skyGlass * tint * (.24 + .42*skyline + .35*fresnel) * (1.-.86*darkness);
    glazing += vec3(1.,.54,.22) * (shine * 2. + .33*pow(max(0.,dot(solar,reflection)),6.)) * dusk;
    glazing *= .60 + .18*room + .22*glass;
    glazing += vec3(.05,.135,.21) * smoothstep(.0,1.,world.y/height) * (1.-.87*darkness);
    vec3 frame = outgoingLight * mix(vec3(.76,.85,.91),vec3(1.18,1.04,.82),seed);
    if (park) {
      // Champagne fins every third bay, recessed spandrels, illuminated crown and lobby.
      float fin = 1.-smoothstep(.06,.06+aa.x,abs(fract(grid.x/3.)-.5)*3.);
      float cornice = smoothstep(height-1.4,height-.85,world.y);
      frame *= mix(.56,1.6,max(fin,cornice));
      if (data.y > 1.5) frame *= vec3(1.51,1.12,.79);
      windowArea *= 1.-max(fin,cornice);
      frame += lightColor * (dusk*.26+darkness) * (cornice*1.7 + fin*.14);
      glazing += lightColor * (.18+darkness*.85) * (1.-step(4.,world.y));
    }
    float light = smoothstep(.61,.73,room*.78+glass*.22);
    vec3 inside = mix(lightColor,vec3(.38,.62,.91),smoothstep(.74,.88,glass));
    float ceiling = smoothstep(.23,.36,fract(grid.y)) * (.4+.6*glass);
    glazing += inside * mix(light*ceiling,.115,distant) * (darkness + dusk*.24) * (park ? 1.25 : .84);
    outgoingLight = mix(frame, glazing, windowArea) * (.58 + .42*low);
  }
`

export const asphalt = /* glsl */ `
  float across = abs(meters.x);
  float width = data.x;
  float verge = smoothstep(1.-.55/width,1.-.25/width,across);
  float detail = 1.-smoothstep(.2,2.,length(fwidth(world.xz)));
  float lane = abs(fract((meters.x+1.)*.5*round(width/3.65))-.5);
  float paint = smoothstep(.44,.49,lane) * step(.57,fract(meters.y/8.)) * step(8.,width);
  vec3 road = outgoingLight * (.76 + .28 * noise(world.xz*4.));
  road *= 1.+detail*(paint*3.8+verge*2.);
  if (width < 4.) road *= 3.3;
  if (data.z > .5) {
    vec2 joint = abs(fract(vec2(meters.x*4.,meters.y*1.67))-.5);
    float stone = hash(floor(vec2(meters.x*4.,meters.y*1.67)));
    road = outgoingLight * (2.7 + .51*stone - smoothstep(.48,.5,max(joint.x,joint.y))*detail);
    road *= 1.-.42*smoothstep(.86,.87,across);
  }
  float pool = pow(max(0.,cos(meters.y*.19635)),2.) * (.28+.72*across);
  road += vec3(1.,.47,.18)*pool*(.13*darkness+.045*dusk);
  vec3 reflection = reflect(normalize(world-cameraPosition),vec3(0.,1.,0.));
  float streak = pow(max(0.,dot(reflection,solar)),14.);
  road += wet * (skylight*.16 + vec3(.7,.51,.3)*streak*.33) * (.34+.66*noise(world.xz*vec2(.92,.13)));
  outgoingLight = road;
`

export const canal = /* glsl */ `
  float ripple = noise(world.xz * vec2(.5,3.) + elapsed*.37) - .5;
  vec3 n = normalize(vec3(ripple * .085,1.,ripple*(.18+.16*wet)));
  vec3 reflection = reflect(normalize(world-cameraPosition),n);
  float sun = pow(max(0.,dot(reflection,solar)),110.);
  float horizon = 1.-smoothstep(.24,.94,reflection.y);
  vec3 deep = mix(vec3(.019,.09,.104),vec3(.005,.022,.038),darkness);
  outgoingLight = outgoingLight*.29 + deep + skylight * vec3(.17,.32,.42) * (.19+horizon*.66+ripple*.24)
    + vec3(1.,.59,.24) * (sun*5. + horizon*.065) * dusk;
  if (reflectionStrength > 0.) {
    vec4 p = mirrorProjection * vec4(world,1.);
    vec2 uv = p.xy / p.w * .5 + .5;
    vec2 warp = vec2(ripple,.65*ripple + noise(world.xz*.9-elapsed*.2)-.5);
    vec3 reflected = texture2D(reflectionMap,uv+warp*(.004+.009*wet)).rgb;
    outgoingLight = mix(outgoingLight,reflected*vec3(.68,.83,.92),reflectionStrength*(.49+.25*horizon));
  }
`
