#!/usr/bin/env python3
"""Measure how a citadel-server holds up against cheap denial-of-service
attacks on its listener and admission limits (ADR 0018).

Starts the given server binary, creates a throwaway library through setup
and uploads one book, then runs each attack
for a while against the API or OPDS listener while a legitimate client keeps
making requests, and reports the legitimate requests' success rate and
latency, and the server's peak memory and file descriptors.

Attackers bind their sockets to 127.0.0.2 and up, which the server is told
not to trust as proxies, so each address is its own client, as on the
internet. 127.0.0.1 is the trusted proxy. Linux only (/proc and 127/8).

Usage:
    cargo build -p citadel-server
    python3 tools/load/listener_attacks.py --server target/debug/citadel-server
    python3 tools/load/listener_attacks.py --server ... --scenario api-idle-body \
        --duration 30 --json results.json

Scenarios:
    baseline        no attack
    api-idle-body   4 clients x 16 sign-ins that declare a body and never
                    send it, re-opened whenever the server closes them
    opds-idle-body  3 clients x 16 OPDS feeds that do the same
    table-ipv4      32 clients x 32 connections with half-sent headers
    table-proxy     1,100 half-sent-header connections through the proxy
    upload-trickle  8 editors x 4 upload chunks sending a byte every 25 s,
                    while a reader downloads a book (run it for 90 s or more)
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import io
import json
import os
import re
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PROXY = "127.0.0.1"
PROBE = "127.0.0.200"


def free_port() -> int:
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        return reservation.getsockname()[1]


@dataclass
class Server:
    process: subprocess.Popen
    api: int
    opds: int
    device_key: str
    book_path: str
    lines: list[str] = field(default_factory=list)

    @property
    def host(self) -> str:
        return f"127.0.0.1:{self.api}"

    def sample(self) -> tuple[float, int]:
        """Resident memory in MiB and open file descriptors."""
        status = Path(f"/proc/{self.process.pid}/status").read_text()
        rss = int(re.search(r"VmRSS:\s+(\d+)", status).group(1)) / 1024
        fds = len(os.listdir(f"/proc/{self.process.pid}/fd"))
        return rss, fds


def epub() -> bytes:
    """A small, valid EPUB for the library's one book."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        archive.writestr("META-INF/container.xml", (
            '<?xml version="1.0"?><container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>'
            "</rootfiles></container>"))
        archive.writestr("content.opf", (
            '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" '
            'unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            '<dc:identifier id="id">load-test</dc:identifier><dc:title>Load Test</dc:title>'
            "<dc:language>en</dc:language><dc:creator>Citadel</dc:creator></metadata>"
            '<manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>'
            '</manifest><spine><itemref idref="text"/></spine></package>'))
        archive.writestr("text.xhtml", (
            '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head>'
            "<title>Load Test</title></head><body>" + "<p>Words.</p>" * 2000 + "</body></html>"))
    return buffer.getvalue()


