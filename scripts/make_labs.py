"""'학습' 탭의 실습 문제(파일 + 문제 + 정답 해시)를 만든다. 표준 라이브러리와 git만 쓴다.

    python scripts/make_labs.py

- 분석할 파일은 cloud/site/public/labs/ 에 쓴다(대시보드가 /labs/<이름>으로 내려 준다. 사이트 앞에 Cloudflare Access가 있다).
- 문제 정의는 data/private/trend/labs.json 에 쓴다. 정답은 평문이 아니라 해시로만 들어간다(채점은 cloud/src/learn.js의 labHash와 같은 식).
- 정답 평문은 이 파일에만 있다. 파일을 만든 뒤 verify()가 "만든 파일을 다시 분석해서" 같은 답이 나오는지 확인한다.
모든 이름·주소·키는 지어낸 것이다(.example/.test 도메인, 문서용 IP 대역).
"""
import datetime as dt
import hashlib
import io
import json
import os
import random
import shutil
import sqlite3
import struct
import subprocess
import tempfile
import unicodedata
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "cloud" / "site" / "public" / "labs"
DEF = ROOT / "data" / "private" / "trend" / "labs.json"
KST = dt.timezone(dt.timedelta(hours=9))
ZIP_DATE = (2026, 11, 12, 9, 0, 0)


def norm(answer):
    """채점용 정규화: 전각→반각, 소문자, 공백 제거. cloud/src/learn.js의 normAnswer와 같아야 한다."""
    return "".join(unicodedata.normalize("NFKC", answer).lower().split())


def lab_hash(lab_id, q, answer):
    return hashlib.sha256(f"hub-lab:{lab_id}:{q}:{norm(answer)}".encode("utf-8")).hexdigest()


def filetime(when):
    """datetime → Windows FILETIME(1601-01-01 UTC부터 100ns 단위)."""
    return (int(when.timestamp()) + 11644473600) * 10_000_000 + when.microsecond * 10


def zip_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files:
            info = zipfile.ZipInfo(name, ZIP_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, data)
    return buf.getvalue()


# ───────────────────────── lab1: 파일 시그니처 ─────────────────────────
PNG_AT = 0x3A00
LAB1_NAME = "meeting_2026-11-03.txt"
LAB1_TIME = "21:30"


def png_bytes():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\x00" + bytes([40 * x % 256, 30 * y % 256, 120]) * 1 * 8 for y in range(8) for x in [y])
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def make_lab1():
    rng = random.Random(20261112)
    blob = bytearray(rng.randbytes(0x10000))
    for sig in (b"\x89PNG", b"PK\x03\x04", b"PK\x05\x06", b"PK\x01\x02"):  # 우연히 생긴 시그니처는 지운다
        while (i := blob.find(sig)) >= 0:
            blob[i] ^= 0xFF
    png = png_bytes()
    blob[PNG_AT:PNG_AT + len(png)] = png
    note = (f"약속 메모\n장소: 대전역 3번 출구\n시각: {LAB1_TIME}\n"
            "가져올 것: 외장 디스크, 계약서 사본\n" + "이 줄은 압축이 되도록 넣은 채움 글이에요.\n" * 6).encode("utf-8")
    data = bytes(blob) + zip_bytes([(LAB1_NAME, note)])  # ZIP은 맨 끝에 둔다(오프셋부터 끝까지 자르면 그대로 풀린다)
    (OUT / "lab1_evidence.bin").write_bytes(data)
    return data


def verify_lab1(data):
    assert data.count(b"\x89PNG\r\n\x1a\n") == 1 and data.find(b"\x89PNG\r\n\x1a\n") == PNG_AT
    assert data.count(b"PK\x03\x04") == 1
    start = data.find(b"PK\x03\x04")
    with zipfile.ZipFile(io.BytesIO(data[start:])) as z:
        assert z.namelist() == [LAB1_NAME]
        assert f"시각: {LAB1_TIME}" in z.read(LAB1_NAME).decode("utf-8")
    with zipfile.ZipFile(io.BytesIO(data)) as z:  # 통째로 열어도(7-Zip처럼) 풀려야 한다
        assert z.namelist() == [LAB1_NAME]


