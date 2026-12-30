# 更新日志 · Changelog

[简体中文说明](README.zh-CN.md) · [English README](README.md) · [下载 / Releases](https://github.com/adaihappyjan/NIMBY-Timetable-Toolkit/releases)

## [v2.8.0](docs/RELEASE_2.8.0.txt)

- 支持 1.20.5 存档，新增 20 个乘客分类、4 套寻路方案、通勤比例和返程间隔编辑。图标包也能用于乘客分类。修复部分列车漏读。
- The toolkit supports 1.20.5 saves and adds editing for 20 passenger categories, four routing profiles, commuter shares and return intervals. Icon packs can now include passenger categories. Fixed missing vehicle variants in the fleet reader.

## [v2.7.1](docs/RELEASE_2.7.1.txt)

- 修复车站落在孤立支线旁时，相邻两个区间同时寻路失败的问题。预览可以对照新旧吸附点，改用正线需要单独确认。
- Auto Track now checks for a unique through track beside an isolated spur. Compare both snap points and confirm the change before writing.

## [v2.7.0](docs/RELEASE_2.7.0.txt)

- 自动铺轨可为新建双线布设路径信号、单向标和区间末端应答器。分段限速只预览并保存到清单，不改游戏限速。
- 车站可按现有标签树设置主管，列车可按对象 ID 批量改名和编号。两项操作都先预览，另存副本并回读。
- 运营核对分开列出路径可达性和进出库冲突，筛查回库前长等待，并逐站对比游戏另存前后的时刻。
- Auto Track can add path signals, one-way signs and end-of-leg balises to new double track. Section speeds are previewed and saved to the manifest only.
- Assign stations to an existing tag tree and edit train names and short codes by ID. Preview and verify edits in new copies.
- Review depot paths and potential conflicts separately, screen long terminal waits and compare stop times after an in-game resave.

## [v2.6.0](docs/RELEASE_2.6.0.txt)

- 工作台新增死锁进路图、车站客运发车统计和对称往返线路延伸。闭环时间计入末站回首站区间。
- 自动铺轨可核对站台端头并选择接站。新增桥隧断点确认和跳层坡度提示。
- Inspect waiting trains, count station departures, extend mirrored services and verify full-cycle times.
- Review and connect station tracks, inspect bridge/tunnel breaks and check estimated grades.

## [v2.5.3](docs/RELEASE_2.5.3.txt)

- 自动铺轨检查站场平行股道，孤立股道不再触发无效的远距离搜索。自动调整的端点需要确认。
- 线路图支持批量勾选和合并重绘。切回页面保留结果，已取消或失败的读取可手动重试。
- Routing checks nearby parallel tracks and stops expanding searches from isolated tracks. Review adjusted endpoints before writing.
- Batch line selections on large maps. Returning to a page keeps results and leaves failed or cancelled reads for manual retry.
- 地铁线网图按普通线站序安排间距，跳站快车可在旁边连续通过，减少两条线路互相挤弯的情况。可关闭自动判断。
- Metro maps use local stop spacing and draw express services alongside the local track, reducing unnecessary detours. You can turn this option off.

## [v2.5.2](docs/RELEASE_2.5.2.txt)

- 线路图可按游戏线路标签和父分类筛选，支持任一或全部匹配。绘图、分组与导出使用同一范围。无名站默认保留站点并隐藏编号。
- Filter maps, branch groups and exports by line tags and parent categories. Match any or all selected tags. Unnamed stations keep their markers with optional ID labels.

## [v2.5.1](docs/RELEASE_2.5.1.txt)

- 线路图支持双语分行和语言优先。站名自动避让，限制引线和短区间绕弯，共线较多时收窄线束。
- 可按站名或 ID 在图中定位、拖动浏览。修复途经点导致的断线及较大 SVG 和 JSON 导出失败。
- Maps now support stacked bilingual names, language preferences, shorter callouts, compact shared corridors and fewer detours.
- Find stations by name or ID and drag to pan. Fixed breaks at waypoints and exports of larger SVG and JSON files.

## [v2.5.0](docs/RELEASE_2.5.0.txt)

- 自动铺轨支持正向或反向单线，也可选择双线正向轨道的左右位置。预览图显示方向箭头，写入新副本前核对轨道配对和节点顺序。
- 自动铺轨可直接匹配唯一站名。修复部分站前折返导致的双线自交，调整股道时显示吸附距离和实际蓝图端点距离，并要求单独确认。
- Auto Track supports either direction on a single track and either forward side on double track. Preview arrows show the layout. Connections and pairings are checked before saving a new copy.
- Auto Track matches unique full station names and can avoid self-intersections near turnouts. Review the snap and blueprint distances before accepting an alternate approach.

## [v2.4.2](docs/RELEASE_2.4.2.txt)

- 支持读取带标签的车站，修复部分存档无法改站名、读取自动铺轨站点和配对车库图标的问题。补充 1.20.4 客流曲线格式支持。
- 报错窗口和“任务与验收”可查看、复制或下载本机反馈日志。结构错误会显示诊断代码。
- Tagged stations now work with station renaming, Auto Track and depot icons. The demand editor recognizes an additional 1.20.4 layout.
- View, copy or download a local feedback log from the error panel or Tasks and verification.

## [v2.4.1](docs/RELEASE_2.4.1.txt)

- 补齐侧栏、快捷入口、线路工作台和 Ctrl+K 搜索图标，增加自动铺轨结构图标与可折叠导航。
- 浏览器标签和 Windows 启动程序使用工具箱图标，故障诊断另有勾选标记。
- Navigation, shortcuts, workspace tabs and command search share icons. Compact navigation, track structure icons and distinct Windows launcher icons are included.

## [v2.4.0](docs/RELEASE_2.4.0.txt)

- 自动铺轨可按地面、桥梁和隧道选择当前存档中已验证的模组轨道。支持大型轨道表，地图分批绘制。
- 修复大型存档的站点、图标配对、分类标签、客流曲线和长时刻表识别。体检区分重名与失效引用。
- Select verified mod tracks per structure. Improved large network rendering, station and schedule parsing, icon pairing, tags, demand curves and health checks.

## [v2.3.0](docs/RELEASE_2.3.0.txt)

- 1.20.4 支持一次写入新标签、线路分配与图标，保留已有标签属性。新增只读及图标包诊断。
- 切换来源或更改输入会清除相关旧预览。运行图可带入分时段预设，地图规划点可送入自动铺轨。
- 重排新手入口，整合接续与车库检查。新增四类副本手动清理。
- Create and assign tags alongside line icons on 1.20.4. Invalidate stale results, transfer service bands and route map points. See the bilingual notes for details.

## [v2.2.0](docs/RELEASE_2.2.0.txt)

- ORM 缓存引擎 3 优先显示旧图，按需后台复核。游戏与现实路网共用本地铁路瓦片。
- 增加离线覆盖图、实时统计、联网诊断与可恢复的游戏图层不透明度调整。
- ORM cache engine 3 serves eligible older tiles while revalidating in the background. The game and reference map now share rail tiles.
- Explore coverage offline, monitor cache activity and adjust or restore the standard game overlay opacity.

## [v2.1.0](docs/RELEASE_2.1.0.txt)

- 新增游戏标签库，支持批量创建层级、跨存档导入导出和按上级筛选线路。
- 新增客流调节，可编辑存档副本或 TSV 的需求权重。运营排行新增五项客流指标。
- Create game tag trees, reuse JSON templates across saves and filter by parent.
- Adjust demand weights in save copies or TSV files and review five new passenger metrics.

## [v2.0.1](docs/RELEASE_2.0.1.txt)

- 修复自动铺轨漏接部分桥头，导致路线大幅绕行并误入既有线路的问题。区间中部冲突提示会标明轨道状态、参考里程和路线全长。
- 水域和道路预避让改为在障碍附近局部升降，减少长直段多建的桥隧。预览新增高架和隧道估算里程。
- Automatic routing now follows qualifying bridges that previously caused long detours onto existing tracks. Mid-route warnings identify built tracks or blueprints and show the approximate distance from the start and the full route length.
- Water and road avoidance now confines height changes to the area around crossings on long edges. Previews show estimated elevated and tunnel distances.

## [v2.0.0](docs/RELEASE_2.0.0.txt)

- 修复删除轨道后，合法空槽导致体检、自动铺轨和补写站名误报“对象表 ID 类型不匹配”的问题。新增蓝图保留旧槽位和原有编号。
- 选择存档后自动检查版本、轨道与运营列表。工作台可搜索堆积指令，显示跳过原因，逐字段比较修改前后数据。
- 每批最多 100 个列表。可确认整表调整共享偏移，并将客运移到空闲组，保留车库偏移。回库重复次数单独设置。
- 新增七天列车计划时间轴，修正跨周时分倒序误报。导入失败时保留原草稿。
- 双轨预览可定位折返、自交、设施冲突及长距离重叠。可修改坐标、撤销、重做和导出 GeoJSON。
- 图标支持批量改名、排序、套用样式、替换颜色及恢复本地草稿。修复部分深色徽标重新打开后无法编辑的问题。

- Track slots left empty after deletion are preserved. These slots no longer block the overview, station naming or automatic track laying.
- The overview checks compatibility automatically. Batch edits support stacked orders, explicit shared-offset changes, skip reasons and field-by-field comparisons.
- A seven-day train timeline handles Sunday rollover. Failed imports preserve the current timetable draft.
- Inspect track conflicts, adjust the path and export GeoJSON. Edit badges in bulk and recover local drafts.

## [v1.9.5](docs/RELEASE_1.9.5.txt)

- **新增** 导入图片、设计文字徽标或按线路批量制作图标，支持本地图标包安装、ZIP 下载和启用后批量分配。
- **新增** 重新打开本地图标包，换图、编辑徽标、保存和恢复上次备份。图标分组和下载文件名不再附带内部编号。
- **新增** 删除和恢复本地图标包。删除前显示当前存档引用和待导出分配。
- **新增** Steam 创意工坊上传准备，可下载 JPG 封面、复制标题和简介。
- **修复** 桌面窗口可能取消 ZIP 和封面下载。
- **修复** 新界面连接旧后台时，删除图标包会报「操作无效」。现在会提前提示切换到新版工具箱。
- **修复** 车辆段修改图标时漏写车厂站点。可一键补齐旧副本缺失的站点图标，保留已有自定义图标。

## [v1.9.4](docs/RELEASE_1.9.4.txt)

- **修复** 自动铺轨和站名编辑可识别存档中有完整定义的模组轨道、非零限速及多字节层级。生成蓝图前后均核对轨道索引与连接，未识别记录仍会阻止写入。
- **修复** 工作台支持带标签及多指令列表的运营表。以时刻表 ID 和列表 ID 识别编辑目标，保留其他列表，共用偏移设置和空列表只读。
- **修复** 体检按 ID 区分同名时刻表，分别统计班次与配车，补齐部分漏读的标签和已保存站名。工作台自动跳过旧版缓存。

## [v1.9.3](docs/RELEASE_1.9.3.txt)

- **新增** 支持 NIMBY Rails 1.20.4 存档和模型 246 时刻表导出。
- **新增** 给不同线路分配不同的创意工坊图标或恢复默认，支持撤销和一次导出。可批量编辑已有标签和管理本地分类。
- **新增** 时刻表结构详情和 MCP 显示指令列表的原始 ID。
- **修复** 跳站截断时刻、经由点错位、分支颜色缺失、末辆列车接班状态无法识别。
- **修复** 模组数量变化后无法插入或堆积指令，部分主线无法编辑默认停站时间。

## [v1.9.2](docs/RELEASE_1.9.2.txt)

- **新增** 语言选项“跟随系统”。中文系统使用简体中文，其他语言或识别失败时使用英语。升级保留已有选择。

## [v1.9.1](docs/RELEASE_1.9.1.txt)

- **改进** 批量配置跳过已符合预设的时刻表，全部匹配时不生成副本。
- **修复** 快捷间隔未切换到固定模式、偏移值丢失半秒精度、首站停站时间留空时报错。
- **修复** 切换存档后残留旧地图和预览、后台写入覆盖新草稿、同名输出相互覆盖。
- **修复** Windows 短路径误判、批量参数过长、启动时部分界面加载失败。
- **修复** 更新与存档任务冲突。新版启动校验通过后清理暂存文件，保留最近的回滚备份。

## [v1.9.0](docs/RELEASE_1.9.0.txt)

- **新增** 简体中文和英语界面、离线诊断翻译、语言偏好保存及英文入门指南。

## [v1.8.7](docs/RELEASE_1.8.7.txt)

- **改进** 统一深色主题和键盘焦点样式，侧栏按用途分组，优化窄窗口导航。

## [v1.8.6](docs/RELEASE_1.8.6.txt)

- **新增** 自动跟进同一项目的新存档和导出文件，写入真实站名前可预览和补填。
- **新增** 轨道蓝图可避让水域、道路、既有轨道和站台。
- **改进** 长距离寻路沿铁路分块搜索，途经站方案上限增至 40 站，加快线路预览。
- **修复** 瓦片接缝和桥头误判、跨经度寻路失败、避让选项未生效。

## [v1.8.5](docs/RELEASE_1.8.5.txt)

- **新增** 启动失败提示、重新加载按钮和本地启动日志。
- **修复** 铁路绕出原搜索范围时被误判为断路。

## [v1.8.4](docs/RELEASE_1.8.4.txt)

- **新增** 识别沿途已建站和蓝图站，支持按项目手动清理时刻表和线路图 JSON。
- **改进** 移除铺轨的固定公里数上限。
- **修复** 部分生成的确认选项未传到后台，清理遗漏嵌套副本和临时文件。

## [v1.8.3](docs/RELEASE_1.8.3.txt)

- **新增** 多站铺轨可只生成通过检查的区间，失败区间留空并列明原因。

## [v1.8.2](docs/RELEASE_1.8.2.txt)

- **修复** 独立线路重叠、分叉后汇合的路径丢失、换乘站周围引线拥挤。

## [v1.8.1](docs/RELEASE_1.8.1.txt)

- **新增** 地铁和铁路总览版式、分支自动合并与手动分组、线路搜索排序和副本保留选项。
- **修复** 共线区间出现回环、折返重叠和错误换乘标记。

## [v1.8.0](docs/RELEASE_1.8.0.txt)

- **新增** 多站铺轨分段预览、线路图 JSON 导出和自定义导出目录。
- **修复** 删除或重建车站后，空槽导致轨道表边界识别失败。

## [v1.7.0](docs/RELEASE_1.7.0.txt)

- **新增** Windows 免安装 EXE、故障诊断、基于本地底图的自动铺轨和 OpenRailwayMap 缓存。
- **改进** 写入前检查存档格式和预览是否过期，清理时保护玩家续存的副本。

## [v1.6.0](docs/RELEASE_1.6.md)

- **新增** 线路工作台、批量排班预设、草稿与撤销重做、七天接续检查和车库容量分析。
- **新增** 教程中心、只读诊断模组、应用内更新、安装包校验和失败回滚。

## v1.4.3

- **修复** 现实路网只显示部分轨道的问题，恢复多层轨道显示。

## v1.4.2

- **修复** Windows 便携包缺少 `libzstd.dll` 导致存档无法读取。

## v1.4.1

- **修复** MCP v2 测试误判纯文本工具响应为失败。

## v1.4.0

- **新增** MCP 服务器、已安装模组扫描、车辆性能预估和 NimbyScript 校验。

## v1.3.1

- **新增** 作者页和 Windows 便携包。
- **改进** 简化 Windows 启动流程，移除 VBS 启动器。

## v1.3.0

- **新增** 自定义时刻表编辑器，支持插入和堆积指令、设置运营日、计时站和偏移组。
- **新增** 存档体检、逐站时刻和轨道几何直读、班距估算、真实站名写入及快捷搜索。

## v1.2.0

- **新增** 直接读取存档路网，在地图上对齐车站坐标、显示信号和道岔。

## v1.1.0

- **新增** 车站坐标编辑、批量扩展绑定和现实路网导入向导。
- **修复** 平滑线路图的曲线偏离车站。

## v1.0.0

- **新增** 时刻表管理、车辆工坊、现实路网、线路图排版与 SVG 导出、存档目录自动探测。
- **修复** 线路颜色错误和站名重叠。
