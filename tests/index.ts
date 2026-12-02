/**
 * 测试入口：先注册所有用例，最后统一执行。
 * 只跑纯逻辑（键位映射、判定引擎、谱面展开、对局状态机、统计、校准），不碰 DOM 与音频。
 */
import './keymap.test'
import './judge.test'
import './notes.test'
import './music.test'
import './scroll.test'
import './session.test'
import './stats.test'
import './calibration.test'
import './speed.test'
import { run } from './harness'

run()
