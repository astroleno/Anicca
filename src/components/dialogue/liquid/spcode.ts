/**
 * Material and deformation from ref/sketch1638178/spCode.js.
 * The fixed slot budget limits only the visible liquid scene, never graph history.
 */
export const LIQUID_SEED_SLOTS = 8;

// Projected seed radii. Let the wash taper through the surface, with only
// a narrow tail outside it, even while the two sources are taking shape.
export const WASH_FADE_START = 0.48;
export const WASH_FADE_END = 1.10;

export function buildLiquidSpCode(slots: number = LIQUID_SEED_SLOTS): string {
  const declarations: string[] = [];
  const lines: string[] = [];

  for (let index = 0; index < slots; index += 1) {
    declarations.push(
      `let s${index}x = input();`,
      `let s${index}y = input();`,
      `let s${index}z = input();`,
      `let s${index}r = input();`,
      `let s${index}h = input();`,
      `let s${index}b = input();`,
      `let s${index}p = input();`,
      `let s${index}g = input();`
    );
    for (const channel of ["cr", "cg", "cb"]) declarations.push(`let s${index}${channel} = input();`);
  }

  declarations.push("let viewYaw = input();", "let viewPitch = input();");
  declarations.push("let materialR = input();", "let materialG = input();", "let materialB = input();", "let fieldMix = input();");

  // Resolve separated volumes reliably while retaining the reference material.
  lines.push("setMaxIterations(16);");
  lines.push("let n = vec3(materialR, materialG, materialB);");
  for (let index = 0; index < slots; index += 1) {
    // The sketch's .4 blend belongs to its .5-radius body. Keep that ratio
    // when rendering smaller seeds instead of joining the whole mobile stage.
    lines.push(`blend(s${index}b*s${index}r*2.);`);
    if (index === 0) {
      lines.push("displace(s0x, s0y, s0z);");
    } else {
      lines.push(`displace(s${index}x-s${index - 1}x, s${index}y-s${index - 1}y, s${index}z-s${index - 1}z);`);
    }
    lines.push(`let scale${index} = s${index}r*(1.+n.x*.055);`);
    lines.push("shape(() => {");
    lines.push(`  let seedColor = vec3(s${index}cr, s${index}cg, s${index}cb);`);
    lines.push("  let variation = vec3(clamp(n.x, 0., 3.), clamp(n.y, 0., 3.), clamp(n.z, 0., 3.));");
    lines.push(`  let pearl = seedColor*(.8+clamp(n.x*.05, 0., .3))+variation*.012+vec3(s${index}g*.000001);`);
    lines.push(`  color(mix(pearl, n, fieldMix)*s${index}p);`);
    lines.push("  rotateX(viewPitch);");
    lines.push("  rotateY(viewYaw);");
    lines.push("  rotateX(PI/2);");
    lines.push(`  torus(scale${index}, s${index}r*.4);`);
    lines.push("  reset();");
    lines.push(`  mixGeo(s${index}h);`);
    lines.push(`  sphere(scale${index});`);
    lines.push("})();");
  }

  return `${declarations.join("\n")}\n${lines.join("\n")}\n`;
}

