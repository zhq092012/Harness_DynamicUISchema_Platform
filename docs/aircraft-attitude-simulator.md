# 飞机姿态综合模拟

用 root 登录调试工作区，在右侧 **本地示例 Schema** 中点击 **飞机姿态综合模拟**。面板首次打开显示 120 秒的本地 Mock 航线。**数据模式**可切换到手动编辑或本地外部遥测示例。关闭面板后回到原来的 Schema 预览。

## 运行

使用仓库已有 API、Vite 或 Docker 启动方式，按当前部署配置登录 root。组件本身的数据和播放都在浏览器中，独立应用可以直接挂载 `AircraftAttitudeSimulator.vue`。调试面板示例见 `src/demos/AircraftAttitudeDemo.vue`，其外部模式由本地数据集驱动。无需 Harness Agent、MCP 或 Cesium ion Token。

仓库端点 `/offline_tiles/{z}/{x}/{y}.jpg` 是可选底图。没有瓦片时使用 Cesium 的参考网格和 WGS84 椭球。生产构建通过 Vite 将 Cesium Workers、Assets 和 ThirdParty 复制到 `aircraft-cesium/` 下。部署应保留这个目录。

## 数据与坐标

- `timestamp` 是相对数据集起点的毫秒数。回放数据集从 0 开始，采样严格按时间递增。实时采样使用同一约定，较早的采样会替换实时记录中该时刻及之后的值。
- 位置为 WGS84 经纬度和椭球高度（m），速度为 m/s。航向真北为 0，顺时针增大，360° 归一化为 0°。正俯仰抬头，正滚转让右翼下降。
- 姿态使用四元数表示机体 FRD（前、右、下）到本地 NED（北、东、地）的主动旋转，欧拉角按 ZYX 顺序解释。采样之间使用 SLERP，经度按短弧插值。Three.js 将 NED 的北、东、地分别映射到场景的 −Z、+X、−Y。Cesium 先将 NED 转为 ENU，再通过当前位置的切平面变换到 ECEF。仪表按地平线相对于飞机的方向绘制。
- 内置民用飞机外观由几何体生成，模型的原始 XYZ 对应 FRD。Cesium 使用该几何体在浏览器内生成的 GLB。自定义模型使用同源 `modelUrl`，`modelToBody` 指定从模型原始 XYZ 到 FRD 的单位四元数。替换模型按合理的米制尺寸布置在模型原点附近。
- 手动编辑的范围是俯仰 ±90°、滚转 ±180°、航向 0–360°、经度 ±180°、纬度 ±90°、高度 −500 至 20,000 m、速度 0–400 m/s。手动与实时记录各保留最近 600 条。Mock 轨迹仅用于姿态可视化。

## 组件接口

| Prop | 行为 |
| --- | --- |
| `title` | 面板标题 |
| `dataMode` | 可选受控模式，取 `mock`、`manual` 或 `external`。省略时，面板自行切换 |
| `dataset` | 外部回放数据集，优先于 `dataSource.load()` 返回的数据 |
| `currentSample` | 外部实时采样，优先于订阅输入及数据集回放 |
| `dataSource` | 可选数据源，包括异步 `load`、可选 `subscribe`、可选 `dispose`。切换数据源和卸载时会取消订阅并释放数据源 |
| `modelUrl`、`modelToBody` | GLB/glTF 来源和原始坐标到 FRD 的修正 |
| `autoplay`、`loop`、`playbackRate` | 自动播放、循环、播放倍率。倍率可用 0.25、0.5、1、2、4 |
| `showControls`、`showAxes`、`readonly` | 播放及输入面板、初始坐标轴可见性、禁用用户的数据模式切换和参数编辑 |

通过组件引用调用 `play()`、`pause()`、`reset()`、`seek(timestamp)`、`setPlaybackRate(rate)`、`setDataset(dataset)` 和 `setSample(sample)`。外部回放数据与实时采样在 `external` 模式下显示。回到 Mock 后恢复此前的回放时间。

事件包括 `ready`（状态和组件已挂载）、`error(message)`、`sample-change(sample)`、`time-change(timestamp)`、`playback-change({ playing, rate, loop })`、`mode-change(mode)` 和 `parameter-change(name, value)`。数据可视化引擎各自报告初始化或加载故障。模式与数据由宿主控制时，建议按业务需要消费这些事件，避免把播放通知重新作为实时采样写回组件。

## 未来 Harness 接入

可将整个组件注册为 `aircraft-attitude-simulator`。Manifest 可依据 `types.ts` 描述可绑定字段、数据源、事件和动作，数据绑定接收 `dataset` 或 `currentSample`，播放动作调用组件公开方法。函数类型的数据源由客户端宿主提供，Schema 绑定传递可序列化数据。
