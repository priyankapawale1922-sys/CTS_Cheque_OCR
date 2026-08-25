"""
app/native_libs.py
-------------------
The os.add_dll_directory() calls Paddle needs on Windows, in ONE place.

This used to sit at the top of main.py, which was fine while everything ran
in a single process. It no longer is: each OCR worker is now its own
process (see app/process_pool.py), spawned fresh by Python, and a spawned
child does NOT run main.py — it imports app/ocr_worker.py instead. So the
DLL directories have to be addable from either entry point, which is why
they live here.

MUST be called before `paddleocr` is imported, in EVERY process that
imports it. After the import it has no effect.

The two directories that actually matter are derived from the running
interpreter rather than hard-coded, so this keeps working if the venv or
the Python install ever moves:

    sys.base_prefix                          the CPython install (python3*.dll)
    sys.prefix/Lib/site-packages/paddle/libs Paddle's bundled native libs

EXTRA_DLL_DIRS below is for anything else a particular machine needs. Any
directory that doesn't exist is skipped rather than raising — a missing
optional path should not stop the service from starting.
"""

import logging
import os
import sys
from pathlib import Path

logger = logging.getLogger("ocr-native-libs")

# Machine-specific additions. Deliberately EMPTY so this file is portable —
# it must not contain a path that exists only on one developer's machine.
#
# If a particular machine needs an extra native-library directory, set the
# environment variable OCR_EXTRA_DLL_DIRS to a ';'-separated list of paths
# rather than editing this file:
#
#     Windows :  set OCR_EXTRA_DLL_DIRS=D:\some\bin;D:\other\bin
#     Linux   :  export OCR_EXTRA_DLL_DIRS=/opt/some/lib
#
# Anything listed that does not exist is skipped, not an error.
EXTRA_DLL_DIRS: list[str] = []

# add_dll_directory() returns a handle that REMOVES the directory again when
# it is garbage-collected. Holding them here for the life of the process is
# what keeps the directories on the search path.
_HANDLES: list = []


def _candidates() -> list[Path]:
    paths = [
        Path(sys.base_prefix),
        Path(sys.prefix) / "Lib" / "site-packages" / "paddle" / "libs",
    ]
    env = os.environ.get("OCR_EXTRA_DLL_DIRS", "")
    paths.extend(Path(p) for p in env.split(";") if p.strip())
    paths.extend(Path(p) for p in EXTRA_DLL_DIRS)
    return paths


def add_dll_directories() -> list[str]:
    """
    Idempotent — safe to call from both main.py and a worker's import.
    Returns the directories actually added, for logging.
    """
    if _HANDLES:
        return [str(p) for p in _candidates() if p.is_dir()]

    if not hasattr(os, "add_dll_directory"):  # non-Windows: nothing to do
        return []

    added: list[str] = []
    for path in _candidates():
        if not path.is_dir():
            continue
        try:
            _HANDLES.append(os.add_dll_directory(str(path)))
            added.append(str(path))
        except OSError as e:
            logger.warning(f"Could not add DLL directory {path}: {e}")
    return added
