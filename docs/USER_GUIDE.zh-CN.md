# 工具箱使用指南

[返回首页](../README.zh-CN.md) · [更新日志](../CHANGELOG.md) · [English](USER_GUIDE.md)

## 启动与存档目录

完整解压 Windows 便携包，运行 `NIMBYToolkit.exe`。启动失败可用 `故障诊断.exe` 生成报告。若系统提示拦截，请保留提示并联系维护者，保持系统防护开启。详细步骤见[先看这里](../先看这里.txt)。

在“总览与体检 → 存档目录”选择有 `.nimbyrails5` 文件的文件夹。工具箱会记住选择。环境变量 `NIMBY_SAVE_DIR` 优先于界面设置。

| 平台 | 常见存档目录 |
| --- | --- |
| Windows | `%USERPROFILE%\Saved Games\Weird and Wry\NIMBY Rails` |
| macOS | `~/Library/Application Support/Weird and Wry/NIMBY Rails` |
| Linux | `~/.local/share/Weird and Wry/NIMBY Rails` |
| Steam Proton | `steamapps/compatdata/1134710/pfx/drive_c/users/steamuser/Saved Games/Weird and Wry/NIMBY Rails` |

顶部语言菜单可选“跟随系统”“简体中文”或“English”。切换会重载界面，请先完成任务并保存草稿。

## 线路图标与标签

点「自定义图标」可导入图片、制作文字徽标，或根据勾选线路的编号和线路色批量生成。点「生成图标包」后可下载 ZIP 或安装到游戏。在游戏中启用该模组并另存，回到工具箱读取新存档，在「图标分组」中选择带「本地」标记的图标包。

批量操作前先勾选图标。可按前缀和起始编号改名，按名称排序、反转顺序、替换精确匹配的颜色或为文字徽标套用样式。排序作用于整包。草稿保存在本机，新建包共用一份草稿。重新打开已安装包时，只有版本匹配才可恢复草稿。先保存草稿再切换图标包。

下次从「本地图标包」选择已安装的工具箱图标包。用「换图」保留原文件名，用「编辑徽标」调整文字和配色。「保存修改」自动备份原版本，可点「恢复上次备份」撤回。保存后在游戏中重新加载模组。删除或改名可能使旧存档失去对应图标。

「删除包」会提示当前已读线路的引用情况，确认后可从「已删除的包」恢复。准备发布时，展开「Steam 创意工坊 · 上传准备」，下载 JPG 封面并复制简介。返回游戏主菜单，在「选项 → 使用模组上传器」选择已安装的本地包。分享存档前需核对工坊版图标绑定。

读取 [1.20.4 存档](COMPATIBILITY_1.20.4.md)，勾选一批线路，点击图标或「恢复默认」。继续为其他线路分配不同图标，换筛选条件也会保留「待导出图标」清单。可逐条移出、撤销、重做，也可为内容一致的存档恢复图标分配草稿。标签只修改当前勾选的独立线路。切换存档或重载前，点「预览修改」核对全部改动，再点「另存为副本」一次导出。

## 存档与导出

基础体检、路网直读和编辑运营指令可直接使用存档。车队迁移、历史恢复和批量扩展绑定还需要游戏导出的时刻表数据。

1. 暂停游戏并保存。保持暂停，导出时刻表数据。
2. 在工具箱刷新文件，选择刚保存的存档及名称含 `Timetable Export` 的 JSON，点击“核对存档与游戏导出”。
3. 预览差异，确认后写入新副本。在游戏内加载副本，核对运营日、偏移、首末班、接轨及回库。
4. 修改线路、时刻表或车辆后重新保存和导出。可用“历史对比”检查班次和运营日期的变化。

线路图 JSON、时刻表方案和 GeoJSON 各有用途。配对核对只接受游戏导出的时刻表数据。工具箱会分别检查存档格式和导出版本，详见 [1.20.4 与线路图标](COMPATIBILITY_1.20.4.md) 和 [1.19.10](COMPATIBILITY_1.19.10.md)。

## 排班与车队

| 要做的事 | 操作要点 |
| --- | --- |
| 批量排班 | 在[线路工作台](WORKSPACE_GUIDE.md)勾选独立运营表，只填要修改的字段。修改选择、参数或存档后重新预览。 |
| 编辑指令 | 选择运行线路、进入站、计时站、退出站、运营日和重复次数。新增指令的 ID 留空，由工具分配。 |
| 调整间隔 | 检查各班次使用的偏移组。运营日决定指令的开始日期。要在周末停运，还要安排结束循环或回库指令。 |
| 迁移车队 | 核对来源表和目标 Daily 模板。目标表没有班次时，先在游戏里创建一个未分配的模板班次，再保存并导出。 |
| 恢复模板 | 从历史导出找回车队和班次顺序，沿用当前目标模板的运行指令。 |
| 检查异常 | 优先排查旧表和 Daily 表抢班、单站车库连续循环、缺少运营日、偏移全零或重复。逐项确认修复建议。 |

`Timetable garage join` 放宽车库接班时的位置匹配。列车仍需可用的进路、站台和信号。修复单站车库循环后，检查回库指令是否为 `x1`，并在游戏里观察下一次出库。

## 地图与建设

- **现实路网**　跳转到目标区域，叠加 OpenRailwayMap，拉取真实车站并加入规划针。可导出 GeoJSON 或 CSV。
- **真实轨道**　直读存档路网后，勾选“显示真实轨道”和“显示信号/道岔”，对照游戏线路和现实线位。
- **坐标对齐**　选择车站，输入经纬度或点图取坐标，加入对齐列表后生成新存档。
- **自动铺轨**　选择起终点和途经站，逐段确认轨道、桥隧及设施避让。仅生成通过的区间时，失败段会留空。手动接轨并设置道岔和信号，详见[铺轨指南](AUTOTRACK.md)。
- **线路图**　选择线路、版式和分支分组，导出 SVG 或线路图 JSON。搜索会保留已勾选的隐藏项。

## 文件与更新

- [文件跟进](LIVE_FILES.md)会等待同一项目的新文件写完。手动选择旧存档可暂停跟进。
- [副本清理](CLEANUP.md)默认关闭。长期使用的副本可设为永久保留。游戏时刻表和线路图 JSON 需手动勾选。
- [地图缓存](ORM_CACHE.md)可独立运行。需要停止后台缓存时，在缓存页关闭服务。
- [自动更新](AUTO_UPDATE.zh-CN.md)只安装正式版。确认更新前请保存草稿。

## 从源码运行

使用 Python 3.10 或以上版本。自动铺轨还需 Node.js 22 或以上版本。可用 `NIMBY_LIBZSTD` 指定系统 zstd 库。

```powershell
python -m pip install -r requirements.txt
python toolkit_webapp.py
```

### 路网与坐标命令

```powershell
# 路网概览与完整数据
python toolkit_savereader.py "存档.nimbyrails5"
python toolkit_savereader.py "存档.nimbyrails5" --json
python toolkit_backend.py track-geometry --save "存档.nimbyrails5"

# 列出车站，在新副本中修改指定车站的位置
python toolkit_coordedit.py list "存档.nimbyrails5"
python toolkit_coordedit.py set "输入.nimbyrails5" "输出.nimbyrails5" "Toronto Union Station=-79.380311,43.644512"
```

### 运行测试

```powershell
python -m pip install -r requirements-dev.txt
python -m pytest -q tests
```

[存档格式](BINARY_FORMAT.md) · [MCP 服务器](MCP_SERVER.md) · [本地化](LOCALIZATION.md)
