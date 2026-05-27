import std/[asyncdispatch, json, strutils, tables, locks]
import std/httpcore
import jester, ws

type
  WebSocketServer* = ref object
    clients*: Table[int, WebSocket]
    nextClientId*: int
    lock*: Lock
    messageQueue*: seq[string]

proc newWebSocketServer*(): WebSocketServer =
  result = WebSocketServer()
  result.clients = initTable[int, WebSocket]()
  result.nextClientId = 1
  result.lock = initLock()
  result.messageQueue = @[]

proc addClient*(server: var WebSocketServer, ws: WebSocket): int =
  server.lock.acquire()
  result = server.nextClientId
  server.clients[result] = ws
  server.nextClientId += 1
  server.lock.release()

proc removeClient*(server: var WebSocketServer, clientId: int) =
  server.lock.acquire()
  server.clients.del(clientId)
  server.lock.release()

proc broadcast*(server: var WebSocketServer, message: string) {.async.} =
  server.lock.acquire()
  var clientsToRemove: seq[int] = @[]
  for clientId, ws in server.clients:
    try:
      await ws.send(message)
    except:
      clientsToRemove.add(clientId)
  for id in clientsToRemove:
    server.clients.del(id)
  server.lock.release()

proc broadcastJson*(server: var WebSocketServer, data: JsonNode) {.async.} =
  await server.broadcast($data)

proc sendState*(server: var WebSocketServer, solver: FluidSolver, frameNum: int) {.async.} =
  var particles = newJArray()
  let maxParticles = min(500, solver.particles.len)
  for i in 0 ..< maxParticles:
    let p = solver.particles[i]
    let v = solver.particleVel[i]
    particles.add(%*{
      "x": %p.x,
      "y": %p.y,
      "z": %p.z,
      "vx": %v.x,
      "vy": %v.y,
      "vz": %v.z,
      "id": %i,
      "isSelected": %(i == solver.selectedParticleId)
    })
  
  var velocityField = newJArray()
  let step = 2
  for x in countdown(solver.sizeX - 1, 0, -step):
    for y in countdown(solver.sizeY - 1, 0, -step):
      for z in countdown(solver.sizeZ - 1, 0, -step):
        let vel = solver.getVelocityAt(x, y, z)
        if vel.len() > 0.01:
          velocityField.add(%*{
            "x": %x,
            "y": %y,
            "z": %z,
            "vx": %vel.x,
            "vy": %vel.y,
            "vz": %vel.z
          })
  
  var pressureField = newJArray()
  for x in countdown(solver.sizeX - 1, 0, -step):
    for y in countdown(solver.sizeY - 1, 0, -step):
      for z in countdown(solver.sizeZ - 1, 0, -step):
        let p = solver.getPressureAt(x, y, z)
        if abs(p) > 0.001:
          pressureField.add(%*{
            "x": %x,
            "y": %y,
            "z": %z,
            "p": %p
          })
  
  var trails = newJArray()
  if solver.showTrails:
    let trailCount = min(50, solver.trailHistory.len)
    for i in 0 ..< trailCount:
      var trailPoints = newJArray()
      let history = solver.trailHistory[i]
      for point in history:
        trailPoints.add(%*{
          "x": %point.pos.x,
          "y": %point.pos.y,
          "z": %point.pos.z,
          "age": %point.age
        })
      trails.add(%*{
        "particleId": %i,
        "points": trailPoints,
        "isSelected": %(i == solver.selectedParticleId)
      })
  
  var selectedTrail = newJArray()
  if solver.selectedParticleId >= 0 and solver.selectedParticleId < solver.trailHistory.len:
    let history = solver.trailHistory[solver.selectedParticleId]
    for point in history:
      selectedTrail.add(%*{
        "x": %point.pos.x,
        "y": %point.pos.y,
        "z": %point.pos.z,
        "age": %point.age
      })
  
  let state = %*{
    "type": %"state",
    "frame": %frameNum,
    "params": %*{
      "viscosity": %solver.viscosity,
      "density": %solver.density,
      "gravity": %solver.gravity.y
    },
    "debug": %*{
      "currentDt": %solver.currentDt,
      "targetDt": %solver.targetDt,
      "subStepCount": %solver.subStepCount,
      "maxVelocity": %solver.maxVelocity,
      "dx": %solver.dx,
      "simulationTime": %solver.simulationTime
    },
    "trailParams": %*{
      "showTrails": %solver.showTrails,
      "maxAge": %solver.trailMaxAge,
      "recordInterval": %solver.trailRecordInterval,
      "selectedParticleId": %solver.selectedParticleId
    },
    "particles": particles,
    "velocityField": velocityField,
    "pressureField": pressureField,
    "trails": trails,
    "selectedTrail": selectedTrail,
    "gridSize": %*{
      "x": %solver.sizeX,
      "y": %solver.sizeY,
      "z": %solver.sizeZ
    }
  }
  
  await server.broadcastJson(state)

