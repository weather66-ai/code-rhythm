# Syntax Sprint · 代码打字音游（MVP）

浏览器端的代码打字音游：鼓点响起，字符音符从右侧顶部落向键盘，在它落到对应键帽的瞬间按下那个键。
左边是代码原文，打过的字变绿。目标是练熟写代码时最常用的那些键（字母数字分号、常见符号、Shift 组合符号）。

- 技术栈：Vite + TypeScript + 原生 DOM / Canvas，**没有任何框架**
- 音频：Web Audio 实时合成——鼓、贝斯、旋律、音符落点声，**没有外部音频文件**
- 谱面：每关一份固定 JSON（`charts/demo.json`、`charts/twinkle.json`），无生成器、无编辑器
- 关卡：开始页选关，关卡自带 BPM、鼓型、旋律与下落参数
- 时钟：判定只看 `AudioClock.getSongTimeMs()`
- 速度：0.4×–1.2× 连续可调，默认 0.75×（比原速慢一档）

## 在线试玩

**<https://code-rhythm.app.workbuddy.host/?sharecode=37B7OWDUO3>**

打开后选关 → 调速度 → 点「开始演奏」或按 `空格`。只支持桌面浏览器（要真键盘），手机能打开但玩不了。

## 截图

| 关卡选择 | 小星星 · 音符下落 |
| --- | --- |
| ![关卡选择](./screenshots/menu.png) | ![下落](./screenshots/twinkle-falling.png) |

| 八分音符段 | 结算 |
| --- | --- |
| ![八分音符](./screenshots/twinkle-eighth-notes.png) | ![结算](./screenshots/result.png) |

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # 类型检查 + 谱面校验 + 单元测试
npm run test       # 只跑单元测试（79 个用例）
npm run build      # 生产构建
```

打开页面后点「开始演奏」或按 `空格`（必须有一次点击/按键，浏览器才允许出声）。

## 玩法

| 操作 | 说明 |
| --- | --- |
| 按落到底的那个字符键 | 字符降到键帽上沿时按下即为命中；键盘上对应的键会亮 |
| `Shift` + 键 | `{ } : " > < _ + * ( )` 等符号必须按住 Shift（卡片左侧有青色竖条，键帽右上角印着 Shift 字符） |
| `空格` / `Enter` | 开始 · 暂停 · 继续 · 重开 |
| `Esc` | 暂停 / 继续 |
| `←` / `→`（开始页） | 切换关卡 |
| `1` / `2`（开始页） | 直接选第 1 / 2 关 |
| 开始页关卡卡片 | 点一下即换关；换关会重排音符、旋律和代码面板 |
| 开始页「速度」滑条 | 0.4×–1.2×，拖动即时生效并记进 localStorage；三个预设档 0.5× / 0.75× / 1× |
| 顶栏「校准」 | 跟着节拍点 8 下，量出你整体早/晚多少，存进 localStorage |
| 顶栏「声音」 | 静音开关 |

判定（`src/game/judge.ts`）：

| 情况 | 结果 | 消费音符 | 断连击 |
| --- | --- | --- | --- |
| 偏差绝对值 ≤ 50ms | Perfect（100 分） | 是 | 否 |
| 50ms < 偏差绝对值 ≤ 100ms | Good（50 分） | 是 | 否 |
| 早于 -100ms | Ignore（抢拍） | 否 | 否 |
| 窗口内键位 / Shift 不符 | Ignore（按错） | 否 | 是 |
| 按对了但晚于 +100ms | Miss | 是 | 是 |
| 无人按下、超过 +150ms | Miss（`judgeUpdate`） | 是 | 是 |
| 空格 / 非字符键 | Ignore | 否 | 否 |

上面所有时间都会先减去校准偏移（`session.toSongTime(raw) = raw - offset`），
所以玩家整体晚 30ms 时，在 `note.timeMs + 30` 按下依然判 Perfect。

- 准确率 = 已判定音符的加权平均（Perfect 1.0、Good 0.5、Miss 0），连击过程中不会掉。
- 结算页分摊开来：准确率、最高连击、平均偏差（含抢拍/拖拍计数）、Shift 组合错误率、
  稳定度 σ、每键错误率表格，以及「导出 JSON」。

## 练习反馈

### 逐音符记录

`GameSession.records` 与音符一一对应，每个音符留一条：

```ts
{ index, timeMs, char, line, col, code, shift,
  result: 'perfect' | 'good' | 'miss' | null,
  offsetMs,            // 实际按键时间 - 目标时间，负数=抢拍
  pressCode, pressShift, // 消费掉它的那次按键；超时漏掉为 null
  typos, shiftTypos }  // 该音符等待期间按错的次数（不消费音符，但断连击）
```

