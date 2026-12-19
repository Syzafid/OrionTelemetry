#!/usr/bin/env python3
"""
ORION Wireless Serial Monitor (Python 3 Stdlib Only)
Menangkap log uji meja ESP32 & mengirim perintah audit via TCP/UDP tanpa kabel USB (H8 safe).
"""

import argparse
import json
import select
import socket
import sys
import time
from pathlib import Path


DEFAULT_TCP_PORT = 2323
DEFAULT_BEACON_PORT = 4210
DEFAULT_DURATION_SEC = 15.0
BEACON_WAIT_SEC = 10.0


def print_hotspot_ip_guide(port: int) -> None:
    print("\n[PANDUAN CEK IP ESP32 DI HOTSPOT HP]")
    print("1. Pastikan laptop dan ESP32 terhubung ke hotspot HP yang sama (pita 2.4 GHz).")
    print("2. Di HP, buka: Pengaturan -> Hotspot Pribadi / Tethering -> Perangkat Terhubung.")
    print("3. Cari perangkat ESP32 (biasanya bernama 'espressif' / MAC 24:xx:xx atau sejenis) dan catat alamat IP-nya.")
    print("4. Jika memakai Windows, pastikan Firewall tidak memblokir UDP port 4210.")
    print(f"5. Jalankan ulang dengan IP manual:\n   python scripts/wifi_monitor_orion.py --host <IP_ESP32> --port {port} --cmd h,j,s --duration 15\n")


def discover_via_beacon(beacon_port: int, timeout_sec: float) -> tuple[str | None, int | None, dict | None]:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        except OSError:
            pass
        sock.bind(("", beacon_port))
        sock.setblocking(False)

        print(f"[AUTO] Mendengarkan UDP beacon ORION di port {beacon_port} (maks {int(timeout_sec)} detik)...")
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            remaining = max(0.05, min(0.5, deadline - time.monotonic()))
            readable, _, _ = select.select([sock], [], [], remaining)
            if not readable:
                continue
            data, addr = sock.recvfrom(2048)
            text = data.decode("utf-8", errors="replace").strip()
            for line in text.splitlines():
                if line.startswith("ORION_BEACON:"):
                    raw_json = line[len("ORION_BEACON:") :].strip()
                    try:
                        payload = json.loads(raw_json)
                        ip = str(payload.get("ip") or addr[0])
                        port = int(payload.get("port") or DEFAULT_TCP_PORT)
                        print(
                            f"[BEACON DITEMUKAN] unit={payload.get('unit_id', '?')} | "
                            f"ip={ip}:{port} | ssid={payload.get('ssid', '?')} | rssi={payload.get('rssi', '?')} dBm"
                        )
                        return ip, port, payload
                    except json.JSONDecodeError:
                        return addr[0], DEFAULT_TCP_PORT, {"raw": raw_json}
        return None, None, None
    finally:
        sock.close()


def extract_json_records(lines: list[str], prefix: str) -> list[dict]:
    records: list[dict] = []
    for line in lines:
        idx = line.find(prefix)
        if idx == -1:
            continue
        raw = line[idx + len(prefix) :].strip()
        try:
            records.append(json.loads(raw))
        except json.JSONDecodeError:
            records.append({"raw": raw, "parse_error": True})
    return records


