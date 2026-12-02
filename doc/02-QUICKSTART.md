# 快速开始

## 使用 Docker Compose

在仓库根目录准备 `.env`。已存在的配置可以继续使用。

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

macOS 和 Linux 使用 `cp -n .env.example .env`。请在首次初始化前设置自己的数据库、会话和管理员密码。访问 `http://localhost:5173`，查看接口文档可打开 `http://localhost:18000/docs`。

## 体验手机导览

1. 从首页选择「探索环湖景点」，搜索「走婚桥」，进入详情并切换图片。
2. 返回首页，阅读「摩梭文化」或「生态手记」。弱网时首页仍可以使用已加载的照片和导航。
3. 打开「我的」注册或登录。前往「打卡」填写景点编号或现场扫码，选择照片并记录心情。
4. 返回个人页，打开旅行绘卷查看记录并导出图片。
5. 在「行程」选择模板与偏好。云端路线生成需要有效的 DashScope 配置。

同一局域网内的手机可以访问开发电脑的前端端口。定位、摄像头和 Web Crypto 在手机浏览器中通常需要 HTTPS。电脑浏览器的 localhost 安全上下文只适用于该设备。

## 本地运行前端

```sh
cd frontend
npm ci
npm run dev
```

默认代理目标是 `http://127.0.0.1:8000`。若使用 Compose 中的后端，PowerShell 可先设置 `$env:VITE_PROXY_TARGET='http://127.0.0.1:18000'`，再启动 Vite。Linux 与 macOS 可运行 `VITE_PROXY_TARGET=http://127.0.0.1:18000 npm run dev`。

```sh
npm run build
npm run preview
```

构建产物在 `frontend/dist/`，其中包含知识库。预览与开发服务默认使用相同端口，两者同时运行时可传入 `-- --port 4173`。

## 本地运行后端

准备 PostgreSQL 后，使用 Python 3.11 创建虚拟环境，在后端进程环境里设置 `DATABASE_URL` 或对应的 `DB_*`、`POSTGRES_*` 配置。直接从 `backend/` 运行时，可将所需配置写入该目录自己的 `.env`。

```sh
cd backend
python -m venv .venv
# PowerShell 激活命令为 .\.venv\Scripts\Activate.ps1
# macOS 或 Linux 激活命令为 source .venv/bin/activate
python -m pip install -r requirements.txt
python -m scripts.seed
uvicorn app.main:app --reload
```

通过 `http://127.0.0.1:8000/health` 验证服务。生产反向代理、Cookie 和持久化设置见[部署指南](06-DEPLOYMENT.md)。
