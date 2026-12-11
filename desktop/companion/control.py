"""Workspace file commands, observed by Qt events instead of an idle polling loop."""
import json
import os
from pathlib import Path
import time

from PySide6.QtCore import QFileSystemWatcher, QTimer

from bootstrap import atomic_json


def attach(controller):
    data = Path(os.environ["STUDY_PET_DATA"]).resolve()
    commands = data / "commands"
    commands.mkdir(exist_ok=True)
    shell = controller._overlay_shell

    def status():
        sprite = shell.sprite
        return {"pid": os.getpid(), "character": sprite.library.character_id,
                "media": sprite.library.media_type, "clips": sprite.library.names(),
                "selfTalk": bool(controller.instance.config.get("self_talk_enabled")),
                "selfTalkTimerActive": shell._self_talk_timer.isActive(),
                "visible": bool(sprite.visible), "trayVisible": shell.tray.isVisible(),
                "dataDirectory": str(data), "readyAt": time.time()}

    def execute(value):
        action = value.get("action")
        if action == "status": return status()
        if action == "talk":
            shown = shell._show_random_self_talk()
            return {"shown": bool(shown)}
        if action == "chat":
            controller.instance.open_modern_chat()
            return {"opened": True}
        if action == "settings":
            controller.instance.open_modern_settings(initial_page=value.get("page") or None)
            return {"opened": True}
        if action == "quit":
            QTimer.singleShot(100, controller.request_app_quit)
            return {"quitting": True}
        if action == "snapshot":
            directory = data / "evidence"
            directory.mkdir(exist_ok=True)
            rect = shell.sprite.rect().adjusted(-20, -140, 20, 20)
            path = directory / "desktop-pet.png"
            shell.overlay.grab(rect).save(str(path))
            windows = []
            for index, widget in enumerate(controller.app.topLevelWidgets()):
                if widget.isVisible() and widget is not shell.overlay:
                    target = directory / ("window-" + str(index) + ".png")
                    widget.grab().save(str(target))
                    windows.append({"class": type(widget).__name__, "path": str(target), "title": widget.windowTitle()})
            return {"path": str(path), "windows": windows, **status()}
        raise ValueError("不支持的桌宠命令。")

    def drain(_path=None):
        for request in sorted(commands.glob("*.json")):
            if request.stat().st_size > 8192:
                request.unlink()
                continue
            try:
                value = json.loads(request.read_text(encoding="utf-8"))
                result = {"ok": True, "result": execute(value)}
            except Exception as error:
                result = {"ok": False, "error": str(error)}
            atomic_json(request.with_suffix(".reply"), result)
            request.unlink()

    watcher = QFileSystemWatcher([str(commands)], controller.app)
    watcher.directoryChanged.connect(drain)
    controller._study_command_watcher = watcher
    atomic_json(data / "runtime.json", status())
    QTimer.singleShot(0, drain)
    controller.app.aboutToQuit.connect(lambda: (data / "runtime.json").unlink(missing_ok=True))
