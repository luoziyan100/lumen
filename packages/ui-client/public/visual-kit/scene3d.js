/**
 * [INPUT]: three 与 three/addons/controls/OrbitControls.js（宿主 import map → /vendor/three/）；stage.js 的 color / on('theme')；
 *          check.js 的 report；moment.js 的 register；motion.js 的 tween 与 probe
 * [OUTPUT]: scene3d(el, { camera, src, id, views, ground }) → { THREE, scene, camera, renderer, controls,
 *           material(color, { opacity, glow }), lineMaterial(color, { opacity }), slab(…), tube(…), sphere(…), major(object, 名),
 *           label(target, 文字或节点, { sym, priority, color, src, column }), pick(object, { tap, label }), track(object, 名),
 *           fly(视角名, { ms }), view(), onFrame(fn), dispose() }
 * [POS]: 3D 场景。只在「3D 才说得清」时用；单独一个入口（@lumen/kit/scene3d.js），不用 3D 的页面不加载 three。
 *        分量感是默认，不靠页面自己调：
 *          灯光由主题定，明暗各一套（柔和环境光 + 一盏主光 + 一盏弱补光），页面不建灯；
 *          地面是一张淡网格，取主题线色，ground: false 才去掉；
 *          材质只经 material() 取：页面只给颜色名与不透明度；半透明时不写深度，避免背光的脏面；
 *          glow 材质静息时是褪色的本色，emissiveIntensity 越大越接近本色发光，所以「亮」读得出「在活动」；
 *          slab 是有厚度的板，带一圈描边；tube 是从粗到细的管；sphere 是实心球。页面不 new 灯与材质，look 静态扫描把关（P16）。
 *        标签放在物体一侧，用一条细引线连回去：候选位置从右、左、上、下依次试，避开已放下的标签和登记过的主要物体（major），
 *        都放不下就按 priority 从低到高藏起；column: 'right' | 'left' 的标签排成画布边上的一列（5190 的层名就是这样）。
 *        major(object) 登记的是紧凑的主要物体（胞体、簇心、SST）：按包围球投到屏幕的方框算；眼睛核对任何可见标签都不压在它上面。
 *        相机：没有存过的视角时，首帧按场景里全部可见形体（major 必在其中，地面网格除外）的总包围球取景（方向沿 camera.position，距离按视场与宽高比让包围球留 30% 边），camera.frame: false 才照原样；
 *        人拖动后的视角存进宿主（键 <id>:camera）；views 是命名视角，登记 moment 驱动 camera，飞行走 motion 的补间时钟，
 *        所以减少动态效果时直接到位，自检能把它停在半程。track(object, 名) 把 3D 物体的屏幕位置登记成 motion 探针（P14）。
 *        pick：3D 物体本身做点击目标（按下到松开移动不到 4px 才算点），登记进 kit.handles，带 at() 给页内自检算屏幕位置、hold(on) 给页内自检点它时停住轨道控制；
 *        画布本身登记成 camera: true 的拖拽柄，自检把它算作视图操弄，不拿合成事件去拖。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { kit, stage } from './stage.js'
import { report } from './check.js'
import { register } from './moment.js'
import { tween, probe } from './motion.js'

const LIGHTS = {
  light: { sky: 0xffffff, floor: 0xd8d0c2, hemi: 1.15, key: 1.55, fill: 0.35 },
  dark: { sky: 0xe8ecf4, floor: 0x3a3732, hemi: 0.7, key: 1.25, fill: 0.25 },
}
const GAP = 14

export function scene3d(el, { camera: cam = {}, src, id = 'scene', views = {}, ground = {} } = {}) {
  el.classList.add('lm-scene3d')
  if (src) el.dataset.src = src
  const canvasHost = document.createElement('div')
  canvasHost.className = 'lm-scene3d-canvas'
  const overlay = document.createElement('div')
  overlay.className = 'lm-scene3d-labels'
  const leaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  leaders.classList.add('lm-scene3d-leaders')
  overlay.append(leaders)
  el.append(canvasHost, overlay)

  let renderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }) } catch (error) {
    report('error', 'scene3d', `WebGL 不可用：${error.message}`)
    throw error
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  canvasHost.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(cam.fov ?? 40, 1, 0.01, 1000)
  const savedCam = stage.get(`${id}:camera`, null)
  camera.position.set(...(savedCam?.p ?? cam.position ?? [4, 3, 6]))
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(...(savedCam?.t ?? cam.target ?? [0, 0, 0]))
  controls.enableDamping = true
  controls.update()
  const round = v => v.toArray().map(x => +x.toFixed(3))
  const saveCam = () => stage.save(`${id}:camera`, { p: round(camera.position), t: round(controls.target) })
  controls.addEventListener('end', saveCam)
  renderer.domElement.dataset.handle = 'drag'
  renderer.domElement.setAttribute('aria-label', '拖动旋转，滚轮缩放')
  kit.handles.push({ el: renderer.domElement, kind: 'drag', label: '旋转视角', camera: true })

  let flight = null
  function fly(name, { ms = 700 } = {}) {
    const v = views[name]
    if (!v) { report('error', 'scene3d', `没有叫「${name}」的视角`); return }
    flight?.cancel()
    const p0 = camera.position.clone(), q0 = controls.target.clone()
    const p1 = new THREE.Vector3(...v.position), q1 = new THREE.Vector3(...(v.target ?? [0, 0, 0]))
    if (p0.distanceTo(p1) < 1e-6 && q0.distanceTo(q1) < 1e-6) return
    flight = tween(ms, e => {
      camera.position.lerpVectors(p0, p1, e)
      controls.target.lerpVectors(q0, q1, e)
    }, { done: () => { flight = null; saveCam() } })
  }
  function viewName() {
    for (const [name, v] of Object.entries(views)) {
      if (camera.position.distanceTo(new THREE.Vector3(...v.position)) < 0.02 * camera.position.length() + 1e-6
        && controls.target.distanceTo(new THREE.Vector3(...(v.target ?? [0, 0, 0]))) < 0.05) return name
    }
    return null
  }
  register('camera', id, { go: (name, opts) => fly(name, opts), read: viewName })

  const hemi = new THREE.HemisphereLight()
  const key = new THREE.DirectionalLight(0xffffff)
  key.position.set(5, 9, 6)
  const fill = new THREE.DirectionalLight(0xffffff)
  fill.position.set(-6, 3, -4)
  scene.add(hemi, key, fill)
  let grid = null
  if (ground !== false) {
    const { size = 12, step = 0.5, y = 0 } = ground
    grid = new THREE.GridHelper(size, Math.round(size / step))
    grid.position.y = y
    grid.material.transparent = true
    grid.material.depthWrite = false
    scene.add(grid)
  }

  const themed = []
  const tone = name => new THREE.Color(stage.color(name))
  function paint() {
    const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark')
    const L = LIGHTS[dark ? 'dark' : 'light']
    hemi.color.set(L.sky); hemi.groundColor.set(L.floor); hemi.intensity = L.hemi
    key.intensity = L.key; fill.intensity = L.fill
    scene.background = tone('paper')
    if (grid) { grid.material.color.set(stage.color('line')); grid.material.opacity = dark ? 0.85 : 0.6 }
    for (const { mat, name, key: k, mix, toward = 'ink' } of themed) {
      mat[k].set(stage.color(name))
      if (mix) mat[k].lerp(tone(toward), mix)
    }
  }
  function material(name, { opacity = 1, glow } = {}) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.04 })
    if (opacity < 1) Object.assign(mat, { transparent: true, opacity, depthWrite: false })
    const base = glow ? { mat, name, key: 'color', mix: 0.55, toward: 'line' } : { mat, name, key: 'color' }
    themed.push(base)
    mat.color.set(stage.color(name))
    if (glow) { mat.color.lerp(tone('line'), 0.55); themed.push({ mat, name, key: 'emissive' }); mat.emissive.set(stage.color(name)); mat.emissiveIntensity = 0 }
    return mat
  }
  function lineMaterial(name, { opacity = 1, mix = 0 } = {}) {
    const mat = new THREE.LineBasicMaterial({ transparent: opacity < 1, opacity })
    themed.push({ mat, name, key: 'color', mix })
    mat.color.set(stage.color(name))
    return mat
  }
  stage.on('theme', paint)
  paint()

  function slab({ w = 2, d = 2, h = 0.08, color = 'line', opacity = 1, at = [0, 0, 0] } = {}) {
    const g = new THREE.Group()
    const geo = new THREE.BoxGeometry(w, h, d)
    const body = new THREE.Mesh(geo, material(color, { opacity }))
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMaterial(color, { opacity: Math.min(1, opacity + 0.35), mix: 0.25 }))
    g.add(body, edge)
    g.position.set(...at)
    g.userData.body = body
    scene.add(g)
    return g
  }
  function tube(points, { r0 = 0.06, r1 = r0 * 0.35, color = 'ink-2', opacity = 1, glow, segments = 48, radial = 10 } = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => p.isVector3 ? p : new THREE.Vector3(...p)))
    const geo = new THREE.TubeGeometry(curve, segments, 1, radial, false)
    const pos = geo.attributes.position, c = new THREE.Vector3(), p = new THREE.Vector3()
    for (let i = 0; i <= segments; i++) {
      curve.getPointAt(i / segments, c)
      const r = r0 + (r1 - r0) * (i / segments)
      for (let j = 0; j <= radial; j++) {
        const n = i * (radial + 1) + j
        p.fromBufferAttribute(pos, n).sub(c).multiplyScalar(r).add(c)
        pos.setXYZ(n, p.x, p.y, p.z)
      }
    }
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, material(color, { opacity, glow }))
    mesh.userData.curve = curve
    scene.add(mesh)
    return mesh
  }
  function sphere(r = 0.2, { color = 'ink-2', opacity = 1, glow, at = [0, 0, 0] } = {}) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), material(color, { opacity, glow }))
    mesh.position.set(...at)
    scene.add(mesh)
    return mesh
  }

  const v = new THREE.Vector3(), up = new THREE.Vector3(), box = new THREE.Box3(), ball = new THREE.Sphere()
  function screenOf(target) {
    if (target.isObject3D) target.getWorldPosition(v)
    else v.copy(target)
    v.project(camera)
    const w = overlay.clientWidth, h = overlay.clientHeight
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, behind: v.z > 1 || v.z < -1 }
  }
  function shown(o) { for (let n = o; n; n = n.parent) if (n.visible === false) return false; return true }
  const majors = []
  function major(object, name) { majors.push({ object, name }); return object }
  let framing = !savedCam && cam.frame !== false
  controls.addEventListener('start', () => { framing = false })
  function frameMajors() {
    const all = new THREE.Box3()
    for (const m of majors) if (shown(m.object)) all.union(box.setFromObject(m.object))
    scene.traverse(o => { if (o.isMesh && o !== grid && shown(o)) all.union(box.setFromObject(o)) })
    if (all.isEmpty()) return
    all.getBoundingSphere(ball)
    const dir = camera.position.clone().sub(controls.target).normalize()
    const half = THREE.MathUtils.degToRad(camera.fov / 2), fit = Math.min(half, Math.atan(Math.tan(half) * camera.aspect))
    controls.target.copy(ball.center)
    camera.position.copy(ball.center).addScaledVector(dir, Math.max(ball.radius, 1e-3) * 1.3 / Math.sin(fit))
    controls.update()
  }
  function majorRect(m) {
    if (!shown(m.object)) return null
    box.setFromObject(m.object).getBoundingSphere(ball)
    const c = screenOf(ball.center)
    if (c.behind) return null
    up.copy(camera.up).applyQuaternion(camera.quaternion).multiplyScalar(ball.radius).add(ball.center)
    const e = screenOf(up), r = Math.hypot(e.x - c.x, e.y - c.y)
    return { x: c.x - r, y: c.y - r, w: 2 * r, h: 2 * r, name: m.name }
  }

  const labels = []
  function label(target, text, { sym, priority = 0, color = 'ink', className = '', src: labelSrc, column } = {}) {
    const div = document.createElement('div')
    div.className = `lm-label lm-label-3d ${className}`
    div.append(text)
    div.style.color = `var(--lm-${color})`
    if (sym) div.dataset.sym = sym
    if (labelSrc?.path) { div.dataset.src = 'data'; div.dataset.file = labelSrc.path }
    else if (labelSrc) div.dataset.src = labelSrc
    overlay.append(div)
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    leaders.append(line)
    const entry = { div, line, target, priority, column, set text(t) { div.replaceChildren(t) } }
    labels.push(entry)
    labels.sort((a, b) => b.priority - a.priority)
    return entry
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  function candidates(p, own, lw, lh, column, w) {
    if (column === 'right') return [{ x: w - lw - 10, y: p.y - lh / 2 }]
    if (column === 'left') return [{ x: 10, y: p.y - lh / 2 }]
    const o = own ?? { x: p.x, y: p.y, w: 0, h: 0 }
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, out = []
    for (const k of [1, 2.6]) {
      const g = GAP * k
      out.push({ x: o.x + o.w + g, y: cy - lh / 2 }, { x: o.x - g - lw, y: cy - lh / 2 },
        { x: cx - lw / 2, y: o.y - g - lh }, { x: cx - lw / 2, y: o.y + o.h + g },
        { x: o.x + o.w + g, y: o.y - g - lh }, { x: o.x + o.w + g, y: o.y + o.h + g })
    }
    return out
  }
  function placeLabels() {
    const w = overlay.clientWidth, h = overlay.clientHeight, placed = []
    const rects = majors.map(m => ({ m, r: majorRect(m) })).filter(x => x.r)
    leaders.setAttribute('viewBox', `0 0 ${w} ${h}`)
    for (const L of labels) {
      const hide = () => { L.div.style.visibility = 'hidden'; L.line.setAttribute('visibility', 'hidden') }
      const p = screenOf(L.target)
      if (p.behind || (L.target.isObject3D && !shown(L.target))) { hide(); continue }
      const own = rects.find(x => x.m.object === L.target)?.r
      const lw = L.div.offsetWidth, lh = L.div.offsetHeight
      const spot = candidates(p, own, lw, lh, L.column, w).find(c => {
        const r = { x: c.x, y: c.y, w: lw, h: lh }
        return r.x >= 0 && r.y >= 0 && r.x + lw <= w && r.y + lh <= h
          && !placed.some(q => hit(r, q)) && !rects.some(x => hit(r, x.r))
      })
      if (!spot) { hide(); continue }
      placed.push({ x: spot.x, y: spot.y, w: lw, h: lh })
      L.div.style.transform = `translate(${spot.x}px, ${spot.y}px)`
      L.div.style.visibility = 'visible'
      const ex = Math.max(spot.x, Math.min(p.x, spot.x + lw)), ey = Math.max(spot.y, Math.min(p.y, spot.y + lh))
      const far = Math.hypot(ex - p.x, ey - p.y) > 4
      L.line.setAttribute('x1', p.x); L.line.setAttribute('y1', p.y)
      L.line.setAttribute('x2', ex); L.line.setAttribute('y2', ey)
      L.line.setAttribute('visibility', far ? 'visible' : 'hidden')
    }
  }
  kit.overlapChecks ??= []
  kit.overlapChecks.push(() => {
    const rect = overlay.getBoundingClientRect(), found = []
    const rects = majors.map(majorRect).filter(Boolean)
    for (const L of labels) {
      if (L.div.style.visibility !== 'visible' || !L.div.textContent.trim()) continue
      const b = L.div.getBoundingClientRect(), r = { x: b.left - rect.left, y: b.top - rect.top, w: b.width, h: b.height }
      for (const m of rects) {
        const ow = Math.min(r.x + r.w, m.x + m.w) - Math.max(r.x, m.x), oh = Math.min(r.y + r.h, m.y + m.h) - Math.max(r.y, m.y)
        if (ow > 1 && oh > 1) found.push({ a: L.div.textContent.trim().slice(0, 40), b: m.name, w: Math.round(ow), h: Math.round(oh) })
      }
    }
    return found
  })

  const picks = []
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  let down = null
  renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY } })
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4 || !picks.length) { down = null; return }
    down = null
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const first = ray.intersectObjects(picks.map(p => p.object), true)[0]
    if (!first) return
    const owner = picks.find(p => { for (let o = first.object; o; o = o.parent) if (o === p.object) return true; return false })
    owner?.tap(e)
  })
  const at = object => () => {
    const p = screenOf(object), r = renderer.domElement.getBoundingClientRect()
    return { x: r.left + p.x, y: r.top + p.y }
  }
  function pick(object, { tap, label: name = '' }) {
    picks.push({ object, tap })
    kit.handles.push({ el: renderer.domElement, kind: 'tap', label: name, at: at(object), hold: on => { controls.enabled = !on } })
    return object
  }
  function track(object, name) {
    const read = at(object)
    probe(name, () => { const p = read(); return [p.x, p.y, object.rotation?.y ?? 0] })
    return object
  }

  const frameFns = new Set()
  function resize() {
    const w = el.clientWidth || 600, h = el.clientHeight || 400
    renderer.setSize(w, h, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  let resizing = 0
  new ResizeObserver(() => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(resize) }).observe(el)
  resize()
  let raf = 0, last = performance.now()
  function loop(now) {
    const dt = Math.max(0, now - last) / 1000
    last = now
    for (const fn of frameFns) fn(dt, now / 1000)
    if (framing && majors.length) { framing = false; frameMajors() }
    controls.update()
    renderer.render(scene, camera)
    placeLabels()
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)

  return {
    THREE, scene, camera, renderer, controls, material, lineMaterial, slab, tube, sphere, major, label, pick, track, fly, view: viewName,
    onFrame(fn) { frameFns.add(fn); return () => frameFns.delete(fn) },
    dispose() { cancelAnimationFrame(raf); renderer.dispose(); el.replaceChildren() },
  }
}
