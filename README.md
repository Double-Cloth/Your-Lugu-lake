# 泸沽湖旅行指南

面向手机游客的泸沽湖文旅导览。游客可以从湖景照片进入环湖景点，了解摩梭文化和湿地生态，规划行程，并把沿途的定位、照片和文字保存为足迹与旅行绘卷。运营人员通过独立管理台维护景点、二维码和游客记录。

## 启动项目

使用 Docker Compose 从仓库根目录运行。首次启动请根据 `.env.example` 创建 `.env`，并设置 `POSTGRES_PASSWORD`、`SECRET_KEY`、`SEED_ADMIN_USERNAME` 和 `SEED_ADMIN_PASSWORD`。

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

macOS 和 Linux 可使用 `cp -n .env.example .env`。前端地址为 `http://localhost:5173`，后端接口文档为 `http://localhost:18000/docs`，健康检查为 `http://localhost:18000/health`。Compose 会等待 PostgreSQL 就绪、执行种子脚本并启动开发服务。前端依赖随镜像安装，修改依赖后重新构建镜像。

## 游览与运营

| 页面 | 路径 | 主要用途 |
| --- | --- | --- |
| 目的地首页 | `/home` | 切换实景封面、选择专题、查询天气和购票信息 |
| 环湖景点 | `/explore` | 按分类与关键词筛选，查看周边住宿和景点 |
| 景点详情 | `/locations/:slug`、`/locations/:id` | 阅读图文、交通和游览信息，兼容现场二维码 |
| 湖区、摩梭文化、生态 | `/lugu-lake`、`/mosuo-culture`、`/eco` | 阅读专题、了解观察守则与自然点位 |
| 行程规划 | `/guide` | 根据同行人、时长与偏好生成路线，查看历史行程 |
| 足迹打卡 | `/checkin` | 扫码或填写景点编号，定位、上传照片、记录心情 |
| 我的旅行与绘卷 | `/me`、`/scroll` | 管理资料和足迹，回看行程，导出旅行海报与绘卷 |
| 运营管理 | `/admin/login`、`/admin` | 管理景点、游客、打卡记录与二维码 |

公开导览可直接浏览。个人记录与行程使用游客会话，管理台使用独立的管理员会话。浏览器通过 HttpOnly Cookie 和 CSRF 请求头完成认证，登录和注册支持 RSA-OAEP 密码传输。

## 运行环境与服务

- 前端采用 React 18、Vite 6、React Router、Ant Design Mobile、Tailwind CSS 和 Axios。本地开发推荐 Node.js 20 或 22，使用 `npm ci` 安装锁定版本。
- 后端采用 FastAPI、SQLAlchemy 和 PostgreSQL。容器使用 Python 3.11 与 PostgreSQL 14。
- `DASHSCOPE_API_KEY` 和 `DASHSCOPE_MODEL` 用于云端行程与问答。聊天可以回退至本地知识内容，云端路线不可用时会提示重试。
- `VITE_AMAP_KEY` 与 `VITE_AMAP_SECURITY_JS_CODE` 用于高德地图。浏览器定位和摄像头依赖安全上下文与设备授权，手机现场测试请使用 HTTPS。
- `VITE_PROXY_TARGET` 指向 FastAPI。开发模式与静态部署均建议使用同源的 `/api` 和 `/uploads`，便于会话 Cookie 正常工作。

## 仓库与文档

| 位置 | 内容 |
| --- | --- |
| `frontend/src/` | 导航、页面、通用组件、请求与轨迹状态 |
| `frontend/public/` | 首页原图、移动端封面、字体及许可证 |
| `backend/app/` | API、模型、配置、认证和业务服务 |
| `backend/scripts/seed.py` | 初始化管理员和基础数据库景点 |
| `backend/tests/` | 认证、轨迹、知识库与打卡回归测试 |
| `knowledge-base/` | 景点照片、专题、生态模块和周边信息 |
| `doc/` | 开发、接口与部署手册 |

[快速开始](doc/02-QUICKSTART.md) · [产品说明](PRODUCT.md) · [界面设计](DESIGN.md) · [前端开发](doc/04-FRONTEND-DEV.md) · [接口与认证](doc/03-API-GUIDE.md) · [知识库维护](doc/07-KNOWLEDGE-BASE-INTEGRATION.md) · [部署运维](doc/06-DEPLOYMENT.md) · [全部文档](doc/README.md)

## 许可证

项目采用 [MIT 许可证](LICENSE)。字体授权随资源存放于 `frontend/public/fonts/`。
