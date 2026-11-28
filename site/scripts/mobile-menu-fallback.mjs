// 构建后处理：向所有 HTML 注入移动端菜单兜底脚本（纯 ES5）。
// 背景：explorer 插件的内联脚本使用了 ?? / ?. 等新语法，微信内置浏览器等
// 老内核解析失败导致整段脚本不执行，汉堡菜单按钮（hide-until-loaded）
// 永远不会显示。本脚本注入的兜底代码在检测到插件脚本失效时接管菜单开关。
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
      b.onclick = function () {
        var ex = findUp(this, 'explorer')
        if (!ex) return
        if (hasClass(ex, 'collapsed')) {
          removeClass(ex, 'collapsed')
          removeClass(document.documentElement, 'mobile-no-scroll')
        } else {
          addClass(ex, 'collapsed')
          addClass(document.documentElement, 'mobile-no-scroll')
        }
      }
    }
  }
  // 延迟执行：现代浏览器里插件脚本会先完成初始化，此处自动跳过
  setTimeout(fix, 400)
  window.addEventListener('load', function () { setTimeout(fix, 400) })
})()
</script>`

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
