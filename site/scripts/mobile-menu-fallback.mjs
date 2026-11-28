// 构建后处理（两项修复）：
// 1. 给静态 HTML 的 explorer 容器默认加 collapsed 类。
//    根因：移动端 CSS 中 .explorer-content 是全屏白色悬浮层，靠 JS 添加
//    .collapsed 才隐藏；旧内核（微信内置浏览器等）JS 失效时该层直接可见，
//    盖住整个页面 → 白屏（只剩汉堡按钮浮在 z-index:101 顶层）。
//    默认折叠后 JS 正常的浏览器不受影响（插件会自行管理该类）。
// 2. 注入移动端菜单兜底脚本（纯 ES5 + 内联样式）。
//    检测插件失效（hide-until-loaded 未移除）后接管汉堡按钮，
//    弹出自行创建的全屏目录层，目录数据来自 fetchData 或
//    XHR 拉取 static/contentIndex.json。
import fs from "node:fs"
import path from "node:path"

const publicDir = path.resolve(process.argv[2] || "public")
const VERSION = "v5"

const fallback = `<!-- mobile-menu-fallback ${VERSION} (ES5) -->
<script>
(function () {
  var MMF_VERSION = '${VERSION}'
  /* 桌面端恢复目录树展开：静态 HTML 默认折叠是为了在 JS 失效的移动内核下
     遮住全屏白层；桌面宽度（>800px）下本脚本生效时移除折叠，还原展开体验 */
  try {
    if (window.innerWidth > 800) {
      var __ex = document.getElementsByClassName('explorer')
      for (var __i = 0; __i < __ex.length; __i++) {
        __ex[__i].className = (' ' + __ex[__i].className + ' ').replace(' collapsed ', ' ').replace(/^\\s+|\\s+$/g, '')
      }
    }
  } catch (e) {}
  function hasClass(el, c) { return (' ' + (el.className || '') + ' ').indexOf(' ' + c + ' ') > -1 }
  function removeClass(el, c) { el.className = (' ' + (el.className || '') + ' ').replace(' ' + c + ' ', ' ').replace(/^\\s+|\\s+$/g, '') }
  function findUp(el, cls) {
    while (el && el !== document) { if (hasClass(el, cls)) return el; el = el.parentNode }
    return null
  }

  /* ---------- 数据加载 ---------- */
  var treeData = null
  var treePending = false

  function onData(d) {
    treeData = d && d.content ? d.content : d
    // 若目录层已打开且尚未填充，立即填充
    var host = document.getElementById('mmf-tree-host')
    if (host && treeData) fillTree(host)
  }

  function loadData() {
    if (treeData || treePending) return
    treePending = true
    try {
      if (typeof fetchData === 'object' && fetchData && typeof fetchData.then === 'function') {
        fetchData.then(onData, function () {})
        return
      }
    } catch (e) {}
    var base = document.body.getAttribute('data-basepath') || ''
    var xhr = new XMLHttpRequest()
    xhr.open('GET', base + '/static/contentIndex.json', true)
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300) {
        try { onData(JSON.parse(xhr.responseText)) } catch (e) {}
      }
    }
    xhr.send(null)
  }

  /* ---------- 目录树构建（ES5 + 内联样式） ---------- */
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

  var FOLDER_LINK = 'display:block;padding:10px 8px;font-size:16px;font-weight:600;color:#1f4e79;text-decoration:none;'
  var FILE_LINK = 'display:block;padding:9px 8px;font-size:15px;color:#333;text-decoration:none;border-bottom:1px solid #eee;'
  var TOGGLE = 'padding:6px 14px;font-size:15px;color:#888;cursor:pointer;user-select:none;-webkit-user-select:none;'
  var CHILDREN = 'display:none;padding-left:14px;border-left:2px solid #ddd;margin-left:8px;'
  var HOME = 'display:block;padding:10px 8px;font-size:16px;font-weight:600;color:#1f4e79;text-decoration:none;border-bottom:2px solid #1f4e79;margin-bottom:4px;'

  function htmlFor(node, basePath) {
    var out = ''
    var names = []
    for (var n in node.folders) if (Object.prototype.hasOwnProperty.call(node.folders, n)) names.push(n)
    names.sort()
    for (var i = 0; i < names.length; i++) {
      var name = names[i], f = node.folders[name]
      var label = f.indexTitle && f.indexTitle !== 'index' ? f.indexTitle : name
      out += '<div class="mmf-folder"><div style="display:flex;align-items:center;justify-content:space-between">'
      if (f.indexHref) out += '<a style="' + FOLDER_LINK + '" href="' + esc(basePath + '/' + f.indexHref) + '">' + esc(label) + '</a>'
      else out += '<span style="' + FOLDER_LINK + '">' + esc(label) + '</span>'
      out += '<span class="mmf-toggle" style="' + TOGGLE + '">\\u25B8</span></div>'
      out += '<div class="mmf-children" style="' + CHILDREN + '">' + htmlFor(f, basePath) + '</div></div>'
    }
    for (var j = 0; j < node.files.length; j++) {
      out += '<div class="mmf-file"><a style="' + FILE_LINK + '" href="' + esc(basePath + '/' + node.files[j][0]) + '">' + esc(node.files[j][1]) + '</a></div>'
    }
    return out
  }

  function fillTree(host) {
    if (host.childNodes.length) return
    var basePath = document.body.getAttribute('data-basepath') || ''
    if (!treeData) return
    host.insertAdjacentHTML('beforeend',
      '<div><a style="' + HOME + '" href="' + esc(basePath + '/') + '">\\u9996\\u9875</a></div>' +
      htmlFor(buildModel(treeData), basePath))
    // 绑定折叠
    var folders = host.getElementsByClassName('mmf-folder')
    var snap = []
    for (var i = 0; i < folders.length; i++) snap.push(folders[i])
    for (var m = 0; m < snap.length; m++) {
      (function (wrap) {
        var head = wrap.firstChild
        var tg = head && head.lastChild
        var ch = wrap.lastChild
        if (!tg || !ch || !tg.className || tg.className.indexOf('mmf-toggle') === -1) return
        tg.onclick = function () {
          var open = ch.style.display !== 'none'
          ch.style.display = open ? 'none' : 'block'
          this.innerHTML = open ? '\\u25B8' : '\\u25BE'
        }
      })(snap[m])
    }
  }

  /* ---------- 独立全屏目录层 ---------- */
  function openMenu() {
    if (document.getElementById('mmf-overlay')) return
    var ov = document.createElement('div')
    ov.id = 'mmf-overlay'
    ov.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:#fff;z-index:99999;overflow-y:auto;padding:52px 16px 24px 16px;'
    var bar = document.createElement('div')
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:44px;background:#fff;border-bottom:1px solid #e5e5e5;z-index:100000;'
    bar.innerHTML = '<span style="position:absolute;left:16px;top:11px;font-size:15px;color:#666">\\u76EE\\u5F55 \\u00B7 \\u517C\\u5BB9\\u6A21\\u5F0F ' + MMF_VERSION + '</span>'
    var close = document.createElement('span')
    close.style.cssText = 'position:absolute;right:6px;top:6px;padding:6px 14px;font-size:24px;color:#444;cursor:pointer;'
    close.innerHTML = '\\u00D7'
    close.onclick = closeMenu
    bar.appendChild(close)
    var host = document.createElement('div')
    host.id = 'mmf-tree-host'
    ov.appendChild(bar)
    ov.appendChild(host)
    document.body.appendChild(ov)
    document.body.style.overflow = 'hidden'
    fillTree(host)
    loadData()
  }

  function closeMenu() {
    var ov = document.getElementById('mmf-overlay')
    if (ov) ov.parentNode.removeChild(ov)
    document.body.style.overflow = ''
  }

  /* ---------- 汉堡按钮接管 ---------- */
  function fix() {
    var btns = document.getElementsByClassName('mobile-explorer')
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i]
      // 插件脚本正常时 hide-until-loaded 已被移除，此处不再接管
      if (!hasClass(b, 'hide-until-loaded')) continue
      removeClass(b, 'hide-until-loaded')
      loadData()
      b.onclick = function () { openMenu() }
    }
  }
  // 延迟多次检测：正常浏览器里插件脚本会先完成初始化（自动跳过），
  // 老内核脚本失效则由兜底接管；多次重试防时序问题。
  var delays = [400, 1000, 2000, 4000]
  for (var d = 0; d < delays.length; d++) {
    (function (t) { setTimeout(fix, t) })(delays[d])
  }
  window.addEventListener('load', function () { setTimeout(fix, 400) })
})()
</script>`

let count = 0
let collapsedCount = 0
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p)
    else if (entry.name.endsWith(".html")) {
      let html = fs.readFileSync(p, "utf8")
      // 修复 1：explorer 容器默认折叠，防止旧内核下全屏白层盖住页面（幂等）
      const before = html
      html = html.replace(
        /class="explorer nav-files-container"/g,
        'class="explorer nav-files-container collapsed"'
      )
      // 修复 2：注入兜底脚本
      if (!html.includes("mobile-menu-fallback") && /<\/body>/i.test(html)) {
        html = html.replace(/<\/body>/i, fallback + "\n</body>")
        count++
      }
      if (html !== before) {
        collapsedCount++
        fs.writeFileSync(p, html)
      }
    }
  }
}

if (!fs.existsSync(publicDir)) {
  console.error("[mobile-menu-fallback] public 目录不存在:", publicDir)
  process.exit(1)
}
walk(publicDir)
console.log(`[mobile-menu-fallback ${VERSION}] 已为 ${collapsedCount} 个 HTML 默认折叠 explorer，注入 ${count} 个兜底脚本`)
