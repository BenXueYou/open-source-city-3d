// 天空着色代码，将光照状态转换成天空颜色。
export const skyShader = `
  uniform float daylight, night;
  uniform vec3 sunRay, moonRay;
  float hash(vec2 point) {
    vec3 seed = fract(point.xyx * vec3(.1031,.103,.0973));
    seed += dot(seed, seed.yzx + 33.33);
    return fract((seed.x + seed.y) * seed.z);
  }
  float noise2(vec2 point) {
    vec2 cell = floor(point);
    vec2 blend = smoothstep(vec2(0.), vec2(1.), fract(point));
    return mix(mix(hash(cell), hash(cell + vec2(1.,0.)), blend.x),
               mix(hash(cell + vec2(0.,1.)), hash(cell + 1.), blend.x), blend.y);
  }
  float clouds(vec2 point) {
    mat2 twist = mat2(1.68, 1.25, -1.25, 1.68);
    float value = 0.;
    float amount = .52;
    for (int octave = 0; octave < 5; octave++) {
      value += noise2(point) * amount;
      point = twist * point + vec2(14., 3.);
      amount *= .5;
    }
    return value;
  }
  float stars(vec3 ray) {
    vec2 grid = ray.xz / (1. + max(0.,ray.y)) * 205.;
    vec2 cell = floor(grid);
    float magnitude = hash(cell);
    vec2 center = .2 + .6 * vec2(hash(cell + 7.),hash(cell - 9.));
    float radius = length(fract(grid) - center);
    float profile = 1. - smoothstep(.015, .14 + .12 * hash(cell + 51.), radius);
    return profile * smoothstep(.976, 1., magnitude) * (.78 + .15 * sin(seconds * 1.3 + magnitude * 720.));
  }
  void main() {
    vec3 ray = normalize(localPoint);
    float height = max(0., ray.y);
    float solar = max(0., dot(ray, sunRay));
    float lunar = max(0., dot(ray, moonRay));
    float halo = pow(solar, 8.);
    vec3 horizon = mix(vec3(.36,.47,.66), vec3(.83,.91,.96), daylight);
    horizon = mix(horizon, vec3(.085,.15,.265), night);
    horizon = mix(horizon, vec3(1.,.56,.24), sunset * (.54 + .46 * halo));
    vec3 zenith = mix(vec3(.045,.11,.27), vec3(.085,.36,.73), daylight);
    zenith = mix(zenith, vec3(.009,.019,.069), night);
    vec3 color = mix(horizon, zenith, pow(height, .54));
    color += vec3(1.,.27,.105) * sunset * exp(-abs(height - .09) * 7.) * (.17 + .4 * halo);
    float dayDisc = smoothstep(-.035,.015,sunRay.y);
    float sunDistance = length(ray - sunRay);
    vec3 light = mix(vec3(1.,.96,.82),vec3(1.,.62,.23),sunset);
    color += dayDisc * light * (.17 * halo + .48 * exp(-sunDistance * 17.) + .54 * exp(-sunDistance * 75.));
    color = mix(color, vec3(1.,.985,.84), dayDisc * (1. - smoothstep(.012,.014,sunDistance)));
    color += stars(ray) * night * smoothstep(.035,.27,height) * vec3(.77,.87,1.);
    float moonDistance = length(ray - moonRay);
    float moonVisible = smoothstep(-.02,.04,moonRay.y) * (1. - daylight);
    color += moonVisible * vec3(.38,.57,.93) * (.24 * pow(lunar, 45.) + .48 * exp(-moonDistance * 44.));
    vec3 stone = vec3(.94,.96,1.) - .17 * noise2((ray.xy + ray.zz) * 160.);
    color = mix(color, stone, moonVisible * (1. - smoothstep(.014,.016,moonDistance)));
    vec2 plane = ray.xz / (height + .115);
    vec2 wind = seconds * vec2(.009,.003);
    float vapor = clouds(plane * vec2(1.1,1.65) + wind);
    float veil = noise2(plane * vec2(.85,3.9) + wind * .45);
    float cover = smoothstep(.435,.705,vapor) * .86 + .16 * smoothstep(.42,.8,veil);
    cover *= smoothstep(.018,.19,height) * (1. - .55 * night);
    vec3 cloud = mix(vec3(.29,.32,.49), vec3(.97,.975,1.), daylight);
    cloud = mix(cloud, vec3(.095,.14,.24) + .14 * pow(lunar, 18.), night);
    cloud = mix(cloud, vec3(1.,.53,.32) + vec3(.15,.16,.1) * halo, sunset * .89);
    cloud *= 1.1 - .33 * smoothstep(.5,.8,vapor);
    color = mix(color, cloud, clamp(cover,0.,1.));
    gl_FragColor = vec4(pow(max(color, vec3(0.)), vec3(2.2)), 1.);
    #include <colorspace_fragment>
  }`
