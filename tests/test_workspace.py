"""Workspace contracts. All write tests use disposable directories."""

import json
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase, skipUnless
from unittest.mock import patch

from tools import bundle, project
from tools.build.compiler import apply_patch
from tools.exporters.wechat import exporter, preview
from tools.naming import editor_root, ignored


class WorkspaceTests(TestCase):
    def test_source_package(self):
        files = dict(bundle.sources())
        for name in project.SOURCE_FILES:
            self.assertIn(name, files)
        for folder in project.SOURCE_DIRS:
            if folder in ("games", "examples") and not (project.ROOT / folder).exists():
                continue
            self.assertTrue(any(name.startswith(folder + "/") for name in files))
        self.assertEqual(
            {name for name in files if name.startswith("thirdpart/")},
            {"thirdpart/README.md", "thirdpart/dependencies.json", "thirdpart/requirements.txt"},
        )
        self.assertIn("LICENSE", files)
        self.assertIn("setup.cmd", files)
        self.assertIn("docs/images/tower_windows.png", files)
        self.assertIn("docs/images/tower_android.png", files)
        self.assertIn("framework/templates/starter/game.json", files)
        self.assertIn("framework/platforms/wechat/event_targets.js", files)
        self.assertIn("tools/exporters/wechat/preview.py", files)
        for name in files:
            self.assertNotIn(name.split("/")[0], ("artifacts", "data", "engine", "platform", "templates"))
            self.assertFalse(ignored(Path(name)))
            self.assertNotIn(Path(name).suffix.lower(), bundle.BANNED)
            self.assertNotIn(Path(name).name, ("project.private.config.json", "export_credentials.cfg"))

    @skipUnless(os.name == "nt", "Windows setup script")
    def test_setup_checks_arguments_before_installing(self):
        with TemporaryDirectory() as temp:
            folder = Path(temp) / "project with spaces"
            folder.mkdir()
            shutil.copyfile(project.ROOT / "setup.cmd", folder / "setup.cmd")
            for option, status in (("--help", 0), ("--unknown", 2), ("--core extra", 2)):
                result = subprocess.run(
                    ["cmd.exe", "/d", "/c", "setup.cmd", *option.split()],
                    cwd=folder,
                    capture_output=True,
                    timeout=10,
                )
                self.assertEqual(result.returncode, status)
                self.assertIn(b"--core", result.stdout + result.stderr)
            self.assertFalse((folder / "thirdpart").exists())

    def test_compiler_patch_inside_a_git_checkout(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            subprocess.run(["git", "init", "-q", root], check=True)
            snapshot = root / "cache" / "snapshot"
            (snapshot / "compiler").mkdir(parents=True)
            source = snapshot / "compiler/main.lin"
            source.write_bytes(b"original\n")
            diff = root / "compiler.patch"
            diff.write_bytes(
                b"diff --git a/compiler/main.lin b/compiler/main.lin\n"
                b"--- a/compiler/main.lin\n+++ b/compiler/main.lin\n"
                b"@@ -1 +1 @@\n-original\n+patched\n"
            )
            apply_patch(snapshot, diff)
            self.assertEqual(source.read_text(), "patched\n")
            self.assertFalse((root / "compiler").exists())

    def test_editor_copies_are_excluded_at_exact_paths(self):
        for group, name in (("games", "demo"), ("games", "godot"), ("examples", "tower")):
            base = Path(group) / name / "godot"
            self.assertEqual(editor_root(base / "main.gd"), base)
            for item in project.GENERATED_DIRS:
                self.assertTrue(ignored(base / item / "generated.gd"))
            self.assertFalse(ignored(base / "addons/other/icon.svg"))
            self.assertFalse(ignored(base / "view/framework/item.gd"))
        self.assertFalse(ignored(Path("framework/fixed/godot_lin/generated/abi.lin")))

    def test_separate_examples_and_custom_games(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            games, examples = root / "games", root / "examples"
            with patch.object(project, "GAMES", games), patch.object(project, "EXAMPLES", examples):
                example = examples / "demo"
                example.mkdir(parents=True)
                (example / "game.json").write_text("{}")
                self.assertEqual(project.game_path("demo"), example)
                self.assertEqual(project.game_path("forest_run"), games / "forest_run")
                self.assertEqual(list(project.descriptors()), [example / "game.json"])
                (games / "demo").mkdir(parents=True)
                with self.assertRaisesRegex(ValueError, "Duplicate game ID"):
                    project.game_path("demo")

    def test_generated_directory_requires_ownership(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            keep = root / "framework" / "user.gd"
            keep.parent.mkdir()
            keep.write_text("local")
            with self.assertRaises(ValueError):
                project.generated(root, "framework")
            self.assertEqual(keep.read_text(), "local")
            with self.assertRaises(ValueError):
                project.generated(root, "../outside")
            dest = project.generated(root, "packages")
            self.assertTrue((dest / project.MARK).is_file())

    def test_key_storage_is_outside_build_cleanup(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            with patch.object(project, "OUT", root):
                for relative in (
                    "keys/games/demo",
                    "games/demo",
                    "games/demo/web_wasm32",
                    "dist/demo/project",
                    "devtools/wechat/demo",
                ):
                    folder = root / relative
                    folder.mkdir(parents=True, exist_ok=True)
                    with self.assertRaises(ValueError):
                        project.clean_build(folder)
                    self.assertTrue(folder.exists())


class WeChatPreviewTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        out = Path(temp.name).resolve()
        self.enterContext(patch.object(project, "OUT", out))
        projects = out / "devtools/wechat"
        self.enterContext(patch.object(project, "WECHAT_PROJECTS", projects))
        # The Node tests check the real engine. This fixture exercises filesystem behavior only.
        self.enterContext(patch.object(exporter, "verify_engine_glue"))
        self.game = SimpleNamespace(id="demo", output=out / "games/demo")
        self.dest = projects / self.game.id
        self.root = self.game.output / project.WECHAT_TARGET
        self.fixed = self.root / "packages/fixed"
        self.fixed.mkdir(parents=True)
        (self.fixed / "lin.wasm").write_bytes(b"test")
        for name in preview.SETTINGS:
            (self.fixed / name).write_text("{}")
        self.publish("one")

    def publish(self, value):
        (self.fixed / "game.js").write_text(value)
        files = exporter.fingerprints(self.fixed)
        report = {"plugin": exporter.PLUGIN_COMMIT, "files": files}
        identity = {"game": self.game.id, "build": files["lin.wasm"]}
        (self.root / "wechat_report.json").write_text(json.dumps(report))
        (self.root / "identity.json").write_text(json.dumps(identity))

    def test_preserve_settings_on_refresh_and_repeat(self):
        self.assertEqual(preview.sync(self.game), self.dest)
        for name in preview.SETTINGS:
            (self.dest / name).write_bytes(b'{"local": true}\n')
        self.publish("two")
        preview.sync(self.game)
        preview.sync(self.game)
        self.assertEqual((self.dest / "game.js").read_text(), "two")
        for name in preview.SETTINGS:
            self.assertEqual((self.dest / name).read_bytes(), b'{"local": true}\n')
            self.assertEqual((self.fixed / name).read_text(), "{}")
        self.assertEqual(set(exporter.fingerprints(self.dest)), set(exporter.fingerprints(self.fixed)))

    def test_reject_unmanaged_project(self):
        self.dest.mkdir(parents=True)
        with self.assertRaisesRegex(ValueError, "Unmanaged"):
            preview.sync(self.game)
        self.assertEqual(list(self.dest.iterdir()), [])

    def test_local_edits_are_not_overwritten(self):
        preview.sync(self.game)
        (self.dest / "game.js").write_text("my change")
        self.publish("two")
        with self.assertRaisesRegex(ValueError, "Local files"):
            preview.sync(self.game)
        self.assertEqual((self.dest / "game.js").read_text(), "my change")

    def test_unknown_export_file_rejected(self):
        preview.sync(self.game)
        (self.fixed / "extra.txt").write_text("unexpected")
        with self.assertRaisesRegex(ValueError, "export changed"):
            preview.sync(self.game)
        self.assertFalse((self.dest / "extra.txt").exists())

    def test_restore_existing_project_when_metadata_is_locked(self):
        preview.sync(self.game)
        before = exporter.fingerprints(self.dest)
        self.publish("two")
        with patch.object(Path, "replace", side_effect=PermissionError("locked")):
            with self.assertRaises(PermissionError):
                preview.sync(self.game)
        self.assertEqual(exporter.fingerprints(self.dest), before)
        preview.sync(self.game)
        self.assertEqual((self.dest / "game.js").read_text(), "two")
