"""Check the downloaded universal CLI and the application copied from the DMG on a fresh macOS runner."""
import json
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile
import time


def verify_slices(binary):
    subprocess.run(['lipo', binary, '-verify_arch', 'arm64', 'x86_64'], check=True)


def check_worker(binary, architecture):
    request = dict(version=2, job=1, date='2030-01-02', document='main', revision=1)
    with subprocess.Popen(['arch', '-' + architecture, binary, '--demo-worker'],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as worker:
        try:
            # Closing stdin before completion simulates a parent crash.
            worker.stdin.write((json.dumps(request) + '\n').encode())
            worker.stdin.flush()
            if worker.wait(timeout=20) != 0:
                raise RuntimeError('Worker failed')
            if json.loads(worker.stdout.read()) != dict(request, sequence=2, event='completed'):
                raise RuntimeError('Unexpected worker response')
        finally:
            if worker.poll() is None:
                worker.kill()


def check_desktop(binary):
    manifest = Path.home() / 'Library/Application Support/com.medpastation.desktop/demo-v1/manifest.json'
    if manifest.exists():
        raise RuntimeError('Expected a fresh runner')
    with subprocess.Popen([binary], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as app:
        try:
            for _ in range(60):
                if app.poll() is not None:
                    raise RuntimeError('Desktop exited during startup')
                if manifest.is_file():
                    state = json.loads(manifest.read_text(encoding='utf-8'))
                    if state['selection']['documentId'] != 'main':
                        raise RuntimeError('Unexpected initial selection')
                    time.sleep(3)
                    if app.poll() is None:
                        return
                time.sleep(0.5)
            raise RuntimeError('Desktop failed to initialize the demo workspace')
        finally:
            if app.poll() is None:
                app.terminate()
                try:
                    app.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    app.kill()


def main():
    dmg, = Path.cwd().glob('medPAstation_*_universal.dmg')
    subprocess.run(['hdiutil', 'verify', dmg], check=True)
    with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP']) as temp:
        root = Path(temp)
        mount = root / 'mount'
        app = root / '演示工作站.app'
        subprocess.run(['hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg], check=True)
        try:
            subprocess.run(['ditto', mount / 'medPAstation.app', app], check=True)
        finally:
            subprocess.run(['hdiutil', 'detach', mount], check=True)
        info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
        if info['CFBundleIdentifier'] != 'com.medpastation.desktop':
            raise RuntimeError('Unexpected bundle identifier')
        desktop = app / 'Contents/MacOS' / info['CFBundleExecutable']
        subprocess.run(['tar', '-xzf', 'medPAstation-cli-macos-universal.tar.gz', '-C', root], check=True)
        cli = root / 'medPAstation-demo'
        verify_slices(cli)
        verify_slices(desktop)
        # GitHub's macos-15-intel runner cannot execute the arm64 slice.
        # lipo verifies both slices above, then run runtime checks natively.
        output = subprocess.check_output(['arch', '-x86_64', cli], text=True, timeout=20)
        if 'Running -> Interrupted' not in output:
            raise RuntimeError('Unexpected CLI output')
        check_worker(desktop, 'x86_64')
        print('x86_64 CLI and application worker passed')
        check_desktop(desktop)
        print('macOS desktop initialized the demo workspace')


if __name__ == '__main__':
    main()
