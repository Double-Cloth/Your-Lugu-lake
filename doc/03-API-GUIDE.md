# API 指南

Compose 默认从宿主机的 `http://localhost:18000` 访问 API，单独运行 Uvicorn 默认使用 `http://127.0.0.1:8000`。浏览器正常使用前端同源的 `/api` 和 `/uploads`。完整请求及响应结构可在后端 `/docs` 查看。

## 会话与用户

| 方法与路径 | 用途 |
| --- | --- |
| `GET /health` | 成功返回 `{"status":"ok"}` |
| `GET /api/auth/password-public-key` | 获取 `enabled`、`algorithm` 和可选的 RSA 公钥 |
| `POST /api/auth/register`、`POST /api/auth/login` | 提交 `username` 和 `password`。服务端设置会话与 CSRF Cookie，返回 `ok`、`username`、`role` |
| `GET /api/auth/me` | 当前用户的 ID、用户名、角色和创建时间 |
| `PUT /api/auth/me` | 可提交新用户名与密码。成功改名会更新会话 Cookie |
| `POST /api/auth/logout` | 清除会话与 CSRF Cookie |

浏览器携带 Cookie 访问受保护的写接口时，从 `lugu_csrf_token` 读取值并设置 `X-CSRF-Token`。名称可通过配置更改。启用密码传输加密时，前端按公钥配置处理密码。

## 景点与知识库

| 方法与路径 | 返回值 |
| --- | --- |
| `GET /api/locations` | 数据库景点数组 |
| `GET /api/locations/{location_id}` | 数据库中的一处景点 |
| `GET /api/locations/knowledge-base/index` | 源索引及其 `locations` 数组 |
| `GET /api/locations/knowledge-base/{slug}` | 指定景点的 `info.json` |
| `GET /api/locations/knowledge-base/{slug}/images` | 图片文件名数组 `images` 及对应目录 `basePath`，无图片目录时返回空数组 |

`/knowledge-base/locations/index.json` 是前端静态资源路径。Vite 会将每个源索引条目补全为包含介绍、图片清单等字段的记录。游客分享知识库景点时使用 slug，打卡、二维码及管理员修改操作使用数据库 ID。两类 ID 可能重号。

## 足迹与轨迹

`POST /api/footprints` 使用 `multipart/form-data` 并要求游客登录。

| 字段 | 用法 |
| --- | --- |
| `location_id` | 可选的数据库景点 ID |
| `qr_content` | 扫码时提交原文，由服务端校验该景点的有效二维码 |
| `gps_lat`、`gps_lon` | 成对提交，纬度范围 −90 至 90，经度范围 −180 至 180。未指定景点时按位置寻找邻近景点 |
| `mood_text` | 可只填心情。无景点和坐标时归入“未指定景点” |
| `photos`、`photo` | 多图可重复发送 `photos`，兼容单图字段 `photo`。合计最多 9 张，每张最多 12 MiB。支持 JPEG、PNG、WebP、GIF、BMP、AVIF，以服务端图像解码能力为准 |

成功响应包含打卡 `id`、`location_id`、`location_name`、首张 `photo_url` 及全部 `photo_urls`。通过 `GET /api/footprints/me` 查询个人记录。

`GET /api/tracking/me` 返回 `tracking`、`gps`、`track_points` 和 `updated_at`。首次读取为空，尚无保存时间。`PUT /api/tracking/me` 接收以下结构。默认合并并去重，显式设置 `replace_track_points: true` 会替换轨迹点，同时传入空经纬度可清除上次位置。服务器保留最近 3000 个点。

```json
{"tracking":true,"gps":{"lat":"27.7","lon":"100.8"},"track_points":[{"lat":27.7,"lon":100.8,"t":1780000000000}]}
```

## 路线与对话

| 方法与路径 | 用途 |
| --- | --- |
| `POST /api/routes/generate` | 必填 `duration`、`preference`、`group_type`。可加 `pace`、`custom_need`、模板和需求描述。成功后返回 `route`、`route_id`、`saved` |
| `GET /api/routes/my`、`DELETE /api/routes/{route_id}` | 查看个人历史路线、删除自己的路线 |
| `POST /api/routes/chat` | 提交 `message`，可加 `scene_context` 和 `session_key`。返回 `reply`、`session_key`、`references` |
| `GET /api/routes/chat/history`、`DELETE /api/routes/chat/history/{session_key}` | 查看或删除个人会话 |

聊天在无密钥或云端不可用时可以返回本地知识库答复。路线生成依赖可用的 DashScope 与至少四处景点，不能生成时返回 503。

## 管理端

管理员通过 `GET /api/admin/stats` 读取运营概览。游客、打卡和二维码列表分别位于 `/api/admin/users`、`/api/admin/footprints` 和 `/api/admin/qrcodes`，支持 `page`、`per_page` 分页。

| 方法与路径 | 用途 |
| --- | --- |
| `POST /api/admin/locations` | 按知识库中已有名称创建或同步数据库景点，请求字段见 `LocationCreate` |
| `PUT /api/admin/locations/{location_id}` | 部分更新数据库景点 |
| `DELETE /api/admin/locations/{location_id}` | 删除景点及有关联的打卡、二维码和已匹配的知识库条目。传入的 `kb_slug` 与目标不一致时返回 409 |
| `POST /api/admin/locations/import-from-file` | 使用 `multipart/form-data` 的 `file` 导入文本或 PDF，最多 20 MiB。响应中逐项返回 `success` 与 `message` |
| `POST /api/admin/qrcodes/generate/{location_id}` | 生成一个数据库景点的二维码 |
| `POST /api/admin/qrcodes/generate-from-knowledge-base` | 按知识库批量生成 |
| `GET /api/admin/qrcodes/batch-export`、`GET /api/admin/qrcodes/file/{file_name}` | 下载 ZIP 或单张码图 |

## 常见状态

401 表示会话无效，403 表示权限或 CSRF 校验失败。404 表示资源不存在，409 表示目标关联有冲突，413 表示文件超出上限，422 表示字段或数据内容校验失败。路线生成遇到 503 时可检查模型配置、景点数量与服务日志。
