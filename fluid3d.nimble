# Package

version       = "0.1.0"
author        = "Fluid3D Developer"
description   = "3D Fluid Dynamics Simulation with WebGL and WebSocket"
license       = "MIT"
srcDir        = "src"
bin           = @["fluid3d"]

# Dependencies

requires "nim >= 1.6.0"
requires "jester >= 0.5.0"
requires "ws >= 0.11.0"

task build, "Build the project":
  exec "nim c -d:release --opt:speed -o:fluid3d src/fluid3d.nim"

task run, "Run the server":
  exec "nim c -r src/fluid3d.nim"