### 统计口径（`src/game/stats.ts`，纯函数）

| 指标 | 算法 |
| --- | --- |
| 准确率 | `(perfect + 0.5 × good) / 已判定数`，与顶栏同一套数 |
| 最大连击 | 来自判定状态机，按错清零 |
| 平均偏差 | 只统计**命中**的音符（Miss 的 offset 是"超时了多久"，混进去会失真） |
| 每键错误率 | `(漏 + 按错) / (该键音符数 + 按错次数)`，按 `code + Shift` 分行 |
| Shift 组合错误率 | `(Shift 音符漏掉 + Shift 状态按错) / (Shift 音符数 + 按错次数)` |

### 校准

1. 点顶栏「校准」→「开始校准」：4 拍预备 + 8 拍计分，听到「嗒」立刻按空格或点圆盘。
2. 每次点击吸附到最近的拍，得到 8 个偏差；去掉最大最小各一个后取平均。
3. 保存进 `localStorage`（`syntax-sprint:offset-ms`），开局自动应用。
4. 也可以直接手填偏移（±400ms 内）。

生效方式：`session.toSongTime(raw) = raw - offset`，判定和渲染都用这个值，
所以"音符穿过判定线的瞬间"就是"你该按下的瞬间"。

### 速度控制

开始页（以及结算页）有一根 0.4×–1.2× 的滑条，`step = 0.05`，默认 0.75×。
拖动或点预设档都会立刻写进 `localStorage`（`syntax-sprint:rate`），下一局沿用。

`AudioClock.rate` 同时作用于两头：`songTime = (now - startAt) × 1000 × rate`，
鼓点按 `60 / bpm / rate` 排程。两边同一个系数，不会出现音频与谱面脱节；
卡片下落用的是歌曲时间，所以降速时下落也变慢，而判定窗口的毫秒值不变（等于更宽容）。

速度只允许在对局开始前改：改 `rate` 会让 `songTime` 整体跳变，音符会瞬移。

## 键盘舞台（右侧）

- 底部四行键帽（46 个键），按键盘真实顺序排列、每行居中；不含 Tab/Caps/Shift/Enter 这些修饰键。
- 每个音符是一张字符卡片，从顶部沿目标键所在列下落，卡片底边碰到键帽上沿 = 该按的时刻。
- **纵向坐标的单位是"拍"，不是毫秒**（`src/render/scroll.ts`）：一屏固定露出 `music.leadBeats` 拍，
  所以 BPM 128 的关卡比 BPM 100 的关卡落得快，换歌不用改渲染代码。
- `music.fallAccel` 让音符越接近判定线越快（落点不变）：每个音都"砸"在自己的鼓点上，
  而不是匀速漂下来。节奏线（一拍一条，有鼓点的拍更亮、小节头最亮）用的是同一个映射。
- 键帽右上角印着它的 Shift 字符（`1` 上是 `!`，`[` 上是 `{`），Shift 音符的卡片左侧多一道青色竖条。
- 卡片色相跟着旋律音高走（低音偏绿、高音偏青），没有旋律的关卡统一用主色。
- 玩家按下的物理键立刻变绿（松手后再亮 180ms），所以按错键也会有反馈；
  命中/漏掉时目标键闪一次判定色。当前音符所在列有一道很淡的光柱。
- 渲染不参与判定：每帧只画 `[cursor, cursor+24]` 且在窗口内的音符，开销与全曲长度无关。

## 状态机

```
idle ──start──▶ playing ⇄ paused ──last note + 800ms──▶ result ──start──▶ playing
```

- `GameSession`（`src/game/session.ts`）是唯一的状态所有者，自身不持有时间：
  所有输入都是"当前歌曲毫秒数"，由 `main.ts` 从 `AudioClock` 取。
- 暂停 = `AudioContext.suspend()`。规范保证 `currentTime` 在挂起期间不前进，
  所以恢复后音频与谱面时间天然对齐，不需要任何补偿记账。

## 目录结构

