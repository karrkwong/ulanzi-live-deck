# Ulanzi Live Deck

让 **Ulanzi Studio / D200X** 按键与底部宽屏真正“活”起来的开源插件：无需命令行或 AI 基础即可开箱即用，同时也支持 AI 编程工具一键接入与开放本地接口。

> Turn your Ulanzi Deck & D200X keys + wide strip into live, zero-config status indicators, focus timers, metric cards, and open webhook displays.

---

## 核心特性

### 4 个通用屏幕控件
| 控件 | 适用位置 | 核心能力 |
| :--- | :--- | :--- |
| **Status Lamp（状态灯）** | 标准按键 | 5 态可视化指示（空闲静态 / 运行流光 / 警示闪烁 / 完成绿灯 / 报错红灯），空闲时保持克制不刺眼 |
| **Live Metric Card（指标卡）** | 按键 / 旋钮屏 | `200×200` 实时 SVG 卡片（标题 + 大数值 + 进度条 + 底部信息），支持 4 套配色主题 |
| **Wide Progress Strip（宽条进度器）** | D200X 底部宽条 / 按键 | 针对 D200X 底部 `458×196` 整条宽屏优化（环形进度 + 大倒计时 + 目标时刻 + 长条进度），放在普通按键上自动切换紧凑卡片 |
| **Smart Action（智能动作键）** | 标准按键 | 随当前状态亮灯提醒，按键即可执行“番茄钟启停 / 重置 / 确认 / 终止 / 清除提醒” |

### 4 种数据来源（图形面板点选切换）
1. **内置番茄钟（零依赖，安装即用）**
   不依赖任何外部软件。拖上按键即是一套完整的专注计时器：支持键盘按压启停、旋钮调时长、结束时灯光闪烁提醒并按一下直接进入休息。
2. **AI 编程工具（图形面板一键配置）**
   支持 **Antigravity**、**Claude Code**、**Cursor**。点击配置面板里的 **One-Click Setup**，插件会自动识别本机配置路径、创建备份并写入 Hook（保留原有 Hook 不覆盖），全程无需打开终端。
3. **开放本地 Webhook（`http://127.0.0.1:48231`）**
   向本地端口发一段标准 JSON，即可把会议提醒、编译进度、家庭自动化或 Apple Shortcuts 接到 Ulanzi 屏幕上，面板内置一键测试按钮与可复制命令。
4. **本地 JSON 文件监听**
   指定任意 `.json` 文件路径，插件自动监控文件变化并刷新按键与长条内容。

---

## 3 步快速安装（普通用户）

1. 前往本仓库 **Releases** 下载最新版压缩包 `ulanzi-live-deck-v1.0.0.zip` 并解压；
2. 双击运行安装脚本：
   - **macOS**：双击 `install_macos.command`（如提示安全限制，右键 → 打开即可）；
   - **Windows**：双击 `install_windows.bat` 后重启 Ulanzi Studio；
3. 打开 **Ulanzi Studio**，在右侧插件栏找到 **Live Deck**，把 **Status Lamp / Live Metric Card / Wide Progress Strip** 拖到任意按键即可使用。

> **关于 D200X 底部一整条宽屏（458×196）**：
> 在 Ulanzi Studio 中选中 D200X 底部长条槽位（Custom Image / SmallViewMode 2），拖入 **Wide Progress Strip** 即可完整吃满 `458×196` 单体长条画布，不再被拆成三格。

---

## 快速体验开放接口

把任意按键的 Data Source 设为 `Open Webhook`，在终端或快捷指令里执行：

```bash
# 点亮状态灯（5秒后自动恢复静态）
curl -X POST http://127.0.0.1:48231/api/status \
  -H "Content-Type: application/json" \
  -d '{"channel":"default","state":"alert","title":"MEETING","ttlMs":5000}'

# 更新 Live Metric Card 数据
curl -X POST http://127.0.0.1:48231/api/metric \
  -H "Content-Type: application/json" \
  -d '{"channel":"default","title":"BUILD","value":"92%","percent":92,"subLeft":"main","subRight":"passing"}'
```

完整接口参数见 [docs/protocol.md](./docs/protocol.md)。

---

## 项目结构

```text
ulanzi-live-deck/
├── plugin/io.github.karrkwong.livedeck.ulanziPlugin/
│   ├── manifest.json                 # 插件清单 (4 个标准控件)
│   ├── plugin/
│   │   ├── app.js                    # 插件主入口与状态调度
│   │   ├── pomodoro.js               # 内置番茄钟计时引擎
│   │   ├── store.js                  # 多频道状态聚合与规则判定
│   │   ├── renderer.js               # 200x200 卡片与 458x196 宽条 SVG 渲染器
│   │   ├── http_server.js            # 127.0.0.1:48231 开放本地接口服务
│   │   ├── file_watcher.js           # 本地 JSON 文件数据源监听
│   │   ├── integrations.js           # Antigravity / Claude Code / Cursor 一键配置器
│   │   └── hook_runner.mjs           # 跨平台统一 Hook 接收脚本
│   ├── property-inspector/           # Ulanzi Studio 右侧图形配置面板
│   └── resources/                    # 静态图标与动态流光状态图
├── scripts/
│   ├── generate_assets.py            # 生成静态 PNG 与轻量 GIF 资源
│   ├── build_release.py              # 校验并打包发布产物到 dist/
│   ├── install_macos.command         # macOS 一键安装脚本
│   └── install_windows.bat           # Windows 一键安装脚本
├── test/run_tests.mjs                # 自动化测试套件
└── docs/protocol.md                  # 开放协议说明
```

---

## 开发与测试

```bash
# 1. 生成图形资源
python3 scripts/generate_assets.py

# 2. 使用 Ulanzi Studio 内置 Node 运行全套自动化测试
"/Applications/Ulanzi Studio.app/Contents/MacOS/NodeJS/node" test/run_tests.mjs

# 3. 打包校验并生成发布包到 dist/
python3 scripts/build_release.py
```

## License

MIT
