"""Start Aide 2 on this computer: python -m aide

Usually started by the launcher (python -m aide.launch, the Start-menu shortcut), which runs it in the
background with --log so there's no window to keep open.
"""
import argparse
import logging
import sys

import uvicorn

from .api import create_app
from .config import Settings


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Run the Aide 2 server.")
    ap.add_argument("--log", help="write everything to this file instead of the window (for background runs)")
    args = ap.parse_args(argv)
    if args.log:
        # Background runs (pythonw) have no window; send output, errors included, to the log file.
        f = open(args.log, "a", encoding="utf-8", buffering=1)  # noqa: SIM115 - open for the life of the process
        sys.stdout = sys.stderr = f
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s",
                        stream=sys.stderr, force=True)
    settings = Settings.from_env()
    # 127.0.0.1 only: nothing else on the network can reach Aide (phones come in through Tailscale on this laptop).
    uvicorn.run(create_app(settings), host="127.0.0.1", port=settings.port)


if __name__ == "__main__":
    main()
