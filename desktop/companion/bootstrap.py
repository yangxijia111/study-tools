"""Study Tools adapter for the unmodified dsh-pet-indesktop source tree."""
from __future__ import annotations

import base64
import ctypes
import json
import os
from pathlib import Path
import sys

INSTALLED = False


def configure_fonts():
    from PySide6.QtGui import QFontDatabase, QFont
    from PySide6.QtWidgets import QApplication
    font = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/msyh.ttc"
    if font.is_file():
        QFontDatabase.addApplicationFont(str(font))
        QFont.insertSubstitution("Segoe UI", "Microsoft YaHei")
        QApplication.instance().setFont(QFont("Microsoft YaHei", 10))


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(path)


def protect(value, decrypt=False):
    """Windows DPAPI; ciphertext stays in the workspace instead of Credential Manager."""
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]

    buffer = ctypes.create_string_buffer(value)
    source = Blob(len(value), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    output = Blob()
    method = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not method(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)):
        raise OSError("Windows 无法保护桌宠凭据。")
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.windll.kernel32.LocalFree(output.data)


def install():
    global INSTALLED
    if INSTALLED or not os.environ.get("STUDY_PET_ROOT"):
        return
    INSTALLED = True
    root = Path(os.environ["STUDY_PET_ROOT"]).resolve()
    data = Path(os.environ["STUDY_PET_DATA"]).resolve()
    data.relative_to(root)
    data.mkdir(parents=True, exist_ok=True)

    # Python filesystem writes and registry mutations are bounded even when a
    # future upstream optional feature attempts to use a global default path.
    def audit(event, args):
        if event.startswith("winreg.") and event.split(".")[-1] in {
            "CreateKey", "DeleteKey", "DeleteValue", "SetValue", "SetValueEx", "LoadKey", "SaveKey"
        }:
            raise PermissionError("Study Tools 桌宠不修改系统注册表。")
        targets = []
        if event == "open" and isinstance(args[0], (str, bytes, os.PathLike)):
            if args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
                targets = [args[0]]
        elif event in {"os.mkdir", "os.remove", "os.rmdir", "os.chmod", "os.utime"}:
            targets = [args[0]]
        elif event in {"os.rename", "os.link", "os.symlink"}:
            targets = args[:2]
        for target in targets:
            if isinstance(target, (str, bytes, os.PathLike)):
                candidate = Path(os.fsdecode(target)).resolve()
                if not candidate.is_relative_to(root):
                    raise PermissionError("桌宠只允许写入 Study_Tools 工作目录：" + str(candidate))

    sys.addaudithook(audit)
    from pet import config, catalog, autostart

    config.APP_DIR_NAME = data.name
    config._default_base = lambda: data.parent
    catalog._data_character_dirs = lambda _name: [data / "characters"]
    catalog.characters_dir = lambda: data / "characters"
    catalog.characters_gif_dir = lambda: data / "characters_gif"
    catalog.DEFAULT_CHARACTER = "agnes"
    catalog.CHARACTERS = ("agnes",)
    catalog.CANVAS_W = catalog.CANVAS_H = 1254
    catalog.DEFAULT_SCALE = .21

    # These helpers otherwise tidy unrelated user configuration during startup.
    autostart.cleanup_stale_entries = lambda: 0
    autostart.is_enabled = lambda: False
    autostart.set_enabled = lambda _value: False
    autostart.enable = autostart.disable = lambda: False

    original_defaults = config.Config._initial_data

    def defaults():
        value = original_defaults()
        value.update({"character": "agnes", "scale": .21, "no_move": True,
                      "self_talk_enabled": True, "self_talk_min_interval": 45.0,
                      "self_talk_max_interval": 90.0, "self_talk_image_chance": 0,
                      "self_talk_duration_seconds": 7.0, "click_show_self_talk": True,
                      "click_sound_enabled": False,
                      "self_talk_texts": ["我在这里陪你，慢慢来就好。", "先完成眼前这一小步吧。",
                                          "今天也在认真努力呢，记得喝口水。", "遇到卡住的地方，可以叫我一起想想。",
                                          "看一眼远处，让眼睛休息一下吧。"],
                      "character_aliases": {"agnes": "Agnes"},
                      "autostart_wanted": False, "harness_autostart": False})
        return value

    config.Config._initial_data = staticmethod(defaults)
    art = data / "characters/agnes/videos"
    art.mkdir(parents=True, exist_ok=True)
    source = root / "desktop/ui/assets/agnes/agnes-hd.png"
    if not source.is_file():
        source = Path(os.environ.get("STUDY_PET_ART", ""))
    static_art = art / "idle.png"
    if source.is_file() and not static_art.exists():
        static_art.write_bytes(source.read_bytes())

    # Native animation folders remain intact: supplying a WebM/GIF switches
    # back to the upstream media library; the PNG is only an idle fallback.
    from PySide6.QtCore import QObject, Signal
    from PySide6.QtGui import QImage, QPixmap
    from pet import library

    class StaticClip(QObject):
        frameChanged = Signal(int)
        finished = Signal()
        errorOccurred = Signal(str)

        def __init__(self, path, parent=None):
            super().__init__(parent)
            self.path = path
            self.image = QImage(str(path))
            if self.image.isNull():
                raise ValueError("Agnes 静态图片无法读取。")
            self.playback_speed = 1.0

        def currentImage(self): return self.image
        def currentPixmap(self): return QPixmap.fromImage(self.image)
        def frameCount(self): return 1
        def currentFrameNumber(self): return 0
        def currentTimeSeconds(self): return 0.0
        def duration(self): return 60.0
        def start(self): self.frameChanged.emit(0)
        def stop(self): pass
        def pause(self): pass
        def resume(self): pass
        def warm_meta(self): pass
        def warm_first_frame(self): pass
        def set_playback_speed(self, speed): self.playback_speed = float(speed)
        def jumpToFrame(self, _index): return True

    original_load = library.MovieLibrary._load_all
    original_movie = library.MovieLibrary.movie

    def load(lib):
        png = lib._asset_dir / "idle.png"
        videos = list(lib._asset_dir.rglob("*.webm")) + list(lib._asset_dir.rglob("*.gif"))
        if png.is_file() and not videos:
            lib.media_type = "static"
            lib._manifest = {catalog.IDLE: "idle.png"}
            lib._paths = {catalog.IDLE: png}
            lib.folder_map = {catalog.IDLE: "idle"}
            lib.folder_files = {"idle": [catalog.IDLE]}
        else:
            original_load(lib)

    def movie(lib, name, **kwargs):
        source = lib._paths.get(name)
        if source and source.suffix.lower() == ".png":
            if name not in lib._movies:
                lib._movies[name] = StaticClip(source, lib)
            return lib._movies[name]
        return original_movie(lib, name, **kwargs)

    library.MovieLibrary._load_all = load
    library.MovieLibrary.movie = movie

    from pet.chat import models

    class WorkspaceSecrets:
        def __init__(self, service_name="dsh-pet-standalone"):
            self.service_name = service_name
            self.path = data / "credentials.dpapi.json"

        @property
        def available(self): return sys.platform == "win32"

        def get(self, ref):
            if not ref or not self.path.exists(): return ""
            values = json.loads(self.path.read_text(encoding="utf-8"))
            value = values.get(self.service_name + ":" + ref)
            return protect(base64.b64decode(value), True).decode() if value else ""

        def set(self, ref, value):
            if not ref or not self.available: return False
            values = json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else {}
            values[self.service_name + ":" + ref] = base64.b64encode(protect(value.encode())).decode()
            atomic_json(self.path, values)
            return True

    models.SecretStore = WorkspaceSecrets
    import keyring
    keyring.get_password = lambda service, name: WorkspaceSecrets(service).get(name)

    def save_password(service, name, value):
        if not WorkspaceSecrets(service).set(name, value):
            raise RuntimeError("桌宠凭据保存失败。")

    def delete_password(service, name):
        store = WorkspaceSecrets(service)
        if store.path.exists():
            values = json.loads(store.path.read_text(encoding="utf-8"))
            values.pop(service + ":" + name, None)
            atomic_json(store.path, values)

    keyring.set_password = save_password
    keyring.delete_password = delete_password
    from pet import __main__ as entry
    original_settings = entry._exec_settings

    def settings(*args, **kwargs):
        configure_fonts()
        return original_settings(*args, **kwargs)

    entry._exec_settings = settings
    # Seed only a new profile. Existing preferences and sessions stay authoritative.
    if not (data / "config.json").exists():
        from pet import features
        initial = defaults()
        initial["feature_activation"] = {"version": 1, "enabled": list(features.FEATURES)}
        atomic_json(data / "config.json", initial)


