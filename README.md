# 柒账 · 每一笔都有数

<p align="center"><img src="brand/logo.png" width="120" alt="柒账"></p>

柒账是一款**本地离线**的 Android 记账应用：支付后自动识别记账，漏记可摇一摇或导入截图补录；支持两级分类、多账户与资产总览、账单汇总与导入导出。所有识别、账本与统计都在本机完成，不联网、不注册账号。

- 包名：`com.qizhang.ledger` ｜ 应用名：柒账 ｜ 当前版本：`0.5.118-v1`（versionCode 126）
- 作者 GitHub：[qiqi2333333](https://github.com/qiqi2333333)

## 功能概览

- **支付自动识别**：开启微信 / 支付宝开关后，无障碍服务在支付成功页本地截图并离线 OCR 识别，自动生成支出账单。
- **摇一摇补录**：在账单详情或支付结果页摇动手机即可识别当前页面并记账，只有成功记账的结果会出现在账单页。
- **手动记账**：顶部可直接切换支出 / 收入 / 转账（账户间转账）；两级分类（主分类 + 子分类就地展开）、自定义分类与 260 个带小字标签的图标库、`+ − × ÷` 计算键盘、分组日期时间滚轮与保存再记。
- **资产与账户**：银行卡（137 家机构）、电子钱包（9 种）、现金与其他分类；支持自定义上传账户图标、账户转账与默认扣款偏好。
- **账单与统计**：账本页「全部 / 支出 / 收入」筛选（默认全部，本月结余按收入 − 支出显示，正数省略正号、负数红色），模糊搜索（忽略全半角 / 空格 / 大小写与标点，支持简写与少量错字）、账单详情编辑（点击空白保存返回）、左滑退款 / 删除、账单重命名；统计页含顶部结余汇总卡、「结余」页签（默认置顶，超支 / 结余环形图）与月 / 年 / 自定义区间。
- **多账本与最近改动**：左上角可新建、切换、重命名、删除独立账本；右上角记录最近 30 条账单改动（新增、修改、删除），每条可单独撤销，失效记录自动清理。
- **导入导出**：支持支付宝、微信官方账单 `xlsx` / `csv`、钱迹 V10 模板、记账鸭导出的 `xls` / `xlsx`（支出/收入/退款按原样导入、转账跳过，日期时间合并、账户写入备注），以及随手记、鲨鱼记账、一木记账等第三方记账软件导出的 CSV / Excel（按列名自动识别，兼容 UTF-8 / GBK）；可导出通用 / 支付宝 / 微信 / 钱迹 CSV。「备份与恢复」（完整 ZIP 备份 / 恢复）与导入导出入口相互独立。
- **账单汇总与备份**：按条件汇总月度账单，ZIP 完整备份与恢复（含账户、分类、截图与周期账单规则）。
- **周期账单**：支持每日 / 每周 / 每月 / 每年规则，可暂停、编辑、删除，自动生成账单并防重复（正确处理月末与闰年）。
- **深色主题**：支持跟随系统 / 浅色 / 深色，系统切换深浅色时实时跟随；账本、统计、资产、设置、记账及弹层与原生弹窗均已适配；冷启动不再闪现浅色占位页。
- **动画跟随系统**：页面切换、弹层与过渡动画跟随系统「Animator 时长缩放」（0.5x 更快、关闭动画时同步关闭）；转账页不显示多余的支出账户行，切页时底部导航不再闪烁。
- **支持作者**：「我的 → 支持作者 → 赞赏与名单」展示微信赞赏码（可保存到相册）与公开赞赏名单；赞赏完全自愿，不解锁任何功能。
- **桌面小组件**：6 种样式 × 白 / 黑双配色共 12 个（记账小结、标准结余、今日概览、月度图表、月历、快捷记账），自带小部件选择器静态预览图，支持点击直达记账 / 统计 / 搜索 / 资产。
- **问题诊断**：导出 `柒账-yyyyMMdd-HHmmss.zip` 诊断包，包含自动问题分析、权限与通道状态、限时事件日志与应用错误记录，便于定位故障。
- **隐私**：不申请网络权限、不联网、无统计与埋点；仅在用户主动开启时使用无障碍与相册/文件能力。

## 界面预览

以下图片使用演示数据，展示应用的主要界面（部分截图可能来自较早版本，以当前版本为准）。

<p align="center">
  <img src="docs/screenshots/01-overview.png" width="180" alt="柒账总览">
  <img src="docs/screenshots/02-auto-record.png" width="180" alt="自动记账">
  <img src="docs/screenshots/03-statistics.png" width="180" alt="统计分析">
</p>
<p align="center">
  <img src="docs/screenshots/04-assets.png" width="180" alt="资产管理">
  <img src="docs/screenshots/05-privacy.png" width="180" alt="隐私与设置">
</p>

<p align="center"><a href="docs/SCREENSHOTS.md">查看完整界面画廊 →</a></p>

## 下载安装

从 [Releases 页面](https://github.com/qiqi2333333/qizhang-ledger/releases) 下载最新版本的 APK：

| 安装包 | 适用设备 |
| --- | --- |
| `qizhang-*-release-arm64-v8a.apk` | 绝大多数真机（ARM64 架构），推荐 |
| `qizhang-*-release-x86_64.apk` | x86_64 模拟器 / 少数 Intel 平板 |

不确定机型架构时选 **arm64-v8a**。安装需 Android 11（API 30）及以上。

- 首次安装会请求无障碍与通知权限，用于支付后自动识别；不授权也可手动记账。
- 新包名 `com.qizhang.ledger` 与官方花有谱互不冲突，可共存；数据相互独立。
- 版本 `0.5.118-v1`（versionCode 126）的 SHA-256 校验值：

```
0242af5a6bea4de265d9cf9bef0b543b8cde51183dfe3f324ec9134521a2ce00  qizhang-0.5.118-v1-release-arm64-v8a.apk
f93a3444a22370fc0c6340d9a9dba8bd4f69a57a6d9d603f34254854a7d5634d  qizhang-0.5.118-v1-release-x86_64.apk
```

## 交流群

欢迎加入 QQ 讨论群 **柒账qizhang-交流群**（群号：`1036082014`），用于交流使用心得与反馈问题。

<p align="center"><img src="docs/community/qq-group-qr.jpg" width="220" alt="柒账 QQ 讨论群二维码"></p>

> 二维码失效时，可在 QQ 中直接搜索群号 `1036082014` 加入。

## 目录结构

```
app/                  Android 应用模块（Kotlin + WebView 界面资源）
core/                 核心逻辑模块（隐私过滤、权限指引等）
docs/                 界面预览画廊与 QQ 交流群二维码
gradle/               Gradle Wrapper 配置
scripts/              构建输入准备脚本（OCR SDK 源码、V6 模型与资源）
third_party/          OCR 运行时许可证与上游锁定配置
tools/                构建期资源处理（Web 资源准备、许可审计等）
```

界面层位于 `app/src/main/assets/web/`，由本地 WebView 加载；原生桥接位于 `app/src/main/java/net/ankio/ledger/ui/LedgerWebBridge.kt`。

## 从源码构建

环境要求：

| 项 | 版本 |
| --- | --- |
| JDK | 21（Temurin 或 Android Studio 自带 JDK 25 以外的 JDK 21） |
| Android SDK | Platform 36、Build-Tools 35.0.0 |
| Python | 3.10+（构建准备脚本） |
| Node.js | 18+（仅 Release 资源混淆与工具使用） |
| Gradle | 8.11.1（由 `gradlew` 自动使用） |

步骤：

1. 克隆仓库并进入目录。
2. 准备 OCR 构建输入（首次必须执行，仓库不包含 `.tools/` 生成物）：

   ```bash
   python scripts/prepare-ledger-build.py
   ```

   脚本会拉取固定版本的 PaddleOCR SDK 源码与 V6 Tiny 模型，生成 `.tools/ocr-ab` 与 `.tools/ocr-native`。
3. 新建 `local.properties` 指向本机 Android SDK：

   ```properties
   sdk.dir=C\:\\Users\\<你的用户名>\\AppData\\Local\\Android\\Sdk
   ```

4. 配置签名（可选，仅发布包需要）：在项目根目录创建 `keystore/keystore.properties` 与你的 keystore 文件：

   ```properties
   storeFile=keystore/你的密钥.jks
   storePassword=***
   keyAlias=***
   keyPassword=***
   ```

   未配置时 Debug 构建使用默认调试签名；配置后 Debug 与 Release 统一使用该固定密钥，后续版本可直接覆盖升级。

5. 构建：

   ```bash
   # 真机（arm64-v8a）
   ./gradlew -PledgerAbi=arm64-v8a :app:assembleRelease

   # 模拟器（x86_64）
   ./gradlew -PledgerAbi=x86_64 :app:assembleDebug
   ```

   也可以在 `gradle.properties` 中设置 `ledgerAbi=arm64-v8a` 或 `x86_64`，再用 Android Studio 直接运行 `app`。

## 诊断包格式

「我的 → 问题诊断 → 导出诊断包（ZIP）」会生成 `柒账-yyyyMMdd-HHmmss.zip`，包含 `manifest.json`（`format=qizhang-diagnostics-bundle`、`schema=1`、文件清单与 SHA-256）、`issues.json`（自动问题分析）、`summary.json`、`device.json`、`permissions.json`、`channels.json`、`data.json`、`events.json`、`errors.json`、`attempts.json` 与 `README.txt`。诊断包不含账单明细、账户名、截图或密钥。

## 隐私

- 不联网、不申请网络权限、不注册账号、无第三方统计或埋点。
- 账单、账户、分类、截图与设置仅保存在设备本地；卸载应用或清除数据即删除。
- 无障碍（页面识别）仅在你主动开启并选择的应用中识别支付成功页，也可随时关闭或撤销系统授权。

## 开源许可与致谢

- 本项目代码以 **GPL-3.0-only** 开源，全文见 [LICENSE](LICENSE)。
- 本项目在既有的 GPL-3.0-only 开源记账项目基础上修改演进而来，保留其许可、历史署名与第三方声明，详见 [NOTICE.md](NOTICE.md)。
- 本地 OCR 基于 PaddleOCR（Apache-2.0）与 ONNX Runtime（MIT）等组件；第三方组件、模型与字体的许可及对应源码说明见 `NOTICE.md`、`third_party/ocr-runtime/`，应用内可在「关于 → 许可与第三方声明」离线查看。
