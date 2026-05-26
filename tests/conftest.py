import os
from pathlib import Path


EXT_DIR = Path(__file__).resolve().parents[1]

os.environ.setdefault("LNBITS_DATA_FOLDER", str(EXT_DIR / "tests" / "data"))
