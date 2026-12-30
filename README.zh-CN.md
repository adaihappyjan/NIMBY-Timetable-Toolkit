# NIMBY Rails 运营工作台 · NIMBY Timetable Toolkit

[English](README.md) · [下载 Windows 版](https://github.com/adaihappyjan/NIMBY-Timetable-Toolkit/releases/latest) · [更新日志](CHANGELOG.md) · [使用指南](docs/USER_GUIDE.zh-CN.md)

**adaihappyjan** 开发的本地工具箱，用于编辑 NIMBY Rails 时刻表、管理车队、生成轨道蓝图和绘制线路图。

## 下载与启动

1. 在 [Releases](https://github.com/adaihappyjan/NIMBY-Timetable-Toolkit/releases/latest) 下载文件名含 `portable` 的 ZIP，适用于 Windows 10/11 x64。
2. 完整解压，双击 **NIMBYToolkit.exe**。包内已含 Python 和 Node.js。
3. 在“总览与体检”选择存档，等待自动检查完成。基础体检无需导出 JSON。

[v2.8.0](docs/RELEASE_2.8.0.txt) 支持 1.20.5 存档，新增 20 个乘客分类、4 套寻路方案、通勤比例和返程间隔编辑。图标包也能用于乘客分类。

[v2.7.1](docs/RELEASE_2.7.1.txt) 修复自动铺轨在孤立支线附近的寻路问题。预览可对照新旧吸附点，改用相邻正线需要单独确认。

[v2.7.0](docs/RELEASE_2.7.0.txt) 支持按现有分类树分配车站主管、批量修改列车全名和短代码，并核对车辆段进路、回库前占台和游戏另存后的时刻变化。自动铺轨新增双线信号布设和分段限速预览。新功能适用于 1.20.4。

[v2.6.0](docs/RELEASE_2.6.0.txt) 新增站台接轨、桥隧断点检查、往返线路延伸、完整周期、车站发车统计和死锁进路图。

[v2.5.3](docs/RELEASE_2.5.3.txt) 自动铺轨可识别孤立股道，切页保留读取结果。线路图支持批量勾选和快慢车并排绘制。

[v2.4.2](docs/RELEASE_2.4.2.txt) 支持带标签的车站。遇到问题时，在报错窗口或 **线路工作台 → 任务与验收** 点击 **复制反馈日志**，也可下载 TXT。日志只在本机保留最近 100 条记录，不会自动上传。

[v2.4.1](docs/RELEASE_2.4.1.txt) 补齐了导航和操作图标。按 **Ctrl+K** 可搜索 33 项功能。窄窗口下，把鼠标悬停在侧栏图标上即可查看名称，也可以用顶部按钮展开菜单。

[v2.4.0 说明](docs/RELEASE_2.4.0.txt)介绍模组轨道与大型存档兼容。进入“自动铺轨”并展开“高级设置”，可按名称、资源键、速度或编号筛选当前存档中的模组轨道。

[v2.3.0 说明](docs/RELEASE_2.3.0.txt)介绍如何一次新增并分配游戏标签、批量换图标、从试算带入排班，以及用地图规划点铺轨。

[v2.2.0 说明](docs/RELEASE_2.2.0.txt)介绍 ORM 缓存引擎 3、离线覆盖图与游戏图层设置。

**修改会生成新存档，原档保留。** 请先备份，再到游戏里检查发车、回库和接轨。源码版支持写入 1.20.5、[1.20.4](docs/COMPATIBILITY_1.20.4.md) 和 [1.19.10](docs/COMPATIBILITY_1.19.10.md) 存档，其他格式只读。

首次启动跟随系统显示语言。中文系统使用简体中文，其他语言或识别失败时使用英语。顶部可切换语言、检查更新。启动失败时请运行 `故障诊断.exe` 或查看[先看这里](先看这里.txt)。

## 主要功能

| 模块 | 可以做什么 |
| --- | --- |
| [时刻表与线路工作台](docs/WORKSPACE_GUIDE.md) | 编辑、插入和堆积指令，设置运营日、偏移组、停站时间，预览多表修改。 |
| [线路图标与标签](docs/COMPATIBILITY_1.20.4.md) | 创建和编辑本地图标包，在 1.20.4 和 1.20.5 存档里批量绑定本地或创意工坊图标、创建多级游戏标签、跨存档复用分类树。 |
| [客流调节](docs/USER_GUIDE.zh-CN.md#客流调节) | 管理乘客分类和共享寻路方案，从存档或 TSV 调整需求曲线、通勤比例和返程间隔，在运营排行查看上车人次。 |
| 车队与运营分析 | 迁移车队、管理车库接班、检查七天接续、估算配车、对比历史导出。 |
| [自动铺轨](docs/AUTOTRACK.md) | 识别沿途车站，预览桥隧和设施冲突，生成轨道蓝图。接轨和信号需在游戏内完成。 |
| 线路图与现实路网 | 导出 SVG 或 JSON，对照真实轨道、校准车站坐标、[缓存地图](docs/ORM_CACHE.md)。 |
| 车辆与脚本 | 制作车辆和 NimbyScript 模组，提供 [MCP 接口](docs/MCP_SERVER.md)。 |
| 文件管理 | [跟进新存档和导出](docs/LIVE_FILES.md)，保护指定副本，[预览并清理](docs/CLEANUP.md)旧文件。 |

需要游戏时刻表数据时，暂停游戏并保存，保持暂停导出 `Timetable Export` JSON，再在工具箱内核对存档和导出文件。

[使用指南](docs/USER_GUIDE.zh-CN.md) · [自动更新](docs/AUTO_UPDATE.zh-CN.md) · [文档索引](docs/INDEX.md)

## 关于作者

<p align="center">
  <img src="web/assets/author-adaihappyjan.png" width="200" alt="adaihappyjan 的头像">
  <br>
  <sub>头像绘制：<a href="https://www.pixiv.net/users/26489227">PoLa</a>（pixiv）· <a href="https://www.pixiv.net/artworks/110183004">「水着ルビー」</a></sub>
</p>

各位玩 NIMBY Rails 的大家好呀～这里是 adaihappyjan，叫我阿达就好啦！(≧▽≦)/

这个工具箱最初只是一个减少重复排班操作的小脚本，后来在社区反馈中逐步成长。

结果后来在好多人的鼓励和建议下，它就这样一点一点长大，最后变成了现在这个综合工具箱！ヽ(✿ﾟ▽ﾟ)ノ

目前工具箱里已经实装了几乎所有我能想到、并且自己很想要的功能～至于以后嘛，除了继续做我能想到的新东西，也会努力把大家提出的那些“我原本完全没想到还能这么玩”的功能加进去！(๑•̀ㅂ•́)و✧

总之，真的非常感谢一路以来给我鼓励、建议和反馈的大家啦！能让这个原本只是为了偷懒而诞生的小工具，慢慢变成一个大家都能用上的工具箱，我真的超级开心～
谢谢大家！(づ｡◕‿‿◕｡)づ ♡

## 授权与声明

版权所有 © 2026 **adaihappyjan**。按 [MIT 许可证](LICENSE) 可免费使用、复制、修改和分发软件，请保留版权与许可声明。头像不在 MIT 授权范围内。地图数据与第三方组件署名见 [NOTICE](NOTICE)。

> 非官方工具，与 NIMBY Rails / Weird and Wry 无隶属关系；游戏与相关商标归各自权利人所有。
