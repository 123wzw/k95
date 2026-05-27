#!/usr/bin/env python3
import asyncio
import json
import sqlite3
import time
import math
from datetime import datetime
from aiohttp import web, WSMsgType, ClientError

class Vec3:
    def __init__(self, x, y, z):
        self.x = x
        self.y = y
        self.z = z
    
    def __add__(self, other):
        return Vec3(self.x + other.x, self.y + other.y, self.z + other.z)
    
    def __mul__(self, s):
        return Vec3(self.x * s, self.y * s, self.z * s)
    
    def length(self):
        return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z)

class TrailPoint:
    def __init__(self, pos, age):
        self.pos = pos
        self.age = age

class FluidSolver:
    def __init__(self, sizeX, sizeY, sizeZ, targetDt):
        self.sizeX = sizeX
        self.sizeY = sizeY
        self.sizeZ = sizeZ
        self.dx = 1.0 / sizeX
        self.targetDt = targetDt
        self.currentDt = targetDt
        self.viscosity = 0.1
        self.density = 1.0
        self.gravity = Vec3(0, -9.8, 0)
        self.subStepCount = 0
        self.maxVelocity = 0.0
        self.trailMaxAge = 3.0
        self.trailRecordInterval = 0.05
        self.trailLastRecordTime = 0.0
        self.simulationTime = 0.0
        self.selectedParticleId = 0
        self.showTrails = True
        
        total = sizeX * sizeY * sizeZ
        self.velX = [0.0] * total
        self.velY = [0.0] * total
        self.velZ = [0.0] * total
        self.velX0 = [0.0] * total
        self.velY0 = [0.0] * total
        self.velZ0 = [0.0] * total
        self.pressure = [0.0] * total
        self.divergence = [0.0] * total
        
        self.particles = []
        self.particleVel = []
        self.trailHistory = []
    
    def idx(self, x, y, z):
        return x + y * self.sizeX + z * self.sizeX * self.sizeY
    
    def initParticles(self, count):
        for i in range(count):
            x = (i % self.sizeX) + 0.5
            y = ((i // self.sizeX) % self.sizeY) + 0.5
            z = (i // (self.sizeX * self.sizeY)) + 0.5
            self.particles.append(Vec3(x, y, z))
            self.particleVel.append(Vec3(0, 0, 0))
            self.trailHistory.append([])
    
    def recordTrail(self):
        if not self.showTrails:
            return
        record_count = min(200, len(self.particles))
        for i in range(record_count):
            point = TrailPoint(self.particles[i], 0.0)
            self.trailHistory[i].append(point)
    
    def updateTrailAges(self, dt):
        if not self.showTrails:
            return
        max_points = int(self.trailMaxAge / self.trailRecordInterval) + 10
        record_count = min(200, len(self.particles))
        
        for i in range(record_count):
            for j in range(len(self.trailHistory[i]) - 1, -1, -1):
                self.trailHistory[i][j].age += dt
                if self.trailHistory[i][j].age > self.trailMaxAge:
                    del self.trailHistory[i][j]
            
            if len(self.trailHistory[i]) > max_points:
                excess = len(self.trailHistory[i]) - max_points
                del self.trailHistory[i][0:excess]
    
    def selectParticle(self, particleId):
        if 0 <= particleId < len(self.particles):
            self.selectedParticleId = particleId
    
    def getTrailForParticle(self, particleId):
        if 0 <= particleId < len(self.trailHistory):
            return self.trailHistory[particleId]
        return []
    
    def getAllTrails(self):
        record_count = min(200, len(self.trailHistory))
        return [self.trailHistory[i] for i in range(record_count)]
    
    def addVelocity(self, x, y, z, vx, vy, vz):
        if 0 < x < self.sizeX-1 and 0 < y < self.sizeY-1 and 0 < z < self.sizeZ-1:
            idx = self.idx(x, y, z)
            self.velX[idx] += vx
            self.velY[idx] += vy
            self.velZ[idx] += vz
    
    def setBoundary(self, field, b):
        N, M, L = self.sizeX, self.sizeY, self.sizeZ
        
        for j in range(1, M-1):
            for k in range(1, L-1):
                field[self.idx(0, j, k)] = -field[self.idx(1, j, k)] if b == 1 else field[self.idx(1, j, k)]
                field[self.idx(N-1, j, k)] = -field[self.idx(N-2, j, k)] if b == 1 else field[self.idx(N-2, j, k)]
        
        for i in range(1, N-1):
            for k in range(1, L-1):
                field[self.idx(i, 0, k)] = -field[self.idx(i, 1, k)] if b == 2 else field[self.idx(i, 1, k)]
                field[self.idx(i, M-1, k)] = -field[self.idx(i, M-2, k)] if b == 2 else field[self.idx(i, M-2, k)]
        
        for i in range(1, N-1):
            for j in range(1, M-1):
                field[self.idx(i, j, 0)] = -field[self.idx(i, j, 1)] if b == 3 else field[self.idx(i, j, 1)]
                field[self.idx(i, j, L-1)] = -field[self.idx(i, j, L-2)] if b == 3 else field[self.idx(i, j, L-2)]
    
    def computeMaxVelocity(self):
        max_vel = 0.0
        for i in range(self.sizeX):
            for j in range(self.sizeY):
                for k in range(self.sizeZ):
                    idx = self.idx(i, j, k)
                    vx, vy, vz = self.velX[idx], self.velY[idx], self.velZ[idx]
                    speed = math.sqrt(vx*vx + vy*vy + vz*vz)
                    if speed > max_vel:
                        max_vel = speed
        self.maxVelocity = max_vel
        return max_vel
    
    def computeAdaptiveDt(self):
        self.computeMaxVelocity()
        
        cfl_number = 0.4
        
        if self.maxVelocity > 1e-6:
            dt_cfl = cfl_number * self.dx / self.maxVelocity
        else:
            dt_cfl = self.targetDt
        
        dt_diffusion = 0.125 * self.dx * self.dx / max(self.viscosity, 1e-10)
        
        dt = min(dt_cfl, dt_diffusion)
        dt = min(dt, self.targetDt * 2.0)
        dt = max(dt, 1e-4)
        
        self.currentDt = dt
        return dt
    
    def diffuse(self, x, x0, diff, b, dt):
        a = dt * diff / (self.dx * self.dx)
        iter_count = 40 if diff > 0.5 else 20
        
        for k in range(iter_count):
            for i in range(1, self.sizeX-1):
                for j in range(1, self.sizeY-1):
                    for l in range(1, self.sizeZ-1):
                        idx = self.idx(i, j, l)
                        sum_val = (x[self.idx(i+1, j, l)] + x[self.idx(i-1, j, l)] +
                                   x[self.idx(i, j+1, l)] + x[self.idx(i, j-1, l)] +
                                   x[self.idx(i, j, l+1)] + x[self.idx(i, j, l-1)])
                        x[idx] = (x0[idx] + a * sum_val) / (1.0 + 6.0 * a)
            self.setBoundary(x, b)
    
    def advect(self, d, d0, velX, velY, velZ, b, dt):
        dt0 = dt / self.dx
        for i in range(1, self.sizeX-1):
            for j in range(1, self.sizeY-1):
                for k in range(1, self.sizeZ-1):
                    idx = self.idx(i, j, k)
                    x = float(i) - dt0 * velX[idx]
                    y = float(j) - dt0 * velY[idx]
                    z = float(k) - dt0 * velZ[idx]
                    
                    x = max(0.5, min(self.sizeX - 1.5, x))
                    y = max(0.5, min(self.sizeY - 1.5, y))
                    z = max(0.5, min(self.sizeZ - 1.5, z))
                    
                    i0, i1 = int(x), int(x) + 1
                    j0, j1 = int(y), int(y) + 1
                    k0, k1 = int(z), int(z) + 1
                    
                    s1, s0 = x - i0, 1.0 - (x - i0)
                    t1, t0 = y - j0, 1.0 - (y - j0)
                    u1, u0 = z - k0, 1.0 - (z - k0)
                    
                    d[idx] = (s0 * (t0 * (u0 * d0[self.idx(i0, j0, k0)] + u1 * d0[self.idx(i0, j0, k1)]) +
                                  t1 * (u0 * d0[self.idx(i0, j1, k0)] + u1 * d0[self.idx(i0, j1, k1)])) +
                              s1 * (t0 * (u0 * d0[self.idx(i1, j0, k0)] + u1 * d0[self.idx(i1, j0, k1)]) +
                                  t1 * (u0 * d0[self.idx(i1, j1, k0)] + u1 * d0[self.idx(i1, j1, k1)])))
        self.setBoundary(d, b)
    
    def project(self):
        h = self.dx
        
        for i in range(1, self.sizeX-1):
            for j in range(1, self.sizeY-1):
                for k in range(1, self.sizeZ-1):
                    idx = self.idx(i, j, k)
                    self.divergence[idx] = -0.5 * h * (
                        self.velX[self.idx(i+1, j, k)] - self.velX[self.idx(i-1, j, k)] +
                        self.velY[self.idx(i, j+1, k)] - self.velY[self.idx(i, j-1, k)] +
                        self.velZ[self.idx(i, j, k+1)] - self.velZ[self.idx(i, j, k-1)]
                    )
                    self.pressure[idx] = 0.0
        
        self.setBoundary(self.divergence, 0)
        self.setBoundary(self.pressure, 0)
        
        for k in range(20):
            for i in range(1, self.sizeX-1):
                for j in range(1, self.sizeY-1):
                    for l in range(1, self.sizeZ-1):
                        idx = self.idx(i, j, l)
                        sum_val = (self.pressure[self.idx(i+1, j, l)] + self.pressure[self.idx(i-1, j, l)] +
                                   self.pressure[self.idx(i, j+1, l)] + self.pressure[self.idx(i, j-1, l)] +
                                   self.pressure[self.idx(i, j, l+1)] + self.pressure[self.idx(i, j, l-1)])
                        self.pressure[idx] = (self.divergence[idx] + sum_val) / 6.0
            self.setBoundary(self.pressure, 0)
        
        for i in range(1, self.sizeX-1):
            for j in range(1, self.sizeY-1):
                for k in range(1, self.sizeZ-1):
                    idx = self.idx(i, j, k)
                    self.velX[idx] -= 0.5 * (self.pressure[self.idx(i+1, j, k)] - self.pressure[self.idx(i-1, j, k)]) / h
                    self.velY[idx] -= 0.5 * (self.pressure[self.idx(i, j+1, k)] - self.pressure[self.idx(i, j-1, k)]) / h
                    self.velZ[idx] -= 0.5 * (self.pressure[self.idx(i, j, k+1)] - self.pressure[self.idx(i, j, k-1)]) / h
        
        self.setBoundary(self.velX, 1)
        self.setBoundary(self.velY, 2)
        self.setBoundary(self.velZ, 3)
    
    def addForce(self, dt):
        for i in range(1, self.sizeX-1):
            for j in range(1, self.sizeY-1):
                for k in range(1, self.sizeZ-1):
                    idx = self.idx(i, j, k)
                    self.velY[idx] += dt * self.gravity.y
    
    def subStep(self, dt):
        self.addForce(dt)
        
        self.velX, self.velX0 = self.velX0, self.velX
        self.diffuse(self.velX, self.velX0, self.viscosity, 1, dt)
        self.velY, self.velY0 = self.velY0, self.velY
        self.diffuse(self.velY, self.velY0, self.viscosity, 2, dt)
        self.velZ, self.velZ0 = self.velZ0, self.velZ
        self.diffuse(self.velZ, self.velZ0, self.viscosity, 3, dt)
        
        self.project()
        
        self.velX, self.velX0 = self.velX0, self.velX
        self.velY, self.velY0 = self.velY0, self.velY
        self.velZ, self.velZ0 = self.velZ0, self.velZ
        self.advect(self.velX, self.velX0, self.velX0, self.velY0, self.velZ0, 1, dt)
        self.advect(self.velY, self.velY0, self.velX0, self.velY0, self.velZ0, 2, dt)
        self.advect(self.velZ, self.velZ0, self.velX0, self.velY0, self.velZ0, 3, dt)
        
        self.project()
    
    def clampVelocity(self):
        max_allowed = 50.0
        for i in range(self.sizeX):
            for j in range(self.sizeY):
                for k in range(self.sizeZ):
                    idx = self.idx(i, j, k)
                    vx, vy, vz = self.velX[idx], self.velY[idx], self.velZ[idx]
                    speed = math.sqrt(vx*vx + vy*vy + vz*vz)
                    if speed > max_allowed:
                        scale = max_allowed / speed
                        self.velX[idx] = vx * scale
                        self.velY[idx] = vy * scale
                        self.velZ[idx] = vz * scale
    
    def step(self):
        self.computeAdaptiveDt()
        
        remaining_time = self.targetDt
        self.subStepCount = 0
        
        while remaining_time > 1e-6 and self.subStepCount < 10:
            dt = min(self.currentDt, remaining_time)
            self.subStep(dt)
            self.clampVelocity()
            remaining_time -= dt
            self.subStepCount += 1
        
        self.updateParticles(self.targetDt)
        
        self.simulationTime += self.targetDt
        
        if self.showTrails and (self.simulationTime - self.trailLastRecordTime) >= self.trailRecordInterval:
            self.recordTrail()
            self.trailLastRecordTime = self.simulationTime
        
        self.updateTrailAges(self.targetDt)
    
    def updateParticles(self, dt):
        for i in range(len(self.particles)):
            p = self.particles[i]
            v = self.particleVel[i]
            
            ix = max(0, min(self.sizeX-1, int(p.x)))
            iy = max(0, min(self.sizeY-1, int(p.y)))
            iz = max(0, min(self.sizeZ-1, int(p.z)))
            idx = self.idx(ix, iy, iz)
            
            v.x = self.velX[idx]
            v.y = self.velY[idx]
            v.z = self.velZ[idx]
            
            p.x += v.x * dt * 5.0
            p.y += v.y * dt * 5.0
            p.z += v.z * dt * 5.0
            
            p.x = max(0.5, min(self.sizeX - 1.5, p.x))
            p.y = max(0.5, min(self.sizeY - 1.5, p.y))
            p.z = max(0.5, min(self.sizeZ - 1.5, p.z))
    
    def getVelocityAt(self, x, y, z):
        if 0 <= x < self.sizeX and 0 <= y < self.sizeY and 0 <= z < self.sizeZ:
            idx = self.idx(x, y, z)
            return Vec3(self.velX[idx], self.velY[idx], self.velZ[idx])
        return Vec3(0, 0, 0)
    
    def getPressureAt(self, x, y, z):
        if 0 <= x < self.sizeX and 0 <= y < self.sizeY and 0 <= z < self.sizeZ:
            return self.pressure[self.idx(x, y, z)]
        return 0.0

class FluidServer:
    def __init__(self):
        self.app = web.Application()
        self.ws_clients = set()
        self.frame_num = 0
        self.db = None
        self.solver = None
        self.setup_routes()
    
    def init_db(self):
        self.db = sqlite3.connect('fluid_simulation.db')
        self.db.execute('''
            CREATE TABLE IF NOT EXISTS simulation_configs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sceneName TEXT NOT NULL,
                viscosity REAL NOT NULL,
                density REAL NOT NULL,
                gravity REAL NOT NULL,
                createdAt TEXT NOT NULL
            )
        ''')
        self.db.commit()
    
    def init_solver(self):
        self.solver = FluidSolver(32, 32, 32, 0.05)
        self.solver.initParticles(1000)
        for _ in range(10):
            self.solver.addVelocity(16, 16, 16, 5.0, 2.0, 3.0)
    
    def setup_routes(self):
        self.app.router.add_get('/', self.handle_index)
        self.app.router.add_get('/ws', self.handle_websocket)
        self.app.router.add_static('/shaders', 'shaders')
        self.app.router.add_static('/', 'public')
    
    async def handle_index(self, request):
        return web.FileResponse('public/index.html')
    
    async def handle_websocket(self, request):
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        
        self.ws_clients.add(ws)
        print(f"Client connected. Total clients: {len(self.ws_clients)}")
        
        await self.send_configs(ws)
        
        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    await self.handle_message(ws, json.loads(msg.data))
                elif msg.type == WSMsgType.ERROR:
                    print(f"WebSocket error: {ws.exception()}")
        except Exception as e:
            print(f"WebSocket exception: {e}")
        finally:
            self.ws_clients.discard(ws)
            print(f"Client disconnected. Total clients: {len(self.ws_clients)}")
        
        return ws
    
    async def handle_message(self, ws, data):
        msg_type = data.get('type')
        
        if msg_type == 'updateParams':
            if 'viscosity' in data:
                self.solver.viscosity = data['viscosity']
            if 'density' in data:
                self.solver.density = data['density']
            if 'gravity' in data:
                self.solver.gravity.y = data['gravity']
            
            await self.broadcast({
                'type': 'paramsUpdated',
                'viscosity': self.solver.viscosity,
                'density': self.solver.density,
                'gravity': self.solver.gravity.y
            })
        
        elif msg_type == 'saveConfig':
            scene_name = data.get('sceneName', 'default')
            created_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            cursor = self.db.cursor()
            cursor.execute('''
                INSERT INTO simulation_configs (sceneName, viscosity, density, gravity, createdAt)
                VALUES (?, ?, ?, ?, ?)
            ''', (scene_name, self.solver.viscosity, self.solver.density, self.solver.gravity.y, created_at))
            self.db.commit()
            config_id = cursor.lastrowid
            
            await self.broadcast({
                'type': 'configSaved',
                'configId': config_id,
                'sceneName': scene_name
            })
            await self.broadcast_configs()
        
        elif msg_type == 'loadConfig':
            config_id = data['configId']
            cursor = self.db.cursor()
            cursor.execute('SELECT sceneName, viscosity, density, gravity FROM simulation_configs WHERE id = ?', (config_id,))
            row = cursor.fetchone()
            if row:
                scene_name, viscosity, density, gravity = row
                self.solver.viscosity = viscosity
                self.solver.density = density
                self.solver.gravity.y = gravity
                
                await self.broadcast({
                    'type': 'configLoaded',
                    'config': {
                        'id': config_id,
                        'sceneName': scene_name,
                        'viscosity': viscosity,
                        'density': density,
                        'gravity': gravity,
                        'createdAt': row[4] if len(row) > 4 else ''
                    }
                })
        
        elif msg_type == 'getConfigs':
            await self.send_configs(ws)
        
        elif msg_type == 'deleteConfig':
            config_id = data['configId']
            self.db.execute('DELETE FROM simulation_configs WHERE id = ?', (config_id,))
            self.db.commit()
            
            await self.broadcast({
                'type': 'configDeleted',
                'configId': config_id
            })
            await self.broadcast_configs()
        
        elif msg_type == 'reset':
            total = self.solver.sizeX * self.solver.sizeY * self.solver.sizeZ
            for i in range(total):
                self.solver.velX[i] = 0.0
                self.solver.velY[i] = 0.0
                self.solver.velZ[i] = 0.0
                self.solver.pressure[i] = 0.0
            
            for i in range(len(self.solver.trailHistory)):
                self.solver.trailHistory[i].clear()
            
            await self.broadcast({'type': 'resetComplete'})
        
        elif msg_type == 'updateTrailParams':
            if 'showTrails' in data:
                self.solver.showTrails = data['showTrails']
            if 'maxAge' in data:
                self.solver.trailMaxAge = data['maxAge']
            if 'recordInterval' in data:
                self.solver.trailRecordInterval = data['recordInterval']
            
            await self.broadcast({
                'type': 'trailParamsUpdated',
                'showTrails': self.solver.showTrails,
                'maxAge': self.solver.trailMaxAge,
                'recordInterval': self.solver.trailRecordInterval
            })
        
        elif msg_type == 'selectParticle':
            particle_id = data['particleId']
            self.solver.selectParticle(particle_id)
            
            await self.broadcast({
                'type': 'particleSelected',
                'particleId': particle_id
            })
        
        elif msg_type == 'clearTrails':
            for i in range(len(self.solver.trailHistory)):
                self.solver.trailHistory[i].clear()
            
            await self.broadcast({'type': 'trailsCleared'})
    
    async def send_configs(self, ws):
        cursor = self.db.cursor()
        cursor.execute('SELECT id, sceneName, viscosity, density, gravity, createdAt FROM simulation_configs ORDER BY createdAt DESC')
        rows = cursor.fetchall()
        configs = []
        for row in rows:
            configs.append({
                'id': row[0],
                'sceneName': row[1],
                'viscosity': row[2],
                'density': row[3],
                'gravity': row[4],
                'createdAt': row[5]
            })
        
        await ws.send_json({
            'type': 'configsList',
            'configs': configs
        })
    
    async def broadcast_configs(self):
        cursor = self.db.cursor()
        cursor.execute('SELECT id, sceneName, viscosity, density, gravity, createdAt FROM simulation_configs ORDER BY createdAt DESC')
        rows = cursor.fetchall()
        configs = []
        for row in rows:
            configs.append({
                'id': row[0],
                'sceneName': row[1],
                'viscosity': row[2],
                'density': row[3],
                'gravity': row[4],
                'createdAt': row[5]
            })
        
        await self.broadcast({
            'type': 'configsList',
            'configs': configs
        })
    
    async def broadcast(self, data):
        message = json.dumps(data)
        for ws in list(self.ws_clients):
            try:
                await ws.send_str(message)
            except Exception as e:
                print(f"Broadcast error: {e}")
                self.ws_clients.discard(ws)
    
    async def simulation_loop(self):
        while True:
            self.solver.step()
            self.frame_num += 1
            
            if self.frame_num % 2 == 0:
                await self.send_state()
            
            await asyncio.sleep(0.016)
    
    async def send_state(self):
        particles = []
        max_particles = min(500, len(self.solver.particles))
        for i in range(max_particles):
            p = self.solver.particles[i]
            v = self.solver.particleVel[i]
            particles.append({
                'x': p.x,
                'y': p.y,
                'z': p.z,
                'vx': v.x,
                'vy': v.y,
                'vz': v.z,
                'id': i,
                'isSelected': (i == self.solver.selectedParticleId)
            })
        
        velocity_field = []
        step = 2
        for x in range(0, self.solver.sizeX, step):
            for y in range(0, self.solver.sizeY, step):
                for z in range(0, self.solver.sizeZ, step):
                    vel = self.solver.getVelocityAt(x, y, z)
                    if vel.length() > 0.01:
                        velocity_field.append({
                            'x': x,
                            'y': y,
                            'z': z,
                            'vx': vel.x,
                            'vy': vel.y,
                            'vz': vel.z
                        })
        
        pressure_field = []
        for x in range(0, self.solver.sizeX, step):
            for y in range(0, self.solver.sizeY, step):
                for z in range(0, self.solver.sizeZ, step):
                    p = self.solver.getPressureAt(x, y, z)
                    if abs(p) > 0.001:
                        pressure_field.append({
                            'x': x,
                            'y': y,
                            'z': z,
                            'p': p
                        })
        
        trails = []
        if self.solver.showTrails:
            trail_count = min(50, len(self.solver.trailHistory))
            for i in range(trail_count):
                trail_points = []
                history = self.solver.trailHistory[i]
                for point in history:
                    trail_points.append({
                        'x': point.pos.x,
                        'y': point.pos.y,
                        'z': point.pos.z,
                        'age': point.age
                    })
                trails.append({
                    'particleId': i,
                    'points': trail_points,
                    'isSelected': (i == self.solver.selectedParticleId)
                })
        
        selected_trail = []
        if 0 <= self.solver.selectedParticleId < len(self.solver.trailHistory):
            history = self.solver.trailHistory[self.solver.selectedParticleId]
            for point in history:
                selected_trail.append({
                    'x': point.pos.x,
                    'y': point.pos.y,
                    'z': point.pos.z,
                    'age': point.age
                })
        
        state = {
            'type': 'state',
            'frame': self.frame_num,
            'params': {
                'viscosity': self.solver.viscosity,
                'density': self.solver.density,
                'gravity': self.solver.gravity.y
            },
            'debug': {
                'currentDt': self.solver.currentDt,
                'targetDt': self.solver.targetDt,
                'subStepCount': self.solver.subStepCount,
                'maxVelocity': self.solver.maxVelocity,
                'dx': self.solver.dx,
                'simulationTime': self.solver.simulationTime
            },
            'trailParams': {
                'showTrails': self.solver.showTrails,
                'maxAge': self.solver.trailMaxAge,
                'recordInterval': self.solver.trailRecordInterval,
                'selectedParticleId': self.solver.selectedParticleId
            },
            'particles': particles,
            'velocityField': velocity_field,
            'pressureField': pressure_field,
            'trails': trails,
            'selectedTrail': selected_trail,
            'gridSize': {
                'x': self.solver.sizeX,
                'y': self.solver.sizeY,
                'z': self.solver.sizeZ
            }
        }
        
        await self.broadcast(state)
    
    async def start(self, host='0.0.0.0', port=8080):
        self.init_db()
        self.init_solver()
        
        asyncio.create_task(self.simulation_loop())
        
        runner = web.AppRunner(self.app)
        await runner.setup()
        site = web.TCPSite(runner, host, port)
        await site.start()
        
        print(f"3D Fluid Dynamics Simulator running on http://{host}:{port}")
        print("Press Ctrl+C to stop")
        
        while True:
            await asyncio.sleep(3600)

if __name__ == '__main__':
    server = FluidServer()
    asyncio.run(server.start())
