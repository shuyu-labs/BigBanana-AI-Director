# 发布分层与版本策略 / Release Policy

BigBanana AI Director 采用「社区版 + 商业版」双轨发布模式：两版共享核心代码基线，按功能、许可证与更新节奏分层发布。

## 1. 版本分层

| 维度 | 社区版 Community Edition | 商业版 Commercial Edition |
|---|---|---|
| 定位 | 个人学习、非商业创作、评估、社区贡献 | 商业团队、企业、工作室商用 |
| 许可证 | [PolyForm Noncommercial 1.0.0](./LICENSE) | 商业许可合同（见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)） |
| 源码 | GitHub 公开（稳定版） | 最新版完整源码 + 私有化交付 |
| 更新节奏 | 每 3–6 个月同步一次稳定版 | 持续更新 + 优先支持 |
| 核心工作流 | ✅ 剧本 → 资产 → 关键帧 → 成片 | ✅ |
| 单人 / 本地存储 | ✅ | ✅ |
| 多人协作 | ❌ | ✅ |
| 权限 / 审计 / 多租户 | ❌ | ✅ |
| 计费后台 / SSO | ❌ | ✅ |
| OEM / 白标 / 品牌授权 | ❌ | ✅（按合同） |
| 商用 | 需购买商业授权 | 已授权 |
| 技术支持 | GitHub Issues | 优先支持（按合同） |

> 功能边界会随版本演进调整，具体以对应版本的 Release Notes 为准。

## 2. 发布节奏

- **社区版（Stable）**：以稳定版为单位发布，通常每 3–6 个月同步一次；仅包含核心工作流，不包含企业功能。
- **商业版（Rolling）**：持续更新，新功能、模型适配、性能优化优先进入商业版；商业版客户可获取最新完整源码与更新。
- **安全修复**：关键安全与稳定性修复会在下一个社区版稳定版中同步。
- **版本号**：沿用现有版本号（如 3.5.0）；社区版与商业版共享主版本号，商业构建可带额外标识。

## 3. 许可证与历史版本

- 自本次变更起，新版本统一采用 PolyForm Noncommercial License 1.0.0（SPDX: `PolyForm-Noncommercial-1.0.0`）。
- 变更前已发布的版本仍受其发布时的许可证约束，不因本次变更而撤回。
- 历史版本曾使用 CC BY-NC-SA 4.0 与 BigBanana Community License 1.0；这些版本同样禁止商业使用。
- 已签约商业客户按合同继续享有权益，不因许可证变更而失效。
- 商业授权政策（含 30 天免费评估授权、小微企业免费商用授权）见 [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)。

## 4. 官方发布渠道

| 渠道 | 地址 |
|---|---|
| GitHub | <https://github.com/shuyu-labs/BigBanana-AI-Director> |
| Docker 镜像 | `registry.cn-hangzhou.aliyuncs.com/tree456/bigbanana-ai-director`（见 `docker-compose.yaml`） |
| 在线版 | <https://director.tree456.com/> |
| 商业版咨询 | antskpro@qq.com |

## 5. 品牌与合规

- 修改版再分发必须移除或替换 BigBanana 官方 Logo / 名称，并保留版权声明与 `Required Notice`，详见 [TRADEMARK.md](./TRADEMARK.md)。
- 未授权商用、去除版权声明、冒用品牌或 Logo 的行为，请邮件举报至 **antskpro@qq.com**。

---

## English Summary

BigBanana AI Director uses a two-edition release model:

| | Community Edition | Commercial Edition |
|---|---|---|
| License | PolyForm Noncommercial 1.0.0 | Commercial license agreement |
| Source | Public on GitHub (stable) | Latest full source + private delivery |
| Cadence | Stable sync every 3–6 months | Rolling updates + priority support |
| Commercial use | Requires a commercial license | Licensed |
| Enterprise features | Not included | Collaboration, permissions, audit, multi-tenant, billing, SSO, OEM / white-label |

- Community releases are stable snapshots; commercial releases are rolling and receive new features first.
- Previously published versions remain under the license they were published with.
- See [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md) and [TRADEMARK.md](./TRADEMARK.md).
