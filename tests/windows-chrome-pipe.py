"""Bridge Chrome's inherited CDP pipe handles to Node on Windows."""

import msvcrt
import os
import subprocess
import sys
import threading

chrome_read, parent_write = os.pipe()
parent_read, chrome_write = os.pipe()
handles = [msvcrt.get_osfhandle(descriptor) for descriptor in (chrome_read, chrome_write)]
for handle in handles:
    os.set_handle_inheritable(handle, True)

startup = subprocess.STARTUPINFO()
startup.lpAttributeList = {"handle_list": handles}
process = subprocess.Popen(
    [sys.argv[1], *sys.argv[2:], "--remote-debugging-io-pipes=" + ",".join(map(str, handles))],
    stdin=subprocess.DEVNULL,
    stdout=sys.stderr,
    stderr=sys.stderr,
    startupinfo=startup,
    close_fds=True,
)
os.close(chrome_read)
os.close(chrome_write)


def forward(source, destination):
    try:
        while block := source.read(65536):
            destination.write(block)
            destination.flush()
    except (BrokenPipeError, OSError):
        pass
    finally:
        destination.close()


with os.fdopen(parent_read, "rb", buffering=0) as chrome_output:
    chrome_input = os.fdopen(parent_write, "wb")
    threading.Thread(target=forward, args=(sys.stdin.buffer.raw, chrome_input), daemon=True).start()
    try:
        forward(chrome_output, sys.stdout.buffer)
    finally:
        if process.poll() is None:
            process.terminate()
        process.wait(timeout=10)

