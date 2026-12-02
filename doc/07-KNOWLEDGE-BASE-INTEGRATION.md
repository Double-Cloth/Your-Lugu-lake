# 知识库集成指南

`knowledge-base/` 是景点资料、专题和照片的源目录。知识库景点用 `slug` 定位。数据库景点拥有独立的自增 ID，打卡、运营统计和二维码均引用数据库 ID。

## 内容分布

| 源文件 | 内容与使用位置 |
| --- | --- |
| `common/overview.json` | 泸沽湖概况 |
| `common/pages/lugu-lake.json`、`common/pages/mosuo-culture.json` | 湖区概览和摩梭文化专题 |
| `common/pages/eco-guide.json` | 生态专题入口，`moduleFiles` 指向对应模块 |
| `common/pages/eco-guide/*.json` | 科普、珍稀动植物、生态效益、康养路线和观察建议 |
| `locations/index.json` | 景点目录、内容 ID、slug 与名称 |
| `locations/{slug}/info.json` | 景点分类、坐标、介绍、亮点、交通、设施、票务与图片清单 |
| `locations/{slug}/images/` | 该景点的照片，文件名与清单一致 |
| `hotels/index.json`、`nearby-spots/index.json` | 周边住宿和游览线索 |

## 源目录和对外资源

维护者修改仓库中的源文件。开发时 Vite 从相邻的知识库读取详情，生成带完整景点资料的 `/knowledge-base/locations/index.json`。构建命令将同一结构复制到 `frontend/dist/knowledge-base/` 并写入聚合索引。源目录中的紧凑索引继续保存 `id`、`name` 和 `slug`，无需把所有详情重复填写一遍。

后端从项目知识库、容器挂载目录或显式配置的 `KNOWLEDGE_BASE_DIR` 读取文件。管理端内容导入会修改此目录。静态部署需要重新构建、发布这些更新，确保前端索引、详情与媒体来自同一版本。

## 新增或修改景点

1. 选用稳定且唯一的 slug，支持字母、数字、下划线和连字符。建立 `locations/{slug}/info.json` 及 `images/`。
2. 在详情里填写名称、`category`、经纬度、`description` 等已有结构，按实际内容补充 `details`、`sections`、`location`、`transportation`、`facilities` 和 `ticketInfo`。以附近已有景点文件作为字段参考。
3. 将照片放入 `images/`，填写 `images.basePath` 和按展示顺序排列的 `images.files`。文件名、后缀及大小写须与磁盘一致。可选音频由 `audioUrl` 引用。
4. 在源 `locations/index.json` 的 `locations` 中注册唯一内容 ID、slug 和名称。详情的 ID、slug、名称与该条记录对应。已发布的景点要保留原标识，方便已分享链接继续使用。
5. 需要打卡或二维码时，通过后台将该景点同步到数据库。同名景点用于关联知识库和数据库，登记足迹时使用数据库返回的 ID。

运营端还可导入不超过 20 MiB 的文本或 PDF。逐条检查结果中的 `success` 和 `message`，核对提取的名称、介绍和坐标。重复导入同名景点会沿用原 slug 和内容 ID，原目录中的图片会保留。

## 游客访问路径

- 景点卡片使用 `/locations/{slug}`。详情页先读取静态 `locations/{slug}/info.json`，必要时尝试 `GET /api/locations/knowledge-base/{slug}`。
- 扫码路由使用 `/locations/{数据库ID}`。客户端并行获取数据库景点和知识库索引，并按名称补充资料。数据库没有返回记录时兼容旧知识库数字链接。
- 场景可通过 `GET /api/locations/knowledge-base/index` 取得源索引，通过 `GET /api/locations/knowledge-base/{slug}/images` 读取图片清单。
- 生态专题从 `moduleFiles` 读取各自文件。动植物、路线和观察建议等模块用 `items`，生态效益模块含 `environment` 和 `human`。

## 发布前检查

在仓库根目录用 PowerShell 检查 JSON 与原始图片，再运行生产构建。

```powershell
$kb = (Resolve-Path knowledge-base).Path
Get-ChildItem $kb -Recurse -Filter *.json | ForEach-Object {
    Get-Content $_.FullName -Raw -Encoding utf8 | ConvertFrom-Json -ErrorAction Stop | Out-Null
}
$index = Get-Content (Join-Path $kb "locations/index.json") -Raw -Encoding utf8 | ConvertFrom-Json
foreach ($entry in $index.locations) {
    $dir = Join-Path $kb ("locations/" + $entry.slug)
    $detail = Get-Content (Join-Path $dir "info.json") -Raw -Encoding utf8 -ErrorAction Stop | ConvertFrom-Json
    foreach ($file in $detail.images.files) {
        $path = Join-Path (Join-Path $dir $detail.images.basePath) $file
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "景点照片缺失 $path" }
    }
}
cd frontend
npm run build
```

在发布网址打开景点目录和一条 slug 深链接。若详情缺图，检查聚合索引的 `images.files`、实际响应的媒体类型以及静态主机的大小写规则。若专题部分内容为空，核对模块清单是否指向有效 JSON。
