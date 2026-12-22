#!/usr/bin/env python3
"""Corre las baterías de supabase/tests contra una base local y compara cada resultado con supabase/tests/esperado/.

Cada batería termina con un error intencional 'RESULTADO…' que trae lo comprobado y deshace todo. Este script
extrae ese texto, reemplaza lo que cambia en cada corrida (identificadores, fechas, horas) y lo compara con el
resultado esperado guardado en el repositorio.

Uso:
  python3 scripts/pruebas_bd.py                # compara (falla si algo cambió)
  python3 scripts/pruebas_bd.py --actualizar   # guarda los resultados actuales como esperados (revisar el diff antes de subirlo)

Conexión: variables PG* (por defecto la base local de Supabase: 127.0.0.1:54322, usuario y clave postgres).
Por seguridad se niega a correr si PGHOST no es local.
"""
import os, re, subprocess, sys, pathlib, difflib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
PRUEBAS = RAIZ / 'supabase' / 'tests'
ESPERADO = PRUEBAS / 'esperado'

env = dict(os.environ)
env.setdefault('PGHOST', '127.0.0.1'); env.setdefault('PGPORT', '54322')
env.setdefault('PGUSER', 'postgres'); env.setdefault('PGPASSWORD', 'postgres'); env.setdefault('PGDATABASE', 'postgres')
if env['PGHOST'] not in ('127.0.0.1', 'localhost', '::1'):
    sys.exit('Estas pruebas solo corren contra una base local (PGHOST=127.0.0.1).')

NORMALIZAR = [
    (re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'), '<id>'),
    (re.compile(r'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:?\d{2})?|Z)?'), '<fecha-hora>'),
    (re.compile(r'\d{4}-\d{2}-\d{2}'), '<fecha>'),
    (re.compile(r'\d{2}/\d{2}/\d{4}'), '<fecha>'),
    (re.compile(r'\b\d{1,2}:\d{2}(:\d{2})?\b'), '<hora>'),
]

def resultado(sql: pathlib.Path) -> str:
    p = subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', str(sql)], env=env, capture_output=True, text=True)
    salida = p.stdout + p.stderr
    m = re.search(r'ERROR:\s+(RESULTADO.*?)(?:\nCONTEXT:|\Z)', salida, re.S)
    if not m:
        return 'SIN RESULTADO (la batería falló antes de terminar):\n' + salida.strip()
    texto = m.group(1).strip()
    for rx, rep in NORMALIZAR:
        texto = rx.sub(rep, texto)
    # una comprobación por línea: el diff muestra exactamente cuál cambió
    return '\n'.join(s.strip() for s in texto.split(' | ')) + '\n'

def main():
    actualizar = '--actualizar' in sys.argv
    ESPERADO.mkdir(exist_ok=True)
    fallas = 0
    for sql in sorted(PRUEBAS.glob('*_test.sql')):
        obtenido = resultado(sql); archivo = ESPERADO / (sql.stem + '.txt')
        if actualizar:
            archivo.write_text(obtenido); print('guardado ', sql.name); continue
        if not archivo.exists():
            print(f'FALLA     {sql.name}: no tiene resultado esperado (corre con --actualizar y revisa)'); fallas += 1; continue
        esperado = archivo.read_text()
        if obtenido == esperado:
            print(f'correcto  {sql.name} ({esperado.count(chr(10))} comprobaciones)')
        else:
            fallas += 1; print(f'FALLA     {sql.name}')
            sys.stdout.writelines(difflib.unified_diff(esperado.splitlines(True), obtenido.splitlines(True), 'esperado', 'obtenido'))
    if not actualizar:
        print(f'\n{"TODO CORRECTO" if not fallas else f"{fallas} batería(s) con diferencias"}')
    sys.exit(1 if fallas else 0)

main()