/** The reference flow is initialized once per fragment, outside all SDF calls. */
export function buildLiquidFlowSource(slots = LIQUID_SEED_SLOTS): string {
  const weights = Array.from({ length: slots }, (_, i) => `
    if(s${i}r > .0015) {
      float perspective = 1.0+s${i}z/2.0;
      float radius = s${i}r/perspective;
      vec2 delta = projectionPlane-vec2(s${i}x,s${i}y)/perspective;
      float relative = length(delta)/radius;
      float weight = clamp(1.0-relative/3.2,0.0,1.0);
      if(relative < 2.05) {
        layers += 1.0;
        vec2 halo = aniccaStrain(delta/radius,s${i}a,s${i}d);
        float mist = (1.0-smoothstep(${WASH_FADE_START},${WASH_FADE_END},length(halo)))*mix(.36,.40,s${i}g)*s${i}p;
        vec3 tint = aniccaPigment(vec3(s${i}cr,s${i}cg,s${i}cb),
          vec3(s${i}lr,s${i}lg,s${i}lb),vec3(s${i}rr,s${i}rg,s${i}rb),halo);
        mistColor += tint*mist;
        mistWeight += mist;
        cloudCoverage = max(cloudCoverage,s${i}g*(1.0-smoothstep(.58,1.5,relative)));
      }
      weight *= weight;
      localPlane += delta*(.5/radius)*weight;
      fieldWeight += weight;
    }`).join("\n");
  return `float flowCoverage = 0.0;
  float flowLayers = 0.0;
  vec3 mistColor = vec3(0.0);
  float mistWeight = 0.0;
  float cloudCoverage = 0.0;
  vec3 aniccaFlow(vec3 ray) {
    vec2 projectionPlane = ray.xy/ray.z*2.0;
    vec2 localPlane = vec2(0.0);
    float fieldWeight = 0.0;
    float layers = 0.0;
    ${weights}
    flowCoverage = fieldWeight;
    flowLayers = layers;
    if(layers < .5 && atmosphere < .5) return vec3(.3);
    vec3 localRay = normalize(vec3(localPlane/max(fieldWeight,.0001),2.0));
    vec3 s = mix(ray,localRay,clamp(fieldWeight*4.0,0.0,1.0));
    vec3 q = s+vec3(0.0,0.0,-time*.025);
    vec3 n = sin(vec3(noise(q),noise(q+.1),noise(q+.2))*2.0)*.5+.75;
    n = pow(n,vec3(8.0));
    // Use the very same sample to tint the air and the surface. Never
    // divide by the local opacity until all overlapping colors are summed.
    sketchLight = n/(n+vec3(1.0));
    sketchLuma = dot(sketchLight,vec3(.2126,.7152,.0722));
    if(mistWeight > .0001) mistColor = aniccaDye(mistColor/mistWeight)*mistWeight;
    return n;
  }`;
}

/** Same torus/sphere field as the DSL, skipping empty slots and resting tori. */
export function buildLiquidDistanceSource(slots = LIQUID_SEED_SLOTS): string {
  const strain = Array.from({ length: slots }, (_, i) => `uniform float s${i}a, s${i}d, s${i}f, s${i}w;`).join("\n");
  const primitives = Array.from({ length: slots }, (_, i) => `float aniccaBody${i}(vec3 p) {
      vec3 local = p-vec3(s${i}x,s${i}y,s${i}z);
      float radius = s${i}r*(1.0+materialR*.055);
      local.xy=aniccaStrain(local.xy,s${i}a,s${i}d);
      float body = sphere(local,radius);
      if(s${i}h > .0001) {
        vec3 rotated = local;
        rotated.yz = rotated.yz*rot2(viewPitch);
        rotated.xz = rotated.xz*rot2(viewYaw);
        rotated.yz = rotated.yz*rot2(1.57079633);
        body = mix(body,torus(rotated,radius,s${i}r*.4),aniccaPress(s${i}h,s${i}b));
      }
      return body;
    }`).join("\n");
  const bodies = Array.from({ length: slots }, (_, i) => `if(s${i}r > .0015 && (liquidLayerMask & ${1 << i}) == 0) d=aniccaUnion(aniccaBody${i}(p),d,s${i}b,s${i}r).x;`).join("\n");
  const restingHits = Array.from({ length: slots }, (_, i) => `
    if(s${i}r > .0015 && (liquidLayerMask & ${1 << i}) == 0) {
      if(s${i}h > .0001 || s${i}b > .0002 || abs(s${i}a)+abs(s${i}d) > .00001) resting=false;
      vec3 offset=ro-vec3(s${i}x,s${i}y,s${i}z);
      float radius=s${i}r*(1.0+materialR*.055), b=dot(offset,rd);
      float discriminant=b*b-dot(offset,offset)+radius*radius;
      if(discriminant >= 0.0) { float hit=-b-sqrt(discriminant); if(hit > 0.0) nearest=min(nearest,hit); }
    }`).join("\n");
  const solidHits = Array.from({ length: slots }, (_, i) => `
    if(s${i}r > .0015 && s${i}h <= .0001 && abs(s${i}a)+abs(s${i}d) <= .00001 && (liquidLayerMask & ${1 << i}) == 0) {
      vec3 offset=ro-vec3(s${i}x,s${i}y,s${i}z);
      float radius=s${i}r*(1.0+materialR*.055), b=dot(offset,rd);
      float disc=b*b-dot(offset,offset)+radius*radius;
      if(disc >= 0.0) { float hit=-b-sqrt(disc); if(hit > 0.0) nearest=min(nearest,hit); }
    }`).join("\n");
  return `${strain}
  vec2 aniccaStrain(vec2 v,float a,float d) {
    return v-vec2(a*v.x+d*v.y,d*v.x-a*v.y);
  }
  // A resting third seed occludes the joining pair. Interpolating unrelated
  // normals even across a subpixel seam can briefly expose the background.
  vec2 aniccaUnion(float body, float distance, float blend, float radius) {
    float k=max(.000001,blend*radius*2.0);
    float incoming=blend>.0002 ? clamp(.5+.5*(distance-body)/k,0.0,1.0) : step(body,distance);
    return vec2(mix(distance,body,incoming)-k*incoming*(1.0-incoming),incoming);
  }
  float aniccaPress(float h,float b) { return h*(1.0-.83*smoothstep(.05,.48,b)); }
  int liquidLayerMask=0;\nint primarySeed=-1;\n${primitives}\nfloat surfaceDistance(vec3 p) { float d=100.0; ${bodies}\nreturn d; }
  // Exact resting spheres avoid a one-pixel gap when a finite grazing march
  // switches between layers. Deforming or joined layers retain the SDF path.
  float aniccaRestingLayerHit(vec3 ro, vec3 rd) {
    float nearest=100.0; bool resting=true; ${restingHits}
    return resting ? nearest : -1.0;
  }
  // Any unchanged sphere is a solid upper bound, even beside a deforming torus.
  float aniccaSolidLayerHit(vec3 ro, vec3 rd) { float nearest=100.0; ${solidHits}\nreturn nearest; }
  float aniccaRefineSolidHit(vec3 ro, vec3 rd, float travel) {
    float upper=aniccaSolidLayerHit(ro,rd);
    if(upper >= 100.0) return travel;
    float lower=min(travel,upper);
    // The analytic sphere bounds a real hit. Bisect to the union surface
    // instead of shading an interior point at a grazing intersection.
    for(int i=0;i<12;i++) {
      float middle=(lower+upper)*.5;
      if(surfaceDistance(ro+rd*middle) > 0.0) lower=middle; else upper=middle;
    }
    return upper;
  }`;
}

