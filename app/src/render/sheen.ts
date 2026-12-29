import type * as CesiumTypes from '@cesium/engine'

/** 날개 끝의 흰 등은 짧게, 꼬리와 배의 붉은 등은 조금 길게 번갈아 켠다. 틱은 1초에 60번이다. */
export const blink = (tick: number) => ({ STROBE: tick % 64 < 4, BEACON: (tick + 32) % 64 < 9 })

/**
 * 기체에 하늘빛을 입힌다. 유리와 금속에는 하늘과 땅이 비치고, 위를 보는 면은 밝고 아래를 보는 면은 어둡다.
 * 주변을 찍은 반사 지도를 쓰지 않으므로 지형이나 건물은 비치지 않는다. strength는 비치는 세기다.
 */
export function createSheen(C: typeof CesiumTypes, strength: number) {
  const shader = new C.CustomShader({
    uniforms: { u_day: { type: C.UniformType.FLOAT, value: 1 }, u_strength: { type: C.UniformType.FLOAT, value: strength } },
    fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
      vec3 up = normalize(czm_viewRotation * czm_viewerPositionWC), sight = normalize(fsInput.attributes.positionEC), normal = material.normalEC;
      float rough = material.roughness, high = dot(reflect(sight, normal), up), blur = 0.04 + 0.9 * rough;
      vec3 sky = mix(vec3(0.62, 0.72, 0.8), vec3(0.16, 0.36, 0.68), sqrt(clamp(high, 0.0, 1.0)));
      vec3 seen = mix(vec3(0.1, 0.115, 0.1), sky, smoothstep(-blur, blur, high));
      vec3 mirror = material.specular + (max(vec3(1.0 - rough), material.specular) - material.specular) * pow(1.0 - clamp(-dot(sight, normal), 0.0, 1.0), 5.0);
      material.emissive += seen * mirror * (1.0 - 0.6 * rough) * u_strength * u_day;
      material.occlusion *= mix(0.5, 1.4, 0.5 + 0.5 * dot(normal, up));
    }`,
  })
  return { shader, setDay(k: number) { shader.setUniform('u_day', k) } }
}
