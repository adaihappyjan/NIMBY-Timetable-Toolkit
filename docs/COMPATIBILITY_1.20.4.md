# NIMBY Rails 1.20.4 · 线路图标与标签

## 自定义图标

1. 打开 **线路图标与标签 → 自定义图标**。制作图片和文字徽标无需存档。要批量生成，先读档、勾选线路，再点 **从勾选线路生成**。工具箱取线路编号的最后一段，最多显示五个字符。筛选后隐藏的勾选项也会参与。
2. 选择文字形状与配色，或拖入 PNG、JPG、WebP。每张图片最多 8 MB。工具箱按原比例居中，导出为 64 × 64 的透明背景 RGBA PNG。每包最多 128 张。图标名可编辑，不能重名。
3. 填写名称和作者，按需选中 **允许游戏重新着色**，点 **生成图标包**。作品暂存在当前页面，重载前请下载 ZIP 或安装。新包请使用不同的名称。
4. 点 **安装到游戏**，确认后安装到当前存档目录下的 `mods`。也可将 ZIP 内完整的 `tkt_icons_*` 文件夹解压到该目录。工具箱不覆盖同名目录。游戏里启用该模组，另存一份，回到工具箱读取新存档。
5. 点 **刷新存档列表**，读取新存档，在 **图标分组** 里选择带「本地」标记的分组。图标文件名和线路编号唯一对应时，可一键匹配勾选线路。未勾选时可匹配全档，保留已有待导出分配。转移存档时需同时转移图标包，保持文件夹和文件名不变。只有已启用且本地可读取的图标可以分配。

