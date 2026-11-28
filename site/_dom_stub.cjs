// 模拟老内核（不支持 @layer / 箭头函数等）的最小 DOM 桩，验证 v4 兜底脚本完整链路
const fs = require("fs")
const path = require("path")

const html = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8")
// 提取兜底脚本
const m = html.match(/<!-- mobile-menu-fallback (v\d+) \(ES5\) -->\n<script>\n([\s\S]*?)<\/script>/)
if (!m) { console.error("FAIL: 未找到注入的兜底脚本"); process.exit(1) }
console.log("找到兜底脚本版本:", m[1])
const script = m[2]

// ---- ES5 语法检查 ----
if (/=>|\?\?|\?\.|`|class /.test(script)) {
  console.error("FAIL: 疑似非 ES5 语法")
  process.exit(1)
}
console.log("PASS: 无 ES5 之外的新语法特征")

// ---- 最小 DOM 桩 ----
function makeEl(tag) {
  const el = {
    tagName: (tag || "div").toUpperCase(),
    children: [], childNodes: [], parentNode: null,
    style: {}, id: "", className: "", _html: "",
  }
  el.appendChild = function (c) { c.parentNode = el; el.children.push(c); el.childNodes = el.children; return c }
  el.removeChild = function (c) { el.children = el.children.filter(x => x !== c); el.childNodes = el.children; return c }
  el.insertAdjacentHTML = function (pos, h) { el._html += h }
  el.addEventListener = function () {}
  el.getElementsByClassName = function (cls) {
    const out = []
    function walk(node) {
      for (const c of node.children) {
        if (c.className && c.className.indexOf(cls) > -1) out.push(c)
        walk(c)
      }
    }
    walk(el)
    return out
  }
  return el
}

const contentIndex = {
  "相关书籍/index.md": { title: "相关书籍" },
  "相关书籍/癌症免疫治疗概论.md": { title: "癌症免疫治疗概论" },
  "待补充词条.md": { title: "待补充词条" },
  "tags/无效.md": { title: "ignore" },
}

function makeEnv(dataMode) {
  const body = makeEl("body")
  body.getAttribute = function (k) { return k === "data-basepath" ? "" : null }
  const btn = makeEl("button")
  btn.className = "hide-until-loaded mobile-explorer"
  const doc = { body, _ov: null, _host: null }
  function findById(root, id) {
    if (root.id === id) return root
    for (const c of root.children) { const r = findById(c, id); if (r) return r }
    return null
  }
  doc.getElementById = function (id) { return findById(body, id) }
  doc.createElement = function (t) { return makeEl(t) }
  doc.getElementsByClassName = function (cls) { return [btn] }
  const origAppend = body.appendChild
  body.appendChild = function (c) {
    if (c.id === "mmf-overlay") doc._ov = c
    if (c.id === "mmf-tree-host") doc._host = c
    return origAppend.call(body, c)
  }
  const timers = []
  let xhrHandler = null
  function XMLHttpRequest() {
    this.open = function () {}
    this.send = function () {
      // 同步模拟响应到达
      this.readyState = 4; this.status = 200
      this.responseText = JSON.stringify(contentIndex)
      if (this.onreadystatechange) this.onreadystatechange()
    }
    Object.defineProperty(this, "onreadystatechange", { set(f) { xhrHandler = f }, get() { return xhrHandler } })
  }
  let fetchData = undefined
  if (dataMode === "promise") {
    fetchData = new Promise(r => { doc._resolve = r })
  }
  const fn = new Function("document", "window", "fetchData", "setTimeout", "XMLHttpRequest", "clearTimeout", script)
  fn(doc, { addEventListener() {} }, fetchData, function (f, ms) { timers.push([f, ms]); return timers.length }, XMLHttpRequest, function () {})
  return { doc, btn, timers }
}

;(async () => {
  for (const mode of ["promise", "xhr"]) {
    console.log("\n--- 场景: " + (mode === "promise" ? "Quartz fetchData promise 可用" : "老内核 fetchData 缺失，走 XHR") + " ---")
    const { doc, btn, timers } = makeEnv(mode)

    // 断言 1：fix() 接管按钮
    const fixTimer = timers.find(t => t[1] === 400)
    if (!fixTimer) { console.error("FAIL: 未注册重试定时器"); process.exit(1) }
    fixTimer[0]()
    if (btn.className.indexOf("hide-until-loaded") > -1) { console.error("FAIL: hide-until-loaded 未移除"); process.exit(1) }
    if (typeof btn.onclick !== "function") { console.error("FAIL: 按钮未被接管"); process.exit(1) }
    console.log("PASS: 汉堡按钮已被兜底接管")

    // 断言 2：点击打开独立目录层
    btn.onclick()
    const ov = doc._ov
    if (!ov || ov.id !== "mmf-overlay") { console.error("FAIL: 目录层未创建"); process.exit(1) }
    if (doc.body.style.overflow !== "hidden") { console.error("FAIL: 背景滚动未锁定"); process.exit(1) }
    console.log("PASS: 点击后创建独立全屏目录层 mmf-overlay")

    // 断言 3：数据到达后目录树填充
    if (mode === "promise") doc._resolve({ content: contentIndex })
    await new Promise(r => setTimeout(r, 50)) // 等微任务/XHR

    const host = doc.getElementById("mmf-tree-host")
    if (!host || !(host._html || "").length) { console.error("FAIL: 目录树未填充"); process.exit(1) }
    const tree = host._html
    if (tree.indexOf("相关书籍") === -1 || tree.indexOf("待补充词条") === -1) {
      console.error("FAIL: 目录树缺少条目"); console.error(tree.slice(0, 300)); process.exit(1)
    }
    if (tree.indexOf("tags/") > -1) { console.error("FAIL: tags 泄漏进目录树"); process.exit(1) }
    if (tree.indexOf("/相关书籍/癌症免疫治疗概论") === -1) { console.error("FAIL: 链接路径错误"); process.exit(1) }
    console.log("PASS: 目录树填充正确，含" + (tree.match(/<a /g) || []).length + "个链接，tags 已排除")

    // 断言 4：点击右上角 × 关闭目录层
    const bar = ov.children[0]
    const closeBtn = bar.children.find(c => typeof c.onclick === "function" && (c.innerHTML === "\u00D7" || c.innerHTML === "\\u00D7"))
    if (!closeBtn) { console.error("FAIL: 未找到关闭按钮"); process.exit(1) }
    closeBtn.onclick()
    if (doc.getElementById("mmf-overlay")) { console.error("FAIL: overlay 未移除"); process.exit(1) }
    if (doc.body.style.overflow !== "") { console.error("FAIL: 关闭后未恢复滚动"); process.exit(1) }
    console.log("PASS: 点击 × 关闭目录层并恢复页面滚动")
  }
  console.log("\n=== 全部测试通过 ===")
})()
