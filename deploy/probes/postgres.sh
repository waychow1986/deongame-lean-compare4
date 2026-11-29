#!/usr/bin/env bash
# 依赖 postgres 的探测脚本（由平台在隔离环境中执行；只用 bash 与 python3 标准库）。
# 读取 AIDH_DEP_POSTGRES_ADDRESS / _DATABASE / _USERNAME / _PASSWORD，
# 以 PostgreSQL 协议（明文连接，支持 SCRAM-SHA-256、MD5、明文口令认证）登录并执行 SELECT 1，
# 把结果写入 $AIDH_PROBE_RESULT。本依赖没有声明约束，results 为空数组；过程说明写到 stderr，不含口令。
set -uo pipefail

: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT is required}"

timeout 30 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, struct, sys

out_path = os.environ["AIDH_PROBE_RESULT"]
result = {"reachable": False, "authenticated": False, "results": []}

def write(evidence):
    print("probe: " + evidence, file=sys.stderr)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)

addr = os.environ.get("AIDH_DEP_POSTGRES_ADDRESS", "")
db = os.environ.get("AIDH_DEP_POSTGRES_DATABASE", "")
user = os.environ.get("AIDH_DEP_POSTGRES_USERNAME", "")
password = os.environ.get("AIDH_DEP_POSTGRES_PASSWORD", "")

if ":" not in addr or not db or not user:
    write("missing ADDRESS/DATABASE/USERNAME")
    raise SystemExit(0)

host, port = addr.rsplit(":", 1)

def recv_exact(s, n):
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("connection closed by server")
        buf += chunk
    return buf

def read_msg(s):
    t = recv_exact(s, 1)
    (ln,) = struct.unpack("!I", recv_exact(s, 4))
    return t, recv_exact(s, ln - 4)

def send(s, t, payload):
    s.sendall(t + struct.pack("!I", len(payload) + 4) + payload)

def error_fields(payload):
    fields = {}
    for part in payload.split(b"\x00"):
        if part:
            fields[chr(part[0])] = part[1:].decode("utf-8", "replace")
    return fields

try:
    s = socket.create_connection((host, int(port)), timeout=10)
except Exception as e:  # noqa: BLE001
    write("connect failed: %s" % type(e).__name__)
    raise SystemExit(0)

result["reachable"] = True
try:
    params = b"user\x00" + user.encode() + b"\x00database\x00" + db.encode() + b"\x00\x00"
    startup = struct.pack("!I", 196608) + params
    s.sendall(struct.pack("!I", len(startup) + 4) + startup)

    scram = None
    while True:
        t, p = read_msg(s)
        if t == b"E":
            f = error_fields(p)
            write("server error %s: %s" % (f.get("C", "?"), f.get("M", "")[:200]))
            raise SystemExit(0)
        if t != b"R":
            continue
        (code,) = struct.unpack("!I", p[:4])
        if code == 0:
            break
        if code == 3:
            send(s, b"p", password.encode() + b"\x00")
        elif code == 5:
            salt = p[4:8]
            inner = hashlib.md5(password.encode() + user.encode()).hexdigest().encode()
            send(s, b"p", b"md5" + hashlib.md5(inner + salt).hexdigest().encode() + b"\x00")
        elif code == 10:
            mechs = [m for m in p[4:].split(b"\x00") if m]
            if b"SCRAM-SHA-256" not in mechs:
                write("unsupported SASL mechanisms")
                raise SystemExit(0)
            nonce = base64.b64encode(os.urandom(18)).decode()
            bare = "n=,r=" + nonce
            first = ("n,," + bare).encode()
            send(s, b"p", b"SCRAM-SHA-256\x00" + struct.pack("!I", len(first)) + first)
            scram = {"nonce": nonce, "bare": bare}
        elif code == 11 and scram is not None:
            server_first = p[4:].decode()
            attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
            if not attrs["r"].startswith(scram["nonce"]):
                write("SCRAM nonce mismatch")
                raise SystemExit(0)
            salted = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(attrs["s"]), int(attrs["i"]))
            client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
            stored_key = hashlib.sha256(client_key).digest()
            without_proof = "c=biws,r=" + attrs["r"]
            auth_msg = ",".join([scram["bare"], server_first, without_proof]).encode()
            sig = hmac.new(stored_key, auth_msg, hashlib.sha256).digest()
            proof = bytes(a ^ b for a, b in zip(client_key, sig))
            send(s, b"p", (without_proof + ",p=" + base64.b64encode(proof).decode()).encode())
        elif code == 12:
            pass
        else:
            write("unsupported authentication method code %d" % code)
            raise SystemExit(0)

    result["authenticated"] = True
    while True:
        t, p = read_msg(s)
        if t == b"Z":
            break
        if t == b"E":
            f = error_fields(p)
            write("authenticated; server error %s" % f.get("C", "?"))
            raise SystemExit(0)

    send(s, b"Q", b"SELECT 1\x00")
    ok = False
    while True:
        t, p = read_msg(s)
        if t == b"C":
            ok = True
        if t == b"E":
            f = error_fields(p)
            write("authenticated; SELECT 1 failed %s" % f.get("C", "?"))
            raise SystemExit(0)
        if t == b"Z":
            break
    send(s, b"X", b"")
    write("authenticated as configured user; SELECT 1 %s" % ("ok" if ok else "no result"))
except SystemExit:
    raise
except Exception as e:  # noqa: BLE001
    write("protocol error: %s" % type(e).__name__)
finally:
    try:
        s.close()
    except Exception:  # noqa: BLE001
        pass
PY
if [ ! -s "$AIDH_PROBE_RESULT" ]; then
  echo '{"reachable": false, "authenticated": false, "results": []}' > "$AIDH_PROBE_RESULT"
fi
exit 0