def start_server(binary: Path, directory: Path) -> Server:
    api, opds = free_port(), free_port()
    config = directory / "server.toml"
    config.write_text(
        f'[api]\nlisten = "127.0.0.1:{api}"\n'
        f'publicUrls = ["http://127.0.0.1:{api}"]\n'
        f'trustedProxies = ["{PROXY}"]\n\n'
        f"[sharing]\nport = {opds}\n\n"
        '[sharing.target.addresses]\naddresses = ["127.0.0.1"]\n'
    )
    environment = {**os.environ, "XDG_STATE_HOME": str(directory / "state")}

    def admin(*args: str, stdin: str = "") -> str:
        return subprocess.run(
            [str(binary), "--config", str(config), *args], input=stdin,
            capture_output=True, text=True, env=environment, check=True,
        ).stdout

    admin("users", "add", "admin", "--admin", "--password-stdin", stdin="admin-password\n")
    process = subprocess.Popen(
        [str(binary), "--config", str(config)], env=environment,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    server = Server(process, api, opds, "", "")
    seen = {"api": threading.Event(), "opds": threading.Event()}

    def read() -> None:
        for line in process.stdout:
            server.lines.append(line.rstrip())
            if "citadel_server api=" in line:
                seen["api"].set()
            if "state=Running" in line:
                seen["opds"].set()

    threading.Thread(target=read, daemon=True).start()
    if not seen["api"].wait(60):
        process.kill()
        raise SystemExit("server did not start:\n" + "\n".join(server.lines[-20:]))
    asyncio.run(set_up_library(server, directory / "library"))
    admin("users", "add", "reader", "--password-stdin", stdin="reader-password\n")
    key = re.search(r"OPDS device key: (\S+)", admin("users", "keys", "reader", "add", "Kobo"))
    server.device_key = key.group(1)
    if not seen["opds"].wait(60):
        process.kill()
        raise SystemExit("OPDS did not start:\n" + "\n".join(server.lines[-20:]))
    return server


async def set_up_library(server: Server, path: Path) -> None:
    """Creates the library through setup and adds one book by upload."""
    cookie = await sign_in(server, PROXY, "admin", "admin-password")
    origin = {"Cookie": cookie, "Content-Type": "application/json",
              "Origin": f"http://{server.host}"}

    async def send(method: str, path: str, body: bytes, headers=origin) -> dict:
        status, answer = await exchange(PROXY, server.api, http(method, path, server.host, headers, body))
        if status not in (200, 201):
            raise SystemExit(f"{method} {path}: {answer[:400]!r}")
        return json.loads(answer.split(b"\r\n\r\n", 1)[1])

    await send("POST", "/api/setup/library",
               json.dumps({"mode": "create", "path": str(path)}).encode())
    book = epub()
    upload = await send("POST", "/api/uploads",
                        json.dumps({"fileName": "load.epub", "size": len(book)}).encode())
    await send("PATCH", f"/api/uploads/{upload['id']}/content", book,
               {**origin, "Content-Type": "application/octet-stream", "Upload-Offset": "0"})
    added = await send("POST", f"/api/uploads/{upload['id']}/commit",
                       json.dumps({"title": "Load Test"}).encode())
    server.book_path = added["file_list"][0]["Remote"]["url"]


async def exchange(source: str, port: int, request: bytes, timeout: float = 10) -> tuple[int, bytes]:
    """One request on a new connection from `source`: the status (0 when
    refused or dropped) and the whole answer."""
    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection("127.0.0.1", port, local_addr=(source, 0)), timeout)
    except (OSError, asyncio.TimeoutError):
        return 0, b""
    try:
        writer.write(request)
        await writer.drain()
        answer = await asyncio.wait_for(reader.read(), timeout)
    except (OSError, asyncio.TimeoutError):
        return 0, b""
    finally:
        writer.close()
    match = re.match(rb"HTTP/1\.1 (\d{3})", answer)
    return (int(match.group(1)) if match else 0), answer


def http(method: str, path: str, host: str, headers: dict[str, str] | None = None,
         body: bytes = b"", declared: int | None = None) -> bytes:
    lines = [f"{method} {path} HTTP/1.1", f"Host: {host}", "Connection: close"]
    lines += [f"{name}: {value}" for name, value in (headers or {}).items()]
    if body or declared is not None:
        lines.append(f"Content-Length: {declared if declared is not None else len(body)}")
    return ("\r\n".join(lines) + "\r\n\r\n").encode() + body


async def sign_in(server: Server, source: str, username: str = "reader",
                  password: str = "reader-password") -> str:
    body = json.dumps({"username": username, "password": password}).encode()
    status, answer = await exchange(source, server.api, http(
        "POST", "/api/session", server.host,
        {"Content-Type": "application/json", "Origin": f"http://{server.host}"}, body))
    if status != 200:
        raise SystemExit(f"sign-in failed: {answer[:300]!r}")
    return re.search(rb"[Ss]et-[Cc]ookie: ([^;\r\n]+)", answer).group(1).decode()


