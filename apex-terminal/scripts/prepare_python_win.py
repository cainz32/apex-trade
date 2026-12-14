"""Monta build/python: Python 3.14 (PY_VERSION muda; o Linux usa 3.12, mais estavel no Wine) para Windows x64 (pacote oficial do NuGet) com os pacotes
do conector instalados (wheels win_amd64). Funciona em Linux e Windows (so usa a biblioteca padrao + pip).
Uso: python scripts/prepare_python_win.py
"""
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

PY_VERSION = os.environ.get("PY_VERSION", "3.14.10")
PACKAGES = ["fastapi>=0.115,<1", "uvicorn>=0.34,<1", "websockets>=13", "MetaTrader5>=5.0.45",
            "python-dotenv>=1.0,<2", "colorama", "tzdata"]
root = Path(__file__).resolve().parents[1]
target = root / "build" / "python"

with tempfile.TemporaryDirectory() as tmp:
    nupkg = Path(tmp) / "python.nupkg"
    url = f"https://api.nuget.org/v3-flatcontainer/python/{PY_VERSION}/python.{PY_VERSION}.nupkg"
    print("baixando", url)
    urllib.request.urlretrieve(url, nupkg)
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    with zipfile.ZipFile(nupkg) as archive:
        for info in archive.infolist():
            name = info.filename.replace("\\", "/")
            if not name.startswith("tools/") or name.endswith("/"):
                continue
            dest = target / name[len("tools/"):]
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as src, open(dest, "wb") as out:
                shutil.copyfileobj(src, out)

site = target / "Lib" / "site-packages"
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--disable-pip-version-check", "--target", str(site),
                "--platform", "win_amd64", "--python-version", PY_VERSION.rsplit(".", 1)[0], "--implementation", "cp",
                "--only-binary=:all:", "--upgrade", *PACKAGES], check=True)
for extra in ("include", "libs", "Lib/site-packages/bin"):
    shutil.rmtree(target / extra, ignore_errors=True)
for cache in list(target.rglob("__pycache__")):
    shutil.rmtree(cache, ignore_errors=True)

dll = "python" + "".join(PY_VERSION.split(".")[:2]) + ".dll"
required = ["python.exe", dll, "Lib/os.py", "Lib/encodings/__init__.py",
            "Lib/site-packages/fastapi/__init__.py", "Lib/site-packages/uvicorn/__init__.py",
            "Lib/site-packages/MetaTrader5/__init__.py", "Lib/site-packages/numpy/__init__.py"]
missing = [item for item in required if not (target / item).exists()]
if missing:
    sys.exit(f"build/python incompleto, faltando: {missing}")
size = sum(f.stat().st_size for f in target.rglob("*") if f.is_file()) / 1e6
print(f"build/python pronto: {size:.0f} MB")
