"""
utils.py
══════════════════════════════════════════════════════════════
Funciones compartidas por todos los blueprints. Antes estaban
copiadas en admin.py, auth.py, medico_routes.py, superadmin.py,
fichas_routes.py y paciente_routes.py.
══════════════════════════════════════════════════════════════
"""
import functools
import random
import string
from datetime import datetime, timedelta

import bcrypt
import jwt
from flask import request, jsonify

from config import JWT_SECRET_KEY


# ── Autenticación por token ────────────────────────────────────
def requiere_token(roles_permitidos=None):
    """Exige un JWT válido y, si se indican roles, que el rol del token esté entre ellos."""
    if roles_permitidos is None:
        roles_permitidos = []

    def decorador(f):
        @functools.wraps(f)
        def wrapper(*args, **kwargs):
            auth_header = request.headers.get("Authorization", "")
            token = auth_header.replace("Bearer ", "").strip()
            if not token:
                return jsonify({"success": False, "message": "Token requerido."}), 401
            try:
                payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=["HS256"])
            except jwt.ExpiredSignatureError:
                return jsonify({"success": False, "message": "Sesión expirada."}), 401
            except jwt.InvalidTokenError as e:
                print(f"[JWT INVALID] {e}")
                return jsonify({"success": False, "message": "Token inválido."}), 401
            if roles_permitidos and payload.get("rol") not in roles_permitidos:
                return jsonify({"success": False, "message": "Acceso denegado."}), 403
            request.usuario_actual = payload
            return f(*args, **kwargs)
        return wrapper
    return decorador


# ── Contraseñas ────────────────────────────────────────────────
def es_hash_bcrypt(valor):
    return isinstance(valor, str) and valor.startswith(("$2b$", "$2a$", "$2y$"))


def verificar_password(password_ingresada, valor_bd):
    """
    Devuelve (es_valida, necesita_migrar).
    necesita_migrar=True cuando la BD aún guarda la contraseña en texto plano
    y hay que convertirla a bcrypt.
    """
    if es_hash_bcrypt(valor_bd):
        es_valida = bcrypt.checkpw(
            password_ingresada.encode("utf-8"),
            valor_bd.encode("utf-8")
        )
        return es_valida, False
    es_valida = (password_ingresada == valor_bd)
    return es_valida, es_valida


# ── Auditoría ──────────────────────────────────────────────────
def registrar_auditoria(cursor, id_usuario, accion, ip=None):
    """Inserta un registro en `auditoria`. Si se pasa `ip`, se agrega al texto."""
    if ip:
        accion = f"{accion} ip={ip}"
    try:
        cursor.execute(
            "INSERT INTO auditoria (id_usuario, accion, fecha) VALUES (%s, %s, NOW())",
            (id_usuario, accion)
        )
    except Exception as e:
        print(f"[AUDITORIA WARN] {e}")


# ── Roles ──────────────────────────────────────────────────────
def get_id_rol(cursor, nombre_rol):
    cursor.execute("SELECT id_rol FROM roles WHERE nombre = %s LIMIT 1", (nombre_rol,))
    row = cursor.fetchone()
    if not row:
        raise ValueError(f"Rol '{nombre_rol}' no existe.")
    return row["id_rol"]


# ── Fichas ─────────────────────────────────────────────────────
def generar_codigo_ficha(fecha_str):
    """
    Genera un código de ficha con formato HC-YYYYMMDD-XXXXXX.
    XXXXXX = 6 caracteres alfanuméricos en mayúsculas, sin ambiguos (O, 0, I, 1, L).
    fecha_str esperado: 'YYYY-MM-DD'.
    """
    chars = [c for c in (string.ascii_uppercase + string.digits)
             if c not in ('O', '0', 'I', '1', 'L')]
    sufijo = ''.join(random.choices(chars, k=6))
    fecha_compact = fecha_str.replace('-', '') if fecha_str else datetime.today().strftime('%Y%m%d')
    return f"HC-{fecha_compact}-{sufijo}"


def calcular_hora_estimada(cursor, id_especialidad, fecha, numero_turno):
    cursor.execute("""
        SELECT hora_inicio, hora_fin, cupos_solicitados
        FROM agenda_medico
        WHERE id_especialidad = %s
          AND fecha = %s
          AND estado = 'aprobada'
        ORDER BY hora_inicio ASC
        LIMIT 1
    """, (id_especialidad, fecha))
    agenda = cursor.fetchone()
    if not agenda or agenda["hora_inicio"] is None:
        return None, None

    hora_inicio = agenda["hora_inicio"]
    hora_fin = agenda["hora_fin"]
    if isinstance(hora_inicio, timedelta):
        inicio = datetime(2000, 1, 1) + hora_inicio
    else:
        inicio = datetime.strptime(str(hora_inicio)[:5], "%H:%M")
    if isinstance(hora_fin, timedelta):
        fin = datetime(2000, 1, 1) + hora_fin
    else:
        fin = datetime.strptime(str(hora_fin)[:5], "%H:%M")

    minutos_totales = int((fin - inicio).total_seconds() / 60)
    cantidad_cupos = max(agenda["cupos_solicitados"] or 1, 1)
    tiempo_promedio = round(minutos_totales / cantidad_cupos)
    hora_estimada = inicio + timedelta(minutes=tiempo_promedio * (numero_turno - 1))
    return hora_estimada.strftime("%H:%M"), tiempo_promedio
