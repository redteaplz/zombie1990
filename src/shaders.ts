import * as THREE from 'three';

/**
 * Single-Pass Optimized HD-2D Post-Processing Shader:
 * - Combines ACES Filmic Tone Mapping + Linear-to-sRGB (replaces separate OutputPass!)
 * - Fast 5-tap hardware-filtered Tilt-Shift blur with early-out inside focus band
 * - Realistic 1990s muted color grading, vignette & subtle film grain
 */
export const HD2DPostShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0 },
    uExposure: { value: 1.15 },
    uTiltShiftStrength: { value: 1.0 },
    uVignetteStrength: { value: 0.42 },
    uSaturation: { value: 0.82 },
    uWarmth: { value: 0.04 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uExposure;
    uniform float uTiltShiftStrength;
    uniform float uVignetteStrength;
    uniform float uSaturation;
    uniform float uWarmth;

    varying vec2 vUv;

    vec3 acesFilm(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 c) {
      return mix(
        c * 12.92,
        1.055 * pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.4)) - 0.055,
        step(0.0031308, c)
      );
    }

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      float distFromFocus = abs(vUv.y - 0.48);
      float blurFactor = smoothstep(0.18, 0.50, distFromFocus) * uTiltShiftStrength;

      vec3 hdr = texture2D(tDiffuse, vUv).rgb;

      // Fast 5-tap rotated cross blur only outside central focus band
      if (blurFactor > 0.02) {
        vec2 off = (blurFactor * 3.2) / uResolution;
        vec3 s = hdr * 0.28;
        s += texture2D(tDiffuse, vUv + vec2( off.x,  off.y)).rgb * 0.18;
        s += texture2D(tDiffuse, vUv + vec2(-off.x,  off.y)).rgb * 0.18;
        s += texture2D(tDiffuse, vUv + vec2( off.x, -off.y)).rgb * 0.18;
        s += texture2D(tDiffuse, vUv + vec2(-off.x, -off.y)).rgb * 0.18;
        hdr = s;
      }

      // Integrated ACES Filmic Tone Mapping + Linear-to-sRGB
      vec3 col = linearToSRGB(acesFilm(hdr * uExposure));

      // Realistic muted 1990s color grading
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 muted = mix(vec3(luma), col, uSaturation);

      vec3 shadowTint = vec3(0.88, 0.94, 1.06);
      vec3 highlightTint = vec3(1.06 + uWarmth, 1.01, 0.92 - uWarmth);
      vec3 graded = muted * mix(shadowTint, highlightTint, smoothstep(0.08, 0.75, luma));

      vec3 scurve = graded * graded * (3.0 - 2.0 * clamp(graded, 0.0, 1.0));
      graded = mix(graded, scurve, 0.18);

      float grain = (rand(vUv * uResolution + fract(uTime) * 100.0) - 0.5) * 0.02;
      graded += grain;

      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * (0.75 + uVignetteStrength * 0.5);
      graded *= clamp(vig, 0.58, 1.0);

      gl_FragColor = vec4(clamp(graded, 0.0, 1.0), 1.0);
    }
  `,
};
