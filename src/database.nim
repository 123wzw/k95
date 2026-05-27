import std/db_sqlite, std/json, std/times, std/strutils

type
  SimulationConfig* = ref object
    id*: int64
    sceneName*: string
    viscosity*: float64
    density*: float64
    gravity*: float64
    createdAt*: string

proc newSimulationConfig*(sceneName: string, viscosity, density, gravity: float64): SimulationConfig =
  result = SimulationConfig()
  result.sceneName = sceneName
  result.viscosity = viscosity
  result.density = density
  result.gravity = gravity
  result.createdAt = now().format("yyyy-MM-dd HH:mm:ss")

proc initDatabase*(dbPath: string): DbConn =
  result = open(dbPath, "", "", "")
  result.exec(sql"""
    CREATE TABLE IF NOT EXISTS simulation_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sceneName TEXT NOT NULL,
      viscosity REAL NOT NULL,
      density REAL NOT NULL,
      gravity REAL NOT NULL,
      createdAt TEXT NOT NULL
    )
  """)

proc saveConfig*(db: DbConn, config: SimulationConfig) =
  db.exec(sql"""
    INSERT INTO simulation_configs (sceneName, viscosity, density, gravity, createdAt)
    VALUES (?, ?, ?, ?, ?)
  """, config.sceneName, $config.viscosity, $config.density, $config.gravity, config.createdAt)
  config.id = db.insertId()

proc getConfig*(db: DbConn, id: int64): SimulationConfig =
  result = nil
  for row in db.rows(sql"SELECT id, sceneName, viscosity, density, gravity, createdAt FROM simulation_configs WHERE id = ?", $id):
    result = SimulationConfig()
    result.id = row[0].parseInt()
    result.sceneName = row[1]
    result.viscosity = row[2].parseFloat()
    result.density = row[3].parseFloat()
    result.gravity = row[4].parseFloat()
    result.createdAt = row[5]

proc getAllConfigs*(db: DbConn): seq[SimulationConfig] =
  result = @[]
  for row in db.rows(sql"SELECT id, sceneName, viscosity, density, gravity, createdAt FROM simulation_configs ORDER BY createdAt DESC"):
    var config = SimulationConfig()
    config.id = row[0].parseInt()
    config.sceneName = row[1]
    config.viscosity = row[2].parseFloat()
    config.density = row[3].parseFloat()
    config.gravity = row[4].parseFloat()
    config.createdAt = row[5]
    result.add(config)

proc deleteConfig*(db: DbConn, id: int64) =
  db.exec(sql"DELETE FROM simulation_configs WHERE id = ?", $id)

proc updateConfig*(db: DbConn, config: SimulationConfig) =
  db.exec(sql"""
    UPDATE simulation_configs 
    SET sceneName = ?, viscosity = ?, density = ?, gravity = ?
    WHERE id = ?
  """, config.sceneName, $config.viscosity, $config.density, $config.gravity, $config.id)

proc toJson*(config: SimulationConfig): JsonNode =
  result = %*{
    "id": %config.id,
    "sceneName": %config.sceneName,
    "viscosity": %config.viscosity,
    "density": %config.density,
    "gravity": %config.gravity,
    "createdAt": %config.createdAt
  }

proc configsToJson*(configs: seq[SimulationConfig]): JsonNode =
  result = newJArray()
  for config in configs:
    result.add(config.toJson())
