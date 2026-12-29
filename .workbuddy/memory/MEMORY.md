# toolbox（来点工具）长期备忘

> 低频技术细节见 `.workbuddy/memory/2026-12-09.md` 及历史日志。

## 数据 & 发布
- ldgj.xyz（Pages 仓库 hxxszmp3/toolbox main）；只改 data.js（`node --check` 验证，非 CommonJS）；改后必递增 index.html 的 `data.js?v=YYYYMMDDxx`
- 字段：version/secret(来源网址,配了才显示书签)/secretText/os(支持设备,未标注不显示该行)/points/quark/baidu/uc；设备以安装包为准：.apk→安卓/.ipa→iOS/.exe|msix→Windows/.dmg→macOS
- 简介⚠️按「敦伦调调」大白话写（12-06）：不堆技术词，来源页特性翻成通俗一句；列全平台名可破50字
- ⚠️资料区「学习资料」永远置顶第一，新增插其后；新工具仅最近7天提前、老顺序不动，added 由 `bash tools/sync_added.sh` 写入勿手写，新数组 concat 老数组别整体 sort
- ⚠️改完自动推送，别再问用户（12-14）；只 git add 本次相关文件，推完手工核对 ls-remote + 线上版本戳（push.sh 退出码有误报 bug）
- 优先 `bash tools/push.sh`（SSH优先失败退API）；SSH 用 Deploy Key(167970083)，必加 `-c http.proxy= -c https.proxy= -c credential.helper=`；代理端口每轮变→查 `env|grep -iE "^(https?|HTTPS?)_PROXY="`，对 github.com 常 502、api.github.com 正常；推完 git reset --hard origin/main
- ⚠️源站点更新后必须自动同步备用站并直接重发（12-24）：`python C:/Users/dellsq/Desktop/123/sync_toolbox_backup.py` → `C:/Users/dellsq/Desktop/123/toolbox-backup-site/`；链接 `https://ldgj-toolbox-backup.app.workbuddy.host/?sharecode=PIOZBMJZYB`；不能直接发布 toolbox 仓库目录（含 .workbuddy、Temp）。若发布工具要求本轮确认，如实告知并停止
- 番茄两仓：旧 zhongbai2333 不动、新 POf-L（卡片用，发版快），版本取 latest.json 的 version；GKD 卡片 version 是订阅规则号非 app 号；内置订阅停维护，推荐 `https://gkd-subscription-667.pages.dev/gkd.json5`

