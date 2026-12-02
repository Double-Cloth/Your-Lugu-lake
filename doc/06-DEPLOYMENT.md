# 部署与运维指南

## 开发联调

仓库的 Docker Compose 启动 PostgreSQL 14、Vite 开发服务器和启用热更新的 FastAPI。首次启动前在根目录准备 `.env`，按环境设置数据库口令、应用密钥和首次初始化的管理员口令。

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

默认本机前端为 `http://localhost:5173`，API 文档为 `http://localhost:18000/docs`，健康检查为 `http://localhost:18000/health`。使用 `docker compose down` 停止服务并保留命名卷。镜像依赖或 Dockerfile 有改动时重新构建对应服务。

## 数据位置

| 内容 | Compose 位置 | 维护方式 |
| --- | --- | --- |
| 账号、打卡、轨迹、AI 历史 | `postgres_data` | 定期数据库备份，并验证恢复过程 |
| 用户照片、生成的二维码 | `backend_uploads`，容器内默认 `/app/uploads` | 与数据库一起备份 |
| 景点 JSON、专题、照片与音频 | 宿主机 `knowledge-base/`，容器内 `/knowledge-base` | 后端导入需要写权限，前端只读。发布时记录内容版本 |
| 应用代码 | 仓库 `frontend/`、`backend/` | 开发使用挂载和热更新 |

## 生产发布

1. 使用 Node.js 20 和仓库的锁文件，在 `frontend` 运行 `npm ci` 和 `npm run build`。构建时保留相邻的 `../knowledge-base`。将完整 `dist/` 部署到静态主机，里面的 `knowledge-base/` 包含景点目录、专题 JSON 和媒体。
2. 对 `/explore`、`/locations/{slug}` 等前端路由启用 SPA 的 `index.html` 回退。为 `/assets/`、`/images/` 和 `/knowledge-base/` 配置真实静态文件响应，文件缺失时返回 404。
3. 独立运行后端。首次启动前执行 `python -m scripts.seed`，使用 `uvicorn app.main:app --host 0.0.0.0 --port 8000` 启动 API。持久化数据库、上传目录及知识库。多实例部署需共享一致的数据库和文件存储。
4. 通过 HTTPS 反向代理将 `/api/` 和 `/uploads/` 转发到后端，上线检查可另外转发 `/health`。同源部署可留空 `VITE_API_BASE_URL`。静态资源与 API 均从同一网站访问时，浏览器可直接携带会话和 CSRF Cookie。
5. 后台导入或删除知识库内容后，以相同知识库版本重新构建并发布静态包；使用独立内容发布流程的环境须同步聚合目录、详情文件与媒体。

## 环境配置

- `DB_HOST=db`、`DB_PORT=5432` 适用于 Compose 网络。宿主机映射端口由 `POSTGRES_HOST_PORT` 控制。
- `BACKEND_BIND_HOST`、`BACKEND_PORT`、`FRONTEND_BIND_HOST`、`FRONTEND_PORT` 配置开发服务监听位置。生产入口通常由反向代理承接。
- `APP_ENV=production`、强随机 `SECRET_KEY`、明确的 `ALLOWED_HOSTS` 和 `CORS_ORIGINS` 会触发相应启动校验。
- HTTPS 部署使用 `SESSION_COOKIE_SECURE=true`。按域名设置 `SESSION_COOKIE_SAMESITE` 与 `SESSION_COOKIE_DOMAIN`，前后端的 CSRF Cookie 名和请求头保持一致。
- 生产启用密码传输加密时配置 `PASSWORD_TRANSPORT_PRIVATE_KEY_PEM` 并设置 `PASSWORD_TRANSPORT_ALLOW_PLAINTEXT_FALLBACK=false`。密钥注入后端运行环境。
- `DASHSCOPE_API_KEY` 和 `DASHSCOPE_MODEL` 提供云端路线和对话能力。`KNOWLEDGE_BASE_DIR`、`UPLOAD_DIR` 可覆盖后端文件位置。

## 发布验证

| 检查 | 预期结果 |
| --- | --- |
| `GET /health` | 返回 `{"status":"ok"}` |
| `GET /knowledge-base/locations/index.json` | JSON 中包含已发布景点，能按清单中的照片路径打开图片 |
| 直接访问 `/locations/lige-peninsula` 后刷新 | 显示里格半岛详情 |
| `GET /api/locations/knowledge-base/index` | 后端能读取与静态发布对应的知识库版本 |
| 登录后完成一次测试打卡 | Cookie 生效，个人旅行记录中能看到心情和照片 |

## 常见问题

**数据库账号或库名不匹配。** PostgreSQL 镜像只在首次初始化时使用 `POSTGRES_*` 创建账号和数据库。已有卷继续使用原有数据库角色。核对实际数据库名、现有凭据与应用连接设置；需要轮换口令时，通过有权限的数据库管理员修改角色密码，再同步后端配置。可从 `docker compose logs db backend` 查看连接错误。备份与恢复可在独立实例验证。

**管理员无法登录。** 核对 `SEED_ADMIN_USERNAME`、初始化日志与当前数据库。种子脚本用于补齐初始数据，已有正常密码哈希保持原值。可请有权限的管理员在账号管理中重置密码。

**云端服务不可用。** 路线返回 503 时检查密钥、模型、景点数据和网络。场景对话仍可返回本地知识库回答。

**图片或资料出现旧版本。** 对比静态索引、单个 `info.json`、实际图片路径与后端知识库目录。确认资料已发布至静态主机，按部署策略更新索引缓存。
