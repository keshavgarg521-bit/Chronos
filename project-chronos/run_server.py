import argparse
import asyncio
import os
import sys

import uvicorn
from uvicorn.config import Config
from uvicorn.server import Server
from dotenv import load_dotenv


# Load .env file if present
load_dotenv()

# Ensure stdout can encode any Unicode (avoid Windows cp1252 charmap errors
# when the console/pipe doesn't support characters like emoji).
try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

os.environ.setdefault("PYTHONIOENCODING", "utf-8")


def suppress_winerror64(loop: asyncio.AbstractEventLoop) -> None:
    """Ignore Windows Proactor WinError 64 ('network name no longer available')
    accept-loop task exceptions so a single client disconnect can't wedge the
    HTTP accept loop."""
    def handler(loop, context):
        exc = context.get("exception")
        if isinstance(exc, OSError) and getattr(exc, "winerror", None) == 64:
            return
        loop.default_exception_handler(context)

    try:
        loop.set_exception_handler(handler)
    except Exception:
        pass


def main():
    parser = argparse.ArgumentParser(description="Project Chronos API Server")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--reload", action="store_true")
    parser.add_argument("--no-replay", action="store_true",
                        help="Disable automatic background replay")
    parser.add_argument("--speed", type=int, default=3,
                        help="Replay speed multiplier")
    args = parser.parse_args()

    if args.no_replay:
        os.environ["CHRONOS_AUTO_REPLAY"] = "false"
    os.environ.setdefault("CHRONOS_SPEED", str(args.speed))

    print(f"Project Chronos - ICU Early Warning System")
    print(f"   API:       http://localhost:{args.port}/api/v1")
    print(f"   Docs:      http://localhost:{args.port}/docs")
    print(f"   WebSocket: ws://localhost:{args.port}/ws")
    print(f"   Speed:     {args.speed}x")
    print(f"   Replay:    {'AUTO' if not args.no_replay else 'MANUAL'}")
    print()

    # On Windows, force a SelectorEventLoop and respect it. Uvicorn's
    # `loop="asyncio"` factory ignores the event-loop policy and always
    # returns ProactorEventLoop on win32, whose accept loop raises
    # WinError 64 on client disconnects and can wedge HTTP accepts.
    # Running the server manually inside our own SelectorEventLoop avoids
    # that entire class of errors.
    if os.name == "nt":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    suppress_winerror64(loop)

    config = Config(
        "app.api.main:app",
        host=args.host,
        port=args.port,
        reload=args.reload,
    )
    server = Server(config=config)

    try:
        loop.run_until_complete(server.serve(sockets=None))
    finally:
        try:
            server.lifespan.shutdown() if getattr(server, "lifespan", None) else None
        except Exception:
            pass
        loop.close()


if __name__ == "__main__":
    main()