# ───────────────────────── lab2: 해시와 무결성 ─────────────────────────
def make_lab2():
    rng = random.Random(4120)
    photo = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00" + rng.randbytes(3000) + b"\xff\xd9"
    log_orig = "date,from,to,amount\n2026-10-28,k-office,vendor-a,1500000\n2026-10-29,k-office,vendor-b,320000\n2026-10-30,k-office,vendor-a,2750000\n"
    log_now = log_orig.replace("2750000", "275000")
    files = {
        "evidence/chat_export.txt": "[2026-10-30 22:14] A: 내일 그 파일 지워 둘게\n[2026-10-30 22:15] B: 로그는?\n".encode("utf-8"),
        "evidence/disk_notes.txt": "수집: 2026-11-02 10:20, 쓰기방지 장치 사용, 담당 2명 입회\n".encode("utf-8"),
        "evidence/photo_0412.jpg": photo,
        "evidence/scan_final.jpg": photo,  # 이름만 다른 같은 파일
        "evidence/transfer_log.csv": log_now.encode("utf-8"),
    }
    at_acquisition = dict(files)
    at_acquisition["evidence/transfer_log.csv"] = log_orig.encode("utf-8")
    sums = "".join(f"{hashlib.sha256(v).hexdigest()}  {k.split('/')[-1]}\n" for k, v in at_acquisition.items())
    data = zip_bytes([*files.items(), ("sha256sums_at_acquisition.txt", sums.encode("utf-8"))])
    (OUT / "lab2_case.zip").write_bytes(data)
    return data, hashlib.sha256(files["evidence/transfer_log.csv"]).hexdigest()[:8]


def verify_lab2(data, prefix):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        want = dict(reversed(l.split("  ")) for l in z.read("sha256sums_at_acquisition.txt").decode().splitlines())
        now = {n.split("/")[-1]: hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.startswith("evidence/")}
    changed = [n for n in now if now[n] != want[n]]
    assert changed == ["transfer_log.csv"] and now["transfer_log.csv"][:8] == prefix
    same = sorted(n for n in now if list(now.values()).count(now[n]) > 1)
    assert same == ["photo_0412.jpg", "scan_final.jpg"]


# ───────────────────────── lab3: FILETIME ─────────────────────────
LAB3_A = dt.datetime(2026, 10, 19, 14, 2, 13, 482133, KST)
LAB3_B = dt.datetime(2021, 3, 8, 9, 0, 0, 0, KST)
hexle = lambda n: " ".join(f"{b:02X}" for b in struct.pack("<Q", n))


