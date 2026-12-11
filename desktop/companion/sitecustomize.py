"""Inherited by upstream settings/OCR helper processes; no global Python changes."""
import os

if os.environ.get("STUDY_PET_ROOT"):
    from bootstrap import install
    install()
