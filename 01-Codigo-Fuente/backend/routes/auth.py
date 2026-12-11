from flask import Blueprint, request, jsonify
from config import get_connection, JWT_SECRET_KEY, JWT_EXPIRES_MIN
from utils import verificar_password, registrar_auditoria
import bcrypt
import jwt
import datetime

auth = Blueprint('auth', __name__)

MAX_INTENTOS = 3
MINUTOS_BLOQUEO_PACIENTE = 30   # auto-unlock pacientes


@auth.route('/login', methods=['POST'])
def login():
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"success": False, "message": "Solicitud inválida."}), 400

    identificador = data.get('email') or data.get('identificador') or ''
    password      = data.get('password') or ''
    ip            = request.remote_addr or 'desconocida'

    if not isinstance(identificador, str) or not isinstance(password, str):
        return jsonify({"success": False, "message": "Solicitud inválida."}), 400

    identificador = identificador.strip()
    password = password.strip()

    if not identificador or not password:
        return jsonify({"success": False, "message": "Completa todos los campos."}), 400

    es_email = '@' in identificador
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        if es_email:
            cursor.execute("""
                SELECT u.id_usuario,
                       u.email,
                       u.password,
                       u.estado,
                       u.bloqueado,
                       u.bloqueado_hasta,
                       u.intentos_fallidos,
                       u.perfil_completo,
                       u.cuenta_autogenerada,
                       r.nombre AS rol
                FROM usuarios u
                JOIN roles r ON u.id_rol = r.id_rol
                WHERE LOWER(u.email) = %s
                  AND COALESCE(u.cuenta_autogenerada, FALSE) = FALSE
                LIMIT 1
            """, (identificador.lower(),))
        else:
            cursor.execute("""
                SELECT u.id_usuario,
                       u.email,
                       u.password,
                       u.estado,
                       u.bloqueado,
                       u.bloqueado_hasta,
                       u.intentos_fallidos,
                       u.perfil_completo,
                       u.cuenta_autogenerada,
                       r.nombre AS rol
                FROM usuarios u
                JOIN roles r ON u.id_rol = r.id_rol
                WHERE u.ci = %s
                  AND u.cuenta_autogenerada = TRUE
                LIMIT 1
            """, (identificador,))

        user = cursor.fetchone()

        if not user:
            return jsonify({"success": False, "message": "Credenciales incorrectas."}), 401

        if user["estado"] != "activo":
            return jsonify({
                "success": False,
                "message": "Tu cuenta está inactiva. Contacta al administrador."
            }), 403

        # ── Auto-unlock para pacientes (30 min) ────────────────────
        if user["bloqueado"] and user["rol"] == "paciente":
            bloqueado_hasta = user.get("bloqueado_hasta")
            if bloqueado_hasta and datetime.datetime.utcnow() >= bloqueado_hasta:
                # Ya pasaron los 30 minutos → desbloquear automáticamente
                cursor.execute("""
                    UPDATE usuarios
                    SET bloqueado = FALSE, bloqueado_hasta = NULL, intentos_fallidos = 0
                    WHERE id_usuario = %s
                """, (user["id_usuario"],))
                conn.commit()
                user["bloqueado"] = False
                user["intentos_fallidos"] = 0

        # ── Bloqueo manual (médicos/admins) ───────────────────────
        if user["bloqueado"]:
            rol = user["rol"]
            if rol == "paciente":
                # Calcular tiempo restante
                bloqueado_hasta = user.get("bloqueado_hasta")
                if bloqueado_hasta:
                    ahora = datetime.datetime.utcnow()
                    restante = bloqueado_hasta - ahora
                    minutos = max(0, int(restante.total_seconds() // 60))
                    segundos = max(0, int(restante.total_seconds() % 60))
                    return jsonify({
                        "success": False,
                        "bloqueado": True,
                        "tipo_bloqueo": "temporal",
                        "message": f"Cuenta bloqueada temporalmente. Se desbloqueará en {minutos}m {segundos}s."
                    }), 403
                else:
                    return jsonify({
                        "success": False,
                        "bloqueado": True,
                        "tipo_bloqueo": "temporal",
                        "message": "Cuenta bloqueada temporalmente. Intenta en 30 minutos."
                    }), 403
            else:
                return jsonify({
                    "success": False,
                    "bloqueado": True,
                    "tipo_bloqueo": "manual",
                    "message": "Cuenta bloqueada. Contacta al administrador para desbloquearla."
                }), 403

        es_valida, necesita_migrar = verificar_password(password, user["password"])

        if not es_valida:
            intentos = user["intentos_fallidos"] + 1
            if intentos >= MAX_INTENTOS:
                rol = user["rol"]
                if rol == "paciente":
                    # Bloqueo temporal: 30 minutos desde ahora
                    bloqueado_hasta = datetime.datetime.utcnow() + datetime.timedelta(minutes=MINUTOS_BLOQUEO_PACIENTE)
                    cursor.execute("""
                        UPDATE usuarios
                        SET intentos_fallidos = %s,
                            bloqueado = TRUE,
                            bloqueado_hasta = %s,
                            fecha_bloqueo = NOW()
                        WHERE id_usuario = %s
                    """, (intentos, bloqueado_hasta, user["id_usuario"]))
                    registrar_auditoria(cursor, user["id_usuario"], "BLOQUEADO_TEMP", ip)
                    conn.commit()
                    return jsonify({
                        "success": False,
                        "bloqueado": True,
                        "tipo_bloqueo": "temporal",
                        "message": f"Cuenta bloqueada por demasiados intentos. Se desbloqueará automáticamente en {MINUTOS_BLOQUEO_PACIENTE} minutos."
                    }), 403
                else:
                    # Bloqueo permanente: requiere acción del admin
                    cursor.execute("""
                        UPDATE usuarios
                        SET intentos_fallidos = %s,
                            bloqueado = TRUE,
                            bloqueado_hasta = NULL,
                            fecha_bloqueo = NOW()
                        WHERE id_usuario = %s
                    """, (intentos, user["id_usuario"]))
                    registrar_auditoria(cursor, user["id_usuario"], "BLOQUEADO", ip)
                    conn.commit()
                    return jsonify({
                        "success": False,
                        "bloqueado": True,
                        "tipo_bloqueo": "manual",
                        "message": "Cuenta bloqueada por demasiados intentos. Contacta al administrador para desbloquearla."
                    }), 403
            else:
                cursor.execute("""
                    UPDATE usuarios SET intentos_fallidos = %s WHERE id_usuario = %s
                """, (intentos, user["id_usuario"]))
                registrar_auditoria(cursor, user["id_usuario"], "INTENTO_FALLIDO", ip)
                conn.commit()
                restantes = MAX_INTENTOS - intentos
                return jsonify({
                    "success": False,
                    "message": f"Credenciales incorrectas. "
                               f"Te {'queda' if restantes == 1 else 'quedan'} "
                               f"{restantes} intento{'s' if restantes > 1 else ''}."
                }), 401

        # ── Login correcto ─────────────────────────────────────────
        if necesita_migrar:
            nuevo_hash = bcrypt.hashpw(
                password.encode('utf-8'), bcrypt.gensalt()
            ).decode('utf-8')
            cursor.execute("""
                UPDATE usuarios
                SET password = %s, intentos_fallidos = 0,
                    bloqueado_hasta = NULL, ultimo_acceso = NOW()
                WHERE id_usuario = %s
            """, (nuevo_hash, user["id_usuario"]))
        else:
            cursor.execute("""
                UPDATE usuarios
                SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = NOW()
                WHERE id_usuario = %s
            """, (user["id_usuario"],))

        registrar_auditoria(cursor, user["id_usuario"], "LOGIN_OK", ip)
        conn.commit()

        payload = {
            "sub":   str(user["id_usuario"]),
            "email": user["email"],
            "rol":   user["rol"],
            "iat":   datetime.datetime.utcnow(),
            "exp":   datetime.datetime.utcnow() + datetime.timedelta(minutes=JWT_EXPIRES_MIN)
        }
        token = jwt.encode(payload, JWT_SECRET_KEY, algorithm="HS256")

        return jsonify({
            "success": True,
            "token":   token,
            "user": {
                "id_usuario":          user["id_usuario"],
                "email":               user["email"],
                "rol":                 user["rol"],
                "perfil_completo":     bool(user["perfil_completo"]),
                "cuenta_autogenerada": bool(user.get("cuenta_autogenerada"))
            }
        }), 200

    except Exception as e:
        print(f"[AUTH ERROR] {e}")
        return jsonify({"success": False, "message": "Error interno del servidor."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()