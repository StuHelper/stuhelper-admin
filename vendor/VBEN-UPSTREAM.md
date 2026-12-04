---
updated: 2026-12-04
---

# Vben 上游差异

基线是 [vendor/vben.json](vben.json) 锁定的 [Vben v5.7.0](https://github.com/vbenjs/vue-vben-admin/tree/63a38dce49ba109f61607994e21ba921d8e970e9)。这里记录 Admin #125 涉及、当前仍需维护的框架改动。

## Vue 模型声明

以下四个文件采用上游已合入的模型声明。对象和数组使用工厂默认值，布尔模型显式声明类型。升级到包含该修复的 Vben 后直接采用新版文件。 [Vben #8094](https://github.com/vbenjs/vue-vben-admin/pull/8094)

| 文件 | 声明 |
| --- | --- |
| `packages/@core/ui-kit/shadcn-ui/src/components/collapsible/collapsible-params.vue` | `value` 使用显式记录类型和对象工厂 |
| `packages/@core/ui-kit/shadcn-ui/src/components/collapsible/collapsible.vue` | `open` 使用显式布尔类型 |
| `packages/@core/ui-kit/shadcn-ui/src/components/expandable-arrow/expandable-arrow.vue` | `collapsed` 使用显式布尔类型 |
| `packages/effects/layouts/src/widgets/preferences/blocks/layout/sidebar.vue` | `sidebarButtons` 使用数组工厂 |

## Zod 4 表单

安全公告的首个修复版本是 Zod 4.6.6，Admin 锁文件使用 Zod 4.6.7。Vben v5.7.0 的共享表单基于 Zod 3 内部结构和 VeeValidate 4。表单校验与初始值在框架内部消费 schema，应用配置无法替换这两个路径。 [Zod 安全公告](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)

以下路径相对于 `packages/@core/ui-kit/form-ui/`。应用仍使用 Vben v5.7.0 的表单接口，改动集中在 schema 读取、初始值和现有 VeeValidate 校验入口。

| 文件 | 差异 |
| --- | --- |
| `src/form-render/form-field.vue` | 获取原始 Zod schema，判断必填并将校验交给现有字段入口 |
| `src/form-render/form.vue` | 获取原始 Zod schema，读取默认值和基础类型 |
| `src/form-render/helper.ts` | 按 Zod 4 读取包装类型、默认值和错误，并提供 VeeValidate 4 所需的 `TypedSchema` |
| `src/use-form-context.ts` | 按字段从原始 schema 提取初始值 |
| `package.json` | 移除面向 Zod 3 的两个适配依赖 |
| `src/form-render/helper.test.ts` | 验证转换值、失败结果和默认值 |
| `__tests__/zod-form.test.ts` | 用真实 Vben 表单验证 Vue 响应式 schema、默认值和数组校验 |

升级至包含 Vben Zod 4 迁移和数组修复的版本时，采用新版表单实现并移除这里的 VeeValidate 桥接。按新版 API 验证必填、默认值、转换、数组校验及锁屏表单提交。 [Vben #8176](https://github.com/vbenjs/vue-vben-admin/pull/8176) · [Vben #8207](https://github.com/vbenjs/vue-vben-admin/pull/8207) · [Vben #8195](https://github.com/vbenjs/vue-vben-admin/pull/8195)
