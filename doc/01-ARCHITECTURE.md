# 系统架构

游客可直接阅读泸沽湖景点和专题。登录后，行程规划、足迹打卡、旅行绘卷与导览对话共用游客会话。运营人员通过管理端维护景点、导入资料、生成二维码并查看游客统计。

```text
浏览器
  ├─ React / Vite 应用 ── 静态主机或 Vite ── /knowledge-base/*
  ├─ /api/* ──────────── FastAPI ─────────── PostgreSQL
  │                          └────────────── 知识库 JSON、可选 DashScope
  └─ /uploads/* ───────── FastAPI ─────────── 持久化上传目录
```

## 代码入口

| 位置 | 职责 |
| --- | --- |
| `frontend/src/App.jsx`、`pages/` | 公共导航、路由、首页、专题、景点、个人工具和管理端。主要次级页面按路由加载 |
| `frontend/src/api.js`、`auth.js` | 静态知识库、API、Cookie 会话和 CSRF |
| `frontend/src/store/trackingStore.js` | 当前用户的设备轨迹和本地持久化 |
| `frontend/vite.config.js` | 开发态静态映射、景点索引聚合、生产构建知识库复制 |
| `backend/app/api/`、`schemas/` | 请求验证、会话依赖、景点、打卡、轨迹、AI 和管理员接口 |
| `backend/app/models/`、`db/` | SQLAlchemy 模型、数据库连接和事务 |
| `backend/app/services/` | 知识库检索、结构化文件写入、轨迹合并和模型调用 |

## 景点内容与身份

`knowledge-base/locations/index.json` 登记每处景点的 `slug`、知识库 ID 和名称。开发服务器和静态构建会读取各景点的 `info.json`，将详情合并进对外提供的索引，环湖景点目录一次请求即可取得列表。独立详情文件和原图路径继续有效。

景点卡片链接使用 `/locations/{slug}`。访问 slug 先读静态详情，缺失时尝试后端知识库接口。管理员生成的二维码使用数据库自增 ID。数字入口并行读取数据库景点和知识库目录，用景点名称关联资料。仅在数据库未返回景点时才按旧知识库 ID 查找。创建打卡、统计和二维码均使用数据库 ID。

## 会话与旅行记录

1. 注册或登录时后端写入对应角色的 HttpOnly 会话 Cookie 和 CSRF Cookie。已登录的写请求把 CSRF 值放入请求头，API 继续支持已有 Bearer 客户端。
2. 打卡提交可带景点、成对的经纬度、心情及照片。数据库保存 `footprints` 和 `footprint_media`，上传文件保存在 `UPLOAD_DIR`。同次提交中途失败会回滚记录并清理本次已写照片。
3. 设备采样记录在本地，并通过 `/api/tracking/me` 合并到用户轨迹。服务端按时间与位置去重，最多保留 3000 个点。
4. 用户资料以数据库用户 ID 关联历史记录。改名成功后服务端续签会话 Cookie。

## AI 路线与问答

路线生成读取数据库景点，将用户偏好提交给 DashScope，成功后写入 `ai_routes`。缺少密钥、景点不足或上游生成失败时返回 HTTP 503。场景问答使用页面、景点和历史消息检索知识库，可在缺少密钥或云端暂不可用时生成本地回复。会话和消息分别保存在 `chat_sessions`、`chat_messages`。

## 运行与发布

仓库自带 Compose 运行 PostgreSQL、支持热更新的 Uvicorn 和 Vite 开发服务器。生产发布使用静态构建目录、独立 API 进程以及持久化的数据库、上传目录和知识库。详细步骤见[部署与运维指南](06-DEPLOYMENT.md)。
