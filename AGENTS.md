# 工程约定

更新日期：2026-12-09。

遵循 [StuHelper 根仓工程约定](https://github.com/StuHelper/stuhelper/blob/develop/AGENTS.md) 与 [ADR-0006](https://github.com/StuHelper/stuhelper/blob/develop/docs/adr/0006-standard-stack-and-admin-architecture.md)。本仓库维护 StuHelper 企业级全景运营管理端，权限与数据范围全部由服务端实时裁决。

## 专属边界与约束

- 目标底座为轻量化单包 `Vue 3 + Ant Design Vue + @tanstack/vue-query + 轻量自研 AdminShell`（剥离 Vben v5.7.0 重壳与多 TS 编译器混装）；顶栏常驻 `Cmd+K` 全局搜索、全局 `?school=` 作用域切换器与风控/健康胶囊。
- 四大核心工作台为：① 后端聚合态势大盘（严禁前端循环翻页算待办）；② User 360° 全景检视台（`/users/:principal`）；③ 主从双栏全键盘审核台（`J/K/A/R/Space`）；④ Schema-Driven 统一配置中心（全系统业务参数零硬编码，带单位换算、Diff、必填变更理由与一键回滚）。
- 接口消费统一收敛至锁定版本的 `@stuhelper/sdk`，服务端状态使用 `@tanstack/vue-query`（QueryKey 绑定 `(principalId, schoolId)`），筛选与视图状态同步至 URL `?query`，测试 Mock 使用 `MSW`。
- 所有选择器须提供服务端检索候选项，不向界面暴露内部业务账号键；信息查询按当前授权直接检索，不增加无关的必填查询理由。
- 新增文案覆盖八种语言与阿拉伯语 RTL，显示云盘业务统一使用「云盘」术语；生产部署构建须使用 `VITE_BASE=/admin/` 变体并校验静态资源路径。

## 本地验证

- 常规检查运行 `make check`、`pnpm run check:docs` 与 `pnpm run check:i18n`；浏览器用例运行 `make build && make browser`，并在 [module.json](module.json) 的 `scenario_tests` 登记场景与测试名称。
