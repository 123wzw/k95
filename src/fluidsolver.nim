import std/math, std/algorithm, std/tables

type
  Vec3* = object
    x*, y*, z*: float64

  TrailPoint* = object
    pos*: Vec3
    age*: float64

  FluidSolver* = object
    sizeX*, sizeY*, sizeZ*: int
    dx*: float64
    targetDt*: float64
    currentDt*: float64
    viscosity*: float64
    density*: float64
    gravity*: Vec3
    velX*, velY*, velZ*: seq[float64]
    velX0*, velY0*, velZ0*: seq[float64]
    pressure*: seq[float64]
    divergence*: seq[float64]
    particles*: seq[Vec3]
    particleVel*: seq[Vec3]
    subStepCount*: int
    maxVelocity*: float64
    trailHistory*: seq[seq[TrailPoint]]
    trailMaxAge*: float64
    trailRecordInterval*: float64
    trailLastRecordTime*: float64
    simulationTime*: float64
    selectedParticleId*: int
    showTrails*: bool

proc newVec3*(x, y, z: float64): Vec3 =
  result.x = x
  result.y = y
  result.z = z

proc `+`*(a, b: Vec3): Vec3 =
  result.x = a.x + b.x
  result.y = a.y + b.y
  result.z = a.z + b.z

proc `-`*(a, b: Vec3): Vec3 =
  result.x = a.x - b.x
  result.y = a.y - b.y
  result.z = a.z - b.z

proc `*`*(a: Vec3, s: float64): Vec3 =
  result.x = a.x * s
  result.y = a.y * s
  result.z = a.z * s

proc len*(v: Vec3): float64 =
  sqrt(v.x * v.x + v.y * v.y + v.z * v.z)

proc idx(s: FluidSolver, x, y, z: int): int =
  result = x + y * s.sizeX + z * s.sizeX * s.sizeY

proc newFluidSolver*(sizeX, sizeY, sizeZ: int, targetDt: float64): FluidSolver =
  result.sizeX = sizeX
  result.sizeY = sizeY
  result.sizeZ = sizeZ
  result.dx = 1.0 / float64(sizeX)
  result.targetDt = targetDt
  result.currentDt = targetDt
  result.viscosity = 0.1
  result.density = 1.0
  result.gravity = newVec3(0.0, -9.8, 0.0)
  result.subStepCount = 0
  result.maxVelocity = 0.0
  
  result.trailMaxAge = 3.0
  result.trailRecordInterval = 0.05
  result.trailLastRecordTime = 0.0
  result.simulationTime = 0.0
  result.selectedParticleId = 0
  result.showTrails = true
  
  let totalCells = sizeX * sizeY * sizeZ
  result.velX = newSeq[float64](totalCells)
  result.velY = newSeq[float64](totalCells)
  result.velZ = newSeq[float64](totalCells)
  result.velX0 = newSeq[float64](totalCells)
  result.velY0 = newSeq[float64](totalCells)
  result.velZ0 = newSeq[float64](totalCells)
  result.pressure = newSeq[float64](totalCells)
  result.divergence = newSeq[float64](totalCells)
  
  result.particles = @[]
  result.particleVel = @[]
  result.trailHistory = @[]

proc initParticles*(s: var FluidSolver, count: int) =
  for i in 0 ..< count:
    let x = float64(i mod s.sizeX) + 0.5
    let y = float64((i div s.sizeX) mod s.sizeY) + 0.5
    let z = float64(i div (s.sizeX * s.sizeY)) + 0.5
    s.particles.add(newVec3(x, y, z))
    s.particleVel.add(newVec3(0, 0, 0))
    s.trailHistory.add(@[])

proc recordTrail*(s: var FluidSolver) =
  if not s.showTrails: return
  
  let recordCount = min(200, s.particles.len)
  for i in 0 ..< recordCount:
    let point = TrailPoint(
      pos: s.particles[i],
      age: 0.0
    )
    s.trailHistory[i].add(point)

proc updateTrailAges*(s: var FluidSolver, dt: float64) =
  if not s.showTrails: return
  
  let maxTrailPoints = int(s.trailMaxAge / s.trailRecordInterval) + 10
  let recordCount = min(200, s.particles.len)
  
  for i in 0 ..< recordCount:
    for j in countdown(s.trailHistory[i].len - 1, 0, -1):
      s.trailHistory[i][j].age += dt
      if s.trailHistory[i][j].age > s.trailMaxAge:
        s.trailHistory[i].delete(j)
    
    if s.trailHistory[i].len > maxTrailPoints:
      let excess = s.trailHistory[i].len - maxTrailPoints
      s.trailHistory[i].delete(0, excess - 1)

