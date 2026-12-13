# 轻译 · Chrome 划词翻译

在网页上选中文字，点一下浮动图标就能看到译文。也可以开启自动翻译，松开鼠标后直接显示结果。

![在 Chrome 中选中英文，用 Google 翻译显示中文结果](docs/selection.png)

## 安装

1. 从 [GitHub Releases](https://github.com/newbie3033/translate-chrome/releases) 的 Assets 下载 `qingyi-chrome-v*.zip`，解压到一个方便长期保留的文件夹。首次发布前或已有源代码时，可直接使用 [extension](extension) 文件夹。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
4. 刷新之前打开的普通网页，再选中一段文字。建议在浏览器工具栏的扩展菜单中固定「轻译」。

扩展采用 Manifest V3，最低版本为 Chrome 111。安装无需 Node.js 或构建步骤。安装流程见 [Chrome 加载本地扩展指南](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)。

## 使用

- **划词翻译** 拖选文字或双击选词后，点击[选区旁的渐变小圆点](docs/trigger.png)才发送文字。圆点直径 12 像素，点击范围为 24 × 24 像素。开启系统的「减少动态效果」后，圆点保持静止。可在[工具栏弹窗](docs/popup.png)切换到「自动翻译」。开启后，选中文字就会向当前服务发起翻译请求。
- **智能互译** 默认把中文译为英语，其他语言译为简体中文。中英混排和很短的词可能识别不准，可直接在悬浮窗改选目标语言，这只影响当前译文。
- **悬浮窗** 支持复制译文、重试、打开设置和固定位置。按 Esc 关闭。固定后不会随新选区更新，取消固定即可恢复。
- **手动翻译** 在工具栏弹窗粘贴原文，按 Ctrl + Enter 或 ⌘ + Enter。关闭划词翻译时仍可使用。
- **页面范围** 支持常规 HTTP 和 HTTPS 网页。扩展会跳过输入框和可编辑区域。Chrome 内部页面、扩展商店和浏览器内置 PDF 阅读器等受限页面可改用手动翻译。每次最多 5000 个字符，部分服务的上限更低。

## 翻译源

打开工具栏弹窗，点击右上角齿轮进入[翻译设置](docs/settings.png)。选择翻译源，在右侧用「测试翻译」检查当前配置，成功后点「保存设置」。可以逐一保存多个服务的配置，之后从弹窗切换。测试会实际调用所选服务，云端模型可能收费。

| 翻译源 | 使用方式 |
| --- | --- |
| Google 翻译 | 默认使用[免密钥的非官方接口](https://discuss.google.dev/t/translate-googleapis-com-translate-a/126639)。可能受网络、限流或接口变动影响。 |
| MyMemory | 无需密钥。按[接口说明](https://mymemory.translated.net/doc/spec.php)每次最多 500 个 UTF-8 字节，另有[每日额度](https://mymemory.translated.net/doc/usagelimits.php)。 |
| Chrome 本地翻译 | 使用 [Chrome Translator API](https://developer.chrome.com/docs/ai/translator-api)，桌面版 Chrome 138 起支持。请使用 HTTPS 页面。首次使用可能需要点击重试并下载语言包，可用语言取决于浏览器。 |
| [DeepSeek](https://api-docs.deepseek.com/)、[通义千问](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)、[OpenAI](https://developers.openai.com/api/docs/models/gpt-4.1-mini)、[Gemini](https://ai.google.dev/gemini-api/docs/openai) | 已预填服务地址和模型名称。填写自己的 API 密钥，按账号可用范围修改模型名。通义千问预设使用百炼北京地域。 |
| [Ollama](https://docs.ollama.com/api/openai-compatibility) | 先启动本机服务，填写实际已安装的模型名。预设地址为 `http://localhost:11434/v1`。若返回 403，可按 [Ollama 跨域说明](https://docs.ollama.com/faq)为此扩展的 `chrome-extension://扩展ID` 设置允许来源后重启服务。 |
| 自定义接口 | 支持 OpenAI 兼容的 Chat Completions 服务。自定义配置可独立保存一组。 |

## 自定义模型

1. 在设置中将翻译源切换到「自定义接口」。
2. 填写服务商给出的基础地址，例如 `https://example.com/v1`，或完整地址 `https://example.com/v1/chat/completions`。扩展会为基础地址补齐 `/chat/completions`。远程接口使用 HTTPS，本机 `localhost` 和 `127.0.0.1` 也可使用 HTTP。
3. 填写模型 ID。服务需要认证时，在密钥栏填原始密钥，扩展会添加 `Authorization: Bearer` 请求头。密钥留空时省略该请求头。更改接口地址后需重新填写密钥。
4. 点击「测试翻译」，按提示允许访问服务地址，确认返回正常后保存。接口需支持非流式 POST，接收 `model` 和 `messages`，并从 `choices[0].message.content` 返回译文。

## API 用量统计

在工具栏弹窗左下角或设置页右上角点击「用量统计」。可以按今日、近 7 天、本月和全部查看调用次数、输入与输出 Token、缓存命中量和预估费用。近 7 天与本月提供每日用量图。大模型翻译完成后，译文下方也会显示本次用量。

![用量统计页面，数据来自本机模拟接口的七次测试调用](docs/usage.png)

- **统计范围** 只统计此扩展在本机收到的 API 响应，包括划词、弹窗、重试和设置页测试。Google 翻译和 MyMemory 按成功调用计次，不计算 Token。Chrome 本地翻译不计入。大模型返回了用量时，译文因长度限制被截断也会计入。网络超时等未获得用量或译文的请求无法计数。
- **Token 来源** 优先读取 [Chat Completions 的 usage](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)，兼容输入、输出和缓存命中字段。只有总数时保留总数并估计输入和输出的比例。缺少数据时，按系统提示、原文、译文及可见的推理内容粗估，约每 4 个 ASCII 字符或每个非 ASCII 字符计 1 Token，另加消息开销。含估算的调用会单独标记。
- **计费设置** 选择大模型后，可在「Token 单价」开启自定义，填写人民币或美元的每百万 Token 价格。缓存输入单价留空时沿用输入单价。未配置参考价的模型显示「未定价」，只统计用量，不计入金额。免费套餐可将单价设为 0。测试翻译采用表单当前的单价，保存后用于其他调用。改价不会重算过去的调用。
- **计费公式** 预估费用 =（未缓存输入 × 输入单价 + 缓存输入 × 缓存单价 + 输出 × 输出单价）÷ 1,000,000。缓存已包含在输入中。人民币与美元分别累计。价格仅供参考，未自动扣减赠送额度、优惠或税费，以服务商账单为准。
- **本机数据** 统计按本机日期、翻译源和配置的模型名汇总后加密保存，不记录原文、译文、网页地址、接口地址或 API 密钥。清空统计会删除全部日期的用量数据，保留翻译配置。删除模型配置也会保留用量数据，可在统计页另行清空。

### 内置参考价

下表为 2026-12-12 核对的每百万文本 Token 参考单价。预设价格随扩展提供，不在线更新。自定义地址不会套用同名模型的官方价格。

| 翻译源与模型 | 输入 | 缓存输入 | 输出 |
| --- | ---: | ---: | ---: |
| [DeepSeek](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) `deepseek-flash` 空闲 / 高峰 | ¥1 / ¥2 | ¥0.02 / ¥0.04 | ¥4 / ¥8 |
| [DeepSeek](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) `deepseek-v4-pro` 空闲 / 高峰 | ¥4.5 / ¥9 | ¥0.15 / ¥0.30 | ¥13.5 / ¥27 |
| [通义千问](https://help.aliyun.com/zh/model-studio/qwen-plus) `qwen-plus` 北京地域，输入 ≤ 128K | ¥0.8 | ¥0.16 | ¥2，检测到推理 Token 时 ¥8 |
| [OpenAI](https://developers.openai.com/api/docs/models/gpt-4.1-mini) `gpt-4.1-mini` | $0.40 | $0.10 | $1.60 |
| [Gemini](https://ai.google.dev/gemini-api/docs/pricing#gemini-4-hydrogen) `gemini-4-hydrogen` 标准付费层 | $1.50 | $0.075 | $7.50 |
| Ollama 本地模型 | ¥0 | ¥0 | ¥0 |

DeepSeek 按北京时间周一至周五 09:00–12:00 和 14:00–18:00 估算高峰价，未识别法定节假日。Ollama 只计算 Token，不估算硬件和电费。

## 密钥加密

- 每个翻译源的模型名、接口地址和 API 密钥作为一份配置，使用 [Web Crypto AES-256-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) 在本机加密。每次写入都会生成新的 96 位随机初始向量，并将翻译源标识绑定到密文。加密失败会中止保存。
- 扩展将密文存入 `chrome.storage.local`，将随机生成的不可导出 [CryptoKey](https://www.w3.org/TR/webcrypto/#concepts) 单独保存在扩展专属的 IndexedDB。无需主密码，重启后可以自动解密。配置和加密密钥都不参与浏览器同步。
- 设置页不回填已保存的 API 密钥。同一地址留空会沿用原密钥，输入新值即可替换。要完全移除密钥，点击「清除已保存的配置」。若本机的加密密钥丢失或密文损坏，扩展会停止使用该配置，需重新填写。
- 这种方式能避免从单独的配置记录中直接读出密钥。能控制整个浏览器配置、扩展执行环境或本机的人仍可能使用或获取密钥。调用模型时，密钥会在后台解密并随请求发给选定服务。请勿将密钥直接写入接口地址。

## 隐私和排查

- 网页内容脚本用于识别选区和显示悬浮窗。扩展只提交待翻译文字和翻译所需参数，不附带页面地址和整页正文。失败时不会自动切换至其他服务。使用在线翻译前请确认选区不含敏感信息。
- 扩展将[本地存储访问权限](https://developer.chrome.com/docs/extensions/reference/api/storage)限制在受信任的扩展环境。扩展不保存翻译历史。
- 如果不显示图标，请确认已启用划词、允许此扩展访问当前网站，并刷新网页。修改代码后在扩展管理页点击「重新加载」，再刷新目标网页。
- 如果报错，请检查当前服务的网络、额度、密钥、模型名和授权状态。MyMemory 限流时可稍后重试或手动选择其他翻译源。

## 开发验证和打包

建议使用 Node.js 24 LTS 和 npm。开发依赖只用于检查和打包，安装扩展无需 Node.js。

```sh
npm ci --ignore-scripts
npm run lint
npm test
npm run package
npm run test:browser
```

- `npm run lint` 使用 ESLint 检查扩展、脚本和测试。警告也会导致检查失败。
- `npm test` 运行翻译接口、加密、用量统计、打包和发布说明测试。发布测试使用临时 Git 仓库。
- `npm run package` 生成 `dist/qingyi-chrome-v1.0.0.zip`，版本取自扩展清单。可用 `npm run package -- v1.2.3` 验证指定版本的安装包。ZIP 根目录包含 `manifest.json`，只打包扩展运行文件。
- `npm run test:browser` 需要支持 `Extensions.loadUnpacked` 的新版桌面 Chrome。默认使用 `google-chrome`，可用 `CHROME` 指定可执行文件，`EXTENSION_DIR` 可指定解压后的扩展目录。测试使用临时浏览器配置、本机模拟服务和仅在测试副本中添加的本机访问权限，覆盖划词、悬浮窗、加密存储和用量统计。

## GitHub Actions 和自动发布

[CI 工作流](.github/workflows/ci.yml) 在分支推送、Pull Request 和标签推送时运行。它会执行 actionlint、ESLint 和单元测试，打包并解压 ZIP 后运行 Chrome 回归测试。通过后可在对应 Actions 运行的 Artifacts 中下载 `qingyi-chrome`，保留 14 天。

**推送任意标签都会触发发布。** 确认工作流已提交，并在要发布的提交上执行以下命令。首次发布可使用 `v1.0.0`。

```sh
git tag -a v1.0.0 -m "轻译 v1.0.0"
git push origin v1.0.0
```

- 推荐使用 `v1.2.3` 或 `1.2.3`。数字版本写入 ZIP 内的 [Chrome 扩展版本字段](https://developer.chrome.com/docs/extensions/reference/manifest/version)，不会改写仓库文件。`v1.2.3-rc.1` 等预发布标签会发布为 Pre-release。非版本标签沿用源码清单版本。
- 首次发布列出所有非合并提交的标题和短哈希，此后按提交历史中最近的可达标签计算增量。可在标签对应的提交上运行 `npm run --silent release:notes -- v1.0.0` 预览，需完整 Git 历史和标签。
- 只有标签的全部检查通过后，发布任务才通过 [GitHub CLI](https://cli.github.com/manual/gh_release_create) 发布已测试的 ZIP，并将变更说明和安装步骤写入 Release 正文。工作流使用内置令牌，仅发布任务请求 [contents 写权限](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions)。已发布的标签不会被覆盖。