def main() -> int:
    parser = argparse.ArgumentParser(
        description="ORION Wireless Serial Console Monitor (TCP 2323 + UDP Beacon 4210)"
    )
    parser.add_argument("--auto", action="store_true", help="Temukan IP ESP32 otomatis lewat UDP beacon port 4210")
    parser.add_argument("--host", type=str, default="", help="Alamat IP manual ESP32 (mis. 192.168.43.105)")
    parser.add_argument("--port", type=int, default=DEFAULT_TCP_PORT, help="Port TCP console (default 2323)")
    parser.add_argument("--beacon-port", type=int, default=DEFAULT_BEACON_PORT, help="Port UDP beacon (default 4210)")
    parser.add_argument("--cmd", type=str, default="", help="Perintah dipisah koma (mis. h,j,s)")
    parser.add_argument("--duration", type=float, default=DEFAULT_DURATION_SEC, help="Lama tangkap log dalam detik (default 15)")
    parser.add_argument("--out", type=str, default="scratch/wifi_bench_latest.log", help="File output log mentah")
    args = parser.parse_args()

    host = args.host.strip()
    port = args.port
    beacon_info: dict | None = None

    if not host:
        if not args.auto:
            print("[INFO] --host tidak diisi; menjalankan mode --auto secara default.")
        host, discovered_port, beacon_info = discover_via_beacon(args.beacon_port, BEACON_WAIT_SEC)
        if not host:
            print(f"[TIMEOUT] Beacon ORION tidak muncul dalam {int(BEACON_WAIT_SEC)} detik di UDP port {args.beacon_port}.")
            print_hotspot_ip_guide(port)
            return 1
        if args.port == DEFAULT_TCP_PORT and discovered_port:
            port = discovered_port

    commands = [c.strip().lower()[:1] for c in args.cmd.split(",") if c.strip()]
    out_log_path = Path(args.out)
    out_json_path = out_log_path.parent / "wifi_bench_latest.json"
    out_log_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"[CONNECT] Menghubungkan ke {host}:{port} ...")
    tcp_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    tcp_sock.settimeout(6.0)
    try:
        tcp_sock.connect((host, port))
    except OSError as exc:
        print(f"[GAGAL KONEK] Tidak dapat terhubung ke {host}:{port} ({exc}).")
        print_hotspot_ip_guide(port)
        tcp_sock.close()
        return 1

    tcp_sock.setblocking(False)
    print(f"[TERHUBUNG] Menangkap log selama {args.duration:.1f} detik...")

    captured_chunks: list[str] = []
    start_ts = time.monotonic()
    end_ts = start_ts + max(1.0, args.duration)
    cmd_sent_idx = 0
    next_cmd_ts = start_ts + 1.5

    try:
        while True:
            now = time.monotonic()
            if now >= end_ts:
                break

            if cmd_sent_idx < len(commands) and now >= next_cmd_ts:
                cmd_char = commands[cmd_sent_idx]
                try:
                    tcp_sock.sendall((cmd_char + "\n").encode("ascii"))
                    print(f"[CMD SENT] -> '{cmd_char}'")
                except OSError as exc:
                    print(f"[WARN] Gagal mengirim perintah '{cmd_char}': {exc}")
                cmd_sent_idx += 1
                next_cmd_ts = now + 0.6

            wait_slice = max(0.05, min(0.25, end_ts - now))
            readable, _, _ = select.select([tcp_sock], [], [], wait_slice)
            if readable:
                try:
                    chunk = tcp_sock.recv(4096)
                except OSError:
                    break
                if not chunk:
                    print("[INFO] Koneksi ditutup oleh ESP32.")
                    break
                text = chunk.decode("utf-8", errors="replace")
                captured_chunks.append(text)
                sys.stdout.write(text)
                sys.stdout.flush()
    finally:
        tcp_sock.close()

    full_log = "".join(captured_chunks)
    out_log_path.write_text(full_log, encoding="utf-8")

    lines = [ln.strip() for ln in full_log.splitlines() if ln.strip()]
    hw_audits = extract_json_records(lines, "ORION_HW_AUDIT:")
    status_snaps = extract_json_records(lines, "ORION_STATUS_JSON:")

    summary = {
        "captured_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "host": host,
        "port": port,
        "duration_sec": args.duration,
        "commands_sent": commands[:cmd_sent_idx],
        "beacon": beacon_info,
        "log_file": str(out_log_path),
        "hw_audit": hw_audits[-1] if hw_audits else None,
        "hw_audit_all": hw_audits,
        "status_json": status_snaps[-1] if status_snaps else None,
        "status_json_all": status_snaps,
    }
    out_json_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    print("\n" + "=" * 68)
    print("RINGKASAN WIRELESS BENCH AUDIT ORION")
    print("=" * 68)
    print(f"Host         : {host}:{port}")
    print(f"Log Mentah   : {out_log_path} ({len(lines)} baris)")
    print(f"JSON Terurai : {out_json_path}")

    if hw_audits:
        hw = hw_audits[-1]
        print("\n[ORION_HW_AUDIT Terbaru]")
        print(
            f"  FW={hw.get('fw_ver')} | PCB=v{hw.get('pcb_ver')}.0 | "
            f"ADC_OFF={hw.get('adc_off_mv')} mV | ADC_ON={hw.get('adc_on_mv')} mV | "
            f"V_BAT={hw.get('v_bat_calc')} V"
        )
        print(
            f"  RTC_OK={hw.get('rtc_ok')} (epoch={hw.get('rtc_epoch')}, temp={hw.get('rtc_temp_c')} C) | "
            f"CAN_LOOPBACK={hw.get('can_loopback_ok')} | LittleFS={hw.get('littlefs_ok')} | Heap={hw.get('free_heap')} B"
        )
    else:
        print("\n[ORION_HW_AUDIT] Tidak ditemukan (kirim --cmd h untuk menjalankan audit hardware).")

    if status_snaps:
        st = status_snaps[-1]
        print("\n[ORION_STATUS_JSON Terbaru]")
        print(
            f"  Unit={st.get('unit_id')} | Boot={st.get('boot')} Seq={st.get('seq')} | "
            f"Zone={st.get('net_zone')} | SSID={st.get('ssid')} ({st.get('rssi')} dBm)"
        )
        print(
            f"  Slope={st.get('cal_slope')} | Offset={st.get('cal_offset')} | CritV={st.get('crit_v')} V | "
            f"Sleep={st.get('sleep_cfg')} | Buf={st.get('tier1_cnt')}/{st.get('tier2_cnt')}"
        )
    else:
        print("\n[ORION_STATUS_JSON] Tidak ditemukan (kirim --cmd j untuk snapshot konfigurasi).")

    print("=" * 68)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
