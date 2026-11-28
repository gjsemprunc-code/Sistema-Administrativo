#!/usr/bin/env python3
"""Prueba de inicio de sesión real contra Supabase Auth y llamada a whoami() con el token del usuario.
Uso: python3 scripts/login_test.py <usuario> <contraseña>
La clave pública (publishable) va en la aplicación; no es secreta."""
import json, sys, urllib.request

URL = "https://sylyphplrqmmzgaxcpsq.supabase.co"
KEY = "sb_publishable_hc2rb9PzWAQ1QrN18F6G6A_ZzhiwqIA"

def req(method, path, body=None, token=None):
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(URL + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return x.status, json.loads(x.read() or b"null")
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t[:300]

def login(user, pw):
    email = user if "@" in user else f"{user}@usuarios.cajaclara.invalid"
    return req("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": pw})

if __name__ == "__main__":
    user, pw = sys.argv[1], sys.argv[2]
    c, d = login(user, pw); print("Inicio de sesión:", c, "OK" if c == 200 else d)
    if c != 200: sys.exit(1)
    tok = d["access_token"]
    c, w = req("POST", "/rest/v1/rpc/whoami", {}, tok); print("whoami:", c, json.dumps(w, ensure_ascii=False)[:400])
    c, prods = req("GET", "/rest/v1/products?select=id,name", None, tok); print("productos visibles:", c, len(prods) if isinstance(prods, list) else prods)
    c, x = req("GET", "/rest/v1/products?select=cost", None, tok); print("leer costos directo:", c, "BLOQUEADO" if c >= 400 else "PERMITIDO (revisar)")
    c, x = req("GET", "/rest/v1/companies?select=name", None, None); print("anónimo lee comercios:", c, x if c >= 400 else f"{len(x)} filas (revisar)")
    c, x = login(user, "ClaveIncorrecta123"); print("clave incorrecta:", c, "RECHAZADA" if c >= 400 else "ACEPTADA (revisar)")
    c, x = req("POST", "/auth/v1/signup", {"email": "intruso@example.com", "password": "Intruso12345"}); print("registro libre:", c, "BLOQUEADO" if c >= 400 else "PERMITIDO (revisar)")
