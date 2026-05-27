class FluidRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl', { antialias: true, alpha: false });
        if (!this.gl) {
            alert('WebGL not supported');
            return;
        }
        
        this.programs = {};
        this.buffers = {};
        this.particles = [];
        this.velocityField = [];
        this.pressureField = [];
        this.trails = [];
        this.selectedTrail = [];
        this.trailParams = { showTrails: true, maxAge: 3.0, selectedParticleId: 0 };
        this.gridSize = { x: 32, y: 32, z: 32 };
        
        this.rotation = { x: 0.5, y: 0 };
        this.zoom = 2.0;
        this.isDragging = false;
        this.lastMouse = { x: 0, y: 0 };
        
        this.initShaders();
        this.initBuffers();
        this.initEventListeners();
        this.resize();
    }
    
    async initShaders() {
        const particleVS = await this.loadShader('/shaders/vertex.glsl');
        const particleFS = await this.loadShader('/shaders/fragment.glsl');
        this.programs.particle = this.createProgram(particleVS, particleFS);
        
        const velocityVS = await this.loadShader('/shaders/velocity_vertex.glsl');
        const velocityFS = await this.loadShader('/shaders/velocity_fragment.glsl');
        this.programs.velocity = this.createProgram(velocityVS, velocityFS);
        
        const trailPointVS = await this.loadShader('/shaders/trail_vertex.glsl');
        const trailPointFS = await this.loadShader('/shaders/trail_fragment.glsl');
        this.programs.trailPoint = this.createProgram(trailPointVS, trailPointFS);
        
        const trailLineVS = await this.loadShader('/shaders/trail_line_vertex.glsl');
        const trailLineFS = await this.loadShader('/shaders/trail_line_fragment.glsl');
        this.programs.trailLine = this.createProgram(trailLineVS, trailLineFS);
    }
    
    async loadShader(url) {
        const response = await fetch(url);
        return await response.text();
    }
    
    createProgram(vertexSource, fragmentSource) {
        const gl = this.gl;
        
        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);
        
        const program = gl.createProgram();
        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        
        return program;
    }
    
    initBuffers() {
        const gl = this.gl;
        
        this.buffers.particlePosition = gl.createBuffer();
        this.buffers.particleColor = gl.createBuffer();
        this.buffers.particleVelocity = gl.createBuffer();
        
        this.buffers.velocityStart = gl.createBuffer();
        this.buffers.velocityEnd = gl.createBuffer();
        this.buffers.velocityAlpha = gl.createBuffer();
        
        this.buffers.trailPointPosition = gl.createBuffer();
        this.buffers.trailPointAge = gl.createBuffer();
        this.buffers.trailPointIndex = gl.createBuffer();
        
        this.buffers.trailLinePosition = gl.createBuffer();
        this.buffers.trailLineAlpha = gl.createBuffer();
        this.buffers.trailLineColor = gl.createBuffer();
    }
    
    initEventListeners() {
        this.canvas.addEventListener('mousedown', (e) => {
            this.isDragging = true;
            this.lastMouse = { x: e.clientX, y: e.clientY };
        });
        
        this.canvas.addEventListener('mousemove', (e) => {
            if (this.isDragging) {
                const dx = e.clientX - this.lastMouse.x;
                const dy = e.clientY - this.lastMouse.y;
                this.rotation.y += dx * 0.01;
                this.rotation.x += dy * 0.01;
                this.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.rotation.x));
                this.lastMouse = { x: e.clientX, y: e.clientY };
            }
        });
        
        this.canvas.addEventListener('mouseup', () => {
            this.isDragging = false;
        });
        
        this.canvas.addEventListener('mouseleave', () => {
            this.isDragging = false;
        });
        
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            this.zoom *= 1 + e.deltaY * 0.001;
            this.zoom = Math.max(0.5, Math.min(10, this.zoom));
        });
        
        window.addEventListener('resize', () => this.resize());
    }
    
    resize() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width = rect.width;
        this.canvas.height = rect.height;
        this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    
    updateState(state) {
        this.particles = state.particles || [];
        this.velocityField = state.velocityField || [];
        this.pressureField = state.pressureField || [];
        this.trails = state.trails || [];
        this.selectedTrail = state.selectedTrail || [];
        if (state.trailParams) {
            this.trailParams = state.trailParams;
        }
        if (state.gridSize) {
            this.gridSize = state.gridSize;
        }
    }
    
    perspective(fov, aspect, near, far) {
        const f = 1.0 / Math.tan(fov / 2);
        return new Float32Array([
            f / aspect, 0, 0, 0,
            0, f, 0, 0,
            0, 0, (far + near) / (near - far), -1,
            0, 0, (2 * far * near) / (near - far), 0
        ]);
    }
    
    lookAt(eye, center, up) {
        const z = this.normalize([eye[0] - center[0], eye[1] - center[1], eye[2] - center[2]]);
        const x = this.normalize(this.cross(up, z));
        const y = this.cross(z, x);
        
        return new Float32Array([
            x[0], y[0], z[0], 0,
            x[1], y[1], z[1], 0,
            x[2], y[2], z[2], 0,
            -this.dot(x, eye), -this.dot(y, eye), -this.dot(z, eye), 1
        ]);
    }
    
    normalize(v) {
        const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
        return [v[0] / len, v[1] / len, v[2] / len];
    }
    
    cross(a, b) {
        return [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]
        ];
    }
    
    dot(a, b) {
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    }
    
    identity() {
        return new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            0, 0, 0, 1
        ]);
    }
    
    rotateY(mat, angle) {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const rot = new Float32Array([
            c, 0, s, 0,
            0, 1, 0, 0,
            -s, 0, c, 0,
            0, 0, 0, 1
        ]);
        return this.multiply(mat, rot);
    }
    
    rotateX(mat, angle) {
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const rot = new Float32Array([
            1, 0, 0, 0,
            0, c, -s, 0,
            0, s, c, 0,
            0, 0, 0, 1
        ]);
        return this.multiply(mat, rot);
    }
    
    scale(mat, s) {
        const sc = new Float32Array([
            s, 0, 0, 0,
            0, s, 0, 0,
            0, 0, s, 0,
            0, 0, 0, 1
        ]);
        return this.multiply(mat, sc);
    }
    
    translate(mat, t) {
        const tr = new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            t[0], t[1], t[2], 1
        ]);
        return this.multiply(mat, tr);
    }
    
    multiply(a, b) {
        const result = new Float32Array(16);
        for (let i = 0; i < 4; i++) {
            for (let j = 0; j < 4; j++) {
                result[i * 4 + j] = 0;
                for (let k = 0; k < 4; k++) {
                    result[i * 4 + j] += a[k * 4 + j] * b[i * 4 + k];
                }
            }
        }
        return result;
    }
    
    render() {
        const gl = this.gl;
        
        gl.clearColor(0.1, 0.1, 0.15, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        
        const aspect = this.canvas.width / this.canvas.height;
        const projection = this.perspective(Math.PI / 4, aspect, 0.1, 100);
        
        const eye = [
            Math.sin(this.rotation.y) * Math.cos(this.rotation.x) * this.zoom * 15,
            Math.sin(this.rotation.x) * this.zoom * 15,
            Math.cos(this.rotation.y) * Math.cos(this.rotation.x) * this.zoom * 15
        ];
        const view = this.lookAt(eye, [0, 0, 0], [0, 1, 0]);
        
        let model = this.identity();
        model = this.scale(model, 1.0 / Math.max(this.gridSize.x, this.gridSize.y, this.gridSize.z));
        model = this.translate(model, [-this.gridSize.x / 2, -this.gridSize.y / 2, -this.gridSize.z / 2]);
        
        this.renderVelocityField(projection, view, model);
        this.renderTrailLines(projection, view, model);
        this.renderTrailPoints(projection, view, model);
        this.renderSelectedTrail(projection, view, model);
        this.renderParticles(projection, view, model);
        this.renderGrid(projection, view, model);
    }
    
    renderParticles(projection, view, model) {
        if (!this.programs.particle || this.particles.length === 0) return;
        
        const gl = this.gl;
        const program = this.programs.particle;
        
        gl.useProgram(program);
        
        const positions = new Float32Array(this.particles.length * 3);
        const colors = new Float32Array(this.particles.length * 3);
        const velocities = new Float32Array(this.particles.length * 3);
        
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            positions[i * 3] = p.x;
            positions[i * 3 + 1] = p.y;
            positions[i * 3 + 2] = p.z;
            
            const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
            colors[i * 3] = 0.2 + speed * 0.5;
            colors[i * 3 + 1] = 0.5 + speed * 0.3;
            colors[i * 3 + 2] = 1.0;
            
            velocities[i * 3] = p.vx;
            velocities[i * 3 + 1] = p.vy;
            velocities[i * 3 + 2] = p.vz;
        }
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.particlePosition);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
        const posLoc = gl.getAttribLocation(program, 'aPosition');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.particleColor);
        gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW);
        const colorLoc = gl.getAttribLocation(program, 'aColor');
        gl.enableVertexAttribArray(colorLoc);
        gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.particleVelocity);
        gl.bufferData(gl.ARRAY_BUFFER, velocities, gl.DYNAMIC_DRAW);
        const velLoc = gl.getAttribLocation(program, 'aVelocity');
        gl.enableVertexAttribArray(velLoc);
        gl.vertexAttribPointer(velLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        
        gl.drawArrays(gl.POINTS, 0, this.particles.length);
    }
    
    renderVelocityField(projection, view, model) {
        if (!this.programs.velocity || this.velocityField.length === 0) return;
        
        const gl = this.gl;
        const program = this.programs.velocity;
        
        gl.useProgram(program);
        
        const lineCount = this.velocityField.length;
        const starts = new Float32Array(lineCount * 2 * 3);
        const ends = new Float32Array(lineCount * 2 * 3);
        const alphas = new Float32Array(lineCount * 2);
        
        for (let i = 0; i < lineCount; i++) {
            const v = this.velocityField[i];
            const scale = 2.0;
            
            starts[i * 6] = v.x;
            starts[i * 6 + 1] = v.y;
            starts[i * 6 + 2] = v.z;
            starts[i * 6 + 3] = v.x;
            starts[i * 6 + 4] = v.y;
            starts[i * 6 + 5] = v.z;
            
            ends[i * 6] = v.x + v.vx * scale;
            ends[i * 6 + 1] = v.y + v.vy * scale;
            ends[i * 6 + 2] = v.z + v.vz * scale;
            ends[i * 6 + 3] = v.x + v.vx * scale;
            ends[i * 6 + 4] = v.y + v.vy * scale;
            ends[i * 6 + 5] = v.z + v.vz * scale;
            
            alphas[i * 2] = 0;
            alphas[i * 2 + 1] = 1;
        }
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityStart);
        gl.bufferData(gl.ARRAY_BUFFER, starts, gl.DYNAMIC_DRAW);
        const startLoc = gl.getAttribLocation(program, 'aStart');
        gl.enableVertexAttribArray(startLoc);
        gl.vertexAttribPointer(startLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityEnd);
        gl.bufferData(gl.ARRAY_BUFFER, ends, gl.DYNAMIC_DRAW);
        const endLoc = gl.getAttribLocation(program, 'aEnd');
        gl.enableVertexAttribArray(endLoc);
        gl.vertexAttribPointer(endLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityAlpha);
        gl.bufferData(gl.ARRAY_BUFFER, alphas, gl.DYNAMIC_DRAW);
        const alphaLoc = gl.getAttribLocation(program, 'aAlpha');
        gl.enableVertexAttribArray(alphaLoc);
        gl.vertexAttribPointer(alphaLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        
        gl.drawArrays(gl.LINES, 0, lineCount * 2);
    }
    
    renderGrid(projection, view, model) {
        const gl = this.gl;
        const program = this.programs.velocity;
        if (!program) return;
        
        gl.useProgram(program);
        
        const size = this.gridSize;
        const starts = [];
        const ends = [];
        const alphas = [];
        
        for (let i = 0; i <= size.x; i += 4) {
            starts.push(i, 0, 0, i, 0, 0);
            ends.push(i, size.y, 0, i, size.y, 0);
            alphas.push(0, 1);
        }
        
        for (let j = 0; j <= size.y; j += 4) {
            starts.push(0, j, 0, 0, j, 0);
            ends.push(size.x, j, 0, size.x, j, 0);
            alphas.push(0, 1);
        }
        
        const startBuffer = new Float32Array(starts);
        const endBuffer = new Float32Array(ends);
        const alphaBuffer = new Float32Array(alphas);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityStart);
        gl.bufferData(gl.ARRAY_BUFFER, startBuffer, gl.DYNAMIC_DRAW);
        const startLoc = gl.getAttribLocation(program, 'aStart');
        gl.enableVertexAttribArray(startLoc);
        gl.vertexAttribPointer(startLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityEnd);
        gl.bufferData(gl.ARRAY_BUFFER, endBuffer, gl.DYNAMIC_DRAW);
        const endLoc = gl.getAttribLocation(program, 'aEnd');
        gl.enableVertexAttribArray(endLoc);
        gl.vertexAttribPointer(endLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.velocityAlpha);
        gl.bufferData(gl.ARRAY_BUFFER, alphaBuffer, gl.DYNAMIC_DRAW);
        const alphaLoc = gl.getAttribLocation(program, 'aAlpha');
        gl.enableVertexAttribArray(alphaLoc);
        gl.vertexAttribPointer(alphaLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        
        gl.drawArrays(gl.LINES, 0, starts.length / 3);
    }
    
    renderTrailPoints(projection, view, model) {
        if (!this.programs.trailPoint || !this.trailParams.showTrails || this.trails.length === 0) return;
        
        const gl = this.gl;
        const program = this.programs.trailPoint;
        
        gl.useProgram(program);
        
        let totalPoints = 0;
        for (const trail of this.trails) {
            totalPoints += trail.points.length;
        }
        if (totalPoints === 0) return;
        
        const positions = new Float32Array(totalPoints * 3);
        const ages = new Float32Array(totalPoints);
        const indices = new Float32Array(totalPoints);
        
        let offset = 0;
        for (let i = 0; i < this.trails.length; i++) {
            const trail = this.trails[i];
            for (let j = 0; j < trail.points.length; j++) {
                const p = trail.points[j];
                positions[offset * 3] = p.x;
                positions[offset * 3 + 1] = p.y;
                positions[offset * 3 + 2] = p.z;
                ages[offset] = p.age;
                indices[offset] = i;
                offset++;
            }
        }
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailPointPosition);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
        const posLoc = gl.getAttribLocation(program, 'aPosition');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailPointAge);
        gl.bufferData(gl.ARRAY_BUFFER, ages, gl.DYNAMIC_DRAW);
        const ageLoc = gl.getAttribLocation(program, 'aAge');
        gl.enableVertexAttribArray(ageLoc);
        gl.vertexAttribPointer(ageLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailPointIndex);
        gl.bufferData(gl.ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
        const idxLoc = gl.getAttribLocation(program, 'aTrailIndex');
        gl.enableVertexAttribArray(idxLoc);
        gl.vertexAttribPointer(idxLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        gl.uniform1f(gl.getUniformLocation(program, 'uMaxAge'), this.trailParams.maxAge);
        
        gl.drawArrays(gl.POINTS, 0, totalPoints);
    }
    
    renderTrailLines(projection, view, model) {
        if (!this.programs.trailLine || !this.trailParams.showTrails || this.trails.length === 0) return;
        
        const gl = this.gl;
        const program = this.programs.trailLine;
        
        gl.useProgram(program);
        
        let totalSegments = 0;
        for (const trail of this.trails) {
            if (trail.points.length >= 2) {
                totalSegments += (trail.points.length - 1) * 2;
            }
        }
        if (totalSegments === 0) return;
        
        const positions = new Float32Array(totalSegments * 3);
        const alphas = new Float32Array(totalSegments);
        const colors = new Float32Array(totalSegments * 3);
        
        let offset = 0;
        const trailColors = [
            [0.0, 0.7, 1.0],
            [1.0, 0.5, 0.0],
            [0.5, 1.0, 0.3],
            [1.0, 0.3, 0.7],
            [0.7, 0.5, 1.0],
            [1.0, 1.0, 0.3]
        ];
        
        for (let i = 0; i < this.trails.length; i++) {
            const trail = this.trails[i];
            const baseColor = trailColors[i % trailColors.length];
            
            for (let j = 0; j < trail.points.length - 1; j++) {
                const p1 = trail.points[j];
                const p2 = trail.points[j + 1];
                
                const alpha1 = 1.0 - (p1.age / this.trailParams.maxAge);
                const alpha2 = 1.0 - (p2.age / this.trailParams.maxAge);
                
                positions[offset * 3] = p1.x;
                positions[offset * 3 + 1] = p1.y;
                positions[offset * 3 + 2] = p1.z;
                alphas[offset] = alpha1;
                colors[offset * 3] = baseColor[0];
                colors[offset * 3 + 1] = baseColor[1];
                colors[offset * 3 + 2] = baseColor[2];
                offset++;
                
                positions[offset * 3] = p2.x;
                positions[offset * 3 + 1] = p2.y;
                positions[offset * 3 + 2] = p2.z;
                alphas[offset] = alpha2;
                colors[offset * 3] = baseColor[0];
                colors[offset * 3 + 1] = baseColor[1];
                colors[offset * 3 + 2] = baseColor[2];
                offset++;
            }
        }
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLinePosition);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
        const posLoc = gl.getAttribLocation(program, 'aPosition');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLineAlpha);
        gl.bufferData(gl.ARRAY_BUFFER, alphas, gl.DYNAMIC_DRAW);
        const alphaLoc = gl.getAttribLocation(program, 'aAlpha');
        gl.enableVertexAttribArray(alphaLoc);
        gl.vertexAttribPointer(alphaLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLineColor);
        gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW);
        const colorLoc = gl.getAttribLocation(program, 'aColor');
        gl.enableVertexAttribArray(colorLoc);
        gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        
        gl.drawArrays(gl.LINES, 0, totalSegments);
    }
    
    renderSelectedTrail(projection, view, model) {
        if (!this.programs.trailLine || this.selectedTrail.length === 0) return;
        
        const gl = this.gl;
        const program = this.programs.trailLine;
        
        gl.useProgram(program);
        
        const totalSegments = (this.selectedTrail.length - 1) * 2;
        if (totalSegments <= 0) return;
        
        const positions = new Float32Array(totalSegments * 3);
        const alphas = new Float32Array(totalSegments);
        const colors = new Float32Array(totalSegments * 3);
        
        let offset = 0;
        const selectedColor = [1.0, 0.8, 0.0];
        
        for (let j = 0; j < this.selectedTrail.length - 1; j++) {
            const p1 = this.selectedTrail[j];
            const p2 = this.selectedTrail[j + 1];
            
            const alpha1 = 1.0 - (p1.age / this.trailParams.maxAge);
            const alpha2 = 1.0 - (p2.age / this.trailParams.maxAge);
            
            positions[offset * 3] = p1.x;
            positions[offset * 3 + 1] = p1.y;
            positions[offset * 3 + 2] = p1.z;
            alphas[offset] = alpha1 * 0.9;
            colors[offset * 3] = selectedColor[0];
            colors[offset * 3 + 1] = selectedColor[1];
            colors[offset * 3 + 2] = selectedColor[2];
            offset++;
            
            positions[offset * 3] = p2.x;
            positions[offset * 3 + 1] = p2.y;
            positions[offset * 3 + 2] = p2.z;
            alphas[offset] = alpha2 * 0.9;
            colors[offset * 3] = selectedColor[0];
            colors[offset * 3 + 1] = selectedColor[1];
            colors[offset * 3 + 2] = selectedColor[2];
            offset++;
        }
        
        gl.lineWidth(3.0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLinePosition);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
        const posLoc = gl.getAttribLocation(program, 'aPosition');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLineAlpha);
        gl.bufferData(gl.ARRAY_BUFFER, alphas, gl.DYNAMIC_DRAW);
        const alphaLoc = gl.getAttribLocation(program, 'aAlpha');
        gl.enableVertexAttribArray(alphaLoc);
        gl.vertexAttribPointer(alphaLoc, 1, gl.FLOAT, false, 0, 0);
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.trailLineColor);
        gl.bufferData(gl.ARRAY_BUFFER, colors, gl.DYNAMIC_DRAW);
        const colorLoc = gl.getAttribLocation(program, 'aColor');
        gl.enableVertexAttribArray(colorLoc);
        gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 0, 0);
        
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uProjection'), false, projection);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uView'), false, view);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uModel'), false, model);
        
        gl.drawArrays(gl.LINES, 0, totalSegments);
        
        gl.lineWidth(1.0);
    }
}
