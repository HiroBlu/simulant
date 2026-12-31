// Sapphire windows over cameras and other sensors, as on a fighter jet: dark blue, coated, and so smooth that they mirror the sky.
// The sky they mirror is made up in the shader, so it needs no picture of the surroundings. Cameras behind it show through where you look straight in.
import { Color, MeshBasicMaterial } from "three";

/** `tone` is what is seen looking straight into it. */
export function lensMaterial(tone: string) {
  const m = new MeshBasicMaterial({ color: new Color(tone), transparent: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vFace, vSpot;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvFace = mat3(modelMatrix) * normal; vSpot = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vFace, vSpot;")
      .replace("#include <opaque_fragment>", `
        vec3 look = normalize(vSpot - cameraPosition), face = normalize(vFace), back = reflect(look, face);
        float graze = pow(1.0 - clamp(-dot(look, face), 0.0, 1.0), 3.0);
        // Ground, a bright line at the horizon, and the sky above it.
        vec3 mirrored = mix(vec3(0.02, 0.05, 0.11), vec3(0.16, 0.42, 0.95), smoothstep(-0.05, 0.75, back.y));
        mirrored += vec3(0.45, 0.65, 0.95) * smoothstep(0.16, 0.0, abs(back.y - 0.06)) * 0.55;
        // Slanted bands, as if from clouds and walls, so that it glints as either of you moves.
        float band = sin(back.x * 7.0 + back.y * 9.0 + back.z * 3.0);
        mirrored *= 0.75 + 0.5 * smoothstep(0.1, 0.35, band);
        outgoingLight = mix(outgoingLight, mirrored, 0.3 + 0.55 * graze);
        // Every cut face of the stone has its own depth of blue.
        outgoingLight *= 0.7 + 0.6 * fract(sin(dot(floor(face * 6.0 + 0.5), vec3(12.9, 78.2, 37.7))) * 43.7);
        // The coating turns violet where you look along it.
        outgoingLight += vec3(0.05, 0.03, 0.16) * graze;
        outgoingLight += vec3(1.0) * smoothstep(0.965, 0.985, dot(back, normalize(vec3(0.45, 0.75, 0.5))));
        diffuseColor.a *= clamp(0.52 + 0.42 * graze + 0.3 * dot(mirrored, vec3(0.33)), 0.0, 1.0);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "lens";
  return m;
}
