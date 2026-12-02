import os
import platform
import time

import psutil
from flask import Flask, jsonify, send_from_directory

# Si montamos /proc del anfitrión en /host/proc, psutil mide la máquina (VM de WSL2)
# y no solo el contenedor.
HOST_PROC = os.getenv("HOST_PROC")
if HOST_PROC and os.path.isdir(HOST_PROC):
    psutil.PROCFS_PATH = HOST_PROC

app = Flask(__name__, static_folder="static")


@app.route("/")
def index():
    return send_from_directory("static", "index.html")


@app.route("/api/metrics")
def metrics():
    mem = psutil.virtual_memory()
    swap = psutil.swap_memory()
    disk = psutil.disk_usage("/")
    net = psutil.net_io_counters()
    try:
        load = os.getloadavg()
    except OSError:
        load = (0, 0, 0)

    procs = []
    for p in psutil.process_iter(["pid", "name", "memory_percent", "cpu_percent"]):
        try:
            procs.append(p.info)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    procs.sort(key=lambda x: x.get("memory_percent") or 0, reverse=True)

    return jsonify({
        "sistema": platform.system() + " " + platform.release(),
        "hostname": platform.node(),
        "uptime_s": int(time.time() - psutil.boot_time()),
        "cpu": {
            "porcentaje": psutil.cpu_percent(interval=0.4),
            "nucleos": psutil.cpu_count(),
            "por_nucleo": psutil.cpu_percent(percpu=True),
            "carga": load,
        },
        "memoria": {"total": mem.total, "usada": mem.used, "porcentaje": mem.percent},
        "swap": {"total": swap.total, "usada": swap.used, "porcentaje": swap.percent},
        "disco": {"total": disk.total, "usado": disk.used, "porcentaje": disk.percent},
        "red": {"enviados": net.bytes_sent, "recibidos": net.bytes_recv},
        "procesos": procs[:8],
    })


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
