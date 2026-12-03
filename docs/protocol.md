# Ulanzi Live Deck — 开放本地协议说明 (Open Protocol)

只要向本地 `http://127.0.0.1:48231` 发送标准的 JSON POST 请求，任何软件、自动化工作流（Apple Shortcuts、Raycast、n8n、Makefile、GitHub Actions 本地 Runner）都可以实时点亮 Ulanzi 硬件按键或更新屏幕卡片，无需了解任何 Ulanzi 底层 SDK。

---

## 1. 状态灯控制：`POST /api/status`

控制对应 `channel` 上的 **Status Lamp** 与 **Smart Action** 状态。

```bash
curl -X POST http://127.0.0.1:48231/api/status \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "default",
    "state": "alert",
    "title": "MEETING",
    "subtitle": "Zoom starts in 2m",
    "ttlMs": 15000
  }'
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `channel` | string | 频道名称（默认 `"default"`），需与按键配置里的 Channel 一致 |
| `state` | string | `"idle"` \| `"running"` \| `"alert"` \| `"done"` \| `"error"` |
| `title` | string | 可选，主标题（当无专用 metric/strip 数据时会作为回退显示） |
| `subtitle` | string | 可选，副标题说明 |
| `ttlMs` | number | 可选，自动恢复为 `"idle"` 的毫秒数（适合临时提醒，例如 `5000`） |

---

## 2. 指标卡控制：`POST /api/metric`

更新对应 `channel` 上的 **Live Metric Card**（`200×200` 按键或旋钮小屏）。

```bash
curl -X POST http://127.0.0.1:48231/api/metric \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "build",
    "title": "CI BUILD",
    "value": "94%",
    "percent": 94,
    "subLeft": "main branch",
    "subRight": "2m 10s",
    "color": "#3ECF6B"
  }'
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `channel` | string | 频道名称 |
| `title` | string | 卡片顶部标题（建议 ≤ 12 字符） |
| `value` | string | 中央大字数值（如 `"94%"`、`"12"`、`"$68k"`） |
| `percent` | number \| null | 可选进度条 `0–100`；传 `null` 则隐藏进度条并居中放大数值 |
| `subLeft` / `subRight` | string | 底部左右角辅助说明 |
| `color` | string | 可选十六进制强调色，如 `"#38BDF8"`、`"#3ECF6B"`、`"#F59E0B"` |

---

## 3. 底部宽条控制：`POST /api/strip`

更新 **Wide Progress Strip**（针对 D200X 底部 `458×196` 整条宽屏）。

```bash
curl -X POST http://127.0.0.1:48231/api/strip \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "deploy",
    "title": "PRODUCTION DEPLOY",
    "hero": "01:42",
    "subText": "uploading release bundle",
    "rightLabel": "STEP",
    "rightValue": "3 / 4",
    "rightSub": "78% done",
    "progress": 0.78,
    "accent": "#38BDF8"
  }'
```

---

## 4. 内置番茄钟控制：`POST /api/pomodoro`

```bash
curl -X POST http://127.0.0.1:48231/api/pomodoro \
  -H "Content-Type: application/json" \
  -d '{"action":"toggle","focusMinutes":25,"shortBreakMinutes":5}'
```

支持 `action`: `"toggle"` | `"start"` | `"pause"` | `"reset"` | `"skip"` | `"configure"`。

---

## 5. 本地 JSON 文件监听（无需发 HTTP 请求）

在按键设置中选择 **Local JSON File**，指定任意本地文件路径（如 `~/.ulanzi-live-deck/feed.json`），每隔 300ms 自动检测文件更新并刷新屏幕：

```json
{
  "state": "running",
  "title": "RENDER",
  "value": "64%",
  "percent": 64,
  "subLeft": "Frame 128/200",
  "subRight": "00:45 left"
}
```

---

## 6. Apple 快捷指令（Shortcuts）极简接入示例

1. 在 macOS / iPhone 快捷指令中新增 **「获取 URL 内容」**（Get Contents of URL）；
2. URL 填写 `http://127.0.0.1:48231/api/status`；
3. 方法选 `POST`，请求体选 `JSON`，添加字段：
   - `channel`: `focus`
   - `state`: `alert`
   - `title`: `CALL`
4. 在按键右侧配置面板填入 Channel `focus`，点击测试或运行快捷指令，即可直接点亮硬件按键。