## 桌面软件分类（说「下载XX最新版放桌面」即执行）
三层：桌面/<名>-<版本>/ → 手机|电脑/ → 系统/ → 详细分类/，叶子名必带「给谁用」注释：
- 安卓：64位arm64-v8a（现代手机，推荐）/32位armeabi-v7a（老旧手机）/通用版universal（兼容所有设备）/x86_64（模拟器、部分平板）；.aab→应用商店AAB（上传商店用，不用装）
- Windows：64位x64-安装版（普通电脑，推荐）/64位x64-便携版（免安装）/ARM64-安装版/ARM64-便携版；macOS：Apple芯片aarch64（M1-M4，推荐）/Intel芯片x64；Linux：amd64-deb/amd64-AppImage/ARM64-deb/ARM64-AppImage
- 功能版不同先分版本加序号（1-基础版core/2-漫画增强版comic）；⚠️不再生成 `说明-怎么选包.txt`（12-14），装哪个在聊天里说
- 查新版用 `/releases/latest`（tag可能≠版本号）；下载 gh-proxy→ghfast→直连三级回退按 Content-Length 校验，脚本 Temp/dl_releases.py 改 JOBS；有 SHA256SUMS 按 basename 匹配，无则拆 APK 看 AndroidManifest.xml；跳过 mapping-*.txt/.sig/latest.json/*.app.tar.gz
- ⚠️目录名不含`/`（写`Ubuntu、Debian系`）；批量改名用 python os.rename+sys.stdout.reconfigure(utf-8)，别用 Git Bash find -printf（中文乱码）

## index.html（单文件整站，零容错）
- 一处语法错=整页白屏；改完检查：`node -e "const fs=require('fs');const h=fs.readFileSync('index.html','utf8');fs.writeFileSync('_syn.js',[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1])"` 再 `node --check _syn.js && rm _syn.js`
- PAGE_SIZE=10；CSS 同优先级后写的赢；布局/动画改动须真实浏览器验证（jsdom 无布局）→ `node tools/check_ticker.js`；用户报「线上没改」先查 `curl "https://ldgj.xyz/index.html?cb=$RANDOM$RANDOM"`
- ⚠️工具卡片简介不截断（12-18）：`.tool-desc` 不得做行数/字数限制，已删 `.desc-clamp`；简介完整换行（只留 `min-height:62.4px`）；新写 desc 直接写全；改完 390 手机端看末句是否露全
- **专区图标统一线性 SVG（12-18）**：不用 emoji 当专区图标；`index.html` 顶部 `SEC_ICON_PATHS`（10 专区 id → 24 格描边 SVG 路径）+ `secIcon(id)` 返回 `<svg class="svi" … stroke-width="1.7" stroke="currentColor">`；`.svi{width:1em;height:1em}` 跟随字号与 color 适配深浅色。已替换首页入口/Hero装饰/下拉/专区海报与水印/搜索分组/更新抽屉/手机sticky头/工具无图回退；data.js 的 icon 字段保留不展示；新增专区须补路径

## 更新动态 & 专区分类（12-16）
- UPDATES 按日期倒序 unshift；工具名可点击(.upd-tool+data-goto-tool)；改名必同步改 data.js name 与 UPDATES title
- ⚠️UPDATES 文案别出现其它老卡片的完整名（12-19 曼波音乐踩过）：`findToolsInUpdate` 会同时命中，首页最近更新取 `hit[0]` 跳错；改近义词即可
- section 加 `cats:[...]`（按显示顺序）、工具加 `cat:'类名'`（须在 cats 里）；未配 cats 仍平铺胶囊。小说=`软件类/网页类/文档类`；影视/音乐/动漫/漫画=`软件类/网站类`（`web:true` 或带 `links` 直达）
- `chipsHTML(s)` 按 cats 分块 `.cat-block`+`.cat-head`，块内走 `sortTools`；空类自动跳过；`catCountText(s)` 补「按 N 类整理」，仅 1 个非空类返回空
- **只有「小说专区/网页类」**把聚合卡 `links` 展开成独立网页胶囊（`linkChipHTML`，`data-web-url`）；⚠️资料专区「学习资料」等其它带 links 的卡必须整张不拆；网页/网站类计数用「个」，其余用「款」
- 网页胶囊图标走 `links[].i`（`icons/web/*.png`，128×128；生成脚本 `Temp/gen_web_icons.py` 重跑会改旧图需 git checkout 还原；九霄中文网用 `Temp/jiuxiao/make_icon.py`），没配 `i` 退回 🌐
- hover 任意胶囊显示简介复用 `#lkPop`，胶囊带 `data-t/data-d`（网页胶囊另带 `data-u`）；`mouseover` 委托含 `.tool-chip`，`click` 委托仍只认 `.lk-pop`；已删 `title`
- 单卡片页底部「← 返回上一页」下线；顶部 `.back-home` 在 `mode==='tool'` 挂 `data-back-prev="1"` 走完整返回逻辑；手机端该按钮占满一行
- 「☰ 菜单」全取消，改 `ddBtnHTML()` 下拉按钮放在专区标题后（桌面 `.sp-title`/手机 `.sh-title`/单卡片 `.detail-top`），每页只留一个；`ddPanelHTML(s)` 输出在 content 内、`position:fixed` 防裁切；点空白/滚动/resize 收起
- ⚠️手机端单卡片页 `@media(max-width:767px){.detail-top{display:none}}`；返回靠浏览器后退 → hashchange → `renderViewFromHash` → `pendingScrollRestore` 恢复滚动；桌面端两按钮照常

## 海报(.poster/)
- ⚠️**第一眼三要素（12-14）**：①软件名超大（100px+，配图标）②品类标签紧跟 + 一句话用途 ③优势做「系统自带的 → 本软件」显式对比（表格或左右卡），带具体数字；不要情绪化大标题当主视觉。参考 `.poster/assets/arke/poster_focus_light.html` / `poster_focus_dark.html`
- ⚠️**纯净无营销/引导（12-21，覆盖旧规）**：只放软件本身——软件名 + 品类/功能 + 产品自身特性 + 支持平台；禁平台名（夸克/百度网盘等）、免费无广告、扫码、搜「来点工具」、下载/获取/分享/分发等引流话术，也别写「说体验」「聊分享」；不放链接、二维码、网址/路径提示、「已上架」、第三方平台品牌名；截图不能有测试/演示文案，封面「未」加载态也不能用→手绘示意
- ⚠️开源标注「GitHub 开源 + 多少 star」（star 数在卡片「来源」查）；软件名做主标题，副标题一句话阐述功能
- ⚠️禁「下载/获取/分发」词（小红书判导流）：踩雷词 下载器/整本存下来/导出TXT|EPUB/资源→改阅读体验向（翻茄小说下载器→翻茄书架）
- ⚠️同一工具重做海报排版必须互不相同（12-22）：换结构（居中/左右分栏/卡片网格/顶部横条+列表），配色可呼应图标
- 新增工具默认不补海报，用户说才做；渲染 msedge --headless --disable-gpu --hide-scrollbars --screenshot --window-size=1080,1440 --force-device-scale-factor=2；量溢出 `node .poster/measure.js`；新海报放 `桌面\海报3`

## QQ 群运营文案（12-21，说「写 qq 群运营」即按此）
- ⚠️顺序：**先生成 16:9 功能介绍海报，再写文案**
- 结构（顶格，标题前缀「•」，功能前缀「✅」后空一格，不带海报生成说明行）：`• 软件名称：XXX` / `• 软件功能：` / `✅ 功能1`… / `• 支持设备：XXX` / `• 下载链接👇：` / 链接地址
- word 模板：桌面 `qq群运营模板.docx`；⚠️ImageGen 会自动带出 `.miora` 元数据文件，生成后立即 `rm -f` 清理（含 `-1` 副本）

## 公众号（12-12 新规，叠加 12-13/14/21/28 修订）
- ⚠️开头只写用户痛点一句话并整体加粗（`<strong>`），不先介绍软件、不铺排例子、不写「安装包在网盘里/第一次照着图走」
- ⚠️简洁（12-21）：功能点用「① ② ③…」逐条列，最简一句讲清是什么+能干嘛，不展开铺垫/背景/「省事提速」废话，不写「另外」「还有」；商店 App/浏览器扩展也做成序号，体积/系统兼容另起一行带过；软件名加粗
- 简介框（12-13）：「软件名，一款免费的 XX 工具，会用通俗易懂的语言告诉你…，并…」；这里可用「免费」
- 获取框只保留「关注公众号来点工具，在私信框回复关键词XXX即可获取」；不产出发布说明.txt、配图/私信示意.png、次条封面图.png；标题主推+3备选、关键词和链接直接聊天给
- 封面（12-14）：2160×920 纯白底 + 居中软件图标（430×430），不加底部色块/任何文字；复用 `.poster/assets/arke/cover.html`（⚠️ `lxwx`/`tvappwx` 等历史模板带旧色带别复用）
- 保留：黑白错位框（box-shadow:4px 4px 0 #1a1a1a；两个 skewY(-14deg) 黑角）、框下横向功能示意图、编号要点、结尾一句、免责声明
- ⚠️交付物料必在聊天给全三样：①标题主推+3备选 ②软件名+版本 ③网盘下载链接（夸克等）
- ⚠️配图（12-28）：优先实际运行安装包截图（win32gui+pyautogui+ImageGrab 截 1280×840 → 裁 `(0,24,1264,825)` 得 1264×801，本机跑不了的端才用官方截图并注明）；每个功能点一张，蓝色 `#1d4ed8` 圆角白底标签 + 白色数字序号圆点 + 蓝色箭头标控件，不用红框/格子背景/左文右图大模板
- ⚠️配图必须公网直链（12-28）：ASCII 名推到本仓库 `gzh/<软件名>/`，HTML 用 `https://ldgj.xyz/gzh/<软件名>/xxx.png`（`<img src>` + `data-src`），本地 `配图/` 留备份；推送后验证直链 200
- 关键词：001 MyDouyin/002 Clack Clack/003 CopyCopy/004 GKD/006 敦伦调调/007 洛雪音乐（含音源）/008 Roomy（原番茄2.5.1/005 TVAPP已抬不用）/009 Arke/010 开源阅读（含12月书源）/011 PowerToys v0.102.3290.0/012~014 已用（014 BiliMusic）/015 LenoMusic v0.2.10/016 Komi Store v1.9.4/017 ALH Pro v1.5.2；下次从 018 开始；参照 桌面\公众号更新\开源阅读12月书源公众号物料\；PowerToys 模板 `.poster/assets/powertoys/{cover,demo}.html`（图标 `Temp/powertoys/icon_{64,128,480}.png`）

## 版本自动检测（scripts/version-check.js，12-20）
- 「根据网站下载来源进行版本检测」：`node scripts/version-check.js [--json] [--section <专区id|中文名>] [--only <名称关键字>] [--cache <分钟>] [--help]`；直接读 data.js 里带 version 的卡片（49 张）的 version + secret，不靠手工 watchlist（watchlist 仅官网来源复用同名 site 规则 anchor/url）
- 来源分流：secret 为 github.com/owner/repo → `/releases/latest`（404 回退 `/tags?per_page=30` 取最大稳定 tag，跳过 alpha/beta/rc）；其它 http(s) → 抓网页（anchor 正则，否则去标签文本取三段号唯一/最大→两段号兜底）；secret 空 / secretText=QQ群文件 / 地址在 `MANUAL_HOSTS`(52pojie.cn、feishu.cn 需登录) / 名称在 `SKIP_SOURCES`(洛雪音乐=音源站) → 需人工
- 规则表在脚本顶部：`SOURCE_PICK`（番茄小说下载器→`POf-L/Fanqie-novel-Downloader`）、`REPO_VERSION_RULES`（POf-L `unsigned-vX-rN`→X；Xanerix/guoapp `app-vX-B`→`X+B`；microsoft/PowerToys 取 release name 4 段号）、`SKIP_SOURCES`、`MANUAL_HOSTS`
- ⚠️GitHub 匿名 API 60 次/小时，全量约 25 次→一小时最多全量 2 次；撞限流后本轮剩余 GitHub 项标失败带重置时间；可设 GITHUB_TOKEN；`--cache N` 写 `Temp/version-check-cache.json`
- 输出：更新 / 已最新 / 需人工核对（人工·卡片比上游新·写法无法比较·检测失败）；`--json` 结构 `{generatedAt,source,cards,targets,counts{update,same,cardAhead,unknown,error,manual},updates,same,issues}`；退出码 0 正常/1 读 data.js 失败
- 局限：只覆盖带 version 的卡；网页类靠通用正则，个别官网滞后/防爬会归人工或 card_ahead（动漫共和国卡片 v1.4.4 vs 官网 1.0.5）
