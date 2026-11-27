#!/usr/bin/env python3
"""Ejecuta un archivo SQL (o texto) en el proyecto de Supabase mediante la API de administración.
El token lo inyecta el proxy del entorno; aquí solo va un marcador."""
import json, sys, urllib.request, pathlib

REF = "sylyphplrqmmzgaxcpsq"

def run(sql: str):
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": "Bearer proxy-injected", "Content-Type": "application/json"},
        method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:2000]

if __name__ == "__main__":
    arg = sys.argv[1]
    sql = pathlib.Path(arg).read_text() if arg.endswith(".sql") else arg
    code, out = run(sql)
    print("HTTP", code)
    print(json.dumps(out, ensure_ascii=False, indent=1)[:6000] if not isinstance(out, str) else out)
    sys.exit(0 if code in (200, 201) else 1)