class Attack:
    """Keeps `count` connections from each source busy with `payload`,
    opening a new one whenever the server closes one."""

    def __init__(self) -> None:
        self.reopened = 0
        self.refused = 0
        self.tasks: list[asyncio.Task] = []

    def hold(self, port: int, sources: list[tuple[str, int]], payload,
             trickle: tuple[bytes, float] | None = None) -> None:
        for source, count in sources:
            for _ in range(count):
                self.tasks.append(asyncio.create_task(self.connection(port, source, payload, trickle)))

    async def connection(self, port, source, payload, trickle) -> None:
        while True:
            try:
                reader, writer = await asyncio.open_connection(
                    "127.0.0.1", port, local_addr=(source, 0))
                data = await payload() if callable(payload) else payload
                writer.write(data)
                await writer.drain()
                if trickle:
                    byte, every = trickle
                    while not reader.at_eof():
                        try:
                            await asyncio.wait_for(reader.read(4096), every)
                        except asyncio.TimeoutError:
                            writer.write(byte)
                            await writer.drain()
                else:
                    while await reader.read(4096):
                        pass
                writer.close()
            except (OSError, ConnectionError):
                self.refused += 1
            self.reopened += 1
            await asyncio.sleep(0.05)

    async def stop(self) -> None:
        for task in self.tasks:
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)


