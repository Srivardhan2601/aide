"""Start Aide 2 on this computer: python -m aide"""
import logging

import uvicorn

from .api import create_app
from .config import Settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

if __name__ == "__main__":
    settings = Settings.from_env()
    # 127.0.0.1 only: nothing else on the network can reach Aide (phones come in phase 3, through Tailscale).
    uvicorn.run(create_app(settings), host="127.0.0.1", port=settings.port)
