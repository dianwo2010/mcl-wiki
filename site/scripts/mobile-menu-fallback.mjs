// 构建后处理：向所有 HTML 注入移动端菜单兜底脚本（纯 ES5）。
// 背景：explorer 插件的内联脚本使用了 ?? / ?. 等新语法，微信内置浏览器等
// 老内核解析失败导致整段脚本不执行：目录树（fetchData + contentIndex.json
// 动态渲染）不会生成，菜单抽屉打开是空白。
// 本脚本注入的兜底代码在检测到插件脚本失效时：
//   1. 移除 hide-until-loaded，让汉堡按钮显示；
//   2. 接管按钮点击，开关抽屉；
//   3. 自己拉取 static/contentIndex.json 并渲染一棵简化目录树。
import fs from "node:fs"
import path from "node:path"

const publicDir = path.resolve(process.argv[2] || "public")

const fallback = `<!-- mobile-menu-fallback (ES5) -->
<script>
(function () {
  function hasClass(el, c) { return (' ' + (el.className || '') + ' ').indexOf(' ' + c + ' ') > -1 }
  function addClass(el, c) { if (!hasClass(el, c)) el.className = (el.className || '') + ' ' + c }
  function removeClass(el, c) { el.className = (' ' + (el.className || '') + ' ').replace(' ' + c + ' ', ' ').replace(/^\\s+|\\s+$/g, '') }
  function findUp(el, cls) {
    while (el && el !== document) { if (hasClass(el, cls)) return el; el = el.parentNode }
    return null
  }

  /* ---------- 目录树构建 ---------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function newNode() { return { folders: {}, files: [], indexHref: null, indexTitle: null } }

  function buildModel(entries) {
    var root = newNode()
    var keys = []
    for (var k in entries) if (Object.prototype.hasOwnProperty.call(entries, k)) keys.push(k)
    keys.sort()
    for (var i = 0; i < keys.length; i++) {
      var slug = keys[i]
      if (slug === 'tags' || slug.indexOf('tags/') === 0) continue
      var meta = entries[slug] || {}
      var title = meta.title || slug
      var segs = slug.split('/')
      var node = root
      for (var s = 0; s < segs.length - 1; s++) {
        var name = segs[s]
        if (!node.folders[name]) node.folders[name] = newNode()
        node = node.folders[name]
      }
      var last = segs[segs.length - 1]
      if (last === 'index') { node.indexHref = slug; node.indexTitle = title }
      else node.files.push([slug, title])
    }
    return root
  }

  /* 递归生成整棵树的 HTML（一次性插入，避免渐进式渲染的遍历问题） */
  function htmlFor(node, basePath) {
    var out = ''
    var names = []
    for (var n in node.folders) if (Object.prototype.hasOwnProperty.call(node.folders, n)) names.push(n)
    names.sort()
    for (var i = 0; i < names.length; i++) {
      var name = names[i], f = node.folders[name]
      var label = f.indexTitle && f.indexTitle !== 'index' ? f.indexTitle : name
      out += '<div class="mmf-folder"><div class="mmf-folder-head">'
      if (f.indexHref) out += '<a href="' + esc(basePath + '/' + f.indexHref) + '">' + esc(label) + '</a>'
      else out += '<span class="mmf-folder-name">' + esc(label) + '</span>'
      out += '<span class="mmf-toggle">\\u25B8</span></div>'
      out += '<div class="mmf-children" style="display:none">' + htmlFor(f, basePath) + '</div></div>'
    }
    for (var j = 0; j < node.files.length; j++) {
      out += '<div class="mmf-file"><a href="' + esc(basePath + '/' + node.files[j][0]) + '">' + esc(node.files[j][1]) + '</a></div>'
    }
    return out
  }

  function bindTree(container) {
    var folders = container.getElementsByClassName('mmf-folder')
    var snapshot = []
    for (var i = 0; i < folders.length; i++) snapshot.push(folders[i])
    for (var m = 0; m < snapshot.length; m++) {
      (function (wrap) {
        var head = wrap.firstChild
        if (!head) return
        var tg = head.lastChild
        var ch = wrap.lastChild
        if (!tg || !ch || !tg.className || tg.className.indexOf('mmf-toggle') === -1) return
        tg.onclick = function () {
          var open = ch.style.display !== 'none'
          ch.style.display = open ? 'none' : 'block'
          this.innerHTML = open ? '\\u25B8' : '\\u25BE'
        }
      })(snapshot[m])
    }
  }

  function buildMenu(ex, data) {
    var ul = ex.getElementsByTagName('ul')
    if (!ul.length) return
    ul = ul[0]
    // 插件已渲染过就不再接管目录
    if (ul.getElementsByTagName('li').length > 1 || ul.getElementsByTagName('a').length > 0) return
    var basePath = document.body.getAttribute('data-basepath') || ''
    var entries = data && data.content ? data.content : data
    if (!entries) return
    var model = buildModel(entries)
    var root = document.createElement('div')
    root.className = 'mmf-tree'
    ul.appendChild(root)
    root.insertAdjacentHTML('beforeend',
      '<div class="mmf-file mmf-home"><a href="' + esc(basePath + '/') + '">\\u9996\\u9875</a></div>' +
      htmlFor(model, basePath))
    bindTree(root)
  }

  function loadData(ex) {
    var done = false
    function onData(d) { if (!done) { done = true; buildMenu(ex, d) } }
    // 优先复用页面已有的 fetchData（Quartz 注入的 Promise）
    try {
      if (typeof fetchData === 'object' && fetchData && typeof fetchData.then === 'function') {
        fetchData.then(onData, function () {})
        return
      }
    } catch (e) {}
    // 老内核兜底：XMLHttpRequest 直接拉
    var base = document.body.getAttribute('data-basepath') || '.'
    var xhr = new XMLHttpRequest()
    xhr.open('GET', base + '/static/contentIndex.json', true)
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300) {
        try { onData(JSON.parse(xhr.responseText)) } catch (e) {}
      }
    }
    xhr.send(null)
  }

  /* ---------- 汉堡按钮接管 ---------- */
  function fix() {
    var btns = document.getElementsByClassName('mobile-explorer')
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i]
      // 插件脚本正常时 hide-until-loaded 已被移除，此处不再接管
      if (!hasClass(b, 'hide-until-loaded')) continue
      removeClass(b, 'hide-until-loaded')
      var ex = findUp(b, 'explorer')
      if (!ex) continue
      addClass(ex, 'collapsed')
      loadData(ex)
      b.onclick = function () {
        var ex = findUp(this, 'explorer')
        if (!ex) return
        if (hasClass(ex, 'collapsed')) {
          removeClass(ex, 'collapsed')
          ex.setAttribute('aria-expanded', 'true')
        } else {
          addClass(ex, 'collapsed')
          ex.setAttribute('aria-expanded', 'false')
        }
      }
    }
  }
  // 延迟多次检测：正常浏览器里插件脚本会先完成初始化（此时 hide-until-loaded
  // 已被移除，自动跳过）；老内核脚本失效则由兜底接管。多次重试防时序问题。
  var delays = [400, 1000, 2000, 4000]
  for (var d = 0; d < delays.length; d++) {
    (function (t) { setTimeout(fix, t) })(delays[d])
  }
  window.addEventListener('load', function () { setTimeout(fix, 400) })
})()
</script>
<style>
/* mobile-menu-fallback: 兜底目录树样式（仅在插件失效时由脚本渲染的内容使用） */
.mmf-tree { padding: 0.2rem 0; }
.mmf-tree a, .mmf-folder-name {
  display: block; padding: 0.45rem 0.5rem; line-height: 1.4;
  color: var(--dark, #2e2e2e); text-decoration: none; font-size: 0.95rem;
}
.mmf-tree a { opacity: 0.85; }
.mmf-tree a:active, .mmf-tree a:hover { opacity: 1; color: var(--tertiary, #1a6ea0); }
.mmf-folder-head { display: flex; align-items: center; justify-content: space-between; }
.mmf-folder-head > a { flex: 1; font-weight: 600; color: var(--secondary, #4b4b4b); }
.mmf-folder-name { flex: 1; font-weight: 600; color: var(--secondary, #4b4b4b); }
.mmf-toggle { padding: 0.45rem 0.7rem; cursor: pointer; color: var(--darkgray, #666); user-select: none; }
.mmf-children { padding-left: 0.9rem; border-left: 1px solid var(--lightgray, #ddd); margin-left: 0.6rem; }
.mmf-home { border-bottom: 1px solid var(--lightgray, #ddd); margin-bottom: 0.4rem; padding-bottom: 0.2rem; }
</style>`

let count = 0
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p)
    else if (entry.name.endsWith(".html")) {
      let html = fs.readFileSync(p, "utf8")
      if (html.includes("mobile-menu-fallback")) continue
      if (!/<\/body>/i.test(html)) continue
      html = html.replace(/<\/body>/i, fallback + "\n</body>")
      fs.writeFileSync(p, html)
      count++
    }
  }
}

if (!fs.existsSync(publicDir)) {
  console.error("[mobile-menu-fallback] public 目录不存在:", publicDir)
  process.exit(1)
}
walk(publicDir)
console.log(`[mobile-menu-fallback] 已注入 ${count} 个 HTML 文件`)