async def run(server: Server, scenario: str, duration: float) -> dict:
    attack = Attack()
    api, opds = server.api, server.opds
    basic = "Basic " + base64.b64encode(f"reader:{server.device_key}".encode()).decode()
    cookie = await sign_in(server, PROBE)
    feed = http("GET", "/opds", f"127.0.0.1:{opds}", {"Authorization": basic})
    sign_in_body = json.dumps({"username": "reader", "password": "reader-password"}).encode()
    probes = {
        "sign-in": (api, http("POST", "/api/session", server.host,
                              {"Content-Type": "application/json",
                               "Origin": f"http://{server.host}"}, sign_in_body)),
        "opds-feed": (opds, feed),
        "health": (api, http("GET", "/api/health", server.host)),
    }
    probe_names = {
        "baseline": ["sign-in", "opds-feed", "health"],
        "api-idle-body": ["sign-in", "health"],
        "opds-idle-body": ["opds-feed"],
        "table-ipv4": ["health", "sign-in"],
        "table-proxy": ["health"],
        "upload-trickle": ["download"],
    }[scenario]
    probe_source = {"table-proxy": PROXY}.get(scenario, PROBE)

    if scenario == "api-idle-body":
        idle = http("POST", "/api/session", server.host,
                    {"Content-Type": "application/json"}, declared=1000)
        attack.hold(api, [(f"127.0.0.{2 + i}", 16) for i in range(4)], idle)
    elif scenario == "opds-idle-body":
        idle = http("GET", "/opds", f"127.0.0.1:{opds}", {"Authorization": basic}, declared=1000)
        attack.hold(opds, [(f"127.0.0.{2 + i}", 16) for i in range(3)], idle)
    elif scenario == "table-ipv4":
        # 127/8 is loopback, which may use all 1,024 slots, not 992.
        attack.hold(api, [(f"127.0.0.{2 + i}", 32) for i in range(32)],
                    f"GET / HTTP/1.1\r\nHost: {server.host}\r\n".encode())
    elif scenario == "table-proxy":
        attack.hold(api, [(PROXY, 1100)], f"GET / HTTP/1.1\r\nHost: {server.host}\r\n".encode())
    elif scenario == "upload-trickle":
        probes["download"] = (api, http("GET", server.book_path, server.host, {"Cookie": cookie}))
        for editor in range(8):
            source = f"127.0.0.{40 + editor}"
            editor_cookie = await sign_in(server, source)

            async def chunk(source=source, editor_cookie=editor_cookie) -> bytes:
                body = json.dumps({"fileName": "trickle.epub", "size": 10_000_000}).encode()
                _, created = await exchange(source, api, http(
                    "POST", "/api/uploads", server.host,
                    {"Cookie": editor_cookie, "Content-Type": "application/json",
                     "Origin": f"http://{server.host}"}, body))
                upload = json.loads(created.split(b"\r\n\r\n", 1)[1])["id"]
                return http("PATCH", f"/api/uploads/{upload}/content", server.host,
                            {"Cookie": editor_cookie, "Upload-Offset": "0",
                             "Content-Type": "application/octet-stream",
                             "Origin": f"http://{server.host}"}, declared=1_000_000) + b"PK"

            attack.hold(api, [(source, 4)], chunk, trickle=(b"x", 25.0))

    await asyncio.sleep(min(5.0, duration / 4))  # let the attack settle in
    results: dict[str, list[tuple[int, float]]] = {name: [] for name in probe_names}
    samples: list[tuple[float, int]] = []

    async def probe(name: str) -> None:
        port, request = probes[name]
        started = time.monotonic()
        status, _ = await exchange(probe_source, port, request)
        results[name].append((status, time.monotonic() - started))

    pending = []
    ends = time.monotonic() + duration
    while time.monotonic() < ends:
        for name in probe_names:
            pending.append(asyncio.create_task(probe(name)))
        samples.append(server.sample())
        await asyncio.sleep(0.5)
    await asyncio.gather(*pending)
    await attack.stop()

    report = {"scenario": scenario, "duration_s": duration,
              "attacker_reopened": attack.reopened,
              "peak_rss_mib": round(max(rss for rss, _ in samples), 1),
              "peak_fds": max(fds for _, fds in samples), "probes": {}}
    for name, outcomes in results.items():
        latencies = sorted(seconds for status, seconds in outcomes if status == 200)
        report["probes"][name] = {
            "sent": len(outcomes),
            "ok_percent": round(100 * len(latencies) / max(1, len(outcomes)), 1),
            "statuses": {str(status): sum(1 for s, _ in outcomes if s == status)
                         for status in sorted({s for s, _ in outcomes})},
            "p50_ms": round(1000 * statistics.median(latencies)) if latencies else None,
            "p95_ms": round(1000 * latencies[int(0.95 * (len(latencies) - 1))]) if latencies else None,
        }
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--server", required=True, type=Path, help="citadel-server binary")
    parser.add_argument("--scenario", default="all")
    parser.add_argument("--duration", type=float, default=20, help="seconds per attack")
    parser.add_argument("--upload-duration", type=float, default=100,
                        help="seconds for upload-trickle, which needs over 75 s to show cut-offs")
    parser.add_argument("--json", type=Path, help="also write the results here")
    arguments = parser.parse_args()
    scenarios = ["baseline", "api-idle-body", "opds-idle-body", "table-ipv4",
                 "table-proxy", "upload-trickle"]
    chosen = scenarios if arguments.scenario == "all" else arguments.scenario.split(",")
    reports = []
    for scenario in chosen:
        # A fresh server each time, so one attack's aftermath (a sign-in
        # guard's memory, connections still closing) can't colour the next.
        directory = Path(tempfile.mkdtemp(prefix="citadel-load-"))
        server = start_server(arguments.server.resolve(), directory)
        try:
            duration = arguments.upload_duration if scenario == "upload-trickle" else arguments.duration
            report = asyncio.run(run(server, scenario, duration))
        finally:
            server.process.terminate()
            server.process.wait(10)
            shutil.rmtree(directory, ignore_errors=True)
        reports.append(report)
        for name, probe in report["probes"].items():
            print(f"{scenario:15} {name:10} ok {probe['ok_percent']:5}% of {probe['sent']:4}  "
                  f"p50 {probe['p50_ms']} ms  p95 {probe['p95_ms']} ms  {probe['statuses']}  "
                  f"rss {report['peak_rss_mib']} MiB  fds {report['peak_fds']}  "
                  f"attacker re-opened {report['attacker_reopened']}", flush=True)
    if arguments.json:
        arguments.json.write_text(json.dumps(reports, indent=2))


if __name__ == "__main__":
    main()