proc setTrailParams*(s: var FluidSolver, maxAge, recordInterval: float64) =
  s.trailMaxAge = maxAge
  s.trailRecordInterval = recordInterval

proc selectParticle*(s: var FluidSolver, particleId: int) =
  if particleId >= 0 and particleId < s.particles.len:
    s.selectedParticleId = particleId

proc getTrailForParticle*(s: FluidSolver, particleId: int): seq[TrailPoint] =
  if particleId >= 0 and particleId < s.trailHistory.len:
    result = s.trailHistory[particleId]
  else:
    result = @[]

proc getAllTrails*(s: FluidSolver): seq[seq[TrailPoint]] =
  let recordCount = min(200, s.trailHistory.len)
  result = newSeq[seq[TrailPoint]](recordCount)
  for i in 0 ..< recordCount:
    result[i] = s.trailHistory[i]

proc setBoundary(s: var FluidSolver, field: var seq[float64], b: int) =
  let N = s.sizeX
  let M = s.sizeY
  let L = s.sizeZ
  
  for j in 1 ..< M - 1:
    for k in 1 ..< L - 1:
      field[s.idx(0, j, k)] = if b == 1: -field[s.idx(1, j, k)] else: field[s.idx(1, j, k)]
      field[s.idx(N-1, j, k)] = if b == 1: -field[s.idx(N-2, j, k)] else: field[s.idx(N-2, j, k)]
  
  for i in 1 ..< N - 1:
    for k in 1 ..< L - 1:
      field[s.idx(i, 0, k)] = if b == 2: -field[s.idx(i, 1, k)] else: field[s.idx(i, 1, k)]
      field[s.idx(i, M-1, k)] = if b == 2: -field[s.idx(i, M-2, k)] else: field[s.idx(i, M-2, k)]
  
  for i in 1 ..< N - 1:
    for j in 1 ..< M - 1:
      field[s.idx(i, j, 0)] = if b == 3: -field[s.idx(i, j, 1)] else: field[s.idx(i, j, 1)]
      field[s.idx(i, j, L-1)] = if b == 3: -field[s.idx(i, j, L-2)] else: field[s.idx(i, j, L-2)]

proc computeMaxVelocity*(s: var FluidSolver): float64 =
  result = 0.0
  for i in 0 ..< s.sizeX:
    for j in 0 ..< s.sizeY:
      for k in 0 ..< s.sizeZ:
        let idx = s.idx(i, j, k)
        let vx = s.velX[idx]
        let vy = s.velY[idx]
        let vz = s.velZ[idx]
        let speed = sqrt(vx * vx + vy * vy + vz * vz)
        if speed > result:
          result = speed
  s.maxVelocity = result

proc computeAdaptiveDt*(s: var FluidSolver): float64 =
  s.computeMaxVelocity()
  
  let cflNumber = 0.4
  
  let dtCFL = if s.maxVelocity > 1e-6:
      cflNumber * s.dx / s.maxVelocity
    else:
      s.targetDt
  
  let dtDiffusion = 0.125 * s.dx * s.dx / max(s.viscosity, 1e-10)
  
  result = min(dtCFL, dtDiffusion)
  result = min(result, s.targetDt * 2.0)
  result = max(result, 1e-4)
  
  s.currentDt = result

proc diffuse(s: var FluidSolver, x, x0: var seq[float64], diff: float64, b: int, dt: float64) =
  let a = dt * diff / (s.dx * s.dx)
  let iterCount = if diff > 0.5: 40 else: 20
  
  for k in 0 ..< iterCount:
    for i in 1 ..< s.sizeX - 1:
      for j in 1 ..< s.sizeY - 1:
        for l in 1 ..< s.sizeZ - 1:
          let idx = s.idx(i, j, l)
          let sum = x[s.idx(i+1, j, l)] + x[s.idx(i-1, j, l)] +
                    x[s.idx(i, j+1, l)] + x[s.idx(i, j-1, l)] +
                    x[s.idx(i, j, l+1)] + x[s.idx(i, j, l-1)]
          x[idx] = (x0[idx] + a * sum) / (1.0 + 6.0 * a)
    s.setBoundary(x, b)

