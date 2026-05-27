import std/[asyncdispatch, os, strutils, osproc]
import jester, ws

include database, fluidsolver, websocketserver

var
  solver: FluidSolver
  db: DbConn
  wsServer: WebSocketServer
  frameNum: int
  simulationRunning: bool

proc simulationLoop() {.async.} =
  while simulationRunning:
    solver.step()
    inc frameNum
    
    if frameNum mod 2 == 0:
        await wsServer.sendState(solver, frameNum)
    
    await sleepAsync(16)

proc startSimulation() =
  simulationRunning = true
  asyncCheck simulationLoop()

settings:
  port = 8080
  staticDir = "public"
  appName = "fluid3d"

routes:
  get "/":
    resp redirect "/index.html"
  
  get "/shaders/@file":
    let filePath = "shaders/" & @"file"
    if fileExists(filePath):
      resp readFile(filePath)
    else:
      resp Http404, "Not found"
  
  get "/ws":
    var ws = await newWebSocket(request)
    let clientId = wsServer.addClient(ws)
    echo "Client connected: ", clientId
    
    try:
      while true:
        let message = await ws.receiveStr()
        if message.len > 0:
          await wsServer.handleWebSocketMessage(clientId, message, solver, db)
        else:
          break
    except:
      echo "Client disconnected: ", clientId
    finally:
      wsServer.removeClient(clientId)

when isMainModule:
  echo "Initializing 3D Fluid Dynamics Simulator..."
  
  db = initDatabase("fluid_simulation.db")
  echo "Database initialized"
  
  solver = newFluidSolver(32, 32, 32, 0.05)
  solver.initParticles(1000)
  
  for i in 0 ..< 10:
    solver.addVelocity(16, 16, 16, 5.0, 2.0, 3.0)
  
  echo "Fluid solver initialized"
  
  wsServer = newWebSocketServer()
  echo "WebSocket server initialized"
  
  frameNum = 0
  
  startSimulation()
  echo "Simulation started"
  
  echo "Server running on http://localhost:8080"
  echo "Press Ctrl+C to stop"
  
  runForever()