def main():
    if not os.environ.get("STUDY_PET_ROOT"):
        root = Path(sys.executable).resolve().parents[3] if getattr(sys, "frozen", False) else Path(__file__).resolve().parents[2]
        os.environ["STUDY_PET_ROOT"] = str(root)
        os.environ["STUDY_PET_DATA"] = str(root / ".study-tools-data/desktop-pet")
        if getattr(sys, "frozen", False):
            os.environ["STUDY_PET_ART"] = str(root / "resources/app/desktop/ui/assets/agnes/agnes-hd.png")
        else:
            upstream = root / "vendor/dsh-pet-indesktop"
            sys.path.insert(0, str(upstream))
            os.environ["PYTHONPATH"] = os.pathsep.join([str(Path(__file__).parent), str(upstream)])
        temporary = root / ".study-tools-data/desktop-pet/tmp"
        temporary.mkdir(parents=True, exist_ok=True)
        for key in ("TEMP", "TMP", "TMPDIR"):
            os.environ[key] = str(temporary)
    install()
    if "--ocr-worker" in sys.argv:
        from pet.__main__ import _run_ocr_worker
        return _run_ocr_worker()
    if "--settings" in sys.argv:
        from pet.__main__ import _run_settings
        return _run_settings()
    from pet import app
    app._cleanup_stale_runtime_dirs = lambda: None
    original_start = app.AppShell.start

    def start(controller):
        configure_fonts()
        original_start(controller)
        from control import attach
        attach(controller)

    app.AppShell.start = start
    return app.main()


if __name__ == "__main__":
    sys.exit(main())