proc advect(s: var FluidSolver, d, d0, velX, velY, velZ: seq[float64], b: int, dt: float64) =
  let dt0 = dt / s.dx
  for i in 1 ..< s.sizeX - 1:
    for j in 1 ..< s.sizeY - 1:
      for k in 1 ..< s.sizeZ - 1:
        let idx = s.idx(i, j, k)
        var x = float64(i) - dt0 * velX[idx]
        var y = float64(j) - dt0 * velY[idx]
        var z = float64(k) - dt0 * velZ[idx]
        
        x = clamp(x, 0.5, float64(s.sizeX) - 1.5)
        y = clamp(y, 0.5, float64(s.sizeY) - 1.5)
        z = clamp(z, 0.5, float64(s.sizeZ) - 1.5)
        
        let i0 = int(x)
        let i1 = i0 + 1
        let j0 = int(y)
        let j1 = j0 + 1
        let k0 = int(z)
        let k1 = k0 + 1
        
        let s1 = x - float64(i0)
        let s0 = 1.0 - s1
        let t1 = y - float64(j0)
        let t0 = 1.0 - t1
        let u1 = z - float64(k0)
        let u0 = 1.0 - u1
        
        d[idx] = s0 * (t0 * (u0 * d0[s.idx(i0, j0, k0)] + u1 * d0[s.idx(i0, j0, k1)]) +
                       t1 * (u0 * d0[s.idx(i0, j1, k0)] + u1 * d0[s.idx(i0, j1, k1)])) +
                 s1 * (t0 * (u0 * d0[s.idx(i1, j0, k0)] + u1 * d0[s.idx(i1, j0, k1)]) +
                       t1 * (u0 * d0[s.idx(i1, j1, k0)] + u1 * d0[s.idx(i1, j1, k1)]))
  s.setBoundary(d, b)

proc project(s: var FluidSolver) =
  let h = s.dx
  
  for i in 1 ..< s.sizeX - 1:
    for j in 1 ..< s.sizeY - 1:
      for k in 1 ..< s.sizeZ - 1:
        let idx = s.idx(i, j, k)
        s.divergence[idx] = -0.5 * h * (
          s.velX[s.idx(i+1, j, k)] - s.velX[s.idx(i-1, j, k)] +
          s.velY[s.idx(i, j+1, k)] - s.velY[s.idx(i, j-1, k)] +
          s.velZ[s.idx(i, j, k+1)] - s.velZ[s.idx(i, j, k-1)]
        )
        s.pressure[idx] = 0.0
  
  s.setBoundary(s.divergence, 0)
  s.setBoundary(s.pressure, 0)
  
  for k in 0 ..< 20:
    for i in 1 ..< s.sizeX - 1:
      for j in 1 ..< s.sizeY - 1:
        for l in 1 ..< s.sizeZ - 1:
          let idx = s.idx(i, j, l)
          let sum = s.pressure[s.idx(i+1, j, l)] + s.pressure[s.idx(i-1, j, l)] +
                    s.pressure[s.idx(i, j+1, l)] + s.pressure[s.idx(i, j-1, l)] +
                    s.pressure[s.idx(i, j, l+1)] + s.pressure[s.idx(i, j, l-1)]
          s.pressure[idx] = (s.divergence[idx] + sum) / 6.0
    s.setBoundary(s.pressure, 0)
  
  for i in 1 ..< s.sizeX - 1:
    for j in 1 ..< s.sizeY - 1:
      for k in 1 ..< s.sizeZ - 1:
        let idx = s.idx(i, j, k)
        s.velX[idx] -= 0.5 * (s.pressure[s.idx(i+1, j, k)] - s.pressure[s.idx(i-1, j, k)]) / h
        s.velY[idx] -= 0.5 * (s.pressure[s.idx(i, j+1, k)] - s.pressure[s.idx(i, j-1, k)]) / h
        s.velZ[idx] -= 0.5 * (s.pressure[s.idx(i, j, k+1)] - s.pressure[s.idx(i, j, k-1)]) / h
  
  s.setBoundary(s.velX, 1)
  s.setBoundary(s.velY, 2)
  s.setBoundary(s.velZ, 3)

proc addForce(s: var FluidSolver, dt: float64) =
  for i in 1 ..< s.sizeX - 1:
    for j in 1 ..< s.sizeY - 1:
      for k in 1 ..< s.sizeZ - 1:
        let idx = s.idx(i, j, k)
        s.velY[idx] += dt * s.gravity.y

