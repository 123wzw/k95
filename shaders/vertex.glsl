attribute vec3 aPosition;
attribute vec3 aColor;
attribute vec3 aVelocity;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;

varying vec3 vColor;
varying float vSpeed;

void main() {
    vec4 worldPos = uModel * vec4(aPosition, 1.0);
    gl_Position = uProjection * uView * worldPos;
    gl_PointSize = 3.0;
    vColor = aColor;
    vSpeed = length(aVelocity);
}
