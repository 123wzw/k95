attribute vec3 aPosition;
attribute float aAge;
attribute float aTrailIndex;

uniform mat4 uProjection;
uniform mat4 uView;
uniform mat4 uModel;
uniform float uMaxAge;

varying float vAge;
varying float vTrailIndex;

void main() {
    vec4 worldPos = uModel * vec4(aPosition, 1.0);
    gl_Position = uProjection * uView * worldPos;
    gl_PointSize = 2.0;
    vAge = aAge / uMaxAge;
    vTrailIndex = aTrailIndex;
}