/** Color follows the same smooth-min weights as geometry, including the soft neck. */
export function buildLiquidMaterialSource(slots = LIQUID_SEED_SLOTS): string {
  const sourceTints = Array.from({ length: slots }, (_, i) =>
    `uniform float s${i}lr, s${i}lg, s${i}lb, s${i}rr, s${i}rg, s${i}rb;`).join("\n");
  const layers = Array.from({ length: slots }, (_, i) => `
    if(s${i}r > .0015 && (liquidLayerMask & ${1 << i}) == 0) {
      vec2 joined=aniccaUnion(aniccaBody${i}(p),distance,s${i}b,s${i}r);
      float incoming=joined.y;
      vec2 uv=(p.xy-vec2(s${i}x,s${i}y))/s${i}r;
      vec3 left=vec3(s${i}lr,s${i}lg,s${i}lb), right=vec3(s${i}rr,s${i}rg,s${i}rb);
      vec3 base=aniccaPigment(vec3(s${i}cr,s${i}cg,s${i}cb),left,right,uv);
      vec3 pigment=pow(aniccaDye(base),vec3(2.2))*(.51+luma*1.30);
      if(incoming > 0.0) folds=mix(folds,aniccaFolds(uv,s${i}f,s${i}w,luma),incoming);
      neck=mix(neck,s${i}b,incoming);
      tint=mix(tint,pigment,incoming);
      seedAttention=mix(seedAttention,s${i}p,incoming);
      generating=mix(generating,s${i}g,incoming);
      if(incoming > .5) primarySeed=${i};
      distance=joined.x;
    }`).join("\n");
  return `${sourceTints}
  float seedAttention=1.0;
  vec3 sketchLight=vec3(0.0);
  float sketchLuma=0.0;
  vec3 aniccaPigment(vec3 center, vec3 left, vec3 right, vec2 uv) {
    float side=uv.x+.22*uv.y;
    return mix(center,mix(left,right,smoothstep(-.35,.35,side)),smoothstep(.02,.78,abs(side)));
  }
  vec3 aniccaDye(vec3 base) {
    vec3 iridescence=sketchLight-vec3(sketchLuma);
    return clamp(base + .36*iridescence + .22*(sketchLuma-.46),.16,1.0);
  }
  // Blend the visible folds, not the local coordinates. Opposing currents
  // otherwise cancel into a flat patch on either side of the neck.
  vec3 aniccaFolds(vec2 uv,float phase,float age,float luma) {
    float radial=length(uv), turn=dot(uv,vec2(cos(phase),sin(phase)));
    float wave=sin(5.0*turn+3.0*radial-2.8*sin(phase)+1.9*luma);
    float vein=sin(6.0*radial-2.5*turn+1.6*wave+2.0*cos(phase));
    float front=radial-age*1.48;
    float pulse=exp(-96.0*front*front)*smoothstep(0.0,.09,age)*(1.0-smoothstep(.46,1.0,age));
    return vec3(wave,vein,pulse);
  }
  vec3 aniccaAlbedo(vec3 p,vec3 normal) {
    primarySeed=-1;
    seedAttention=1.0;
    vec3 n=vec3(materialR,materialG,materialB), tint=vec3(.6);
    float luma=sketchLuma;
    float distance=100.0, generating=0.0, neck=0.0;
    vec3 folds=vec3(0.0);
    ${layers}
    float wave=folds.x, vein=folds.y;
    float energy=.016+.065*generating+.06*neck;
    tint*=1.0+energy*(wave+.54*vein);
    tint+=vec3(.09,.18,.22)*energy*pow(.5+.5*vein,4.0);
    // Broad transmitted light follows the moving surface.
    float light=max(0.,dot(normal,vec3(-.38,.58,-.72)));
    tint+=vec3(.27,.31,.35)*pow(light,6.0);
    tint+=vec3(.34,.41,.47)*folds.z;
    return mix(tint,n,fieldMix);
  }
  ShadedMaterial shade(vec3 p, vec3 normal) {
    vec3 tint=aniccaAlbedo(p,normal);
    Material material=Material(tint,tint,.5,.7,1.0);
    return pbrLighting(worldPos.xyz,normal,vec3(0.0,1.0,0.0),material,vec3(1.0));
  }`;
}

