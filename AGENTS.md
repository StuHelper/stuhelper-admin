# 工程约定

更新日期：2026-12-09。

遵循 [StuHelper 根仓工程约定](https://github.com/StuHelper/stuhelper/blob/develop/AGENTS.md) 与 [ADR-0006](https://github.com/StuHelper/stuhelper/blob/develop/docs/adr/0006-standard-stack-and-admin-architecture.md)。本仓库维护 StuHelper 运营管理后台，所有权限与学校数据范围由服务端实时校验。

## 职责与技术约束

- 采用单包 `Vue 3 + Ant Design Vue + @tanstack/vue-query + AdminShell` 结构；顶栏固定提供 `Cmd+K` 全局搜索、全局 `?school=` 学校切换器以及风控与系统健康状态标签。
- 围绕四类核心页面建设：① 后端聚合的首页概览（禁止前端循环翻页统计待办）；② 用户详情总览页（`/users/:principal`）；③ 左右双栏全键盘审核台（`J/K/A/R/Space`）；④ Schema 驱动的配置中心（全系统业务参数可可视化修改，带单位换算、前后对比、必填修改原因与回滚）。
- 全部后端接口通过锁定版本的 `@stuhelper/sdk` 调用；服务端数据使用 `@tanstack/vue-query`（QueryKey 绑定 `(principalId, schoolId)`），筛选与视图状态同步至 URL `?query`，测试 Mock 使用 `MSW`。
- 选择器统一通过服务端检索候选项，不向界面暴露内部账号键；信息查询按管理员当前权限直接检索，不增加额外的必填查询理由。
- 新增文案覆盖八种语言与阿拉伯语 RTL，云盘业务统一称作「云盘」；生产构建使用 `VITE_BASE=/admin/` 并核对静态资源路径。

## 本地验证

- 常规检查运行 `make check`（含 `pnpm run check:docs` 与 `pnpm run check:i18n`）；浏览器用例运行 `make build && make browser`，并在 [module.json](module.json) 的 `scenario_tests` 登记真实用例名。