图标包格式参考 [Weird and Wry 的模组开发指南](https://steamcommunity.com/sharedfiles/filedetails/?id=2268014666) 中的 Icons 章节。

### 继续编辑已安装的图标包

在 **自定义图标 → 本地图标包** 中选择工具箱安装的独立图标包。可以添加、删除和改名，也能修改包名、作者和重新着色设置。工坊和其他模组不会出现在这个编辑列表里。

- **换图** 保留 PNG 文件名和已有线路引用。删除或改名会让旧存档找不到原图标，保存时会列出这些文件。
- **编辑徽标** 可继续修改新版制作的文字、配色和形状。旧版 PNG 没有这些信息，可以换图或用 **改为徽标** 重新设计。
- **保存修改** 更新原目录，将旧版本备份到存档目录下的 `Toolkit Icon Backups`。**恢复上次备份** 会先备份当前已安装版本。回到游戏后重新加载模组。
- **导出图标包** 可下载当前草稿，不改动已安装的版本。包名、图标分组及 ZIP 文件名隐藏内部编号。请保留 ZIP 内的原目录名，旧存档通过该目录和 PNG 文件名查找图标。

### 删除与恢复

选择本地包后点 **删除包**。确认框列出当前读取的线路及关联车厂中使用该包的对象，并提示将清除的待导出分配。工具箱不会扫描其他存档。未保存的编辑会丢失，已保存的存档不会被修改，依赖该包的图标可能无法显示。

确认后，整个包移至存档目录下的 `Toolkit Icon Backups`。从 **已删除的包** 选择名称和删除时间，点 **恢复图标包** 即可放回原目录。若原目录被占用或存在同名包，工具箱会停止恢复。恢复后需重新分配删除时清除的待导出项目。删除和恢复均只影响本地文件，不影响工坊项目和订阅。

### 发布到 Steam 创意工坊

1. 安装并保存图标包，在游戏内实际测试。展开 **Steam 创意工坊 · 上传准备**，下载 512 × 512 的 RGB JPG 封面，复制标题和简介。封面展示最多九张图标。上传器提示封面最大 1 MB，游戏内图标继续使用 PNG。
2. 保存游戏进度并返回主菜单，在 **选项 → 使用模组上传器** 中选择 **新模组**。选取已安装的本地包，填写工坊信息、选择可见性并指定封面。更新已有项目时选择 **更新模组** 并填写更新说明。具体流程见[开发者模组指南的 Steamworks uploader 章节](https://steamcommunity.com/sharedfiles/filedetails/?id=2268014666)。
3. 工具箱不会代为上传。建议先以私密可见性测试。准备分享存档时，先订阅并启用工坊版本，再将仍使用本地图标的线路重新分配给工坊版本，另存并检查。本地目录名与工坊项目 ID 属于不同的资源来源。

## 在工具箱中操作

1. 在游戏中启用本地或创意工坊线路图标包，用 1.20.4 另存一份。关闭游戏前先确认存档已完成。
2. 打开 **线路图标与标签**，选择刚保存的文件，点 **读取线路**。这里不需要 JSON。
3. 用线路名、编号、标签或图标名筛选，勾选线路或点 **全选筛选结果**。切换筛选会保留已选线路，留意隐藏数量。
4. 点图标或 **恢复默认**。默认情况下勾选会自动清空，分配保留在 **待导出图标** 中。换一批线路，继续选择其他图标。重新分配会更新该线路的选择，可逐条移出或撤销上次分配。
5. 需要改标签时，勾选要改标签的独立线路，选择追加、移除、替换或清空。标签只作用于当前勾选的线路，启用标签操作后分配图标会保留勾选。
6. 点 **预览修改** 核对所有分配和标签改动，再点 **另存为副本** 一次导出。分配暂存在当前页面，切换存档或重载前请先导出。加载新副本，检查线路列表、关联时刻表图标、标签筛选和发车情况。

**自定义分类** 保存在工具箱本地。给勾选的线路填写分类名称并点 **归类**，之后可在分类筛选中选择。每条线路可归入一个本地分类。该功能不会增加游戏标签或修改游戏界面。

## 车辆段图标

车厂站点、车辆段线路和关联时刻表各自保存图标。按线路名或车厂站名搜索，勾选车辆段后指定同时支持线路和车站的图标，或恢复默认，三处会一起更新。预览会列出原来的线路和站点图标。

如果旧副本中车辆段线路已有图标、车厂站点仍为默认，点 **补齐车厂图标** 可把全档中符合条件的站点加入清单，不受当前筛选限制。此操作保留已有自定义站点图标和待导出分配。确认预览后另存副本。共享站点、站点关联不明确或无法确认图标字段时，车辆段图标只读。

## 支持范围

- 识别 1.20.4 存档头和时刻表导出模型 246。继续支持 [1.19.10](COMPATIBILITY_1.19.10.md) 的原有操作。1.19.10 也支持游戏标签库和客流调节。线路图标和标签分配仍需 1.20.4。
- 可选图标来自当前存档已启用的本地或 Steam 创意工坊图标包。要求图标分组声明支持线路，当前支持 PNG。只保存资源引用，分享存档时对方也需要安装相同模组。
- 游戏标签库可新建多级标签，详见[使用指南](USER_GUIDE.zh-CN.md)。分配给线路前请先选择包含这些标签的副本。父子线路涉及标签继承，暂时只允许独立线路修改游戏标签。
- 图标绑定按真实 Line ID 与关联 Schedule ID 双向匹配。遇到独立自定义时刻表图标、无法确认记录边界或未知来源时，保留原图标。
- 预览与写入核对源文件、勾选范围、标签和图标内容。写入前回读所有线路，再压缩、解压比对，并生成同名清单。结构验证无法替代游戏加载和运行验收。

## 1.20.4 存档观察

| 字段 | 核对方式 |
| --- | --- |
| 存档头 | 前 12 字节为 `4e4d42590200010014000400`，偏移 16 的小端模型号为 246 |
| 线路图标 | 线路尾部为来源、模组 ID、相对路径和标志。实测创意工坊来源为 `04`，线路尾标志为 `00 01`，关联时刻表为 `00 00` |
| 本地图标 | 1.20.4 游戏另存样本确认来源为 `02`，后接本地模组目录名、PNG 相对路径，线路和关联时刻表的尾标志与工坊相同。只识别当前存档已启用的独立本地图标包 |
| 默认图标 | 线路尾部为 `00 00 00 01 01`，关联时刻表保留内置线路或车辆段图标路径及 `00 01` |
| 车厂站点图标 | 根据两处车站 ID、停站编号和站台轨道核对 Station 记录。默认尾部为 `00 00 00 01`，工坊引用为 `04`、模组 ID、相对路径和单字节 `01` |
| 标签 | 线路颜色及标志后为标签数和两倍编码的标签 ID。另有继承字段，不能直接覆盖 |
| 指令列表 | 在单列表样本中，名称前有两个相同的编码值。结构详情和 MCP 保留 `order_list_id_raw`。未确认整个列表能否堆积 |
| 指令编号 | 新指令和堆积子指令使用存档中的分配计数器。已加载模组数量可变，存活指令最大编号可能落后于计数器 |

## English

Open **Custom icons** to import PNG, JPEG or WebP images up to 8 MB each, design a badge or use selected line codes and colors. Build a pack of up to 128 icons. Download the ZIP before reloading the editor or install it into the save folder's `mods` directory. In the game, enable the new pack and save a copy. Read the copy here and select your local pack in **Icon group**. Share the entire mod folder alongside the save.

For depots, the editor checks the station ID, stop key and tracks, then updates the line, schedule and station together. Choose an icon that supports both lines and stations. **Fill missing depot icons** queues matching defaults across the whole save, preserving custom station icons and pending assignments. Review the preview and save a copy.

Open **Line icons and tags**, read a 1.20.4 save, filter and select lines, choose an icon or tags, preview changes and save a copy. The editor resolves PNG line icons from installed local and Steam Workshop packs enabled in that save. It checks both the line and its linked schedule before changing either icon. Create custom hierarchies in Game tags, then select the copy to assign tags to independent lines. Custom categories stay in the toolkit. Load the copy in game with the same mods to check results.
