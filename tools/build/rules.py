"""Build effective per-version module sets, always diffed against the same native baseline."""

import re
import shutil
import subprocess

from tools.project import MODULES, clean_build


def collect(game, modules):
    base = {}
    deltas = {v: {} for v in game.versions[1:]}
    for item in (modules / "fixed/game_rules_base").glob("*.lin"):
        if item.stem not in MODULES:
            raise ValueError("Unknown base module: " + item.name)
        base[item.stem] = item
    if not base:
        raise ValueError("Provide at least one baseline Lin module")
    for file in (modules / "hot").rglob("*.lin"):
        name = file.parent.name
        if (
            name not in base
            or not re.fullmatch(r"v[0-9]{4,10}", file.stem)
            or int(file.stem[1:]) not in deltas
        ):
            raise ValueError("A patch needs a corresponding baseline and declared version: " + str(file))
        version = int(file.stem[1:])
        if name in deltas[version]:
            raise ValueError("Duplicate patch source")
        deltas[version][name] = file
    # Version N contains the latest replacement of EACH module, including changes made before N.
    current = dict(base)
    result = {0: dict(base)}
    for version, changes in deltas.items():
        current.update(changes)
        result[version] = dict(current)
    return result


def changed(base, current):
    return sorted(name for name, f in current.items() if f.read_bytes() != base[name].read_bytes())


def install_sources(mapping, folder):
    folder.mkdir(exist_ok=True, parents=True)
    for module, file in mapping.items():
        shutil.copyfile(file, folder / (module.removeprefix("game_") + ".lin"))


def compile_patches(game, target, work, compiler, versions, packages=None):
    root = game.target(target)
    hot = clean_build((packages or game.packages(target)) / "hot")
    candidate = work.parent / "candidate"
    records = {}
    previous = None
    for version, sources in versions.items():
        changes = changed(versions[0], sources)
        if not changes:
            records[version] = dict(patch=0, modules=[], functions=0)
            continue
        if previous is not None and not changed(versions[previous], sources):
            records[version] = dict(records[previous])
            continue
        clean_build(candidate)
        shutil.copytree(work, candidate, dirs_exist_ok=True, ignore=shutil.ignore_patterns(".lin"))
        install_sources(sources, candidate / "rules")
        output = hot / f"v{version:04d}" / "game.lbc"
        output.parent.mkdir(parents=True, exist_ok=True)
        result = subprocess.run(
            [
                compiler,
                "patch",
                "--baseline",
                root / "game.linmeta",
                "--patch-id",
                str(version),
                "-o",
                output,
            ],
            cwd=candidate,
            text=True,
            encoding="utf8",
            errors="replace",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        print(result.stdout.strip())
        count = re.search(r"\((\d+) funcs?,", result.stdout)
        if result.returncode or not count or int(count[1]) < 1 or not output.is_file():
            raise RuntimeError("Lin patch generation failed for " + str(version))
        records[version] = dict(patch=version, modules=changes, functions=int(count[1]))
        previous = version
    return records


# Only the public, numeric, pure-function interface needs a Web dispatch wrapper.
# Each actual implementation is compiled as a separate Lin dependency. No text rewriting of bodies.
SIGNATURE = re.compile(r"^\s*pub\s+fun\s+(\w+)\s*\(([^()]*)\)\s*->\s*(\w+)\s*\{", re.M)
SCALAR = {"I32", "I64", "U32", "U64", "Bool", "F32", "F64"}


def interface(mapping):
    result = {}
    for module, file in mapping.items():
        text = file.read_text(encoding="utf8")
        matches = SIGNATURE.findall(text)
        if len(matches) != len(re.findall(r"^\s*pub\s+fun\b", text, re.M)):
            raise ValueError("Use simple typed functions for bundled Web profiles: " + module)
        for name, params, ret in matches:
            args = []
            if params.strip():
                for item in params.split(","):
                    arg, ty = [s.strip() for s in item.split(":")]
                    if ty not in SCALAR or not arg.isidentifier():
                        raise ValueError("Unsupported profile argument: " + item)
                    args.append((arg, ty))
            if ret not in SCALAR or name in result or name == "SelectProfile":
                raise ValueError("Incompatible public rules function: " + name)
            result[name] = (args, ret)
    return result


def bundle(work, versions):
    rules = work / "rules"
    api = interface(versions[0])
    imports, deps = [], []
    for version, sources in versions.items():
        if interface(sources) != api:
            raise ValueError(f"Web profile {version} changed a rules signature")
        alias = f"profile{version}"
        folder = work / "profiles" / alias
        install_sources(sources, folder)
        (folder / "lin.toml").write_text(f'[package]\nname = "{alias}"\nversion = "0.1.0"\nentry = "."\n')
        imports.append("import " + alias)
        deps.append(f'{alias} = {{ path = "../profiles/{alias}" }}')
    # Lin resolves transitive path dependencies from the root manifest.
    with (work / "lin.toml").open("a", encoding="utf8") as manifest:
        manifest.write("\n" + "\n".join(line.replace("../profiles/", "./profiles/") for line in deps) + "\n")
    (rules / "lin.toml").write_text(
        '[package]\nname = "rules"\nversion = "0.1.0"\nentry = "."\n\n'
        "[dependencies]\n" + "\n".join(deps) + "\n"
    )
    valid = " || ".join(f"id == {v}" for v in versions)
    lines = [
        "@file:Unsafe",
        *imports,
        "unsafe var activeProfile: I64 = 0",
        "pub fun SelectProfile(id: I64) -> Bool {",
        f"    if !({valid}) {{ return false }}",
        "    activeProfile = id",
        "    true",
        "}",
    ]
    for name, (args, ret) in api.items():
        params = ", ".join(n + ": " + t for n, t in args)
        call = name + "(" + ", ".join(n for n, _ in args) + ")"
        lines.append(f"pub fun {name}({params}) -> {ret} {{")
        for v in list(versions)[1:]:
            lines.append(f"    if activeProfile == {v} {{ return profile{v}.{call} }}")
        lines += ["    profile0." + call, "}"]
    (rules / "profiles.lin").write_text("\n".join(lines) + "\n")
    (work / "src/_profiles.lin").write_text(
        "import rules\nfun SelectPreset(id: I64) -> Bool { rules.SelectProfile(id) }\n"
    )
    return {
        v: dict(patch=0, functions=0, modules=changed(versions[0], sources))
        for v, sources in versions.items()
    }
