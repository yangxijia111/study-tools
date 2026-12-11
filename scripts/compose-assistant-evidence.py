"""Compose actual Electron view screenshots; no UI content is redrawn."""
from pathlib import Path
import argparse
from PIL import Image

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('report_directory')
args = parser.parse_args()
directory = (root / args.report_directory).resolve()
if not directory.is_relative_to(root):
    raise ValueError('Evidence output must stay in this workspace')
frame = Image.open(directory / 'workbench-frame.png').convert('RGB')
lesson = Image.open(directory / 'learning-live-page.png').convert('RGB')
assistant = Image.open(directory / 'assistant-live-answer.png').convert('RGB')
top = frame.height - lesson.height
assert lesson.width + assistant.width == frame.width
assert lesson.height == assistant.height
frame.paste(lesson, (0, top))
frame.paste(assistant, (lesson.width, top))
frame.save(directory / 'workbench-with-assistant.png')
print('Saved screenshot composite:', directory / 'workbench-with-assistant.png')
