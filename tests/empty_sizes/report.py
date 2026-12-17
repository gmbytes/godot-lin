"""Render human-readable local size measurements. Run after measure.py."""

import hashlib
import json
from datetime import date

from tests.empty_sizes import HERE


def render(base=HERE):
    measured = date.fromtimestamp((base / "measurements.json").stat().st_mtime)
    data = json.loads((base / "measurements.json").read_bytes())
    names = [
        "Windows x86_64",
        "Linux x86_64",
        "macOS ARM64",
        "Android ARM64",
        "Android x86_64",
        "Web 标准",
        "Web 精简 2D",
        "微信小游戏",
    ]
    units = {"zip": "ZIP", "apk": "单架构 APK", "brotli_11": "Brotli 11", "raw": "本地工程"}

    def mib(n):
        return f"{n / 2**20:.3f}"

    out = [
        "# 各平台空包体积实测",
        "",
        f"{measured} · Godot 4.8 Standard · Lin 0.11.0 · Release · 1 MiB = 1,048,576 B · 1 KiB = 1,024 B",
        "",
        "两组均使用相同引擎、架构、分辨率和平台模板。对照组只有一个空节点。框架组启动 Lin、Godot.Lin 和框架服务，读取一次初始状态，内置一个最小规则及配置、资源校验和签名文件。无示例场景、游戏美术、音乐、字体及 LBC 补丁。微信保留加载器和插件自带资源。",
        "",
        "## 按平台常用交付方式比较",
        "",
        "| 目标 | 统计方式 | 空场景 MiB | 含框架 MiB | 框架增量 KiB | 含框架字节数 |",
        "|---|---|---:|---:|---:|---:|",
    ]
    rows = []
    for t, n in zip(data, names):
        info = data[t]
        m = info["comparison"]
        a = info["bare"]
        b = info["lin"]
        for v in [a, b]:
            p = base.parent / v["archive_path"]
            assert hashlib.sha256(p.read_bytes()).hexdigest() == v["archive_sha256"]
        out.append(
            f"| {n} | {units[m]} | {mib(a[m])} | **{mib(b[m])}** | {(b[m] - a[m]) / 1024:,.2f} | {b[m]:,} |"
        )
        rows.append(
            "| "
            + n
            + " | "
            + " | ".join(mib(b[k]) if k in b else "—" for k in ["raw", "zip", "apk", "gzip_9", "brotli_11"])
            + " |"
        )
    ios = data["ios_aarch64"]["library_only"]
    w = data["wechat_wasm32"]["lin"]
    assert w["raw"] == w["main"] + w["engine"] + w["subpacks"]
    out += [
        "",
        "iOS ARM64 缺少完整 IPA。当前仅生成 Lin 静态库 libgame.a（"
        + f"{ios:,} B，{ios / 1024:.2f} KiB"
        + "），未计入 Godot 引擎或最终链接与签名。",
        "",
        "## 含框架版本明细（MiB）",
        "",
        "| 平台 | 原始文件合计 | ZIP | APK | 分文件 Gzip 9 | 分文件 Brotli 11 |",
        "|---|---:|---:|---:|---:|---:|",
        *rows,
        "",
        "## 统计范围",
        "",
        "- Windows 与 Linux 统计可运行目录中的引擎、PCK 和 Lin 动态库，压缩为 Deflate 6 的 ZIP，不额外添加说明文档。已在 Windows 和 WSL 进行无界面启动检查。",
        "- macOS 使用同版本标准引擎模板导出 ARM64 单架构的未签名应用。已检查主程序架构、PCK、Lin 动态库和 ZIP 校验，未在 Mac 上运行。",
        "- Android 统计本地测试签名后的单架构 APK，不含 .idsig、调试符号和外部文档。两组均无自定义图标。原始列为 APK 内各文件未压缩大小之和，不代表设备安装占用。已验证签名和 ABI。本次只量包体，未安装这个空项目。",
        "- Web 采用单线程 WASM，逐文件离线压缩并验证可解压。传输大小取决于服务器和实际请求，统计包含非首帧文件。两个版本均在 Chrome 完成框架启动及首帧检查。",
        f"- 微信主包 {w['main']:,} B（{w['main'] / 1024:.2f} KiB），引擎分包 {w['engine']:,} B（{mib(w['engine'])} MiB），其他分包 {w['subpacks']} B。工程中 Godot WASM 已用 Brotli 压缩。微信导出包完成 Node 和 Chrome 验证。表内数字是本地目录文件大小，审核和下载以微信实际构建为准。",
        "- 增量按同平台两份未舍入的数据求差，涵盖 Lin 运行时、绑定、框架、启动脚本和打包差异。不同平台间应按相同口径比较。",
        "",
        "按文件字节数、SHA-256 和归档路径见 [measurements.json](measurements.json)。复测命令见源码的 tests/empty_sizes/。测试项目位于 [authored/empty_probe](authored/empty_probe/)，独立于工作区 games 目录。",
    ]
    (base / "report.md").write_text(chr(10).join(out) + chr(10), encoding="utf8")
    print(*out[9:17], sep=chr(10))


if __name__ == "__main__":
    render()
