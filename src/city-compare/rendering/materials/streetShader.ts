import { lampOffsets } from '../../nightLighting'

// 在东、北、上坐标中按街块寻找路灯，并计算地面与立面的夜间补光。
export const streetShader = `
vec3 streetRadiance(vec3 point, vec3 viewer, vec3 albedo) {
  if (point.z > 6. || point.y < -316. || point.y > 413.) return vec3(0.);
  float row = floor((point.y + 50.) / 100.) * 100.;
  float column = floor((point.x + 50.) / 100.) * 100. - 50.;
  vec2 block = point.xy - vec2(column, row);
  vec3 offsets = vec3(${lampOffsets.join(', ')});
  float lamp = block.x < 35.575 ? offsets.x : (block.x < 68.575 ? offsets.y : offsets.z);
  bool corner = column == -50. && row == 0.;
  bool hasLamp = !(corner && lamp == offsets.y) && column >= -450. && column < 550.;
  vec3 relative = vec3(block.x - lamp, block.y + 3.55, point.z - 5.71);
  vec3 radiance = vec3(0.);
  if (hasLamp && abs(relative.y) < 15.) {
    vec2 beam = (relative.xy + vec2(0.,1.9)) / vec2(7.7,5.8);
    float glow = exp(-dot(beam,beam) * 1.5) * (1. - smoothstep(.2, 1.8, point.z));
    float bulb = 1. - smoothstep(.0, .13, length(max(abs(relative) - vec3(.235,.59,.08), 0.)));
    vec3 reflected = normalize(vec3(relative.xy, 5.71));
    float grain = fract(sin(dot(floor(point.xy * vec2(8.,42.)),vec2(12.9898,78.233))) * 43758.54);
    float highlight = pow(max(0.,dot(reflected, viewer)), 36.) * (1. - smoothstep(.03,.14,point.z));
    highlight *= 1. - smoothstep(7., 14., length(relative.xy));
    radiance += vec3(1.,.58,.245) * (glow * (albedo * .88 + .06) + bulb * 3. + highlight * (.09 + .12 * grain));
  }
  bool park = (column == -150. && row == 0.) || (column == 50. && row == -200.) ||
              (column == 250. && row == 200.) || (column == -350. && row == 200.) || (column == 350. && row == -100.);
  if (!park && !(corner && abs(point.x) < 21.) && block.y < 0. && point.z < .22) {
    float width = mod(block.x - 10.4,20.2);
    float lane = smoothstep(0.,1.2,width) * (1. - smoothstep(15.,18.,width));
    float spill = exp(-.17 * block.y * block.y) * lane * step(10.4,block.x) * step(block.x,90.);
    radiance += vec3(1.,.44,.135) * spill * (albedo * .55 + .065);
  }
  return radiance;
}`