def verify_lab3():
    for when in (LAB3_A, LAB3_B):
        raw = bytes.fromhex(hexle(filetime(when)))
        ticks = struct.unpack("<Q", raw)[0]
        back = dt.datetime(1601, 1, 1, tzinfo=dt.timezone.utc) + dt.timedelta(microseconds=ticks // 10)
        assert back.astimezone(KST) == when
    assert filetime(LAB3_B) % 10_000_000 == 0 and filetime(LAB3_A) % 10_000_000 != 0


# ───────────────────────── lab4: 브라우저 히스토리 ─────────────────────────
webkit = lambda when: (int(when.timestamp()) + 11644473600) * 1_000_000
LAB4_TERMS = ["퇴사 전 자료 백업", "대용량 파일 전송 무료", "usb 사용 기록 삭제 방법"]
LAB4_FIRST = dt.datetime(2026, 11, 3, 21, 47, 12, tzinfo=KST)


def make_lab4():
    path = OUT / "lab4_History"
    path.unlink(missing_ok=True)
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE urls(id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL,
            typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);
        CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER,
            transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL);
        CREATE TABLE keyword_search_terms(keyword_id INTEGER NOT NULL, url_id INTEGER NOT NULL, term LONGVARCHAR NOT NULL,
            normalized_term LONGVARCHAR NOT NULL);
    """)
    day = lambda h, m, s=0, d=3: dt.datetime(2026, 11, d, h, m, s, tzinfo=KST)
    pages = [  # (url, 제목, [방문 시각...], 검색어)
        ("https://portal.school.example/", "학교 포털", [day(9, 5), day(13, 40), day(9, 2, d=4)], None),
        ("https://mail.school.example/inbox", "메일", [day(9, 8), day(17, 30)], None),
        ("https://news.example/it/1182", "IT 뉴스", [day(12, 21)], None),
        ("https://search.example/search?q=%ED%87%B4%EC%82%AC", "검색", [day(20, 58)], LAB4_TERMS[0]),
        ("https://search.example/search?q=%EB%8C%80%EC%9A%A9%EB%9F%89", "검색", [day(21, 41)], LAB4_TERMS[1]),
        ("https://filedrop.example/upload", "FileDrop - 파일 보내기", [LAB4_FIRST, day(21, 55, 40), day(22, 9, 3)], None),
        ("https://filedrop.example/done?id=8841", "FileDrop - 전송 완료", [day(22, 16)], None),
        ("https://search.example/search?q=usb", "검색", [day(22, 31, 50)], LAB4_TERMS[2]),
        ("https://blog.example/post/usb-history", "USB 연결 기록은 어디에 남나", [day(22, 33)], None),
        ("https://video.example/watch?v=ab12", "동영상", [day(23, 10)], None),
    ]
    vid = 0
    for uid, (url, title, times, term) in enumerate(pages, 1):
        db.execute("INSERT INTO urls VALUES(?,?,?,?,?,?,0)", (uid, url, title, len(times), 0, webkit(max(times))))
        for t in times:
            vid += 1
            db.execute("INSERT INTO visits VALUES(?,?,?,?,?,?,?)", (vid, uid, webkit(t), 0, 805306368, 0, 30_000_000))
        if term:
            db.execute("INSERT INTO keyword_search_terms VALUES(2,?,?,?)", (uid, term, term.lower()))
    db.commit()
    db.close()


def verify_lab4():
    db = sqlite3.connect(OUT / "lab4_History")
    last = db.execute("SELECT k.term FROM keyword_search_terms k JOIN visits v ON v.url = k.url_id ORDER BY v.visit_time DESC LIMIT 1").fetchone()[0]
    assert last == LAB4_TERMS[2]
    first, count = db.execute("SELECT datetime(MIN(v.visit_time)/1000000-11644473600,'unixepoch','+9 hours'), u.visit_count "
                              "FROM visits v JOIN urls u ON u.id = v.url WHERE u.url = 'https://filedrop.example/upload'").fetchone()
    assert first == "2026-11-03 21:47:12" and count == 3
    db.close()


# ───────────────────────── lab5: pcap ─────────────────────────
VICTIM, DNS, SERVER = "192.168.10.23", "192.168.10.1", "203.0.113.77"
LAB5_FILE, LAB5_HOST, LAB5_C2 = "invoice_1112.exe", "dl.cargo-track.test", "c2.cargo-track.test"
MAC = {VICTIM: bytes.fromhex("001c42aabb23"), "gw": bytes.fromhex("3c5ab4010203")}
ip4 = lambda s: bytes(int(x) for x in s.split("."))


def csum(data):
    if len(data) % 2:
        data += b"\x00"
    total = sum(struct.unpack(f">{len(data) // 2}H", data))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return ~total & 0xFFFF


def ip_packet(src, dst, proto, payload, ident):
    head = struct.pack(">BBHHHBBH4s4s", 0x45, 0, 20 + len(payload), ident, 0x4000, 64, proto, 0, ip4(src), ip4(dst))
    head = head[:10] + struct.pack(">H", csum(head)) + head[12:]
    eth = (MAC["gw"] if src == VICTIM else MAC[VICTIM]) + (MAC[VICTIM] if src == VICTIM else MAC["gw"]) + b"\x08\x00"
    return eth + head + payload


def udp(src, sport, dst, dport, data):
    seg = struct.pack(">HHHH", sport, dport, 8 + len(data), 0) + data
    pseudo = ip4(src) + ip4(dst) + struct.pack(">BBH", 0, 17, len(seg))
    return seg[:6] + struct.pack(">H", csum(pseudo + seg) or 0xFFFF) + seg[8:]


def tcp(src, sport, dst, dport, seq, ack, flags, data=b""):
    seg = struct.pack(">HHIIBBHHH", sport, dport, seq, ack, 5 << 4, flags, 64240, 0, 0) + data
    pseudo = ip4(src) + ip4(dst) + struct.pack(">BBH", 0, 6, len(seg))
    return seg[:16] + struct.pack(">H", csum(pseudo + seg)) + seg[18:]


def qname(name):
    return b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\x00"


def dns_query(txid, name):
    return struct.pack(">HHHHHH", txid, 0x0100, 1, 0, 0, 0) + qname(name) + struct.pack(">HH", 1, 1)


def dns_answer(txid, name, addr):
    return (struct.pack(">HHHHHH", txid, 0x8180, 1, 1, 0, 0) + qname(name) + struct.pack(">HH", 1, 1)
            + b"\xc0\x0c" + struct.pack(">HHIH", 1, 1, 300, 4) + ip4(addr))


def make_lab5():
    t0 = dt.datetime(2026, 11, 5, 13, 20, 0, tzinfo=KST).timestamp()
    packets, ident = [], [100]

    def add(at, src, dst, proto, payload):
        ident[0] += 1
        packets.append((t0 + at, ip_packet(src, dst, proto, payload, ident[0])))

    def lookup(at, txid, sport, name, addr):
        add(at, VICTIM, DNS, 17, udp(VICTIM, sport, DNS, 53, dns_query(txid, name)))
        add(at + 0.012, DNS, VICTIM, 17, udp(DNS, 53, VICTIM, sport, dns_answer(txid, name, addr)))

    lookup(1.0, 0x1A01, 53001, "portal.school.example", "198.51.100.10")
    lookup(14.2, 0x1A02, 53002, "mail.school.example", "198.51.100.11")
    lookup(95.5, 0x1A03, 53003, LAB5_HOST, SERVER)
    request = (f"GET /files/{LAB5_FILE} HTTP/1.1\r\nHost: {LAB5_HOST}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)\r\n"
               "Accept: */*\r\nConnection: close\r\n\r\n").encode()
    body = b"MZ\x90\x00" + random.Random(7).randbytes(700)
    response = (b"HTTP/1.1 200 OK\r\nServer: nginx\r\nContent-Type: application/x-msdownload\r\n"
                + f"Content-Disposition: attachment; filename=\"{LAB5_FILE}\"\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body)
    c, s, cp = 1000, 5000, 49712  # 클라이언트·서버 시작 순서 번호, 클라이언트 포트
    flow = [  # (시각, 보내는 쪽이 클라이언트인가, seq, ack, 플래그, 데이터)
        (95.60, True, c, 0, 0x02, b""), (95.63, False, s, c + 1, 0x12, b""), (95.631, True, c + 1, s + 1, 0x10, b""),
        (95.64, True, c + 1, s + 1, 0x18, request), (95.67, False, s + 1, c + 1 + len(request), 0x10, b""),
        (95.71, False, s + 1, c + 1 + len(request), 0x18, response),
        (95.711, True, c + 1 + len(request), s + 1 + len(response), 0x10, b""),
        (95.72, False, s + 1 + len(response), c + 1 + len(request), 0x11, b""),
        (95.721, True, c + 1 + len(request), s + 2 + len(response), 0x11, b""),
        (95.75, False, s + 2 + len(response), c + 2 + len(request), 0x10, b""),
    ]
    for at, from_client, seq, ack, flags, data in flow:
        src, dst = (VICTIM, SERVER) if from_client else (SERVER, VICTIM)
        sport, dport = (cp, 80) if from_client else (80, cp)
        add(at, src, dst, 6, tcp(src, sport, dst, dport, seq, ack, flags, data))
    for k in range(5):  # 60초마다 같은 이름을 다시 묻는다(비콘 흉내)
        lookup(160.0 + 60 * k, 0x2B00 + k, 53100 + k, LAB5_C2, "203.0.113.90")
    lookup(250.3, 0x1A09, 53009, "portal.school.example", "198.51.100.10")
    packets.sort(key=lambda p: p[0])
    out = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    for at, frame in packets:
        out += struct.pack("<IIII", int(at), int((at % 1) * 1_000_000), len(frame), len(frame)) + frame
    (OUT / "lab5_capture.pcap").write_bytes(out)
    return out


def verify_lab5(data):
    """만든 pcap을 따로 읽어서 답을 다시 뽑는다(체크섬도 검사)."""
    assert struct.unpack("<I", data[:4])[0] == 0xA1B2C3D4
    pos, names, gets, queries = 24, {}, [], []
    while pos < len(data):
        sec, usec, incl, orig = struct.unpack("<IIII", data[pos:pos + 16])
        frame = data[pos + 16:pos + 16 + incl]
        pos += 16 + incl
        ip = frame[14:]
        assert incl == orig and frame[12:14] == b"\x08\x00" and csum(ip[:20]) == 0
        proto, src, dst, body = ip[9], ".".join(map(str, ip[12:16])), ".".join(map(str, ip[16:20])), ip[20:]
        pseudo = ip[12:20] + struct.pack(">BBH", 0, proto, len(body))
        assert csum(pseudo + body) == 0
        if proto == 17:
            msg = body[8:]
            i, labels = 12, []
            while msg[i]:
                labels.append(msg[i + 1:i + 1 + msg[i]].decode())
                i += 1 + msg[i]
            name = ".".join(labels)
            if msg[2] & 0x80:
                names[name] = ".".join(map(str, msg[-4:]))
            else:
                queries.append((sec + usec / 1e6, name))
        elif proto == 6:
            payload = body[(body[12] >> 4) * 4:]
            if payload.startswith(b"GET "):
                gets.append((dst, payload.split(b" ")[1].decode(), payload.split(b"Host: ")[1].split(b"\r\n")[0].decode()))
    assert gets == [(SERVER, f"/files/{LAB5_FILE}", LAB5_HOST)] and names[LAB5_HOST] == SERVER
    times = [t for t, n in queries if n == LAB5_C2]
    assert len(times) == 5 and all(abs((b - a) - 60) < 0.001 for a, b in zip(times, times[1:]))
    assert [n for n in {n for _, n in queries} if [x for _, x in queries].count(n) >= 4] == [LAB5_C2]


# ───────────────────────── lab6: git 기록에 남은 비밀 ─────────────────────────
LAB6_KEY = "hubdemo_7f3a91c2d4e8"
LAB6_MSG = "설정 파일 추가"


def git(repo, *args, when=None):
    env = {**os.environ, "GIT_AUTHOR_NAME": "dev", "GIT_AUTHOR_EMAIL": "dev@team.example", "GIT_COMMITTER_NAME": "dev",
           "GIT_COMMITTER_EMAIL": "dev@team.example", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull}
    if when:
        env["GIT_AUTHOR_DATE"] = env["GIT_COMMITTER_DATE"] = when
    cmd = ["git", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", *args]
    return subprocess.run(cmd, cwd=repo, env=env, check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


def make_lab6():
    tmp = Path(tempfile.mkdtemp(prefix="lab6_"))
    repo = tmp / "team-shop"
    repo.mkdir()
    git(repo, "init", "-q")
    steps = [
        ("프로젝트 시작", "2026-10-20T10:00:00+09:00", {"app.py": "print('team shop')\n", "README.md": "# team-shop\n팀 프로젝트\n"}, []),
        (LAB6_MSG, "2026-10-21T15:30:00+09:00", {".env": f"API_KEY={LAB6_KEY}\nDB_URL=postgres://shop:shop@db.internal.example/shop\n",
                                                "config.py": "import os\nAPI_KEY = os.environ['API_KEY']\n"}, []),
        ("로그인 기능", "2026-10-23T21:10:00+09:00", {"auth.py": "def login(user, password):\n    return False\n"}, []),
        ("비밀 값은 .env.example로 옮김", "2026-10-24T09:05:00+09:00", {".env.example": "API_KEY=\nDB_URL=\n", ".gitignore": ".env\n"}, [".env"]),
        ("README 보강", "2026-10-25T11:40:00+09:00", {"README.md": "# team-shop\n팀 프로젝트\n\n실행: python app.py\n"}, []),
    ]
    for message, when, files, removed in steps:
        for name, text in files.items():
            (repo / name).write_text(text, encoding="utf-8", newline="\n")
        for name in removed:
            git(repo, "rm", "-q", name)
        git(repo, "add", "-A")
        git(repo, "commit", "-q", "-m", message, when=when)
    removed_at = git(repo, "log", "--diff-filter=D", "--format=%h", "--abbrev=7", "--", ".env")
    files = []
    for p in sorted(repo.rglob("*")):
        rel = p.relative_to(tmp).as_posix()
        if p.is_file() and "/.git/hooks/" not in "/" + rel:
            files.append((rel, p.read_bytes()))
    (OUT / "lab6_repo.zip").write_bytes(zip_bytes(files))
    shutil.rmtree(tmp, ignore_errors=True)
    return removed_at


def verify_lab6(removed_at):
    tmp = Path(tempfile.mkdtemp(prefix="lab6v_"))
    with zipfile.ZipFile(OUT / "lab6_repo.zip") as z:
        z.extractall(tmp)
    repo = tmp / "team-shop"
    assert not (repo / ".env").exists()
    added = git(repo, "log", "--diff-filter=A", "--format=%H %s", "--", ".env")
    sha, message = added.split(" ", 1)
    assert message == LAB6_MSG and f"API_KEY={LAB6_KEY}" in git(repo, "show", f"{sha}:.env")
    assert git(repo, "log", "--diff-filter=D", "--format=%h", "--abbrev=7", "--", ".env") == removed_at and len(removed_at) == 7
    assert git(repo, "rev-list", "--count", "HEAD") == "5"
    shutil.rmtree(tmp, ignore_errors=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    lab1 = make_lab1()
    verify_lab1(lab1)
    lab2, lab2_prefix = make_lab2()
    verify_lab2(lab2, lab2_prefix)
    verify_lab3()
    make_lab4()
    verify_lab4()
    verify_lab5(make_lab5())
    lab6_removed = make_lab6()
    verify_lab6(lab6_removed)

    labs = [
        dict(id="lab1", track="f", topic=4, title="파일 시그니처로 숨은 파일 찾기", level=1, points=100, file="lab1_evidence.bin",
             intro="압수한 USB의 미할당 영역을 통째로 뜬 파일이에요. 파일 시스템 정보는 없고 바이트만 있어요. "
                   "이 안에 PNG 그림 하나와 ZIP 하나가 묻혀 있어요. 시그니처(파일 맨 앞의 고정 바이트)로 찾아서 꺼내 보세요.",
             tools="- 헥스 편집기: HxD(무료)나 PowerShell `Format-Hex`\n- PNG는 `89 50 4E 47 0D 0A 1A 0A`, ZIP은 `50 4B 03 04`로 시작해요\n"
                   "- 꺼내기: 헥스 편집기에서 시작 오프셋부터 끝까지 골라 새 파일로 저장, 또는 7-Zip으로 통째로 열어 보기",
             questions=[
                 ("PNG가 시작하는 오프셋은? (16진수, 0x 없이. 예: 1f00)", "89 50 4E 47 바이트열을 검색해 보세요.", f"{PNG_AT:x}"),
                 ("ZIP 안에 들어 있는 파일의 이름은? (확장자까지)", "ZIP은 파일 이름을 압축하지 않고 그대로 적어 둬요.", LAB1_NAME),
                 ("그 파일에 적힌 약속 시각은? (HH:MM)", "ZIP 시작 오프셋부터 끝까지 잘라 .zip으로 저장하면 풀려요.", LAB1_TIME),
             ],
             solution=f"`89 50 4E 47`을 검색하면 오프셋 0x{PNG_AT:X}에서 한 번만 나와요. `50 4B 03 04`는 0x10000에서 나오고, "
                      f"바로 뒤에 파일 이름 `{LAB1_NAME}`이 평문으로 보여요. 0x10000부터 끝까지를 .zip으로 저장해 풀면 메모에 시각 {LAB1_TIME}이 있어요. "
                      "이게 카빙의 원리예요: 파일 시스템이 없어도 시그니처와 구조만으로 파일을 되찾아요."),
        dict(id="lab2", track="f", topic=5, title="해시로 변조된 증거 찾기", level=1, points=100, file="lab2_case.zip",
             intro="수집 때 적어 둔 해시 목록(`sha256sums_at_acquisition.txt`)과 지금의 증거 폴더(`evidence/`)가 들어 있어요. "
                   "보관 중에 누가 파일 하나를 고쳤다는 의심이 있어요.",
             tools="- PowerShell: `Get-ChildItem evidence | Get-FileHash -Algorithm SHA256`\n- 목록과 눈으로 비교하거나 `Compare-Object`를 써요",
             questions=[
                 ("수집 때와 해시가 달라진 파일의 이름은?", "파일마다 SHA-256을 계산해 목록과 한 줄씩 비교해요.", "transfer_log.csv"),
                 ("그 파일의 지금 SHA-256 앞 8자리는?", "Get-FileHash 결과의 앞 8글자예요.", lab2_prefix),
                 ("photo_0412.jpg와 내용이 완전히 같은 다른 파일의 이름은?", "해시가 같으면 이름이 달라도 같은 내용이에요.", "scan_final.jpg"),
             ],
             solution=f"다섯 파일의 SHA-256을 계산하면 `transfer_log.csv`만 목록과 달라요(지금 값은 `{lab2_prefix}…`). "
                      "`photo_0412.jpg`와 `scan_final.jpg`는 해시가 같아서 이름만 다른 같은 파일이에요. "
                      "해시는 '달라졌다'는 것만 알려 주고 '어디가 어떻게'는 알려 주지 않아요. 그래서 수집 직후 해시를 따로 적어 두는 절차가 중요해요."),
        dict(id="lab3", track="f", topic=2, title="FILETIME 읽기", level=1, points=100, file=None,
             intro="헥스 편집기에서 본 $STANDARD_INFORMATION의 생성 시각 8바이트예요(리틀 엔디언, 1601-01-01 UTC부터 100나노초 단위).\n\n"
                   f"- 파일 A: `{hexle(filetime(LAB3_A))}`\n- 파일 B: `{hexle(filetime(LAB3_B))}`",
             tools="- 바이트를 뒤집어 16진수 하나로 만든 뒤 PowerShell `[DateTime]::FromFileTimeUtc(0x…)`\n- 결과는 UTC예요. 한국 시각은 +9시간",
             questions=[
                 ("파일 A의 생성 시각을 한국 시각으로 쓰면? (YYYY-MM-DD HH:MM:SS, 초 아래는 버림)", "리틀 엔디언이라 뒤에서부터 읽어요.",
                  LAB3_A.strftime("%Y-%m-%d %H:%M:%S")),
                 ("도구로 시각을 써넣었을(타임스톰프) 가능성이 더 높은 쪽은? (A 또는 B)", "초 아래 자리(100ns 단위)를 보세요.", "B"),
             ],
             solution=f"A는 `0x{filetime(LAB3_A):016X}` → UTC {LAB3_A.astimezone(dt.timezone.utc):%Y-%m-%d %H:%M:%S} → 한국 시각 {LAB3_A:%Y-%m-%d %H:%M:%S}이에요. "
                      "B는 초 아래가 전부 0이에요. 정상적으로 만들어진 파일은 100ns 자리까지 값이 차 있는 게 보통이라, "
                      "초 단위로 딱 떨어지면 도구가 넣은 값일 가능성을 의심해요. 다만 이것 하나로 단정하지는 않아요."),
        dict(id="lab4", track="f", topic=10, title="브라우저 히스토리에서 행적 찾기", level=2, points=150, file="lab4_History",
             intro="퇴사 직전 자료를 빼 간 것으로 의심되는 직원 PC의 Chrome `History` 파일이에요(SQLite). "
                   "`urls`, `visits`, `keyword_search_terms` 표가 있어요. 시각은 1601-01-01 UTC부터 마이크로초예요.",
             tools="- DB Browser for SQLite(무료)나 `sqlite3 lab4_History`\n"
                   "- 시각 변환: `datetime(visit_time/1000000-11644473600,'unixepoch','+9 hours')`",
             questions=[
                 ("이 사용자가 마지막으로 검색한 검색어는?", "keyword_search_terms를 visits와 묶어 visit_time으로 정렬해요.", LAB4_TERMS[2]),
                 ("filedrop.example의 업로드 화면(/upload)을 처음 연 한국 시각은? (YYYY-MM-DD HH:MM)", "urls에서 id를 찾고 visits에서 가장 이른 visit_time을 변환해요.",
                  LAB4_FIRST.strftime("%Y-%m-%d %H:%M")),
                 ("그 업로드 화면을 모두 몇 번 방문했나요? (숫자)", "urls.visit_count 또는 visits의 줄 수예요.", "3"),
             ],
             solution="`SELECT k.term, datetime(v.visit_time/1000000-11644473600,'unixepoch','+9 hours') FROM keyword_search_terms k "
                      "JOIN visits v ON v.url = k.url_id ORDER BY v.visit_time;`로 검색어 세 개가 시간순으로 나와요. "
                      f"마지막이 '{LAB4_TERMS[2]}'예요. 업로드 화면은 {LAB4_FIRST:%Y-%m-%d %H:%M}에 처음 열었고 3번 방문했어요. "
                      "검색어 → 전송 사이트 → 흔적 삭제 검색 순서가 그대로 행적이 돼요."),
        dict(id="lab5", track="f", topic=14, title="pcap에서 수상한 접속 찾기", level=2, points=150, file="lab5_capture.pcap",
             intro=f"악성코드 감염이 의심되는 PC({VICTIM})의 5분짜리 트래픽이에요. 평소 접속 사이에 수상한 내려받기가 한 번 있고, 그 뒤로 이상한 조회가 반복돼요.",
             tools="- Wireshark(무료). 표시 필터 `http.request`, `dns`, `ip.addr == …`\n- Statistics → Conversations, File → Export Objects → HTTP",
             questions=[
                 ("HTTP로 내려받은 파일의 이름은?", "http.request 필터로 GET 요청을 찾아요.", LAB5_FILE),
                 ("그 파일을 준 서버의 IP 주소는?", "GET 요청 패킷의 목적지 주소예요.", SERVER),
                 ("그 서버의 도메인 이름은?", "Host 헤더, 또는 그 IP를 답으로 준 DNS 응답을 봐요.", LAB5_HOST),
                 ("내려받은 뒤 60초마다 반복해서 조회한 도메인은?", "dns 필터로 같은 이름이 일정한 간격으로 나오는지 봐요.", LAB5_C2),
             ],
             solution=f"`http.request`로 거르면 `GET /files/{LAB5_FILE}` 하나가 나와요. 목적지는 {SERVER}, Host는 `{LAB5_HOST}`이고 "
                      "바로 앞 DNS 응답이 같은 IP를 줬어요. 응답 본문은 `MZ`로 시작하는 실행 파일이에요. "
                      f"그 뒤 `dns`로 거르면 `{LAB5_C2}`를 정확히 60초 간격으로 다섯 번 물어요. 내용이 아니라 간격의 일정함이 비콘의 단서예요."),
        dict(id="lab6", track="d", topic=5, title="깃 기록에 남은 비밀 찾기", level=1, points=100, file="lab6_repo.zip",
             intro="팀 프로젝트 저장소예요. 누가 API 키를 올렸다가 '지웠다'고 해요. 지금 폴더에는 `.env`가 없어요. 정말 사라졌는지 확인해 보세요.",
             tools="- 압축을 풀고 그 폴더에서 `git log --oneline`, `git log -p -- .env`, `git show <커밋>:.env`\n- 지운 커밋 찾기: `git log --diff-filter=D -- .env`",
             questions=[
                 ("지워진 .env에 있던 API_KEY 값은?", "파일을 지워도 예전 커밋에는 그대로 있어요.", LAB6_KEY),
                 ("그 키가 처음 올라간 커밋의 메시지는?", "git log --diff-filter=A -- .env", LAB6_MSG),
                 ("`.env`를 지운 커밋의 해시 앞 7자리는?", "git log --diff-filter=D --format=%h --abbrev=7 -- .env", lab6_removed),
             ],
             solution=f"`git log -p -- .env`를 보면 둘째 커밋 '{LAB6_MSG}'에 `API_KEY={LAB6_KEY}`가 들어 있어요. "
                      f"넷째 커밋(`{lab6_removed}`)이 파일을 지웠지만 기록은 그대로예요. "
                      "그래서 키가 한 번이라도 올라갔으면 기록을 고치는 것보다 먼저 키를 폐기하고 새로 발급해야 해요."),
    ]
    out = []
    for lab in labs:
        path = OUT / lab["file"] if lab["file"] else None
        out.append({**lab, "size": path.stat().st_size if path else 0,
                    "questions": [{"q": q, "hint": hint, "hash": lab_hash(lab["id"], i, answer)} for i, (q, hint, answer) in enumerate(lab["questions"], 1)]})
    DEF.write_text(json.dumps({"labs": out}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    for lab in out:
        print(lab["id"], lab["title"], f"문제 {len(lab['questions'])}개", lab["file"] or "(파일 없음)", lab["size"])


if __name__ == "__main__":
    main()
