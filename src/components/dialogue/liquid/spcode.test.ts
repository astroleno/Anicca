import {sculptToFullGLSLSource} from "shader-park-core/dist/shader-park-core.esm.js";
import {buildLiquidSpCode, buildLiquidDistanceSource} from "./spcode";
import {buildLiquidFragmentSource} from "./renderer";

it("compiles the complete material with the installed Shader Park DSL",()=>{
  expect(()=>sculptToFullGLSLSource(buildLiquidSpCode())).not.toThrow();
  expect(()=>buildLiquidFragmentSource()).not.toThrow();
});

it("hoists the sketch flow out of geometry while retaining converged hits, soft edges and semantic colors", () => {
  const source = buildLiquidFragmentSource();
  const distance = buildLiquidDistanceSource();
  expect(distance).not.toContain("noise(");
  expect(distance).toContain("if(s7r > .0015");
  expect(distance).toContain("if(s0h > .0001)");
  expect(source.match(/aniccaFlow\(rayDirection\)/g)).toHaveLength(1);
  expect(source).toContain("if(i < 8) sketchTravel = t");
  expect(source).toContain("float resolve=max(smoothstep(.60,.76,flowCoverage),smoothstep(");
  expect(source).toContain("float opticalT=mix(sketchTravel,t,resolve)");
  expect(source).toContain("t < max_dist ? opticalT");
  expect(source).toContain("smoothstep(.025,.60+.37*sketchLuma,facing*sqrt(facing))");
  expect(source).toContain("presence=aniccaCoverage(residual,normal,rayDirection)");
  expect(source).toContain("behindPresence=aniccaCoverage(behindResidual,behindNormal,rayDirection)");
  expect(source).toContain("pow(aniccaDye(base),vec3(2.2))");
  expect(source).toContain("mistColor = aniccaDye(mistColor/mistWeight)*mistWeight");
  expect(source).toContain("vec2 halo = aniccaStrain(delta/radius,s0a,s0d)");
  expect(source).toContain("smoothstep(0.48,1.1,length(halo))");
  expect(source).toContain("vec3 base=aniccaPigment(");
  expect(source).toContain("vec3 tint = aniccaPigment(");
  expect(source).toContain("uniform float s0cr;");
  expect(source).toContain("fieldMix = atmosphere*(1.0-smoothstep(.02,.3,flowCoverage))");
  expect(source).toContain("blend>.0002 ? clamp(.5+.5*(distance-body)/k,0.0,1.0) : step(body,distance)");
  expect(source).toContain("presence+behindPresence*(1.0-presence)");
});
