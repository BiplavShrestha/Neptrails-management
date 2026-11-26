"""Install and manage the local macOS worker for the Marketing scheduler."""

import argparse
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import time


LABEL = "com.neptrails.marketing-scheduler"
PIPELINE = Path(__file__).resolve().parent
CAMPAIGNS = PIPELINE.parent / "campaigns"
LOG = CAMPAIGNS / ".scheduler" / "worker-errors.log"
TICK_COMMAND = [sys.executable, "-B", str(PIPELINE / "campaign.py"), "schedule", "tick", "--execute"]


def service_definition():
    return {
        "Label": LABEL,
        "ProgramArguments": TICK_COMMAND,
        "WorkingDirectory": str(PIPELINE.parent.parent),
        "StartInterval": 30,
        "RunAtLoad": True,
        "StandardOutPath": "/dev/null",
        "StandardErrorPath": str(LOG),
    }


def launchctl(*args, check=True):
    return subprocess.run(["/bin/launchctl", *args], check=check, capture_output=True, text=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("run", "install", "status", "uninstall"))
    args = parser.parse_args()
    if args.command == "run":
        # Use a shell with access to the project on hosts that restrict LaunchAgents.
        try:
            while True:
                subprocess.run(TICK_COMMAND, stdout=subprocess.DEVNULL, check=False)
                time.sleep(30)
        except KeyboardInterrupt:
            return 0
    if sys.platform != "darwin":
        parser.error("this worker installer requires macOS")
    domain = f"gui/{os.getuid()}"
    service = f"{domain}/{LABEL}"
    path = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
    loaded = launchctl("print", service, check=False)
    if args.command == "status":
        print(loaded.stdout.strip() or "NepTrails scheduler worker is not loaded.")
        return loaded.returncode != 0
    try:
        definition = service_definition()
        if path.exists() and plistlib.loads(path.read_bytes()) != definition:
            raise ValueError(f"A different service definition already exists at {path}")
        if args.command == "install":
            LOG.parent.mkdir(parents=True, exist_ok=True)
            path.parent.mkdir(parents=True, exist_ok=True)
            if not path.exists():
                with path.open("xb") as file:
                    plistlib.dump(definition, file)
            if loaded.returncode:
                launchctl("bootstrap", domain, str(path))
            print(f"Loaded {LABEL}. macOS checks the queue every 30 seconds while this user is logged in.")
        else:
            if not loaded.returncode:
                launchctl("bootout", service)
            path.unlink(missing_ok=True)
            print(f"Removed the {LABEL} worker.")
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"Scheduler worker: {error.stderr.strip()}\n")
    except (OSError, ValueError) as error:
        parser.exit(1, f"Scheduler worker: {error}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
