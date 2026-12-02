# 后端开发指南

后端使用 Python 3.11+、FastAPI、SQLAlchemy 2 和 Pydantic Settings。Compose 使用 PostgreSQL；单机开发和回归测试也可通过 `DATABASE_URL` 使用 SQLite。

## 本地启动

在仓库根目录运行 `docker compose up --build` 可启动联调环境。后端会先执行 `python -m scripts.seed`，再以 Uvicorn 热更新模式提供服务。

以下 PowerShell 示例在 `backend` 创建虚拟环境，在临时目录新建独立 SQLite 数据库与上传目录，适合验证登录和打卡。需要测试内容导入或删除时，使用复制到临时目录的知识库。

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$sampleDir = Join-Path $env:TEMP ("lugu-dev-" + [guid]::NewGuid().ToString("N"))
New-Item $sampleDir -ItemType Directory | Out-Null
$env:DATABASE_URL = "sqlite:///" + (Join-Path $sampleDir "guide.sqlite3").Replace("\", "/")
$env:UPLOAD_DIR = Join-Path $sampleDir "uploads"
$env:KNOWLEDGE_BASE_DIR = Join-Path $sampleDir "knowledge-base"
Copy-Item ..\knowledge-base $env:KNOWLEDGE_BASE_DIR -Recurse
python -m scripts.seed
python -m uvicorn app.main:app --reload
```

开发 API 默认监听 `127.0.0.1:8000`。Vite 使用仓库原始知识库生成静态页面，直接测试临时知识库写入结果时可查询后端知识库接口。

## 代码与配置

| 路径 | 维护内容 |
| --- | --- |
| `app/main.py` | 安全配置校验、数据库初始化、上传目录及路由 |
| `app/api/` | 认证、景点、打卡、轨迹、路线、对话与管理接口 |
| `app/core/`、`app/db/` | 环境变量、密码与会话、数据库连接 |
| `app/models/`、`app/schemas/` | 持久化模型和请求/响应契约 |
| `app/services/` | 知识库定位和原子写入、轨迹去重及合并、检索与模型调用 |
| `scripts/seed.py`、`tests/` | 管理员和基础景点初始化、后端回归测试 |

`DATABASE_URL` 优先于独立的 `POSTGRES_*`、`DB_HOST`、`DB_PORT` 配置。`UPLOAD_DIR` 存放用户照片和生成的二维码。`KNOWLEDGE_BASE_DIR` 可以覆盖知识库位置，默认查找项目目录或容器挂载的知识库。其他环境配置见仓库根目录的 `.env.example`。

## 接口与持久化

- 注册和登录使用密码哈希、角色会话 Cookie 与 CSRF。管理员路由挂载 `require_admin`，Cookie 写请求使用 `csrf_protect`。
- 静态知识库用 `slug` 标识内容，关系数据用 `locations.id` 标识景点。后台将同名内容关联，二维码和打卡传数据库 ID。
- 打卡上传写入 `footprints` 和 `footprint_media`。每次最多 9 张，每张最多 12 MiB。提交失败时同时回滚数据库并清理此次照片。
- `user_tracking_states` 每个用户一行。首次读取返回默认值；保存时在同一事务内取得当前值并合并不同设备提交的点。
- 批量导入文件的上限为 20 MiB。PDF 与模型解析在工作线程运行。管理写入串行修改知识库索引并原子替换 JSON，重复导入已有景点沿用原 ID。导入响应的 `results` 包含每项结果。
- 个人路线生成依赖云端模型，失败返回 503。聊天可使用本地知识库回答，并保留会话历史。

## 验证

在 `backend` 下、已安装运行依赖的虚拟环境中执行：

```bash
python -m pip install pytest
python -m pytest -q
```

回归测试使用临时目录和 SQLite，覆盖轨迹合并、照片提交回滚、账号改名续签、游客分页统计和知识库重复导入。生产环境的 PostgreSQL、反向代理和真实模型连接应在同配置的预发布环境中验证。

## 排障入口

| 现象 | 检查位置 |
| --- | --- |
| 后端无法连接 PostgreSQL | `DATABASE_URL` 或主机、数据库、用户与端口，Compose 内部端口默认 5432 |
| 登录后写操作返回 403 | 当前角色、会话 Cookie、CSRF 请求头、同源代理 |
| 知识库静态页与 API 数据不同 | 后端实际读取的目录和前端静态包对应的内容版本 |
| 路线生成返回 503 | 数据库景点数量、云端密钥、模型名称与上游响应 |
