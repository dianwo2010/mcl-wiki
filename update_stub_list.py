# -*- coding: utf-8 -*-
"""扫描知识库中所有带「待补充」标签的词条，更新 待补充词条.md 的列表。

双击 update_stub_list.bat 即可运行。脚本以「## 说明」标题为界，
自动重写其上方的统计行与分组列表，页面其余文字保持不变。
"""
import os
import re
import sys

VAULT = os.path.dirname(os.path.abspath(__file__))
TARGET = os.path.join(VAULT, "待补充词条.md")

# 目录显示顺序（未列出的目录排在后面，按名称排序）
FOLDER_ORDER = [
    "认识套淋", "诊断与分型", "检查与报告", "治疗认知", "指南与方案", "药物认知",
    "生活与照护", "常见问题", "术语与名词", "相关书籍",
]

# 列表区域的上界锚点（info callout 行尾）与下界锚点（「## 说明」标题）
ANCHOR_TAIL = "[tags/待补充](/tags/待补充)。"
ANCHOR_BOTTOM = "## 说明"


def read_text(path):
    for enc in ("utf-8", "utf-8-sig", "gbk"):
        try:
            with open(path, "r", encoding=enc) as f:
                return f.read()
        except UnicodeDecodeError:
            continue
    return None


def has_stub_tag(text):
    """检查 frontmatter 的 tags 区块里是否有 待补充 标签。"""
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    if not m:
        return False
    fm = m.group(1)
    tm = re.search(r"^tags:\s*\n((?:\s+-\s+.+\n?)+)", fm, re.M)
    if tm:
        for line in tm.group(1).splitlines():
            tag = line.split("-", 1)[1].strip().strip("\"'")
            if tag == "待补充":
                return True
    # 行内写法 tags: [a, b, 待补充]
    tm2 = re.search(r"^tags:\s*\[(.+)\]", fm, re.M)
    if tm2 and "待补充" in [t.strip().strip("\"'") for t in tm2.group(1).split(",")]:
        return True
    return False


def get_title(text, fallback):
    m = re.search(r'^title:\s*(.+?)\s*$', text, re.M)
    if m:
        return m.group(1).strip().strip("\"'")
    return fallback


def collect():
    groups = {}
    for root, dirs, files in os.walk(VAULT):
        dirs[:] = [d for d in dirs if d not in (".obsidian", ".workbuddy", ".git", "quartz", "site")]
        for fn in files:
            if not fn.endswith(".md") or fn == "待补充词条.md":
                continue
            path = os.path.join(root, fn)
            rel = os.path.relpath(path, VAULT)
            text = read_text(path)
            if text is None or not has_stub_tag(text):
                continue
            folder = os.path.dirname(rel)
            folder = "" if folder == "." else folder.replace("\\", "/")
            title = get_title(text, os.path.splitext(fn)[0])
            link = rel[:-3].replace("\\", "/")
            groups.setdefault(folder, []).append((link, title))
    return groups


def build_list(groups):
    total = sum(len(v) for v in groups.values())
    lines = [f"共 **{total}** 篇词条待补充（由 update_stub_list.bat 运行时自动生成）。", ""]
    ordered = [f for f in FOLDER_ORDER if f in groups]
    rest = sorted(f for f in groups if f not in ordered)
    for folder in ordered + rest:
        items = sorted(groups[folder], key=lambda x: x[1])
        label = folder if folder else "根目录"
        lines.append(f"## {label}（{len(items)} 篇）")
        lines.append("")
        for link, title in items:
            lines.append(f"- [[{link}|{title}]]")
        lines.append("")
    return "\n".join(lines)


def main():
    page = read_text(TARGET)
    if page is None:
        print("错误：找不到 待补充词条.md。")
        sys.exit(1)
    i = page.find(ANCHOR_TAIL)
    if i == -1:
        print(f"错误：页面中找不到锚点文字：{ANCHOR_TAIL}")
        sys.exit(1)
    line_end = page.index("\n", i)
    m = page.find(ANCHOR_BOTTOM)
    if m == -1 or m < i:
        print(f"错误：页面中找不到「{ANCHOR_BOTTOM}」标题。")
        sys.exit(1)
    groups = collect()
    new_list = build_list(groups)
    page = page[:line_end + 1] + "\n" + new_list + "\n" + page[m:]
    with open(TARGET, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    total = sum(len(v) for v in groups.values())
    print(f"完成：共发现 {total} 篇待补充词条，已更新 待补充词条.md")
    for folder in sorted(groups):
        print(f"  - {folder or '根目录'}: {len(groups[folder])} 篇")


if __name__ == "__main__":
    main()