```
docs/对话记录.md            开发全过程的一手对话记录（82 条）
docs/开发日志.md            每个阶段的决策、踩过的坑、验证数据
screenshots/                 README 用的截图
charts/demo.json            入门关：三行代码 / 100 BPM / 89 音符
charts/twinkle.json         小星星电子改编 / 128 BPM / 84 音符 + 84 个旋律音
scripts/run-ts.mjs          用 esbuild 跑 TS 脚本（校验脚本用）
scripts/run-tests.mjs       跑单元测试
scripts/validate-chart.ts   谱面校验：结构 + 密度 + 时长 + 音符必须踩在音乐上
tests/                      单元测试：键位、判定、谱面展开、音乐对齐、下落数学、状态机、统计、校准
src/
  main.ts                   装配：关卡切换、输入分发、rAF 主循环、覆盖层、导出
  config.ts                 计分、舞台参数、反馈文案与配色
  types.ts                  谱面 / 音乐 / 音符 / 状态 / 反馈类型
  audio/audioClock.ts       AudioClock：唯一主时钟 + 暂停恢复 + 静音 + 速率
  audio/audioEngine.ts      鼓 + 贝斯 + 旋律 + 落点声的合成与前瞻排程
  audio/metronome.ts        校准用的 12 下点击（一次排完，无计时器）
  chart/loadChart.ts        谱面解析、运行时校验、按拍位展开成音符
  chart/chartList.ts        关卡清单（新增曲子只需加一份 JSON + 一行 import）
  input/keymap.ts           code + shift ⇄ 字符（US 布局，94 个可打印字符）
  game/judge.ts             判定引擎：纯函数，Perfect / Good / Miss / Ignore
  game/session.ts           状态机 + 计分 + 逐音符记录 + 校准偏移
  game/stats.ts             统计汇总：准确率 / 偏差 / 每键错误率 / Shift 错误率
  game/calibration.ts       校准纯计算：吸附拍点、裁剪极值、范围收敛
  game/settings.ts          localStorage 读写（偏移、游戏速度、上次选的关卡）
  render/scroll.ts          下落数学：拍 → 像素（纯函数，可单测）
  render/keyboardStage.ts   右侧键盘舞台（四行键帽 / 下落卡片 / 按键点亮 / 判定反馈）
  ui/codePanel.ts           代码面板（已输入 / 当前 / 待输入 / 漏掉）
  ui/levelSelect.ts         关卡选择卡片
  ui/hud.ts                 计分板与开场倒数
  ui/resultView.ts          结算面板 + 导出 JSON
  ui/speedControl.ts        速度滑条 + 预设档的 HTML
  ui/calibrate.ts           校准浮层（预备拍 / 点击 / 结果 / 手填）
  styles.css                全部样式（黑绿主题）
```

## 时钟与输入模型（关键约束）

- **主时钟**：`songTimeMs = (ctx.currentTime - startAt) * 1000 * rate`。判定、渲染、进度、倒数全用它。
  `setInterval(20ms)` 只用于"把鼓点提前排进音频图"（前瞻 200ms），**从不驱动判定**。
- **渲染**：`requestAnimationFrame` 每帧读一次时钟，先 `session.update(now)` 补 Miss，再画。
- **输入**：判定用 `event.code` + `event.shiftKey`（物理键位，不受输入法/CapsLock 影响），
  `event.key` 只用于显示。`event.repeat` 直接丢弃；空格/回车在对局中是暂停键，不参与判定。
- **暂停**：`ctx.suspend()` 会连同 `currentTime` 一起冻结，恢复后从同一拍继续（实测漂移 0ms）。

## 谱面格式

一份谱面 = 一段代码 + 一份节奏 + 一份音乐参数。**节奏用拍位写死**，
所以每个可打字符都能精确落在一个音上；代码里的空格不占拍、不用敲，只为读起来像代码。

```jsonc
{
  "id": "twinkle",
  "title": "小星星 · 电子改编",
  "difficulty": "进阶",
  "blurb": "关卡选择页的一句话说明",
  "bpm": 128,
  "beatsPerBar": 4,
  "countInBeats": 8,
  "tailBeats": 8,
  "drums": { "kick": [0, 1, 2, 3], "snare": [1, 3], "hat": [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },

  "music": {
    "leadBeats": 4,             // 一屏露出几拍（下落窗口）
    "fallAccel": 0.4,           // 0 = 匀速，越大越接近判定线时越快
    "melody": [                 // 旋律：谱面播它，玩家也打它
      { "beat": 8, "midi": 60, "durBeats": 1 },
      { "beat": 9, "midi": 60, "durBeats": 1 }
    ],
    "bass": { "notes": [36, 36, 41, 36], "stepBeats": 1, "durBeats": 0.8 },
    "noteHits": false,          // 没旋律时打开：每个打字音符自带一声拨弦
    "noteHitScale": [57, 60, 62, 64, 67, 69, 72, 76]
  },

  "phrases": [
    {
      "code": "const stars = 42;",
      "startBeat": 8,
      "onsets": [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]
    }
  ]
}
```

