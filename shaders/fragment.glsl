precision mediump float;

varying vec3 vColor;
varying float vSpeed;

void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    
    vec3 color = mix(vColor, vec3(1.0, 0.5, 0.0), vSpeed * 0.5);
    float alpha = 1.0 - smoothstep(0.0, 0.5, dist);
    gl_FragColor = vec4(color, alpha);
}
