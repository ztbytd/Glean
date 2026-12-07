<img src="extension/src/assets/icons/icon-128.png" width="64" height="64" alt="Glean" />

# Glean 翻译

[English](README.md) | **简体中文**

[更新记录](CHANGELOG.zh-CN.md) · [English changelog](CHANGELOG.md) · [许可证 / License](LICENSE) · [许可证中文译文](LICENSE.zh-CN.md)

Glean 是一个 Chrome Manifest V3 扩展，将网页翻译、词义解读和生词复习放在一起。当前版本为 **1.0.3**。

## 安装与更新

[下载最新版扩展](https://github.com/ztbytd/Glean/releases/latest) · [查看版本记录](https://github.com/ztbytd/Glean/releases)

1. 解压 `glean-translate-v1.0.3.zip` 到固定目录。
2. 打开 `chrome://extensions`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的解压目录。
4. 点击扩展图标打开设置，添加并测试 AI 接口。

更新已加载的扩展时，将新构建文件替换到原加载目录，再在扩展管理页点击「重新加载」。随后刷新需要翻译的网页。沿用同一扩展安装可以保留本机配置、生词和复习记录。

## 配置 AI 接口

打开「AI 接口」，填写名称、接口地址和模型 ID。需要鉴权的服务填写 API Key；无需鉴权的本地服务可留空。点击「测试连接」检查接口连接与流式响应，点击「保存」保存配置。

接口地址可使用服务提供的 API 根地址、带 `/v1` 的地址或完整 `/chat/completions` 地址。例如：

| 字段 | 示例 |
| --- | --- |
| 名称 | 我的翻译接口 |
| Base URL | `https://api.example.com/v1` |
| 模型 | 服务提供的模型 ID |
| API Key | 服务提供的密钥；本地无鉴权接口可留空 |

扩展直接请求所配置的 OpenAI 兼容 Chat Completions 服务。翻译文字及必要上下文发送到该服务；接口配置保存在 `chrome.storage.local`，生词与缓存保存在本机 IndexedDB。

## 翻译网页

- **选词翻译**：选中文字，右键选择「用 Glean 翻译」。弹窗显示译文、词义解读和例句；句子显示完整翻译与语法解析。
- **重新翻译**：点击弹窗中的「重新翻译」，跳过已有缓存重新请求。空响应、错误和截断结果不会写入成功缓存。
- **收藏**：翻译完成后点击星标，确认保存成功后进入生词本。
- **整页翻译**：点击网页上的翻译悬浮按钮，生成双语段落。可暂停、继续、关闭，并重试失败段落。
- **快捷键**：`Alt+G` 打开 Glean 设置；`Esc` 关闭选词翻译弹窗。

译文缓存区分上下文、目标语言、翻译模式、接口与模型，并保留原文大小写。升级时会清理旧格式缓存，生词与复习记录保留。

## 悬浮图标的位置与显示

按住网页上的 G 图标拖动，松开后保存位置。翻译控制条可拖动左侧手柄，窗口缩小时会留在屏幕内。

鼠标移到图标上，点击右上角的 × 隐藏。重新显示时，点击浏览器工具栏 Glean 图标，进入「外观」并打开「显示网页悬浮图标」；同一行的「重置位置」可恢复到右下角。设置会同步到已打开的网页。

隐藏悬浮图标会保留当前双语内容，选词右键翻译仍可使用。

## 生词与复习

生词本支持搜索、删除和薄弱词筛选。复习每轮最多选取 15 个到期词，根据可用词条安排选择词义、反向选择、填空或拼写题。

每个词首次作答会保存掌握情况；答错会重置复习间隔，之后的重试用于巩固，不重复增加长期熟练度。完成页只统计本轮实际练习的词。保存失败时保留当前状态并提供重试。

生词可导出为 JSON、CSV 或 Anki 文本。Anki 导出处理字段中的换行、制表符和引号，导入时选择制表符分隔。

## 设置与统计

「翻译设置」可选择目标语言、开关缓存及设置 1–720 小时的缓存有效期。「外观」支持浅色、深色、跟随系统和动画开关。统计以本地日期记录翻译次数、缓存命中和未命中，缓存命中的成功翻译也计入翻译次数。

## 从源码构建

使用 Node.js 24 LTS 和 pnpm 11.25.0，与 GitHub Actions 的构建环境一致。克隆源码后执行：

```powershell
git clone https://github.com/ztbytd/Glean.git
cd Glean/extension
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

构建结果位于 `extension/dist`，在扩展管理页加载该目录即可。

```powershell
pnpm icons             # 从透明主图重新导出图标
pnpm dev               # 开发构建与热更新
pnpm test              # 全部单元、DOM 与集成回归
pnpm test:integration  # 跨模块翻译与错误恢复流程
pnpm test:watch        # 监听测试
pnpm build             # 类型检查和生产构建
pnpm zip               # 生产构建并生成与版本号一致的 ZIP
```

## 实现结构

内容脚本负责选区、Shadow DOM 弹窗和双语段落；后台 Service Worker 负责 API 调用、流式解析、缓存、生词及统计；设置页负责接口配置、生词复习与数据管理。三个执行环境通过 Chrome 消息和 Port 通信。

技术栈：TypeScript、Vite、CRXJS、IndexedDB、Vitest、jsdom。

GitHub Actions 在每次推送到 main 和 Pull Request 中运行完整回归测试及生产打包。当前版本有 169 项自动化测试。

## 许可证

[MIT 英文原文](LICENSE) · [中文译文](LICENSE.zh-CN.md)
