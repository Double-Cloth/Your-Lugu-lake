# 前端开发指南

项目在 React 18、React Router、Vite 6 和 Ant Design Mobile 上运行。维护现有 JSX 或 TSX 页面时沿用该模块的写法。构建命令为 `npm run build`。

## 结构与导航

| 路径 | 职责 |
| --- | --- |
| `src/App.jsx` | 手机底栏、问答入口、桌面导航、路由与加载失败恢复 |
| `src/pages/HomePage.jsx` | 封面、主题入口、精选照片与出行服务 |
| `src/pages/DirectoryPage.jsx`、`EcologyPage.jsx` | 可分享的目录筛选、周边列表、生态模块与足迹摘要 |
| `src/pages/GuidePage.tsx`、`GuideArticle.tsx` | 行程偏好、历史路线、专题图文与相册 |
| `src/components/SharedUI.jsx` | 表单、按钮、空状态和加载状态 |
| `src/components/AIFloatingBall.jsx`、`LakeAssistant.jsx` | 问答入口、对话和会话历史 |
| `src/api.js`、`auth.js` | 同源 Cookie、CSRF、知识库静态请求和后端回退 |
| `src/store/trackingStore.js` | 按游客保存的定位与轨迹状态 |
| `src/styles.css`、`src/pages/guide-pages.css`、`src/traveler-tools.css` | 导航与首页、阅读专题、游客与运营工具样式 |

`/explore?q=走婚桥` 可直接打开筛选结果，`category` 用于分类。知识库卡片使用 slug 链接。数字详情路径用于已有二维码和历史链接。手机从详情返回时会恢复目录筛选、滚动位置和景点卡片焦点。

旧版 `/home?openPanel=overview|global|culture|eco` 与对应的路由状态分别映射到 `/lugu-lake`、`/explore`、`/guide` 和 `/eco`。个人页保存的路线可以携带历史画像进入规划页。未提交的行程偏好按标签页和游客身份保存，登录回来或刷新后可以继续编辑，提交成功后清理草稿。

## 移动端资源

首页不发起定位、相机、天气或 AI 请求。天气服务由点击触发，并在短时间内复用成功结果。地图、扫码、问答正文和导出相关代码按使用场景加载。普通阅读页和工具页在路由层按需加载。

原始湖面落日图生成 800 和 1680 像素宽的首页封面。精选卡片的源图位于 `knowledge-base/locations/{slug}/images/1.jpeg`。衍生图片和首页字体已随仓库提交，日常运行只需 Node.js。

更换首页照片或标题用字时，可在已执行 `npm ci` 的工作区使用 Python 维护脚本。脚本依赖 Pillow、fontTools 和 Brotli，完整霞鹜文楷来自现有 npm 字体依赖。调整脚本中的 `COVER_TEXT` 后执行以下命令，并同时提交生成结果。

```sh
python frontend/scripts/prepare-home-assets.py
```

字号、色彩和触控设计见[界面设计规范](../DESIGN.md)。字体许可证位于 `frontend/public/fonts/`。

## 验证流程

- 从手机首页切换湖景，打开「湖畔问答」，关闭后确认焦点能回到入口。
- 从环湖目录搜索、打开景点并返回。确认分类、关键词、空结果和重试状态可用。
- 从主页与旧链接进入生态模块和行程规划。在匿名、登录和云端不可用时分别检查反馈。
- 打开打卡、个人页和旅行绘卷，分别检查空数据、失败请求、表单输入、弹层关闭及图片导出。
- 使用 320、390 与 430 像素宽的竖屏，检查页面宽度与底栏遮挡，再查看横屏和桌面。
- 运行 `npm run build` 后执行 `npm run test:dist`，校验产物中的景点目录、照片、专题封面与生态模块。再在预览端直接访问一个景点 URL，验证部署入口。
