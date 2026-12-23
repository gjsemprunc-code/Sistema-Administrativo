#!/usr/bin/env python3
"""Proveedor fiscal FALSO para pruebas locales y de CI (adaptador "prueba" de la migración 042). Nunca se usa en producción.

Uso: python3 scripts/proveedor_prueba.py [puerto]     (por defecto 8799; la base lo llama en http://host.docker.internal:<puerto>)

POST /documentos   recibe {id, ambiente, cuenta, documento} con Authorization: Bearer <clave> e Idempotency-Key.
                   Responde {estado, folio, numero_control, pdf_url, motivo}. La misma Idempotency-Key devuelve siempre
                   la misma respuesta (nunca emite dos veces). Receptor con «RECHAZO» → 422; con «ESPERA» → primero
                   «pendiente» y al consultar de nuevo, aceptado.
POST /modo         {"modo": "normal" | "caida"}: en «caida» responde 503 a todo envío.
GET  /registro     lista de envíos recibidos (para que las pruebas cuenten duplicados y revisen la clave).
"""
import json, os, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CLAVE = os.environ.get('PRUEBA_CLAVE', 'clave-de-prueba-local')
lock = threading.Lock()
estado = {'modo': 'normal', 'docs': {}, 'esperas': set(), 'folios': {}, 'registro': []}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def responder(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def leer(self):
        n = int(self.headers.get('Content-Length') or 0)
        try:
            return json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            return {}

    def do_GET(self):
        if self.path == '/registro':
            with lock:
                return self.responder(200, estado['registro'])
        self.responder(404, {'motivo': 'no existe'})

    def do_POST(self):
        body = self.leer()
        if self.path == '/modo':
            with lock:
                estado['modo'] = body.get('modo', 'normal')
            return self.responder(200, {'modo': estado['modo']})
        if self.path != '/documentos':
            return self.responder(404, {'motivo': 'no existe'})
        clave = self.headers.get('Authorization', '')
        idem = self.headers.get('Idempotency-Key', '')
        doc = body.get('documento') or {}
        with lock:
            estado['registro'].append({'id': idem, 'tipo': doc.get('tipo'), 'clave_ok': clave == 'Bearer ' + CLAVE,
                                       'ambiente': body.get('ambiente'), 'modo': estado['modo']})
            if estado['modo'] == 'caida':
                return self.responder(503, {'motivo': 'servicio no disponible'})
            if clave != 'Bearer ' + CLAVE:
                return self.responder(401, {'motivo': 'clave inválida'})
            if not idem or idem != body.get('id'):
                return self.responder(400, {'motivo': 'falta la clave de idempotencia'})
            if idem in estado['docs']:
                return self.responder(200, estado['docs'][idem])
            nombre = ((doc.get('receptor') or {}).get('nombre') or '').upper()
            if 'RECHAZO' in nombre:
                return self.responder(422, {'estado': 'rechazado', 'motivo': 'Receptor no autorizado (rechazo de prueba)'})
            if 'ESPERA' in nombre and idem not in estado['esperas']:
                estado['esperas'].add(idem)
                return self.responder(200, {'estado': 'pendiente'})
            tipo = doc.get('tipo', 'boleta')
            folio = estado['folios'].get(tipo, 0) + 1
            estado['folios'][tipo] = folio
            r = {'estado': 'aceptado', 'folio': folio, 'pdf_url': f'https://proveedor-prueba.invalid/pdf/{idem}.pdf'}
            if doc.get('pais') == 'VE':
                r['numero_control'] = f'00-{folio:08d}'
            estado['docs'][idem] = r
            return self.responder(200, r)


if __name__ == '__main__':
    puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
    print(f'Proveedor fiscal de prueba en el puerto {puerto}', flush=True)
    ThreadingHTTPServer(('0.0.0.0', puerto), H).serve_forever()
