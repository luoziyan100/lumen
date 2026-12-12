# objects/music/ — Line-engraved musical instruments
> L2 | Parent: ../CLAUDE.md

音乐套组复用仪器套组的八个位置与画幅。轮廓、纸色和金属来自 `--text`、`--surface-base` 和 `--warning`。
刻线分四档，木纹和排线塑造体积。铭文落在器物本身。音符由路径绘制。
`IsoObject` 停留 100 ms 后发出 `data-hover`。点击切换 `data-open`，解读生成中使用 `is-typing`。
琴身响应指针，影子和放大窗让指针穿透。画布上的谱架让出落笔位置。减少动态时关闭动画和过渡。
乐句跟随 CSS 时钟，每轮含 80 ms 前导、一次演奏和休止。声音由采样器播放。

- `line.ts` 共用曲线采样、版画笔刷、木色与黄铜。MUSIC_BASE 管理实体命中和特写显隐。
- `bowed.ts` 按弦长生成提琴的枫木面板、指板、琴码和弓。琴名刻在拉弦板上。
- `piano.ts`（`pn-`，640×400）解读页的三角钢琴。弦桥、琴盖和琴身共用轮廓。52 白键和 36 黑键沿键床排列，按键和振弦遵循同一旋律。
  - 点击抬高琴盖，撑杆随铰链转动。生成解读时缩小琴身，在上方随乐句写谱。
- `stand.ts`（`ms-`，640×400）白板谱架的五行乐谱沿书脊翻页。笔尖和墨线共用弧长坐标。横木承载铭牌。
- `gramophone.ts`（`gr-`，640×400）沉淀页的留声机。木箱内嵌铭牌，唱片反光固定，唱标随乐句旋转。
  - 悬停落针，放大窗复用唱头。点击让针尖移向内圈。唱臂按沟槽半径求转角，唱头逆投影保持直立。
- `horn.ts` 沿三维轴线投影声管，按深度绘制外壁。内胆排线由喉管向十瓣口沿展开。支架取自同一轴线。
- `cello.ts`（`cl-`，280×340）素材栏的立琴与琴弓共用八成缩放。悬停恢复墨色，点击后从斜靠转为横奏。
- `musicbox.ts`（`mb-`，260×220）主题栏八音盒。正面依沉淀内容呈现铭牌或纸卡。发条随开合转动，滚筒和簧片共用曲谱。
- `harp.ts`（`hp-`，640×400）概念图的竖琴。木柱、黄铜弧梁与七踏板支撑四十弦。弦列连续响应指针，悬停放大变音盘，点击滑奏。
- `violin.ts`（`vn-`，640×400）可视化页的小提琴绕触弦点右倾 40°。悬停时镜中复用琴码，点击移弓拨弦。
- `metronome.ts`（`mt-`，640×400）全部页的节拍器。视窗与特写共用擒纵机构。摆杆与锚叉同轴，点击将滑锤从 72 移到 120。
- `cycle.ts`: the rhythm of every lasting motion. `cycle(run)` gives lead, run, rest and total. `restFrames` re-times keyframes written for one period into lead + pass + rest; seconds inside a pass do not change.
- `pitch.ts`: the score types (`Cue`, `Loop`, `Score`, `Motion`) and the one pitch map, part number → MIDI note, tuned as each real instrument. A noise cue names its recording family.
  - A score is `{ open, close, hoverIn, loops, limit }`. A loop names the state it runs in, its cycle and its clock: the CSS animation and element whose iterations its passes follow.
- `meter.ts`: the one yardstick for loudness, onset and pitch. The sampler, the unit tests and the browser checks all measure with it.
- `samples/`: 63 CC0 recordings (mono AAC .m4a, 44.1 kHz, about 1 MB) and `SOURCES.md`, one row per file: library or author, file URL, item page, license, original SHA-256, measured pitch and processing. Every file starts at its attack.
  - The license pages and raw downloads stay in the task's evidence, never in the repo.
- `samples.ts`: the generated manifest. `SAMPLES` gives each recording's asset URL (`?no-inline`, so Vite never inlines it), measured pitch and length. `sampleFor(cue)` picks the nearest recording of the cue's family, at most ±3 semitones (`MAX_SHIFT`) by playbackRate.
- `sampler.ts`: `Sampler`, the only `Engine`. It fetches each recording once per page and decodes once per context. A pitched cue starts at its attack (peak −40 dB) with a 2 ms fade-in. Each part is levelled from its own mix.
  - A cue sounds for its score length at most and releases inside it. A gentle lowpass warms the bright voices; tonal cues get a short room (three early reflections). The gramophone's line runs through the horn band (280 Hz–1.85 kHz) with wow and flutter.
  - Each part has its own loudness target: −31 dBFS for open and loop passes, −34 for close, hover-in and the metronome, −38 for the pen and the cello's hum. The voicing is the owner's listening tuning of round 2; change it only after listening.
  - A missing recording leaves its parts silent. The first failure writes one console line.
- `sound.ts`: the scheduling. It decides when a sound starts and stops; the `Engine` seam decides what it sounds like (the tests use a fake).
  - `Player` gives each slot a shot bus and a loop bus. A state change plays its one-shot (open, close, hoverIn). A new shot fades the last in 50 ms and ducks the loop (to 78% for the piano and the gramophone, else to silence).
  - A loop plays one pass per CSS iteration. Before each pass it reads the clock animation's own phase, so sound and picture never drift. A changed state fades the old loop in 80 ms.
  - One object sounds at a time: the one under the pointer, else the one that most recently began to sound (a loop, or a click's one-shot while it rings). The others go silent and come back at their next pass start.
  - Nothing is fetched and no AudioContext exists before `unlockMusic`: the switch turned on, or the first pointerdown/keydown after `armMusic` when the switch was on at start. Then each slot loads when its host comes into view. A pass whose recordings are not ready is skipped, never replayed late.
  - `planMotion`/`renderPlan` play a timed run of states through the same Player into an OfflineAudioContext, for the listening evidence.
- `index.ts`: the single entry.
  - `MUSIC_OBJECTS` lists slot, label, design width, crop and builder.
  - `MUSIC_CSS` joins the base rules and each object's motion.
  - `MUSIC_SCORES` holds each slot's score. `partsOf`/`partCues` name a slot's sounds: open, close, hoverIn, loop0…n.
  - It also exports the structure constants that the tests assert.

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
[PROTOCOL]: Update this header on change, then check AGENTS.md