/** Differentiate each primitive before the union, avoiding crease sampling across layers. */
export function buildLiquidNormalSource(slots = LIQUID_SEED_SLOTS): string {
  const layers = Array.from({ length: slots }, (_, i) => `if(s${i}r > .0015 && (liquidLayerMask & ${1 << i}) == 0) {
    vec2 joined=aniccaUnion(aniccaBody${i}(p),distance,s${i}b,s${i}r);
    float incoming=joined.y;
    if(incoming > 0.0) gradient=mix(gradient,aniccaGradient(p-vec3(s${i}x,s${i}y,s${i}z),s${i}r*(1.0+materialR*.055),aniccaPress(s${i}h,s${i}b),s${i}a,s${i}d),incoming);
    distance=joined.x;
  }`).join("\n");
  return `vec3 aniccaGradient(vec3 local, float radius, float deformation,float a,float d) {
    local.xy=aniccaStrain(local.xy,a,d);
    vec3 gradient=local/max(length(local),.000001);
    if(deformation > .0001) {
      vec3 rotated=local;
      rotated.yz=rotated.yz*rot2(viewPitch);
      rotated.xz=rotated.xz*rot2(viewYaw);
      rotated.yz=rotated.yz*rot2(1.57079633);
      float radial=max(length(rotated.xz),.000001);
      vec2 ring=vec2(radial-radius,rotated.y); ring/=max(length(ring),.000001);
      vec3 torusNormal=vec3(rotated.x/radial*ring.x,ring.y,rotated.z/radial*ring.x);
      torusNormal.yz=torusNormal.yz*rot2(-1.57079633);
      torusNormal.xz=torusNormal.xz*rot2(-viewYaw);
      torusNormal.yz=torusNormal.yz*rot2(-viewPitch);
      gradient=mix(gradient,torusNormal,deformation);
    }
    gradient.xy=aniccaStrain(gradient.xy,a,d);
    return gradient;
  }
  vec3 calcNormal(vec3 p) { float distance=100.0; vec3 gradient=vec3(0.0); ${layers}\nreturn normalize(gradient); }`;
}
