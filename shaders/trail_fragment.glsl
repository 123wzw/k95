precision mediump float;

varying float vAge;
varying float vTrailIndex;

void main() {
    float alpha = 1.0 - vAge;
    alpha = pow(alpha, 1.5);
    
    vec3 color = mix(
        vec3(0.0, 0.4, 1.0),
        vec3(1.0, 0.8, 0.0),
        vAge
    );
    
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    
    float pointAlpha = 1.0 - smoothstep(0.0, 0.5, dist);
    gl_FragColor = vec4(color, alpha * pointAlpha * 0.8);
}