proc addVelocity*(s: var FluidSolver, x, y, z: int, vx, vy, vz: float64) =
  if x > 0 and x < s.sizeX - 1 and y > 0 and y < s.sizeY - 1 and z > 0 and z < s.sizeZ - 1:
    let idx = s.idx(x, y, z)
    s.velX[idx] += vx
    s.velY[idx] += vy
    s.velZ[idx] += vz

proc subStep*(s: var FluidSolver, dt: float64) =
  s.addForce(dt)
  
  swap(s.velX, s.velX0)
  s.diffuse(s.velX, s.velX0, s.viscosity, 1, dt)
  swap(s.velY, s.velY0)
  s.diffuse(s.velY, s.velY0, s.viscosity, 2, dt)
  swap(s.velZ, s.velZ0)
  s.diffuse(s.velZ, s.velZ0, s.viscosity, 3, dt)
  
  s.project()
  
  swap(s.velX, s.velX0)
  swap(s.velY, s.velY0)
  swap(s.velZ, s.velZ0)
  s.advect(s.velX, s.velX0, s.velX0, s.velY0, s.velZ0, 1, dt)
  s.advect(s.velY, s.velY0, s.velX0, s.velY0, s.velZ0, 2, dt)
  s.advect(s.velZ, s.velZ0, s.velX0, s.velY0, s.velZ0, 3, dt)
  
  s.project()

proc clampVelocity(s: var FluidSolver) =
  let maxAllowed = 50.0
  for i in 0 ..< s.sizeX:
    for j in 0 ..< s.sizeY:
      for k in 0 ..< s.sizeZ:
        let idx = s.idx(i, j, k)
        let vx = s.velX[idx]
        let vy = s.velY[idx]
        let vz = s.velZ[idx]
        let speed = sqrt(vx * vx + vy * vy + vz * vz)
        if speed > maxAllowed:
          let scale = maxAllowed / speed
          s.velX[idx] = vx * scale
          s.velY[idx] = vy * scale
          s.velZ[idx] = vz * scale

proc step*(s: var FluidSolver) =
  s.computeAdaptiveDt()
  
  var remainingTime = s.targetDt
  s.subStepCount = 0
  
  while remainingTime > 1e-6 and s.subStepCount < 10:
    let dt = min(s.currentDt, remainingTime)
    
    s.subStep(dt)
    
    s.clampVelocity()
    
    remainingTime -= dt
    inc s.subStepCount
  
  s.updateParticles(s.targetDt)
  
  s.simulationTime += s.targetDt
  
  if s.showTrails and (s.simulationTime - s.trailLastRecordTime) >= s.trailRecordInterval:
    s.recordTrail()
    s.trailLastRecordTime = s.simulationTime
  
  s.updateTrailAges(s.targetDt)

proc updateParticles*(s: var FluidSolver, dt: float64) =
  for i in 0 ..< s.particles.len:
    var p = s.particles[i]
    var v = s.particleVel[i]
    
    let ix = clamp(int(p.x), 0, s.sizeX - 1)
    let iy = clamp(int(p.y), 0, s.sizeY - 1)
    let iz = clamp(int(p.z), 0, s.sizeZ - 1)
    let idx = s.idx(ix, iy, iz)
    
    v.x = s.velX[idx]
    v.y = s.velY[idx]
    v.z = s.velZ[idx]
    
    p.x += v.x * dt * 5.0
    p.y += v.y * dt * 5.0
    p.z += v.z * dt * 5.0
    
    p.x = clamp(p.x, 0.5, float64(s.sizeX) - 1.5)
    p.y = clamp(p.y, 0.5, float64(s.sizeY) - 1.5)
    p.z = clamp(p.z, 0.5, float64(s.sizeZ) - 1.5)
    
    s.particles[i] = p
    s.particleVel[i] = v

proc getVelocityAt*(s: FluidSolver, x, y, z: int): Vec3 =
  if x >= 0 and x < s.sizeX and y >= 0 and y < s.sizeY and z >= 0 and z < s.sizeZ:
    let idx = s.idx(x, y, z)
    return newVec3(s.velX[idx], s.velY[idx], s.velZ[idx])
  return newVec3(0, 0, 0)

proc getPressureAt*(s: FluidSolver, x, y, z: int): float64 =
  if x >= 0 and x < s.sizeX and y >= 0 and y < s.sizeY and z >= 0 and z < s.sizeZ:
    return s.pressure[s.idx(x, y, z)]
  return 0.0
