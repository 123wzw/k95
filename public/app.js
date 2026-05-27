class FluidApp {
    constructor() {
        this.ws = null;
        this.renderer = null;
        this.frameCount = 0;
        this.lastFpsTime = Date.now();
        this.fps = 0;
        this.showParticles = true;
        this.showVelocity = true;
        this.showTrails = true;
        this.trailMaxAge = 3.0;
        this.trailRecordInterval = 0.05;
        this.selectedParticleId = 0;
        
        this.init();
    }
    
    init() {
        const canvas = document.getElementById('fluid-canvas');
        this.renderer = new FluidRenderer(canvas);
        
        this.connectWebSocket();
        this.bindEvents();
        this.animate();
    }
    
    connectWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            this.updateConnectionStatus(true);
            this.send({ type: 'getConfigs' });
        };
        
        this.ws.onclose = () => {
            this.updateConnectionStatus(false);
            setTimeout(() => this.connectWebSocket(), 3000);
        };
        
        this.ws.onerror = (error) => {
            console.error('WebSocket error:', error);
            this.updateConnectionStatus(false);
        };
        
        this.ws.onmessage = (event) => {
            this.handleMessage(JSON.parse(event.data));
        };
    }
    
    handleMessage(data) {
        switch (data.type) {
            case 'state':
                this.renderer.updateState(data);
                document.getElementById('frame-num').textContent = data.frame;
                this.frameCount++;
                
                if (data.debug) {
                    document.getElementById('current-dt').textContent = data.debug.currentDt.toFixed(5);
                    document.getElementById('substep-count').textContent = data.debug.subStepCount;
                    document.getElementById('max-velocity').textContent = data.debug.maxVelocity.toFixed(2);
                }
                break;
                
            case 'paramsUpdated':
                document.getElementById('viscosity').value = data.viscosity;
                document.getElementById('viscosity-value').textContent = data.viscosity.toFixed(3);
                document.getElementById('density').value = data.density;
                document.getElementById('density-value').textContent = data.density.toFixed(1);
                document.getElementById('gravity').value = data.gravity;
                document.getElementById('gravity-value').textContent = data.gravity.toFixed(1);
                break;
                
            case 'configsList':
                this.renderConfigList(data.configs);
                break;
                
            case 'configSaved':
                this.send({ type: 'getConfigs' });
                break;
                
            case 'configLoaded':
                alert(`已加载配置: ${data.config.sceneName}`);
                break;
                
            case 'configDeleted':
                this.send({ type: 'getConfigs' });
                break;
                
            case 'resetComplete':
                console.log('Simulation reset');
                break;
                
            case 'trailParamsUpdated':
                this.showTrails = data.showTrails;
                this.trailMaxAge = data.maxAge;
                this.trailRecordInterval = data.recordInterval;
                
                document.getElementById('show-trails').checked = data.showTrails;
                document.getElementById('trail-max-age').value = data.maxAge;
                document.getElementById('trail-max-age-value').textContent = data.maxAge.toFixed(1);
                break;
                
            case 'particleSelected':
                this.selectedParticleId = data.particleId;
                document.getElementById('selected-particle').value = data.particleId;
                break;
                
            case 'trailsCleared':
                console.log('Trails cleared');
                break;
        }
    }
    
    renderConfigList(configs) {
        const list = document.getElementById('config-list');
        if (configs.length === 0) {
            list.innerHTML = `
                <div class="config-item">
                    <div class="config-info">
                        <div class="config-name">暂无保存的配置</div>
                    </div>
                </div>
            `;
            return;
        }
        
        list.innerHTML = configs.map(config => `
            <div class="config-item">
                <div class="config-info">
                    <div class="config-name">${config.sceneName}</div>
                    <div class="config-date">${config.createdAt}</div>
                </div>
                <div class="config-actions">
                    <button class="icon-btn load" onclick="app.loadConfig(${config.id})" title="加载">📂</button>
                    <button class="icon-btn delete" onclick="app.deleteConfig(${config.id})" title="删除">🗑️</button>
                </div>
            </div>
        `).join('');
    }
    
    loadConfig(id) {
        this.send({ type: 'loadConfig', configId: id });
    }
    
    deleteConfig(id) {
        if (confirm('确定要删除此配置吗？')) {
            this.send({ type: 'deleteConfig', configId: id });
        }
    }
    
    send(data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(data));
        }
    }
    
    updateConnectionStatus(connected) {
        const dot = document.getElementById('connection-status');
        const text = document.getElementById('connection-text');
        
        if (connected) {
            dot.className = 'status-dot connected';
            text.textContent = '已连接';
        } else {
            dot.className = 'status-dot disconnected';
            text.textContent = '未连接';
        }
    }
    
    bindEvents() {
        document.getElementById('viscosity').addEventListener('input', (e) => {
            document.getElementById('viscosity-value').textContent = parseFloat(e.target.value).toFixed(3);
        });
        
        document.getElementById('density').addEventListener('input', (e) => {
            document.getElementById('density-value').textContent = parseFloat(e.target.value).toFixed(1);
        });
        
        document.getElementById('gravity').addEventListener('input', (e) => {
            document.getElementById('gravity-value').textContent = parseFloat(e.target.value).toFixed(1);
        });
        
        document.getElementById('apply-btn').addEventListener('click', () => {
            this.send({
                type: 'updateParams',
                viscosity: parseFloat(document.getElementById('viscosity').value),
                density: parseFloat(document.getElementById('density').value),
                gravity: parseFloat(document.getElementById('gravity').value)
            });
        });
        
        document.getElementById('reset-btn').addEventListener('click', () => {
            this.send({ type: 'reset' });
        });
        
        document.getElementById('save-btn').addEventListener('click', () => {
            const sceneName = document.getElementById('scene-name').value.trim();
            if (sceneName) {
                this.send({ type: 'saveConfig', sceneName });
                document.getElementById('scene-name').value = '';
            } else {
                alert('请输入场景名称');
            }
        });
        
        document.getElementById('show-particles').addEventListener('change', (e) => {
            this.showParticles = e.target.checked;
        });
        
        document.getElementById('show-velocity').addEventListener('change', (e) => {
            this.showVelocity = e.target.checked;
        });
        
        document.getElementById('show-trails').addEventListener('change', (e) => {
            this.showTrails = e.target.checked;
            this.updateTrailParams();
        });
        
        document.getElementById('trail-max-age').addEventListener('input', (e) => {
            document.getElementById('trail-max-age-value').textContent = parseFloat(e.target.value).toFixed(1);
        });
        
        document.getElementById('apply-trail-btn').addEventListener('click', () => {
            this.trailMaxAge = parseFloat(document.getElementById('trail-max-age').value);
            this.trailRecordInterval = parseFloat(document.getElementById('trail-interval').value);
            this.updateTrailParams();
        });
        
        document.getElementById('clear-trails-btn').addEventListener('click', () => {
            this.send({ type: 'clearTrails' });
        });
        
        document.getElementById('selected-particle').addEventListener('change', (e) => {
            const id = parseInt(e.target.value);
            if (!isNaN(id) && id >= 0) {
                this.selectedParticleId = id;
                this.send({ type: 'selectParticle', particleId: id });
            }
        });
    }
    
    updateTrailParams() {
        this.send({
            type: 'updateTrailParams',
            showTrails: this.showTrails,
            maxAge: this.trailMaxAge,
            recordInterval: this.trailRecordInterval
        });
    }
    
    animate() {
        requestAnimationFrame(() => this.animate());
        
        const now = Date.now();
        if (now - this.lastFpsTime >= 1000) {
            this.fps = this.frameCount;
            this.frameCount = 0;
            this.lastFpsTime = now;
            document.getElementById('fps').textContent = this.fps;
        }
        
        if (this.renderer) {
            if (!this.showParticles) {
                this.renderer.particles = [];
            }
            if (!this.showVelocity) {
                this.renderer.velocityField = [];
            }
            if (!this.showTrails) {
                this.renderer.trails = [];
                this.renderer.selectedTrail = [];
            }
            this.renderer.render();
        }
    }
}

const app = new FluidApp();
