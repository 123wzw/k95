# 3D 流体动力学模拟工具

基于 Nim 语言开发的 3D 流体动力学模拟工具，使用 WebGL 进行 GPU 加速渲染，支持多客户端实时同步。

## 功能特性

- ✅ **Navier-Stokes 方程求解器** - 实现完整的流体物理引擎
- ✅ **速度场和压力场可视化** - 实时显示流体运动状态
- ✅ **WebGL 3D 渲染** - GPU 加速的高性能渲染
- ✅ **实时参数调整** - 粘度、密度、重力等参数可动态调整
- ✅ **WebSocket 多客户端同步** - 支持多个客户端同时查看和控制
- ✅ **SQLite 配置存储** - 保存和加载模拟场景配置

## 项目结构

```
k95/
├── fluid3d.nimble      # Nim 项目配置
├── src/
│   ├── fluid3d.nim     # 主程序入口
│   ├── database.nim    # SQLite 数据库模块
│   ├── fluidsolver.nim # Navier-Stokes 求解器
│   └── websocketserver.nim # WebSocket 服务器
├── public/
│   ├── index.html      # 前端界面
│   ├── app.js          # 前端应用逻辑
│   └── renderer.js     # WebGL 3D 渲染器
└── shaders/
    ├── vertex.glsl     # 粒子顶点着色器
    ├── fragment.glsl   # 粒子片段着色器
    ├── velocity_vertex.glsl   # 速度场顶点着色器
    └── velocity_fragment.glsl # 速度场片段着色器
```

## 运行方式

本项目提供两种后端实现：**Nim 版本**（高性能）和 **Python 版本**（易于运行）。

### 方式一：Python 版本（推荐，无需额外安装）

```bash
# 安装依赖
pip install aiohttp

# 运行服务器
python server.py
```

### 方式二：Nim 版本（高性能）

```bash
# 安装 Nim 依赖
nimble install jester ws

# 开发模式运行
nimble run

# 编译发布版本
nimble build
./fluid3d
```

## 使用说明

1. 启动服务器后，在浏览器访问 `http://localhost:8080`
2. **参数调整**：
   - 粘度：控制流体的粘稠程度
   - 密度：控制流体的密度
   - 重力：控制重力加速度
3. **显示选项**：
   - 粒子：显示流体粒子
   - 速度场：显示速度向量场
4. **视角控制**：
   - 鼠标拖动：旋转视角
   - 滚轮：缩放视图
5. **配置管理**：
   - 输入场景名称，点击"保存当前配置"保存
   - 在配置列表中点击加载或删除配置

## 技术实现

### Navier-Stokes 方程求解

采用稳定流体（Stable Fluids）算法：
- 扩散（Diffusion）
- 平流（Advection）
- 投影（Projection）- 保证不可压缩性

### WebSocket 通信协议

```json
// 客户端 -> 服务器
{ "type": "updateParams", "viscosity": 0.1, "density": 1.0, "gravity": -9.8 }
{ "type": "saveConfig", "sceneName": "场景1" }
{ "type": "loadConfig", "configId": 1 }
{ "type": "getConfigs" }
{ "type": "deleteConfig", "configId": 1 }
{ "type": "reset" }

// 服务器 -> 客户端
{ "type": "state", "frame": 123, "particles": [...], "velocityField": [...] }
{ "type": "configsList", "configs": [...] }
```

## 数据库表结构

```sql
CREATE TABLE simulation_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sceneName TEXT NOT NULL,
  viscosity REAL NOT NULL,
  density REAL NOT NULL,
  gravity REAL NOT NULL,
  createdAt TEXT NOT NULL
)
```
