precision mediump float;

varying float vAlpha;

void main() {
    gl_FragColor = vec4(0.0, 0.7, 1.0, 0.6 * (1.0 - abs(vAlpha - 0.5) * 2.0));
}