proc handleWebSocketMessage*(server: var WebSocketServer, clientId: int, message: string, 
                            solver: var FluidSolver, db: DbConn) {.async.} =
  try:
    let data = parseJson(message)
    let msgType = data["type"].getStr()
    
    case msgType
    of "updateParams":
      if data.hasKey("viscosity"):
        solver.viscosity = data["viscosity"].getFloat()
      if data.hasKey("density"):
        solver.density = data["density"].getFloat()
      if data.hasKey("gravity"):
        solver.gravity.y = data["gravity"].getFloat()
      
      let ack = %*{
        "type": %"paramsUpdated",
        "viscosity": %solver.viscosity,
        "density": %solver.density,
        "gravity": %solver.gravity.y
      }
      await server.broadcastJson(ack)
    
    of "saveConfig":
      let sceneName = data["sceneName"].getStr("default")
      let config = newSimulationConfig(sceneName, solver.viscosity, solver.density, solver.gravity.y)
      saveConfig(db, config)
      
      let response = %*{
        "type": %"configSaved",
        "configId": %config.id,
        "sceneName": %sceneName
      }
      await server.broadcastJson(response)
    
    of "loadConfig":
      let configId = data["configId"].getBiggestInt()
      let config = getConfig(db, configId)
      if config != nil:
        solver.viscosity = config.viscosity
        solver.density = config.density
        solver.gravity.y = config.gravity
        
        let response = %*{
          "type": %"configLoaded",
          "config": config.toJson()
        }
        await server.broadcastJson(response)
    
    of "getConfigs":
      let configs = getAllConfigs(db)
      let response = %*{
        "type": %"configsList",
        "configs": configsToJson(configs)
      }
      await server.clients[clientId].send($response)
    
    of "deleteConfig":
      let configId = data["configId"].getBiggestInt()
      deleteConfig(db, configId)
      
      let response = %*{
        "type": %"configDeleted",
        "configId": %configId
      }
      await server.broadcastJson(response)
    
    of "addForce":
      let x = data["x"].getInt()
      let y = data["y"].getInt()
      let z = data["z"].getInt()
      let vx = data["vx"].getFloat()
      let vy = data["vy"].getFloat()
      let vz = data["vz"].getFloat()
      solver.addVelocity(x, y, z, vx, vy, vz)
    
    of "reset":
      let totalCells = solver.sizeX * solver.sizeY * solver.sizeZ
      for i in 0 ..< totalCells:
        solver.velX[i] = 0.0
        solver.velY[i] = 0.0
        solver.velZ[i] = 0.0
        solver.pressure[i] = 0.0
      
      for i in 0 ..< solver.trailHistory.len:
        solver.trailHistory[i].setLen(0)
      
      let response = %*{
        "type": %"resetComplete"
      }
      await server.broadcastJson(response)
    
    of "updateTrailParams":
      if data.hasKey("showTrails"):
        solver.showTrails = data["showTrails"].getBool()
      if data.hasKey("maxAge"):
        solver.trailMaxAge = data["maxAge"].getFloat()
      if data.hasKey("recordInterval"):
        solver.trailRecordInterval = data["recordInterval"].getFloat()
      
      let trailAck = %*{
        "type": %"trailParamsUpdated",
        "showTrails": %solver.showTrails,
        "maxAge": %solver.trailMaxAge,
        "recordInterval": %solver.trailRecordInterval
      }
      await server.broadcastJson(trailAck)
    
    of "selectParticle":
      let particleId = data["particleId"].getInt()
      solver.selectParticle(particleId)
      
      let selectAck = %*{
        "type": %"particleSelected",
        "particleId": %particleId
      }
      await server.broadcastJson(selectAck)
    
    of "clearTrails":
      for i in 0 ..< solver.trailHistory.len:
        solver.trailHistory[i].setLen(0)
      
      let clearAck = %*{
        "type": %"trailsCleared"
      }
      await server.broadcastJson(clearAck)
    
    else:
      discard
  except:
    echo "Error handling message: ", getCurrentExceptionMsg()
