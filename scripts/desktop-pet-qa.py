"""Exercise the real Qt application in an isolated, offscreen profile."""
import os
from pathlib import Path
import time
import traceback

from bootstrap import install, atomic_json, configure_fonts

install()
from PySide6.QtCore import QTimer
from PySide6.QtTest import QTest
from pet import app

output = Path(os.environ["STUDY_PET_DATA"])
results = []
exit_code = 1


def check(name, callback):
    value = callback()
    assert value is not False, name
    results.append({"name": name, "ok": True, "detail": value})
    print("PASS", name, flush=True)


def require(value):
    assert value
    return True


def exercise(controller):
    global exit_code
    shell = controller._overlay_shell
    try:
        check("Agnes 高清静态图和系统托盘加载", lambda: require(
            shell.sprite.library.media_type == "static" and shell.tray.isVisible()
            and shell.sprite.library.movie(shell.sprite.library.names()[0]).currentImage().width() >= 1000))
        check("碎碎念定时器运行", lambda: require(shell._self_talk_timer.isActive()))
        check("原项目碎碎念触发", lambda: require(shell._show_random_self_talk()))
        QTest.qWait(80)
        bubbles = [w for w in controller.app.topLevelWidgets() if w.isVisible() and "Bubble" in type(w).__name__]
        check("气泡实际可见", lambda: require(bubbles))
        for index, bubble in enumerate(bubbles):
            bubble.grab().save(str(output / ("bubble-" + str(index) + ".png")))
        shell.overlay.grab(shell.sprite.rect().adjusted(-10, -10, 10, 10)).save(str(output / "agnes.png"))

        menu = shell._tray_menu
        def labels(target):
            value = []
            for action in target.actions():
                value.append(action.text())
                if action.menu(): value.extend(labels(action.menu()))
            return value
        menu_labels = labels(menu)
        check("原项目托盘完整菜单", lambda: require(len(menu_labels) >= 10))
        atomic_json(output / "menu.json", menu_labels)

        from pet.modern_settings_dialog import ModernSettingsDialog
        settings = ModernSettingsDialog(controller.instance.config, parent=None, standalone=True, include_ai=True)
        settings.show()
        QTest.qWait(100)
        check("完整设置窗口实际构造", lambda: require(settings.isVisible()))
        settings.grab().save(str(output / "settings.png"))
        settings.self_talk_check.setChecked(True)
        settings.min_spin.setValue(50)
        settings.max_spin.setValue(80)
        settings.texts_edit.setPlainText("这是验证用的一句碎碎念。\n这是第二句。")
        check("自定义台词与频率通过原设置保存", lambda: require(settings._write_config()))
        controller.instance.config.reload()
        check("碎碎念偏好落盘并可重读", lambda: require(
            controller.instance.config.get("self_talk_texts") == ["这是验证用的一句碎碎念。", "这是第二句。"]
            and controller.instance.config.get("self_talk_min_interval") == 50))
        settings._saved_via_button = True
        settings.accept()

        controller.instance.open_modern_chat()
        QTest.qWait(80)
        chat = [w for w in controller.app.topLevelWidgets() if w.isVisible() and "Chat" in type(w).__name__]
        check("原项目 AI 对话界面可打开", lambda: require(chat))
        chat[0].grab().save(str(output / "chat.png"))
        controller.open_todo_panel()
        QTest.qWait(80)
        todo = [w for w in controller.app.topLevelWidgets() if w.isVisible() and "Todo" in type(w).__name__]
        check("原项目待办面板可打开", lambda: require(todo))
        todo[0].grab().save(str(output / "todo.png"))

        from pet.chat.models import SecretStore
        secrets = SecretStore("StudyTools-QA")
        check("凭据经工作区 DPAPI 加密保存", lambda: require(secrets.set("fixture", "local-fixture-value")))
        check("凭据可解密且文件不含明文", lambda: require(
            secrets.get("fixture") == "local-fixture-value"
            and "local-fixture-value" not in (output / "credentials.dpapi.json").read_text()))
        blocked = False
        # The write is refused by the audit hook before the OS opens the file.
        try:
            (Path(os.environ["STUDY_PET_ROOT"]).parent / "study-pet-must-not-create.tmp").write_text("blocked")
        except PermissionError:
            blocked = True
        check("工作区之外写入被拒绝", lambda: require(blocked))
        check("开机自启无注册表副作用", lambda: require(app.autostart_mod.set_enabled(True) is False))
        check("功能模块按完整集合激活", lambda: require(len(controller.config.get("feature_activation")["enabled"]) >= 14))
        exit_code = 0
    except Exception as error:
        results.append({"ok": False, "error": str(error), "trace": traceback.format_exc()})
        print(traceback.format_exc(), flush=True)
    finally:
        atomic_json(output / "results.json", {"results": results, "qtPlatform": "offscreen", "finished": time.time()})
        controller.app.quit()


original_start = app.AppShell.start


def start(controller):
    configure_fonts()
    original_start(controller)
    QTimer.singleShot(150, lambda: exercise(controller))


app.AppShell.start = start
app._cleanup_stale_runtime_dirs = lambda: None
app._show_startup_error = lambda _title, message: (_ for _ in ()).throw(RuntimeError(message))
app.main()
raise SystemExit(exit_code)
