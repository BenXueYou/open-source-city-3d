// 港湾水面的着色代码，供城市环境实现复用。
export const harborShader = `
float seaNoise(vec2 position) {
  vec2 cell = floor(position);
  vec2 weight = smoothstep(vec2(0.), vec2(1.), fract(position));
  vec4 hash = fract(sin(dot(cell, vec2(127.1, 311.7)) + vec4(0.,127.1,311.7,438.8)) * 43758.54);
  return mix(mix(hash.x, hash.y, weight.x), mix(hash.z, hash.w, weight.x), weight.y);
}
vec3 harborColor(vec2 uv, vec3 eye, float seconds, float sunset, float night, vec3 lightDir, out vec2 offset) {
  vec2 meters = uv * vec2(1000., 182.);
  float phase = seconds * 1.15;
  vec2 drift = vec2(phase * .34, phase * .22);
  float swell = seaNoise(meters * vec2(.42,1.6) + drift) * 2. - 1.;
  float crest = seaNoise(meters * vec2(1.1,4.2) - drift * 2. + swell) * 2. - 1.;
  float ripple = seaNoise(meters * vec2(3.3,13.) + drift * 3. + crest) * 2. - 1.;
  float detail = 1. - smoothstep(.3, 2., length(fwidth(meters)));
  vec3 normal = normalize(vec3(.042 * swell + .03 * crest, .055 * crest + .025 * ripple, 1.) * vec3(detail,detail,1.));
  float grazing = pow(1. - clamp(dot(eye, normal), 0., 1.), 3.);
  vec3 reflection = reflect(-eye, normal);
  offset = normal.xy * vec2(.11,.34);
  float glint = pow(max(0., dot(reflection, lightDir)), 390.) * smoothstep(-.03,.02,lightDir.z);
  vec3 sky = mix(vec3(.52, .76, .93), vec3(1., .55, .32), sunset);
  float shoal = seaNoise(meters * .023 + drift * .025);
  vec3 deep = mix(vec3(.06, .28, .31), vec3(.05, .12, .21), sunset);
  deep = mix(deep, vec3(.10,.31,.235), (1. - detail) * (1. - sunset));
  deep += vec3(.04,.09,.055) * (shoal - .45);
  float jetty = max(abs(mod(meters.x + 47.5, 100.) - 50.) - 2.5, 100. - meters.y);
  float shore = min(jetty, 181. - meters.y);
  float foam = (1. - smoothstep(.03, .75 + .32 * swell, shore)) * (.32 + .23 * ripple);
  float fresnel = .09 + .46 * grazing + detail * (.045 * crest + .03 * swell);
  vec3 base = mix(deep, sky, fresnel) + foam * vec3(.67,.84,.85);
  vec3 specular = mix(vec3(1.), vec3(1., .59, .18), sunset);
  return base * mix(vec3(1.), vec3(.12,.19,.32), night)
    + glint * mix(specular, vec3(.52,.72,1.), night);
}`
