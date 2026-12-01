"""Executa l'entrypoint i la prova Chromium del Pas 5.1 amb una biblioteca indicada."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path)
    parser.add_argument("label")
    parser.add_argument("--checkout", type=Path, default=root)
    parser.add_argument("--output", type=Path, default=root/"docs/evidencies/pas5.1")
    parser.add_argument("--test", default="stellar_integrity.browser.mjs")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as profile:
        env = dict(os.environ, TERRALAB_DATA_ROOT=str(args.library.resolve()),
                   PYTHONPATH=str((args.checkout/"backend/src").resolve()),
                   TERRALAB_STATE_ROOT=str(Path(profile) / "state"),
                   PYTHONUTF8="1", TERRALAB3D_NO_BROWSER="1")
        log = Path(profile)/"servidor.log"
        with log.open("wb") as stream:
            process = subprocess.Popen([sys.executable,"-u","-m","terralab3d"],cwd=args.checkout,
                                       env=env,stdout=stream,stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic()+120
                while time.monotonic()<deadline:
                    match = re.search(r"a punt a (http://127\.0\.0\.1:\d+)",log.read_text(encoding="utf8",errors="replace"))
                    if match:
                        break
                    if process.poll() is not None:
                        raise RuntimeError(log.read_text(encoding="utf8",errors="replace")[-2000:])
                    time.sleep(.15)
                else:
                    raise TimeoutError("L'entrypoint no ha publicat l'URL")
                url = match[1]
                env.update(TERRALAB_VIIRS_TEST_URL=url,TERRALAB_NAV_TEST_URL=url)
                subprocess.run(["node",str(root/"frontend/src/tests"/args.test),url,args.label,str(args.output.resolve())],
                               cwd=root,env=env,check=True,timeout=600)
            finally:
                process.terminate()
                process.wait(timeout=30)


if __name__ == "__main__":
    main()
