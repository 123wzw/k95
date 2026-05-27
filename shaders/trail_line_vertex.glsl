attribute vec3 aPosition;
attribute float aAlpha;
attribute vec3 aColor;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;

varying float vAlpha;
varying vec3 vColor;

void main() {
    vec4 worldPos = uModel * vec4(aPosition, 1.0);
    gl_Position = uProjection * uView * worldPos;
    vAlpha = aAlpha;
    vColor = aColor;
}
