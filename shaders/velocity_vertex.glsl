attribute vec3 aStart;
attribute vec3 aEnd;
attribute float aAlpha;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;

varying float vAlpha;

void main() {
    vec3 pos = mix(aStart, aEnd, aAlpha);
    gl_Position = uProjection * uView * uModel * vec4(pos, 1.0);
    vAlpha = aAlpha;
}