- `onsets` 是每个**非空格**字符相对 `startBeat` 的拍位，长度必须等于可打字符数，
  必须严格递增。写成 `1.5` / `0.5` 就是附点 / 八分音符。
- `music.melody` 的音高用 MIDI 编号（60 = C4）。有旋律时，**每个可打音符必须能在旋律里
  找到同一拍的音**——这条由校验脚本强制，保证"卡片落地 = 音响起"。
- `music.bass.notes` 是逐小节的根音，按 `stepBeats` 在小节内重复。
- 鼓、贝斯、旋律、落点声都由 `src/audio/audioEngine.ts` 用 Web Audio 合成，
  换曲子不改代码，只换 JSON。

约束由 `npm run check` 里的 `scripts/validate-chart.ts` 逐个关卡强制：

- 音符数、总时长、密度、相邻间隔（入门 80–120 音符 / 90 秒；小星星 60–120 音符 / 35–50 秒）
- 音符数 = 代码里非空格字符数，每个音符的 `line/col` 都指回原字符
- 每个音符的 `code + shift` 反查回来必须等于 `char`
- `timeMs` 严格递增、相邻间隔 ≥ 120ms、任意 1 秒窗口内音符数不超上限
- **每个可打音符都踩在旋律音上**（无旋律的关卡必须开 `noteHits`）
- 段落不重叠，鼓点拍位落在小节内，旋律按拍位严格递增

两关的数据：

| 关卡 | BPM | 音符 | 时长 | 音乐 |
| --- | --- | --- | --- | --- |
| Syntax Sprint（入门） | 100 | 89 | 90.0s | 鼓 + 音阶拨弦（无旋律） |
| 小星星 · 电子改编（进阶） | 128 | 84 | 41.7s | 小星星旋律 + 四踩鼓 + 八分贝斯 |

小星星前半段按四分音符陈述主题（48 拍），后半段压缩成八分音符再走一遍（24 拍），
每个字的拍位都和旋律音逐一对齐，所以打对的那一刻正好听见那一个音。

## 验证方式

1. `npm run check`：`tsc --noEmit` → 两份谱面校验 → **79 个单元测试**通过。
   分布：键位 7 / 判定 14 / 谱面展开 8 / 音乐对齐 7 / 下落数学 7 / 状态机 13 / 统计 10 / 校准 8 / 速度 5。
2. 无头 Edge 158 + CDP 真机验证（1440×900）：
   - **选关**：关卡卡片 2 张，点卡片 / `←` `→` / 数字键都能换关，标题、BPM、代码面板同步刷新；
     `localStorage` 记住上次选的关卡。
   - **整曲**：小星星 1.2× 下按谱面时间戳派发 84 键 → **84 Perfect / 100%**，控制台 0 报错。
   - **落点 = 发声点**：旋律音与音符拍位由校验脚本逐个比对（同一拍），
     音频事件用同一个 `beat → 秒` 换算排程。
   - **暂停**：Esc 后 `phase = paused`，0.9 秒内 `songTime` 漂移 **0ms**，空格恢复后继续。
   - **不同 BPM 的下落**：一屏固定 4 拍，128 BPM 的窗口 1875ms、100 BPM 的 2400ms，
     截图核对卡片位置与 `scrollRatio` 计算一致。
3. 反向验证：故意把某条断言改错，`npm run check` 返回非 0（避免"测试永远绿"）。

## 已知问题

见 [KNOWN_ISSUES.md](./KNOWN_ISSUES.md)。这里记的是**故意不做**的东西和它们的理由，
不是待办清单漏洞——单曲 MVP 的边界是设计选择。

## 加一首自己的曲子

不用碰引擎，两步：

1. 照 [谱面格式](#谱面格式) 写一份 `charts/your-song.json`。
2. 在 `src/chart/chartList.ts` 的 `LEVELS` 里 `import` 一次。

`npm run check` 会自动校验它：音符数对不对、`char` 能不能反查回 `code + shift`、
每个音符是不是真的踩在旋律音上、时长和密度是否在范围内。写错会直接报错并指出哪一行。

## 开源许可

[MIT](./LICENSE)。代码、谱面、文档随便用；如果你想拿它改成别的曲子或别的语言，
欢迎直接 fork，不用问我。

话题标签：`typing-game` `rhythm-game` `web-audio` `typescript` `vite` `canvas` `no-dependencies`
