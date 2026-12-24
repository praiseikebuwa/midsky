import bpy
import http.server
import json
import queue
import threading

_cmd_queue = queue.Queue()


class _BridgeHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(
                json.dumps(
                    {
                        "ok": True,
                        "blenderVersion": bpy.app.version_string,
                        "objectCount": len(bpy.data.objects),
                    }
                ).encode("utf-8")
            )
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path != "/exec":
            self.send_response(404)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 262144:
            self.send_response(400)
            self.end_headers()
            return
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        script = body.get("script", "")
        done = threading.Event()
        result_box = {}
        _cmd_queue.put((script, done, result_box))
        done.wait(timeout=30.0)
        self.send_response(200 if result_box.get("ok") else 500)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result_box).encode("utf-8"))

    def log_message(self, format, *args):
        return


def _drain_queue():
    while not _cmd_queue.empty():
        script, done, result_box = _cmd_queue.get()
        try:
            exec(compile(script, "<midsky_live>", "exec"), {"bpy": bpy})
            result_box["ok"] = True
            result_box["objectCount"] = len(bpy.data.objects)
        except Exception as exc:
            result_box["ok"] = False
            result_box["error"] = str(exc)
        finally:
            done.set()
    return 0.1


def register():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 9444), _BridgeHandler)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    bpy.app.timers.register(_drain_queue, persistent=True)


if __name__ == "__main__":
    register()
