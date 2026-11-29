# -*- coding: utf-8 -*-
"""扫描各分类目录的词条数量，更新 首页 index.md 门户卡片上的篇数与全库总数。

双击 update_index_counts.bat（如有）或运行 python update_index_counts.py 即可。
脚本以门户卡片 <a ... class="internal portal-card"> ... </a> 块为匹配单元，
按 href 中指出的目录名重算卡片 meta 文案，并更新「全库共 N 篇词条」统计行。
页面其余文字保持不变。
"""
import os
import re
import sys

VAULT = os.path.dirname(os.path.abspath(__file__))
TARGET = os.path.join(VAULT, "index.md")

# 首页门户卡片涉及的目录（按卡片出现顺序）；"相关书籍"按书目计数
FOLDER_LABELS = {
    "认识套淋": "篇词条",
    "诊断与分型": "篇词条",
    "检查与报告": "篇词条",
    "治疗认知": "篇词条",
    "指南与方案": "篇词条",
    "药物认知": "篇词条",
    "生活与照护": "篇词条",
    "常见问题": "篇词条",
    "术语与名词": "篇词条",
    "相关书籍": "本书目",
}

TOTAL_ANCHOR = "目录篇数以各分类索引为准"


def count_entries(folder):
    """统计目录下的 .md 文件数，不含 index.md。"""
    d = os.path.join(VAULT, folder)
    if not os.path.isdir(d):
        return 0
    return len([f for f in os.listdir(d) if f.endswith(".md") and f != "index.md"])


def main():
    page = open(TARGET, "r", encoding="utf-8").read()

    def replace_card(m):
        href = m.group("href")
        folder = href.strip("./").strip("/")
        if folder not in FOLDER_LABELS:
            return m.group(0)
        n = count_entries(folder)
        label = FOLDER_LABELS[folder]
        new_meta = f'<span class="portal-card-meta">{n} {label} →</span>'
        return re.sub(r'<span class="portal-card-meta">.*?</span>', new_meta, m.group(0), count=1, flags=re.S)

    pattern = re.compile(
        r'<a href="(?P<href>\./[^"]+/)" class="internal portal-card">.*?</a>', re.S)
    page, n_cards = pattern.subn(replace_card, page)

    # 全库统计行
    entry_total = sum(count_entries(f) for f, label in FOLDER_LABELS.items() if label == "篇词条")
    book_total = count_entries("相关书籍")
    m = re.search(r'^(.*' + TOTAL_ANCHOR + r'.*)$', page, re.M)
    if m:
        page = page[:m.start()] + \
            f"全库共 **{entry_total}** 篇词条（另有「相关书籍」收录 {book_total} 本书目），目录篇数以各分类索引为准，包含标记为“待补充”的词条。" + \
            "需要了解本库的由来和维护方式，请看[[关于本库]]。\n" + page[m.end():]
    else:
        print(f"警告：未找到统计行锚点「{TOTAL_ANCHOR}」，全库总数未更新。")

    with open(TARGET, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)

    print(f"完成：更新 {n_cards} 张门户卡片篇数；全库共 {entry_total} 篇词条、相关书籍 {book_total} 本，已写回 index.md")
    for folder in FOLDER_LABELS:
        print(f"  - {folder}: {count_entries(folder)}")


if __name__ == "__main__":
    main()
