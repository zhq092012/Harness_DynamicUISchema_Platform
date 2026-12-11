# 平台标题、生成模式和云图选择

## 需求概述

生成模式从左侧对话栏挪到标题右侧。刷新后保留上次选择。标题改为「智能体UI平台」，原来的说明文字去掉。云图模式下左右面板收起并且不能展开。已选异常在地图页和分析页都能看到。地图点击处显示这条异常的详情。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| src/App.vue | 修改 | 标题、模式下拉位置、本地恢复、云图锁定侧栏 |
| src/agent/generationMode.ts | 修改 | 读写 harness.generationMode |
| src/components/AppWorkspaceLeftRail.vue | 修改 | 锁定时不能展开 |
| src/components/AppWorkspaceRightRail.vue | 修改 | 锁定时不能展开 |
| src/cloudmap/CloudMapSelectedList.vue | 新增 | 已选异常条 |
| src/cloudmap/CloudMapWorkspace.vue | 修改 | 地图页和分析页都显示已选条 |
| src/cloudmap/CloudMapClickPopup.vue | 新增 | 点击处的异常详情 |
| src/cloudmap/CloudMapMapView.vue | 修改 | 把详情放进地图悬浮框 |
| src/components/Map2D.vue | 修改 | 点击位置悬浮框，拖图后关闭 |
| tests/generationMode.test.ts | 修改 | 读写生成模式 |

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| TypeScript | 通过 | vue-tsc -b |
| 生成模式存储 | 通过 | 含原有模式测试，共 13 项 |
| 浏览器 | 部分 | 打开页面后标题是「智能体UI平台」，生成模式在页面顶部。随后浏览器页签关闭，没有完成刷新和地图点击验证 |
