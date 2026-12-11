from flask import Blueprint, request, jsonify
from config import get_connection
from utils import requiere_token, registrar_auditoria, verificar_password, get_id_rol
import bcrypt
import datetime
import secrets
import smtplib
from email.mime.image import MIMEImage
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from pathlib import Path

admin_bp = Blueprint('admin', __name__)
# ══════════════════════════════════════════════════════════════
# AUDITORÍA — GET /api/admin/auditoria
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/auditoria', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_auditoria():
    limit = request.args.get("limit", 100)
    try:
        limit = max(1, min(int(limit), 500))
    except (TypeError, ValueError):
        limit = 100

    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT a.id_log, a.accion, a.fecha,
                   u.email,
                   r.nombre AS rol
            FROM auditoria a
            LEFT JOIN usuarios u ON u.id_usuario = a.id_usuario
            LEFT JOIN roles r ON r.id_rol = u.id_rol
            ORDER BY a.fecha DESC, a.id_log DESC
            LIMIT %s
        """, (limit,))
        logs = cursor.fetchall()
        for log in logs:
            if log.get("fecha"):
                log["fecha"] = log["fecha"].isoformat()
        return jsonify({"success": True, "logs": logs}), 200
    except Exception as e:
        print(f"[AUDITORIA ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener auditoría."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


# ══════════════════════════════════════════════════════════════
# STATS — GET /api/admin/stats
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/stats', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def stats():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("""SELECT COUNT(*) AS t FROM usuarios u JOIN roles r ON u.id_rol=r.id_rol
                          WHERE r.nombre='medico' AND u.estado='activo'""")
        total_medicos = cursor.fetchone()["t"]

        cursor.execute("SELECT COUNT(*) AS t FROM pacientes")
        total_pacientes = cursor.fetchone()["t"]

        # Generar cupos del día automáticamente si no existen
        _generar_cupos_hoy(cursor)
        conn.commit()

        cursor.execute("SELECT COUNT(*) AS t FROM fichas WHERE DATE(fecha_registro)=CURDATE()")
        fichas_hoy = cursor.fetchone()["t"]

        cursor.execute("""SELECT COALESCE(SUM(cantidad_maxima - cantidad_reservada),0) AS t
                          FROM cupos WHERE fecha=CURDATE()""")
        cupos_disponibles = cursor.fetchone()["t"]

        cursor.execute("SELECT COUNT(*) AS t FROM usuarios WHERE bloqueado=TRUE")
        bloqueados = cursor.fetchone()["t"]

        cursor.execute("""SELECT COUNT(*) AS t FROM solicitudes_especialidad
                          WHERE estado='pendiente'""")
        solicitudes_pendientes = cursor.fetchone()["t"]

        return jsonify({
            "success":               True,
            "total_medicos":         total_medicos,
            "total_pacientes":       total_pacientes,
            "fichas_hoy":            fichas_hoy,
            "cupos_disponibles":     cupos_disponibles,
            "bloqueados":            bloqueados,
            "solicitudes_pendientes":solicitudes_pendientes
        }), 200
    except Exception as e:
        print(f"[ADMIN STATS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener estadísticas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ACTIVIDAD MÉDICOS HOY — GET /api/admin/actividad_medicos
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/actividad_medicos', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def actividad_medicos():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT u.id_usuario, u.email, u.ultimo_acceso,
                   CONCAT(m.nombre,' ',m.apellido_paterno)         AS nombre,
                   GROUP_CONCAT(DISTINCT e.nombre SEPARATOR ', ')  AS especialidad,
                   COUNT(DISTINCT f.id_ficha)                      AS fichas_hoy,
                   COALESCE(MAX(c.cantidad_maxima),0)              AS cupo_max,
                   (DATE(u.ultimo_acceso)=CURDATE())               AS sesion_hoy
            FROM usuarios u
            JOIN roles r ON u.id_rol=r.id_rol
            LEFT JOIN medicos m              ON m.id_medico      =u.id_medico
            LEFT JOIN medico_especialidad me ON me.id_medico     =m.id_medico
            LEFT JOIN especialidades e       ON e.id_especialidad=me.id_especialidad
            LEFT JOIN fichas f               ON f.id_medico      =m.id_medico
                                            AND DATE(f.fecha_registro)=CURDATE()
            LEFT JOIN cupos c               ON c.id_especialidad =me.id_especialidad
                                            AND c.fecha          =CURDATE()
            WHERE r.nombre='medico' AND u.estado='activo'
            GROUP BY u.id_usuario, u.email, u.ultimo_acceso, m.nombre, m.apellido_paterno
            ORDER BY fichas_hoy DESC
        """)
        medicos = cursor.fetchall()
        for m in medicos:
            m["sesion_hoy"] = bool(m["sesion_hoy"])
        return jsonify({"success": True, "medicos": medicos}), 200
    except Exception as e:
        print(f"[ACTIVIDAD MEDICOS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener actividad."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ESPECIALIDADES CON CUPOS — GET /api/admin/especialidades
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidades', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def especialidades():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT e.id_especialidad, e.nombre, e.descripcion, e.estado,
                   e.cupo_referencial,
                   COUNT(DISTINCT me.id_medico)             AS total_medicos,
                   COALESCE(c.cantidad_maxima,   0)         AS cantidad_maxima,
                   COALESCE(c.cantidad_reservada,0)         AS cantidad_reservada
            FROM especialidades e
            LEFT JOIN medico_especialidad me ON me.id_especialidad=e.id_especialidad
            LEFT JOIN cupos c                ON c.id_especialidad =e.id_especialidad
                                             AND c.fecha=CURDATE()
            GROUP BY e.id_especialidad, e.nombre, e.descripcion, e.estado,
                     e.cupo_referencial, c.cantidad_maxima, c.cantidad_reservada
            ORDER BY e.estado DESC, e.nombre
        """)
        return jsonify({"success": True, "especialidades": cursor.fetchall()}), 200
    except Exception as e:
        print(f"[ESPECIALIDADES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener especialidades."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ALERTAS — GET /api/admin/alertas
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/alertas', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def alertas():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        lista  = []

        # Alertas de la tabla alertas
        cursor.execute("""
            SELECT a.nivel, a.mensaje, e.nombre AS especialidad
            FROM alertas a
            LEFT JOIN especialidades e ON e.id_especialidad=a.id_especialidad
            WHERE DATE(a.fecha)=CURDATE()
            ORDER BY FIELD(a.nivel,'rojo','amarillo','verde'), a.fecha DESC
            LIMIT 10
        """)
        lista.extend(cursor.fetchall())

        # Especialidades llenas
        cursor.execute("""
            SELECT e.nombre, c.cantidad_maxima, c.cantidad_reservada
            FROM cupos c JOIN especialidades e ON e.id_especialidad=c.id_especialidad
            WHERE c.fecha=CURDATE() AND c.cantidad_reservada>=c.cantidad_maxima
        """)
        for ll in cursor.fetchall():
            lista.insert(0, {"nivel":"rojo",
                "mensaje": f"{ll['nombre']} lleno ({ll['cantidad_reservada']}/{ll['cantidad_maxima']} cupos)."})

        # Especialidades al 80%
        cursor.execute("""
            SELECT e.nombre, c.cantidad_maxima, c.cantidad_reservada
            FROM cupos c JOIN especialidades e ON e.id_especialidad=c.id_especialidad
            WHERE c.fecha=CURDATE() AND c.cantidad_maxima>0
              AND (c.cantidad_reservada/c.cantidad_maxima)>=0.8
              AND c.cantidad_reservada<c.cantidad_maxima
        """)
        for ca in cursor.fetchall():
            pct = round((ca["cantidad_reservada"]/ca["cantidad_maxima"])*100)
            lista.append({"nivel":"amarillo",
                "mensaje": f"{ca['nombre']} al {pct}% ({ca['cantidad_reservada']}/{ca['cantidad_maxima']} cupos)."})

        # Solicitudes de especialidad pendientes
        cursor.execute("SELECT COUNT(*) AS t FROM solicitudes_especialidad WHERE estado='pendiente'")
        pend = cursor.fetchone()["t"]
        if pend > 0:
            lista.insert(0, {"nivel":"amarillo",
                "mensaje": f"Hay {pend} solicitud(es) de especialidad pendiente(s) de aprobación."})

        return jsonify({"success": True, "alertas": lista}), 200
    except Exception as e:
        print(f"[ALERTAS ERROR] {e}")
        return jsonify({"success": False, "alertas": []}), 200
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# SOLICITUDES DE ESPECIALIDAD — GET /api/admin/solicitudes_especialidad
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/solicitudes_especialidad', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_solicitudes_especialidad():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT se.id,
                   CONCAT(m.nombre,' ',m.apellido_paterno) AS medico,
                   u.email,
                   e.nombre   AS especialidad,
                   se.estado,
                   se.fecha
            FROM solicitudes_especialidad se
            JOIN medicos       m ON m.id_medico      =se.id_medico
            JOIN especialidades e ON e.id_especialidad=se.id_especialidad
            JOIN usuarios      u ON u.id_medico      =m.id_medico
            ORDER BY FIELD(se.estado,'pendiente','aprobada','rechazada'), se.fecha DESC
        """)
        lista = cursor.fetchall()
        for item in lista:
            if item.get("fecha"):
                item["fecha"] = item["fecha"].isoformat()
        return jsonify({"success": True, "solicitudes": lista}), 200
    except Exception as e:
        print(f"[SOLICITUDES ESP ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener solicitudes."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# RESPONDER SOLICITUD ESPECIALIDAD — PUT /api/admin/solicitud_especialidad/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/solicitud_especialidad/<int:id>', methods=['PUT'])
@requiere_token(["admin"])
def responder_solicitud_especialidad(id):
    data   = request.get_json(silent=True) or {}
    estado = (data.get("estado") or "").strip()
    if estado not in ("aprobada", "rechazada"):
        return jsonify({"success": False, "message": "Estado inválido."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Obtener la solicitud
        cursor.execute("""
            SELECT se.id, se.id_medico, se.id_especialidad, se.estado
            FROM solicitudes_especialidad se WHERE se.id=%s LIMIT 1
        """, (id,))
        sol = cursor.fetchone()
        if not sol:
            return jsonify({"success": False, "message": "Solicitud no encontrada."}), 404
        if sol["estado"] != "pendiente":
            return jsonify({"success": False, "message": "Esta solicitud ya fue procesada."}), 400

        # Actualizar estado
        cursor.execute(
            "UPDATE solicitudes_especialidad SET estado=%s WHERE id=%s", (estado, id)
        )

        # Si aprobada → insertar en medico_especialidad
        if estado == "aprobada":
            cursor.execute("""
                SELECT id_medico FROM medico_especialidad
                WHERE id_medico=%s AND id_especialidad=%s LIMIT 1
            """, (sol["id_medico"], sol["id_especialidad"]))
            if not cursor.fetchone():
                cursor.execute("""
                    INSERT INTO medico_especialidad (id_medico, id_especialidad)
                    VALUES (%s, %s)
                """, (sol["id_medico"], sol["id_especialidad"]))

        id_usuario = request.usuario_actual.get("sub")
        registrar_auditoria(cursor, id_usuario,
                             f"SOLICITUD_ESP_{estado.upper()} id={id}")
        conn.commit()

        msg = "Especialidad aprobada y asignada al médico." if estado == "aprobada" else "Solicitud rechazada."
        return jsonify({"success": True, "message": msg}), 200

    except Exception as e:
        print(f"[RESPONDER SOL ESP ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al procesar solicitud."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# PACIENTES — GET /api/admin/pacientes
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/pacientes', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_pacientes():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT p.id_paciente, p.ci, p.nombre, p.apellido_paterno, p.apellido_materno,
                   p.telefono, p.fecha_nacimiento, p.fecha_registro,
                   COUNT(f.id_ficha) AS total_fichas
            FROM pacientes p
            LEFT JOIN fichas f ON f.id_paciente=p.id_paciente
            GROUP BY p.id_paciente
            ORDER BY p.fecha_registro DESC
        """)
        lista = cursor.fetchall()
        for item in lista:
            if item.get("fecha_nacimiento"):
                item["fecha_nacimiento"] = item["fecha_nacimiento"].isoformat()
            if item.get("fecha_registro"):
                item["fecha_registro"] = item["fecha_registro"].isoformat()
        return jsonify({"success": True, "pacientes": lista}), 200
    except Exception as e:
        print(f"[PACIENTES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener pacientes."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# HISTORIAL PACIENTE — GET /api/admin/paciente/<id>/historial
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/paciente/<int:id>/historial', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def historial_paciente(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT f.id_ficha, f.fecha, f.numero_turno,
                   e.nombre  AS especialidad,
                   CONCAT(m.nombre,' ',m.apellido_paterno) AS medico,
                   ef.nombre AS estado
            FROM fichas f
            JOIN especialidades  e  ON e.id_especialidad=f.id_especialidad
            JOIN estados_ficha   ef ON ef.id_estado     =f.id_estado
            LEFT JOIN medicos    m  ON m.id_medico      =f.id_medico
            WHERE f.id_paciente=%s
            ORDER BY f.fecha DESC, f.numero_turno ASC
        """, (id,))
        historial = cursor.fetchall()
        for h in historial:
            if h.get("fecha"): h["fecha"] = str(h["fecha"])
        return jsonify({"success": True, "historial": historial}), 200
    except Exception as e:
        print(f"[HISTORIAL ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener historial."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# FICHAS DEL DÍA — GET /api/admin/fichas
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/fichas', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def fichas_dia():
    fecha         = request.args.get("fecha") or datetime.date.today().isoformat()
    id_esp        = request.args.get("especialidad") or None
    estado_filtro = request.args.get("estado")       or None

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("SELECT id_especialidad, nombre FROM especialidades ORDER BY nombre")
        especialidades = cursor.fetchall()

        query  = """
            SELECT f.id_ficha, f.codigo_ficha, f.numero_turno, f.fecha,
                   CONCAT(p.nombre,' ',p.apellido_paterno) AS paciente,
                   e.nombre  AS especialidad,
                   CONCAT(m.nombre,' ',m.apellido_paterno) AS medico,
                   ef.nombre AS estado
            FROM fichas f
            JOIN pacientes      p  ON p.id_paciente    =f.id_paciente
            JOIN especialidades e  ON e.id_especialidad =f.id_especialidad
            JOIN estados_ficha  ef ON ef.id_estado      =f.id_estado
            LEFT JOIN medicos   m  ON m.id_medico       =f.id_medico
            WHERE f.fecha=%s
        """
        params = [fecha]
        if id_esp:
            query += " AND f.id_especialidad=%s"; params.append(id_esp)
        if estado_filtro:
            query += " AND ef.nombre=%s"; params.append(estado_filtro)
        query += " ORDER BY f.numero_turno ASC"

        cursor.execute(query, params)
        fichas = cursor.fetchall()
        for f in fichas:
            if f.get("fecha"): f["fecha"] = str(f["fecha"])

        return jsonify({"success": True, "fichas": fichas,
                        "especialidades": especialidades}), 200
    except Exception as e:
        print(f"[FICHAS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener fichas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CANCELAR FICHA — PUT /api/admin/ficha/<id>/cancelar
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/ficha/<int:id>/cancelar', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def cancelar_ficha(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("SELECT id_estado FROM estados_ficha WHERE nombre='cancelada' LIMIT 1")
        est = cursor.fetchone()
        if not est:
            return jsonify({"success": False, "message": "Estado 'cancelada' no configurado."}), 400

        cursor.execute("""
            SELECT f.id_ficha, ef.nombre AS estado
            FROM fichas f JOIN estados_ficha ef ON ef.id_estado=f.id_estado
            WHERE f.id_ficha=%s LIMIT 1
        """, (id,))
        ficha = cursor.fetchone()
        if not ficha:
            return jsonify({"success": False, "message": "Ficha no encontrada."}), 404
        if ficha["estado"] != "pendiente":
            return jsonify({"success": False,
                            "message": f"No se puede cancelar una ficha en estado '{ficha['estado']}'."}), 400

        cursor.execute("UPDATE fichas SET id_estado=%s WHERE id_ficha=%s", (est["id_estado"], id))
        cursor.execute("""
            UPDATE cupos c JOIN fichas f ON f.id_especialidad=c.id_especialidad AND c.fecha=f.fecha
            SET c.cantidad_reservada=GREATEST(c.cantidad_reservada-1,0)
            WHERE f.id_ficha=%s
        """, (id,))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"), f"CANCELAR_FICHA id={id}")
        conn.commit()
        return jsonify({"success": True, "message": "Ficha cancelada correctamente."}), 200
    except Exception as e:
        print(f"[CANCELAR FICHA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al cancelar ficha."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CREAR MÉDICO — POST /api/crear_medico
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/crear_medico', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def crear_medico():
    data     = request.get_json(silent=True)
    if not data:
        return jsonify({"success": False, "message": "Solicitud inválida."}), 400

    email    = (data.get("email")    or "").strip().lower()
    password = (data.get("password") or "").strip()

    if not email or not password:
        return jsonify({"success": False, "message": "Email y contraseña son obligatorios."}), 400
    if not email.endswith("@gmail.com"):
        return jsonify({"success": False, "message": "El correo debe ser @gmail.com"}), 400
    if len(password) < 8:
        return jsonify({"success": False, "message": "Mínimo 8 caracteres."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("SELECT id_usuario FROM usuarios WHERE LOWER(email)=%s LIMIT 1", (email,))
        if cursor.fetchone():
            return jsonify({"success": False, "message": "Ese correo ya está registrado."}), 409

        id_rol        = get_id_rol(cursor, "medico")
        password_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

        cursor.execute("""
            INSERT INTO usuarios (email, password, id_rol, estado, perfil_completo,
                                  intentos_fallidos, bloqueado, fecha_registro)
            VALUES (%s,%s,%s,'activo',FALSE,0,FALSE,NOW())
        """, (email, password_hash, id_rol))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"), f"CREAR_MEDICO email={email}")
        conn.commit()
        return jsonify({"success": True, "message": "Médico creado correctamente."}), 201

    except ValueError as e:
        return jsonify({"success": False, "message": str(e)}), 400
    except Exception as e:
        print(f"[CREAR MEDICO ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error interno al crear el médico."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()



# ══════════════════════════════════════════════════════════════
# CREAR ESPECIALIDAD — POST /api/admin/especialidad
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidad', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def crear_especialidad():
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"success": False, "message": "Solicitud inválida."}), 400

    nombre      = (data.get("nombre")      or "").strip()
    descripcion = (data.get("descripcion") or "").strip()

    if not nombre or not descripcion:
        return jsonify({"success": False, "message": "Nombre y descripción son obligatorios."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute(
            "SELECT id_especialidad FROM especialidades WHERE nombre = %s LIMIT 1", (nombre,)
        )
        if cursor.fetchone():
            return jsonify({"success": False, "message": "Ya existe una especialidad con ese nombre."}), 409

        cursor.execute(
            "INSERT INTO especialidades (nombre, descripcion, estado) VALUES (%s, %s, 'activa')",
            (nombre, descripcion)
        )
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"CREAR_ESPECIALIDAD nombre={nombre}")
        conn.commit()
        return jsonify({"success": True, "message": f"Especialidad '{nombre}' creada correctamente."}), 201

    except Exception as e:
        print(f"[CREAR ESPECIALIDAD ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al crear especialidad."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# EDITAR ESPECIALIDAD — PUT /api/admin/especialidad/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidad/<int:id>', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def editar_especialidad(id):
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"success": False, "message": "Solicitud inválida."}), 400

    nombre      = (data.get("nombre")      or "").strip()
    descripcion = (data.get("descripcion") or "").strip()

    if not nombre or not descripcion:
        return jsonify({"success": False, "message": "Nombre y descripción son obligatorios."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute(
            "SELECT id_especialidad FROM especialidades WHERE id_especialidad = %s LIMIT 1", (id,)
        )
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Especialidad no encontrada."}), 404

        cursor.execute(
            "SELECT id_especialidad FROM especialidades WHERE nombre = %s AND id_especialidad != %s LIMIT 1",
            (nombre, id)
        )
        if cursor.fetchone():
            return jsonify({"success": False, "message": "Ya existe otra especialidad con ese nombre."}), 409

        cursor.execute(
            "UPDATE especialidades SET nombre = %s, descripcion = %s WHERE id_especialidad = %s",
            (nombre, descripcion, id)
        )
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"EDITAR_ESPECIALIDAD id={id} nombre={nombre}")
        conn.commit()
        return jsonify({"success": True, "message": "Especialidad actualizada correctamente."}), 200

    except Exception as e:
        print(f"[EDITAR ESPECIALIDAD ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al editar especialidad."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CAMBIAR ESTADO ESPECIALIDAD — PUT /api/admin/especialidad/<id>/estado
# activa ↔ inactiva  (nunca se elimina si tiene médicos o fichas)
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidad/<int:id>/estado', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def estado_especialidad(id):
    data  = request.get_json(silent=True) or {}
    nuevo = (data.get("estado") or "").strip()
    if nuevo not in ("activa", "inactiva"):
        return jsonify({"success": False, "message": "Estado inválido."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute(
            "SELECT nombre, estado FROM especialidades WHERE id_especialidad = %s LIMIT 1", (id,)
        )
        esp = cursor.fetchone()
        if not esp:
            return jsonify({"success": False, "message": "Especialidad no encontrada."}), 404

        cursor.execute(
            "UPDATE especialidades SET estado = %s WHERE id_especialidad = %s", (nuevo, id)
        )
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"ESTADO_ESPECIALIDAD id={id} estado={nuevo}")
        conn.commit()
        accion = "activada" if nuevo == "activa" else "desactivada"
        return jsonify({"success": True, "message": f"Especialidad '{esp['nombre']}' {accion}."}), 200

    except Exception as e:
        print(f"[ESTADO ESPECIALIDAD ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al cambiar estado."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ELIMINAR ESPECIALIDAD — DELETE /api/admin/especialidad/<id>
# Solo si no tiene médicos asignados ni fichas registradas
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidad/<int:id>', methods=['DELETE'])
@requiere_token(["admin", "superadmin"])
def eliminar_especialidad(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute(
            "SELECT nombre FROM especialidades WHERE id_especialidad = %s LIMIT 1", (id,)
        )
        esp = cursor.fetchone()
        if not esp:
            return jsonify({"success": False, "message": "Especialidad no encontrada."}), 404

        # Verificar médicos asignados
        cursor.execute(
            "SELECT COUNT(*) AS t FROM medico_especialidad WHERE id_especialidad = %s", (id,)
        )
        if cursor.fetchone()["t"] > 0:
            return jsonify({"success": False,
                            "message": f"No se puede eliminar '{esp['nombre']}': tiene médicos asignados. Desactívala mejor."}), 400

        # Verificar fichas registradas
        cursor.execute(
            "SELECT COUNT(*) AS t FROM fichas WHERE id_especialidad = %s", (id,)
        )
        if cursor.fetchone()["t"] > 0:
            return jsonify({"success": False,
                            "message": f"No se puede eliminar '{esp['nombre']}': tiene fichas registradas. Desactívala mejor."}), 400

        # Verificar solicitudes de especialidad
        cursor.execute(
            "SELECT COUNT(*) AS t FROM solicitudes_especialidad WHERE id_especialidad = %s", (id,)
        )
        if cursor.fetchone()["t"] > 0:
            return jsonify({"success": False,
                            "message": f"No se puede eliminar '{esp['nombre']}': tiene solicitudes pendientes."}), 400

        cursor.execute("DELETE FROM especialidades WHERE id_especialidad = %s", (id,))
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"ELIMINAR_ESPECIALIDAD nombre={esp['nombre']}")
        conn.commit()
        return jsonify({"success": True, "message": f"Especialidad '{esp['nombre']}' eliminada."}), 200

    except Exception as e:
        print(f"[ELIMINAR ESPECIALIDAD ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al eliminar especialidad."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# HELPER — Generar cupos del día si no existen
# Se llama automáticamente en stats y fichas
# ══════════════════════════════════════════════════════════════
def _generar_cupos_hoy(cursor):
    """
    Para cada especialidad activa con cupo_referencial > 0,
    inserta un registro en cupos para hoy si no existe.
    """
    try:
        cursor.execute("""
            INSERT INTO cupos (id_especialidad, fecha, cantidad_maxima, cantidad_reservada)
            SELECT e.id_especialidad, CURDATE(), e.cupo_referencial, 0
            FROM especialidades e
            WHERE e.estado = 'activa'
              AND e.cupo_referencial > 0
              AND NOT EXISTS (
                SELECT 1 FROM cupos c
                WHERE c.id_especialidad = e.id_especialidad
                  AND c.fecha = CURDATE()
              )
        """)
    except Exception as e:
        print(f"[GENERAR CUPOS WARN] {e}")


# ══════════════════════════════════════════════════════════════
# GENERAR CUPOS MANUAL — POST /api/admin/generar_cupos
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/generar_cupos', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def generar_cupos_manual():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Contar cuántas especialidades ya tienen cupos hoy
        cursor.execute("""
            SELECT COUNT(*) AS t FROM cupos WHERE fecha = CURDATE()
        """)
        ya_existian = cursor.fetchone()["t"]

        _generar_cupos_hoy(cursor)
        conn.commit()

        # Contar cuántos se generaron
        cursor.execute("""
            SELECT COUNT(*) AS t FROM cupos WHERE fecha = CURDATE()
        """)
        total = cursor.fetchone()["t"]
        nuevos = total - ya_existian

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"GENERAR_CUPOS_MANUAL nuevos={nuevos}")
        conn.commit()

        if nuevos == 0:
            return jsonify({
                "success": True,
                "message": f"Los cupos de hoy ya estaban generados ({total} especialidades)."
            }), 200

        return jsonify({
            "success": True,
            "message": f"Se generaron {nuevos} cupo(s) nuevos para hoy. Total: {total} especialidades."
        }), 200

    except Exception as e:
        print(f"[GENERAR CUPOS ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al generar cupos."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CONFIGURAR CUPO FIJO — PUT /api/admin/especialidad/<id>/cupo
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/especialidad/<int:id>/cupo', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def configurar_cupo(id):
    data            = request.get_json(silent=True) or {}
    cupo_referencial = data.get("cupo_diario")  # el JS manda "cupo_diario", lo mapeamos

    if cupo_referencial is None or not isinstance(cupo_referencial, int) or cupo_referencial < 1:
        return jsonify({"success": False,
                        "message": "El cupo diario debe ser un número entero mayor a 0."}), 400
    if cupo_referencial > 200:
        return jsonify({"success": False,
                        "message": "El cupo máximo permitido es 200 pacientes por día."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute(
            "SELECT nombre FROM especialidades WHERE id_especialidad = %s LIMIT 1", (id,)
        )
        esp = cursor.fetchone()
        if not esp:
            return jsonify({"success": False, "message": "Especialidad no encontrada."}), 404

        # Actualizar cupo fijo
        cursor.execute(
            "UPDATE especialidades SET cupo_referencial = %s WHERE id_especialidad = %s",
            (cupo_referencial, id)
        )

        # También actualizar el cupo de HOY si ya existe
        cursor.execute("""
            UPDATE cupos SET cantidad_maxima = %s
            WHERE id_especialidad = %s AND fecha = CURDATE()
        """, (cupo_referencial, id))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"CONFIGURAR_CUPO esp={esp['nombre']} cupo={cupo_referencial}")
        conn.commit()

        return jsonify({
            "success": True,
            "message": f"Cupo de '{esp['nombre']}' actualizado a {cupo_referencial} pacientes/día."
        }), 200

    except Exception as e:
        print(f"[CONFIGURAR CUPO ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al configurar cupo."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — LISTAR SOLICITUDES — GET /api/admin/agendas
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/agendas', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_agendas():
    estado_filtro = request.args.get("estado") or None
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        query = """
            SELECT
                a.id_agenda,
                a.fecha,
                a.turno,
                a.hora_inicio,
                a.hora_fin,
                a.cupos_solicitados,
                a.cupos_aprobados,
                a.cupos_ocupados,
                a.estado,
                a.motivo_rechazo,
                a.fecha_solicitud,
                CONCAT(m.nombre,' ',m.apellido_paterno) AS medico,
                m.id_medico,
                e.nombre   AS especialidad,
                e.id_especialidad,
                -- Nivel de alerta
                CASE
                    WHEN a.estado = 'revision' AND a.cupos_ocupados > 0 THEN 'rojo'
                    WHEN a.estado = 'revision' AND a.cupos_ocupados = 0 THEN 'amarillo'
                    WHEN a.estado = 'pendiente' THEN 'verde'
                    ELSE 'verde'
                END AS nivel_alerta,
                ROUND(
                    TIME_TO_SEC(TIMEDIFF(a.hora_fin, a.hora_inicio)) / 60
                    / a.cupos_solicitados
                ) AS tiempo_promedio
            FROM agenda_medico a
            JOIN medicos      m ON m.id_medico       = a.id_medico
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
        """
        params = []
        if estado_filtro:
            query += " WHERE a.estado = %s"
            params.append(estado_filtro)
        else:
            query += " WHERE a.estado IN ('pendiente','revision')"

        query += " ORDER BY FIELD(nivel_alerta,'rojo','amarillo','verde'), a.fecha_solicitud DESC"

        cursor.execute(query, params)
        agendas = cursor.fetchall()
        for ag in agendas:
            if ag.get("fecha"):          ag["fecha"]          = str(ag["fecha"])
            if ag.get("hora_inicio"):    ag["hora_inicio"]    = str(ag["hora_inicio"])
            if ag.get("hora_fin"):       ag["hora_fin"]        = str(ag["hora_fin"])
            if ag.get("fecha_solicitud"):ag["fecha_solicitud"] = ag["fecha_solicitud"].isoformat()

        return jsonify({"success": True, "agendas": agendas}), 200

    except Exception as e:
        print(f"[ADMIN AGENDAS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener agendas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — APROBAR/RECHAZAR — PUT /api/admin/agenda/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/agenda/<int:id>', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def responder_agenda(id):
    data    = request.get_json(silent=True) or {}
    accion  = (data.get("accion")  or "").strip()  # aprobar | rechazar
    motivo  = (data.get("motivo")  or "").strip()

    if accion not in ("aprobar", "rechazar"):
        return jsonify({"success": False, "message": "Acción inválida."}), 400
    if accion == "rechazar" and not motivo:
        return jsonify({"success": False,
                        "message": "Debes indicar el motivo del rechazo."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Obtener agenda
        cursor.execute("""
            SELECT a.*, 
                   CONCAT(m.nombre,' ',m.apellido_paterno) AS medico_nombre,
                   e.nombre AS especialidad_nombre,
                   u.id_usuario AS id_usuario_medico
            FROM agenda_medico a
            JOIN medicos m ON m.id_medico = a.id_medico
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            JOIN usuarios u ON u.id_medico = m.id_medico
            WHERE a.id_agenda = %s LIMIT 1
        """, (id,))
        agenda = cursor.fetchone()
        if not agenda:
            return jsonify({"success": False, "message": "Agenda no encontrada."}), 404

        if agenda["estado"] not in ("pendiente", "revision"):
            return jsonify({"success": False,
                            "message": "Esta agenda ya fue procesada."}), 400

        id_usuario_admin  = request.usuario_actual.get("sub")
        id_usuario_medico = agenda["id_usuario_medico"]

        if accion == "aprobar":
            # Actualizar agenda
            cursor.execute("""
                UPDATE agenda_medico
                SET estado          = 'aprobada',
                    cupos_aprobados = cupos_solicitados,
                    motivo_rechazo  = NULL
                WHERE id_agenda = %s
            """, (id,))

            # Insertar o actualizar en tabla cupos
            cursor.execute("""
                INSERT INTO cupos (id_especialidad, fecha, cantidad_maxima, cantidad_reservada)
                VALUES (%s, %s, %s, 0)
                ON DUPLICATE KEY UPDATE
                    cantidad_maxima = cantidad_maxima + VALUES(cantidad_maxima)
            """, (agenda["id_especialidad"], agenda["fecha"], agenda["cupos_solicitados"]))

            # Guardar historial
            cursor.execute("""
                INSERT INTO agenda_historial
                    (id_agenda, cupos_anterior, cupos_nuevo,
                     estado_anterior, estado_nuevo, motivo, fecha, id_usuario)
                VALUES (%s, %s, %s, %s, 'aprobada', 'Aprobada por admin', NOW(), %s)
            """, (id, agenda["cupos_solicitados"], agenda["cupos_solicitados"],
                  agenda["estado"], id_usuario_admin))

            # Notificar al médico
            cursor.execute("""
                INSERT INTO notificaciones
                    (id_usuario, mensaje, tipo, fecha, estado)
                VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
            """, (id_usuario_medico,
                  f"✅ Tu agenda del {agenda['fecha']} ({agenda['turno']}) "
                  f"fue APROBADA. Ya está visible para los pacientes. "
                  f"Cupos: {agenda['cupos_solicitados']}"))

            # Si hay pacientes en revisión notificarles que vuelve a estar activa
            if agenda["cupos_ocupados"] > 0:
                cursor.execute("""
                    SELECT f.id_ficha, p.id_paciente,
                           CONCAT(p.nombre,' ',p.apellido_paterno) AS paciente
                    FROM fichas f
                    JOIN pacientes p ON p.id_paciente = f.id_paciente
                    JOIN estados_ficha ef ON ef.id_estado = f.id_estado
                    WHERE f.id_agenda = %s AND ef.nombre != 'cancelada'
                """, (id,))
                fichas = cursor.fetchall()

                # Notificar a pacientes con cuenta
                for ficha in fichas:
                    cursor.execute("""
                        SELECT u.id_usuario FROM usuarios u
                        JOIN pacientes p ON p.id_paciente = %s
                        WHERE u.id_paciente = p.id_paciente LIMIT 1
                    """, (ficha["id_paciente"],))
                    u_pac = cursor.fetchone()
                    if u_pac:
                        cursor.execute("""
                            INSERT INTO notificaciones
                                (id_usuario, mensaje, tipo, fecha, estado)
                            VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
                        """, (u_pac["id_usuario"],
                              f"✅ Tu cita del {agenda['fecha']} ({agenda['turno']}) "
                              f"con {agenda['medico_nombre']} fue confirmada."))

            _confirmar_fichas_preasignadas(
                cursor, agenda, agenda["cupos_solicitados"]
            )

            msg = f"Agenda aprobada y publicada para pacientes."

        else:  # rechazar
            cursor.execute("""
                UPDATE agenda_medico
                SET estado         = 'rechazada',
                    motivo_rechazo = %s
                WHERE id_agenda = %s
            """, (motivo, id))

            # Guardar historial
            cursor.execute("""
                INSERT INTO agenda_historial
                    (id_agenda, cupos_anterior, cupos_nuevo,
                     estado_anterior, estado_nuevo, motivo, fecha, id_usuario)
                VALUES (%s, %s, %s, %s, 'rechazada', %s, NOW(), %s)
            """, (id, agenda["cupos_solicitados"], agenda["cupos_solicitados"],
                  agenda["estado"], motivo, id_usuario_admin))

            # Notificar al médico con motivo
            cursor.execute("""
                INSERT INTO notificaciones
                    (id_usuario, mensaje, tipo, fecha, estado)
                VALUES (%s, %s, 'rechazo', NOW(), 'no_leido')
            """, (id_usuario_medico,
                  f"❌ Tu agenda del {agenda['fecha']} ({agenda['turno']}) "
                  f"fue RECHAZADA. Motivo: {motivo}. "
                  f"Por favor crea una nueva solicitud."))

            # Si había pacientes con ficha notificarles
            if agenda["cupos_ocupados"] > 0:
                cursor.execute("""
                    SELECT f.id_ficha, p.id_paciente
                    FROM fichas f
                    JOIN pacientes p ON p.id_paciente = f.id_paciente
                    JOIN estados_ficha ef ON ef.id_estado = f.id_estado
                    WHERE f.id_agenda = %s AND ef.nombre != 'cancelada'
                """, (id,))
                fichas = cursor.fetchall()
                for ficha in fichas:
                    cursor.execute("""
                        SELECT u.id_usuario FROM usuarios u
                        WHERE u.id_paciente = %s LIMIT 1
                    """, (ficha["id_paciente"],))
                    u_pac = cursor.fetchone()
                    if u_pac:
                        cursor.execute("""
                            INSERT INTO notificaciones
                                (id_usuario, mensaje, tipo, fecha, estado)
                            VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
                        """, (u_pac["id_usuario"],
                              f"⚠️ Tu cita del {agenda['fecha']} ({agenda['turno']}) "
                              f"fue cancelada por ajuste de agenda médica. "
                              f"Por favor saca una nueva ficha."))

            msg = "Agenda rechazada. Se notificó al médico."

        registrar_auditoria(cursor, id_usuario_admin,
                             f"AGENDA_{accion.upper()} id={id}")
        conn.commit()
        return jsonify({"success": True, "message": msg}), 200

    except Exception as e:
        print(f"[RESPONDER AGENDA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al procesar la agenda."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICOS — VISTA TARJETAS — GET /api/admin/medicos/tarjetas
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/medicos/tarjetas', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def medicos_tarjetas():
    id_especialidad = request.args.get("especialidad") or None
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        query = """
            SELECT
                u.id_usuario,
                u.email,
                u.estado,
                u.perfil_completo,
                u.ultimo_acceso,
                m.id_medico,
                m.nombre,
                m.apellido_paterno,
                m.telefono,
                m.matricula_profesional,
                GROUP_CONCAT(DISTINCT e.nombre ORDER BY e.nombre SEPARATOR ', ') AS especialidades,
                -- Fichas hoy
                COUNT(DISTINCT f.id_ficha) AS fichas_hoy,
                -- Completadas hoy
                SUM(CASE WHEN ef.nombre = 'completada' THEN 1 ELSE 0 END) AS completadas_hoy,
                -- En atención
                SUM(CASE WHEN ef.nombre = 'en_atencion' THEN 1 ELSE 0 END) AS en_atencion,
                -- Pendientes
                SUM(CASE WHEN ef.nombre = 'pendiente' THEN 1 ELSE 0 END) AS pendientes,
                -- Agenda activa hoy
                MAX(CASE WHEN ag.estado = 'aprobada' AND ag.fecha = CURDATE()
                    THEN ag.turno ELSE NULL END) AS turno_hoy,
                MAX(CASE WHEN ag.estado = 'aprobada' AND ag.fecha = CURDATE()
                    THEN ag.estado ELSE NULL END) AS agenda_hoy,
                -- Sesión hoy
                (DATE(u.ultimo_acceso) = CURDATE()) AS sesion_hoy
            FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            LEFT JOIN medicos m ON m.id_medico = u.id_medico
            LEFT JOIN medico_especialidad me ON me.id_medico = m.id_medico
            LEFT JOIN especialidades e ON e.id_especialidad = me.id_especialidad
            LEFT JOIN fichas f ON f.id_medico = m.id_medico
                               AND DATE(f.fecha_registro) = CURDATE()
            LEFT JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            LEFT JOIN agenda_medico ag ON ag.id_medico = m.id_medico
                                       AND ag.fecha = CURDATE()
            WHERE r.nombre = 'medico'
        """
        params = []
        if id_especialidad:
            query += " AND e.id_especialidad = %s"
            params.append(id_especialidad)

        query += """
            GROUP BY u.id_usuario, u.email, u.estado, u.perfil_completo,
                     u.ultimo_acceso, m.id_medico, m.nombre,
                     m.apellido_paterno, m.telefono, m.matricula_profesional
            ORDER BY m.nombre ASC
        """
        cursor.execute(query, params)
        medicos = cursor.fetchall()
        for m in medicos:
            m["sesion_hoy"]      = bool(m["sesion_hoy"])
            m["perfil_completo"] = bool(m["perfil_completo"])
            if m.get("ultimo_acceso"):
                m["ultimo_acceso"] = m["ultimo_acceso"].isoformat()

        return jsonify({"success": True, "medicos": medicos}), 200

    except Exception as e:
        print(f"[MEDICOS TARJETAS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener médicos."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICO DETALLE — GET /api/admin/medico/<id>/detalle
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/medico/<int:id>/detalle', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def detalle_medico(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Info básica del médico
        cursor.execute("""
            SELECT m.id_medico, m.nombre, m.apellido_paterno, m.apellido_materno,
                   m.ci, m.telefono, m.email, m.matricula_profesional,
                   m.direccion, m.estado, m.fecha_registro,
                   u.email AS email_sistema, u.id_usuario,
                   u.ultimo_acceso,
                   (
                       SELECT GROUP_CONCAT(DISTINCT e.nombre ORDER BY e.nombre SEPARATOR ', ')
                       FROM medico_especialidad me
                       JOIN especialidades e ON e.id_especialidad = me.id_especialidad
                       WHERE me.id_medico = m.id_medico
                   ) AS especialidades
            FROM medicos m
            JOIN usuarios u ON u.id_medico = m.id_medico
            WHERE m.id_medico = %s
            ORDER BY u.id_usuario
            LIMIT 1
        """, (id,))
        medico = cursor.fetchone()
        if not medico:
            return jsonify({"success": False, "message": "Médico no encontrado."}), 404

        if medico.get("fecha_registro"): medico["fecha_registro"] = medico["fecha_registro"].isoformat()
        if medico.get("ultimo_acceso"):  medico["ultimo_acceso"]  = medico["ultimo_acceso"].isoformat()

        # Resumen fichas hoy
        cursor.execute("""
            SELECT
                COUNT(*)                                              AS total_hoy,
                SUM(CASE WHEN ef.nombre='completada'  THEN 1 ELSE 0 END) AS completadas,
                SUM(CASE WHEN ef.nombre='en_atencion' THEN 1 ELSE 0 END) AS en_atencion,
                SUM(CASE WHEN ef.nombre='pendiente'   THEN 1 ELSE 0 END) AS pendientes
            FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_medico = %s AND DATE(f.fecha_registro) = CURDATE()
        """, (id,))
        stats_hoy = cursor.fetchone()

        # Agendas activas y próximas
        cursor.execute("""
            SELECT a.id_agenda, a.fecha, a.turno,
                   a.hora_inicio, a.hora_fin,
                   a.cupos_aprobados, a.cupos_ocupados, a.estado,
                   e.nombre AS especialidad
            FROM agenda_medico a
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.id_medico = %s
              AND a.fecha >= CURDATE()
              AND a.estado IN ('aprobada','pendiente')
            ORDER BY a.fecha ASC, a.turno ASC
            LIMIT 5
        """, (id,))
        agendas = cursor.fetchall()
        for ag in agendas:
            if ag.get("fecha"):       ag["fecha"]       = str(ag["fecha"])
            if ag.get("hora_inicio"): ag["hora_inicio"] = str(ag["hora_inicio"])
            if ag.get("hora_fin"):    ag["hora_fin"]    = str(ag["hora_fin"])

        # Auditoría reciente del médico
        cursor.execute("""
            SELECT a.accion, a.fecha
            FROM auditoria a
            WHERE a.id_usuario = %s
            ORDER BY a.fecha DESC
            LIMIT 10
        """, (medico["id_usuario"],))
        auditoria = cursor.fetchall()
        for a in auditoria:
            if a.get("fecha"): a["fecha"] = a["fecha"].isoformat()

        # Historial fichas últimos 7 días
        cursor.execute("""
            SELECT DATE(f.fecha_registro) AS fecha,
                   COUNT(*)              AS total,
                   SUM(CASE WHEN ef.nombre='completada' THEN 1 ELSE 0 END) AS completadas
            FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_medico = %s
              AND f.fecha_registro >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
            GROUP BY DATE(f.fecha_registro)
            ORDER BY fecha DESC
        """, (id,))
        historial_semana = cursor.fetchall()
        for h in historial_semana:
            if h.get("fecha"): h["fecha"] = str(h["fecha"])

        return jsonify({
            "success":          True,
            "medico":           medico,
            "stats_hoy":        stats_hoy,
            "agendas":          agendas,
            "auditoria":        auditoria,
            "historial_semana": historial_semana
        }), 200

    except Exception as e:
        print(f"[DETALLE MEDICO ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener detalle."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICOS EN TARJETA — GET /api/admin/medicos_detalle
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/medicos_detalle', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def medicos_detalle():
    id_especialidad = request.args.get("especialidad") or None
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        query = """
            SELECT
                u.id_usuario,
                u.email,
                u.estado,
                u.perfil_completo,
                u.ultimo_acceso,
                m.id_medico,
                m.nombre,
                m.apellido_paterno,
                m.apellido_materno,
                m.telefono,
                m.matricula_profesional,
                GROUP_CONCAT(DISTINCT e.nombre ORDER BY e.nombre SEPARATOR ', ') AS especialidades,
                -- Fichas hoy
                COUNT(DISTINCT f.id_ficha) AS fichas_hoy,
                -- Completadas hoy
                SUM(CASE WHEN ef.nombre = 'completada' THEN 1 ELSE 0 END) AS completadas_hoy,
                -- En atencion
                SUM(CASE WHEN ef.nombre = 'en_atencion' THEN 1 ELSE 0 END) AS en_atencion,
                -- Pendientes
                SUM(CASE WHEN ef.nombre = 'pendiente' THEN 1 ELSE 0 END) AS pendientes_hoy,
                -- Agenda hoy
                (SELECT ag.estado FROM agenda_medico ag
                 WHERE ag.id_medico = m.id_medico
                   AND ag.fecha = CURDATE()
                 ORDER BY FIELD(ag.estado,'aprobada','pendiente','revision','rechazada')
                 LIMIT 1) AS estado_agenda_hoy,
                -- Turno hoy
                (SELECT ag.turno FROM agenda_medico ag
                 WHERE ag.id_medico = m.id_medico
                   AND ag.fecha = CURDATE()
                   AND ag.estado = 'aprobada'
                 LIMIT 1) AS turno_hoy,
                -- Sesion hoy
                (DATE(u.ultimo_acceso) = CURDATE()) AS sesion_hoy
            FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            LEFT JOIN medicos m ON m.id_medico = u.id_medico
            LEFT JOIN medico_especialidad me ON me.id_medico = m.id_medico
            LEFT JOIN especialidades e ON e.id_especialidad = me.id_especialidad
            LEFT JOIN fichas f ON f.id_medico = m.id_medico
                AND DATE(f.fecha_registro) = CURDATE()
            LEFT JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE r.nombre = 'medico'
        """
        params = []
        if id_especialidad:
            query += """
                AND m.id_medico IN (
                    SELECT id_medico FROM medico_especialidad
                    WHERE id_especialidad = %s
                )
            """
            params.append(id_especialidad)

        query += " GROUP BY u.id_usuario, m.id_medico ORDER BY m.nombre"
        cursor.execute(query, params)
        medicos = cursor.fetchall()

        for m in medicos:
            m["sesion_hoy"]      = bool(m["sesion_hoy"])
            m["perfil_completo"] = bool(m["perfil_completo"])
            if m.get("ultimo_acceso"):
                m["ultimo_acceso"] = m["ultimo_acceso"].isoformat()

        return jsonify({"success": True, "medicos": medicos}), 200

    except Exception as e:
        print(f"[MEDICOS DETALLE ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener médicos."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# DETALLE MÉDICO — GET /api/admin/medico/<id>/detalle


# ══════════════════════════════════════════════════════════════
# HORARIOS MÉDICO (Admin) — GET /api/admin/horarios_medicos
# Devuelve todos los médicos con sus horarios agrupados
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/horarios_medicos', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_horarios_medicos():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT
                m.id_medico,
                m.nombre,
                m.apellido_paterno,
                m.apellido_materno,
                m.estado,
                GROUP_CONCAT(DISTINCT e.nombre ORDER BY e.nombre SEPARATOR ', ') AS especialidades,
                JSON_ARRAYAGG(
                    CASE WHEN hm.id_horario IS NOT NULL THEN
                        JSON_OBJECT(
                            'id_horario',  hm.id_horario,
                            'dia_semana',  hm.dia_semana,
                            'hora_inicio', TIME_FORMAT(hm.hora_inicio,'%H:%i'),
                            'hora_fin',    TIME_FORMAT(hm.hora_fin,'%H:%i'),
                            'id_especialidad', (
                                SELECT c.id_especialidad
                                FROM contratos_medico c
                                WHERE c.id_medico = m.id_medico AND c.estado = 'activo'
                                ORDER BY c.fecha_registro DESC LIMIT 1
                            ),
                            'esp_nombre', (
                                SELECT e2.nombre
                                FROM contratos_medico c2
                                JOIN especialidades e2 ON e2.id_especialidad = c2.id_especialidad
                                WHERE c2.id_medico = m.id_medico AND c2.estado = 'activo'
                                ORDER BY c2.fecha_registro DESC LIMIT 1
                            )
                        )
                    ELSE NULL END
                ) AS horarios_raw
            FROM medicos m
            LEFT JOIN medico_especialidad me ON me.id_medico = m.id_medico
            LEFT JOIN especialidades e       ON e.id_especialidad = me.id_especialidad
            LEFT JOIN horarios_medico hm     ON hm.id_medico = m.id_medico
            WHERE m.estado = 'activo'
            GROUP BY m.id_medico
            ORDER BY m.nombre, m.apellido_paterno
        """)
        rows = cursor.fetchall()
        import json as _json

        # Estado real de cada fecha (próximas 5 semanas) → el calendario pinta
        # "Publicado" / "Por aprobar" / "Sin publicar" según la agenda de ESA fecha
        cursor.execute("""
            SELECT id_agenda, id_medico, id_especialidad,
                   DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha,
                   turno, estado, cupos_solicitados, cupos_aprobados, cupos_ocupados
            FROM agenda_medico
            WHERE fecha BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 35 DAY)
              AND estado IN ('pendiente_cupos','pendiente','revision','aprobada')
        """)
        agendas_por_medico = {}
        for a in cursor.fetchall():
            agendas_por_medico.setdefault(a["id_medico"], []).append(a)

        result = []
        for r in rows:
            horarios_raw = r.pop("horarios_raw", None)
            try:
                todos = _json.loads(horarios_raw) if horarios_raw else []
            except Exception:
                todos = []
            # El JOIN con medico_especialidad repite cada horario: se deduplica
            vistos, unicos = set(), []
            for h in todos:
                if h is not None and h["id_horario"] not in vistos:
                    vistos.add(h["id_horario"])
                    unicos.append(h)
            r["horarios"] = unicos
            r["agendas"]  = agendas_por_medico.get(r["id_medico"], [])
            result.append(r)
        return jsonify({"success": True, "medicos": result}), 200
    except Exception as e:
        print(f"[HORARIOS MEDICOS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener horarios."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# HORARIO MÉDICO (Admin) — GET /api/admin/medico/<id>/horarios
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/medico/<int:id>/horarios', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def horarios_de_medico(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT id_horario, dia_semana,
                   TIME_FORMAT(hora_inicio,'%H:%i') AS hora_inicio,
                   TIME_FORMAT(hora_fin,'%H:%i')    AS hora_fin
            FROM horarios_medico
            WHERE id_medico = %s
            ORDER BY FIELD(dia_semana,'lunes','martes','miercoles','jueves','viernes','sabado','domingo')
        """, (id,))
        return jsonify({"success": True, "horarios": cursor.fetchall()}), 200
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CREAR HORARIO MÉDICO (Admin) — POST /api/admin/medico/<id>/horario
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/medico/<int:id>/horario', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def crear_horario_medico(id):
    data = request.get_json() or {}
    dia_semana  = data.get("dia_semana", "").strip()
    hora_inicio = data.get("hora_inicio", "").strip()
    hora_fin    = data.get("hora_fin", "").strip()

    dias_validos = ("lunes","martes","miercoles","jueves","viernes","sabado","domingo")
    if dia_semana not in dias_validos:
        return jsonify({"success": False, "message": "Día inválido."}), 400
    if not hora_inicio or not hora_fin:
        return jsonify({"success": False, "message": "Horas requeridas."}), 400
    if hora_inicio >= hora_fin:
        return jsonify({"success": False, "message": "La hora de inicio debe ser anterior a la hora de fin."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        # Verificar que el médico existe
        cursor.execute("SELECT id_medico FROM medicos WHERE id_medico = %s", (id,))
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Médico no encontrado."}), 404
        # Verificar que no existe ya ese día para ese médico
        cursor.execute(
            "SELECT id_horario FROM horarios_medico WHERE id_medico = %s AND dia_semana = %s",
            (id, dia_semana)
        )
        if cursor.fetchone():
            return jsonify({"success": False, "message": f"El médico ya tiene horario para {dia_semana}."}), 409

        cursor.execute(
            "INSERT INTO horarios_medico (id_medico, dia_semana, hora_inicio, hora_fin) VALUES (%s,%s,%s,%s)",
            (id, dia_semana, hora_inicio, hora_fin)
        )
        conn.commit()
        nuevo_id = cursor.lastrowid

        # Auditoría
        try:
            id_usuario_admin = request.usuario_actual.get("sub")
            if id_usuario_admin:
                registrar_auditoria(cursor, id_usuario_admin,
                    f"Admin asignó horario {dia_semana} {hora_inicio}-{hora_fin} al médico ID {id}")
                conn.commit()
        except Exception:
            pass

        return jsonify({"success": True, "id_horario": nuevo_id}), 201
    except Exception as e:
        if conn: conn.rollback()
        print(f"[CREAR HORARIO ADMIN ERROR] {e}")
        return jsonify({"success": False, "message": "Error al crear horario."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# EDITAR HORARIO MÉDICO (Admin) — PUT /api/admin/horario/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/horario/<int:id>', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def editar_horario_admin(id):
    data = request.get_json() or {}
    hora_inicio = data.get("hora_inicio", "").strip()
    hora_fin    = data.get("hora_fin", "").strip()
    if not hora_inicio or not hora_fin:
        return jsonify({"success": False, "message": "Horas requeridas."}), 400
    if hora_inicio >= hora_fin:
        return jsonify({"success": False, "message": "La hora de inicio debe ser anterior a la hora de fin."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT id_horario FROM horarios_medico WHERE id_horario = %s", (id,))
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Horario no encontrado."}), 404
        cursor.execute(
            "UPDATE horarios_medico SET hora_inicio=%s, hora_fin=%s WHERE id_horario=%s",
            (hora_inicio, hora_fin, id)
        )
        conn.commit()
        return jsonify({"success": True}), 200
    except Exception as e:
        if conn: conn.rollback()
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ELIMINAR HORARIO MÉDICO (Admin) — DELETE /api/admin/horario/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/horario/<int:id>', methods=['DELETE'])
@requiere_token(["admin", "superadmin"])
def eliminar_horario_admin(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT id_horario FROM horarios_medico WHERE id_horario = %s", (id,))
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Horario no encontrado."}), 404
        cursor.execute("DELETE FROM horarios_medico WHERE id_horario = %s", (id,))
        conn.commit()
        return jsonify({"success": True}), 200
    except Exception as e:
        if conn: conn.rollback()
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CREAR AGENDA (Admin) — POST /api/admin/agenda_medico
# ══════════════════════════════════════════════════════════════
# Verificar si ya existe una agenda para un slot (médico+esp+fecha+turno)
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/agenda_existente', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def agenda_existente():
    id_medico       = request.args.get("id_medico")
    id_especialidad = request.args.get("id_especialidad")
    fecha           = request.args.get("fecha", "").strip()
    turno           = request.args.get("turno", "").strip()

    if not all([id_medico, id_especialidad, fecha, turno]):
        return jsonify({"success": False, "message": "Faltan parámetros."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """SELECT id_agenda, estado, cupos_aprobados
               FROM agenda_medico
               WHERE id_medico=%s AND id_especialidad=%s AND fecha=%s AND turno=%s
               LIMIT 1""",
            (id_medico, id_especialidad, fecha, turno)
        )
        row = cursor.fetchone()
        if row:
            return jsonify({"success": True, "agenda": row}), 200
        return jsonify({"success": True, "agenda": None}), 200
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()

# El admin crea directamente una agenda aprobada para un médico
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/agenda_medico', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def crear_agenda_admin():
    data = request.get_json() or {}
    id_medico        = data.get("id_medico")
    id_especialidad  = data.get("id_especialidad")
    fecha            = data.get("fecha", "").strip()
    turno            = data.get("turno", "").strip()
    hora_inicio      = data.get("hora_inicio", "").strip()
    hora_fin         = data.get("hora_fin", "").strip()
    cupos_aprobados  = data.get("cupos_aprobados")

    if not all([id_medico, id_especialidad, fecha, turno, hora_inicio, hora_fin, cupos_aprobados]):
        return jsonify({"success": False, "message": "Todos los campos son requeridos."}), 400
    if turno not in ("mañana", "tarde"):
        return jsonify({"success": False, "message": "Turno inválido."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Verificar médico
        cursor.execute("SELECT id_medico FROM medicos WHERE id_medico = %s AND estado='activo'", (id_medico,))
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Médico no encontrado o inactivo."}), 404

        # Verificar especialidad del médico
        cursor.execute(
            "SELECT 1 FROM medico_especialidad WHERE id_medico=%s AND id_especialidad=%s",
            (id_medico, id_especialidad)
        )
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "El médico no tiene esa especialidad."}), 400

        # Verificar unicidad (médico+especialidad+fecha+turno)
        cursor.execute(
            "SELECT id_agenda FROM agenda_medico WHERE id_medico=%s AND id_especialidad=%s AND fecha=%s AND turno=%s",
            (id_medico, id_especialidad, fecha, turno)
        )
        if cursor.fetchone():
            return jsonify({"success": False, "message": "Ya existe una agenda para ese médico, especialidad, fecha y turno."}), 409

        # Insertar directamente como aprobada
        cursor.execute("""
            INSERT INTO agenda_medico
                (id_medico, id_especialidad, fecha, turno, hora_inicio, hora_fin,
                 cupos_solicitados, cupos_aprobados, estado)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'aprobada')
        """, (id_medico, id_especialidad, fecha, turno, hora_inicio, hora_fin,
               cupos_aprobados, cupos_aprobados))
        nuevo_id = cursor.lastrowid
        _ajustar_cupos_tabla(cursor, id_especialidad, fecha, int(cupos_aprobados))
        conn.commit()

        # Auditoría
        try:
            id_usuario_admin = request.usuario_actual.get("sub")
            if id_usuario_admin:
                registrar_auditoria(cursor, id_usuario_admin,
                    f"Admin creó agenda ID {nuevo_id} para médico {id_medico} el {fecha} ({turno})")
                conn.commit()
        except Exception:
            pass

        return jsonify({"success": True, "id_agenda": nuevo_id}), 201
    except Exception as e:
        if conn: conn.rollback()
        print(f"[CREAR AGENDA ADMIN ERROR] {e}")
        return jsonify({"success": False, "message": "Error al crear agenda."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# CONTRATOS MÉDICO
# ══════════════════════════════════════════════════════════════

import json as _json_mod
from datetime import date, timedelta

DIAS_MAP = {
    "lunes": 0, "martes": 1, "miercoles": 2,
    "jueves": 3, "viernes": 4, "sabado": 5, "domingo": 6
}
DIAS_LABEL = {
    "lunes":"lunes","martes":"martes","miercoles":"miércoles",
    "jueves":"jueves","viernes":"viernes","sabado":"sábado","domingo":"domingo"
}

def _generar_fechas_contrato(fecha_inicio, fecha_fin, dias_semana):
    """Genera todas las fechas dentro del rango que caen en los días indicados."""
    dias_num = [DIAS_MAP[d] for d in dias_semana if d in DIAS_MAP]
    fechas = []
    current = fecha_inicio
    while current <= fecha_fin:
        if current.weekday() in dias_num:
            fechas.append(current)
        current += timedelta(days=1)
    return fechas

def _notificar(cursor, conn, id_usuario, mensaje, tipo="sistema"):
    cursor.execute(
        "INSERT INTO notificaciones (id_usuario, mensaje, tipo) VALUES (%s,%s,%s)",
        (id_usuario, mensaje, tipo)
    )

# ── GET contrato activo de un médico ──────────────────────────
@admin_bp.route('/admin/medico/<int:id>/contrato', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def obtener_contrato_medico(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT c.id_contrato, c.id_medico, c.id_especialidad,
                   e.nombre AS especialidad_nombre,
                   c.fecha_inicio, c.fecha_fin,
                   c.dias_semana,
                   TIME_FORMAT(c.hora_inicio,'%H:%i') AS hora_inicio,
                   TIME_FORMAT(c.hora_fin,'%H:%i')    AS hora_fin,
                   c.estado, c.observaciones, c.fecha_registro
            FROM contratos_medico c
            JOIN especialidades e ON e.id_especialidad = c.id_especialidad
            WHERE c.id_medico = %s AND c.estado = 'activo'
            ORDER BY c.fecha_registro DESC
            LIMIT 1
        """, (id,))
        contrato = cursor.fetchone()
        if contrato:
            if contrato.get("fecha_inicio"): contrato["fecha_inicio"] = str(contrato["fecha_inicio"])
            if contrato.get("fecha_fin"):    contrato["fecha_fin"]    = str(contrato["fecha_fin"])
            if contrato.get("fecha_registro"): contrato["fecha_registro"] = contrato["fecha_registro"].isoformat()
            # dias_semana viene como string JSON desde MySQL
            if isinstance(contrato.get("dias_semana"), str):
                contrato["dias_semana"] = _json_mod.loads(contrato["dias_semana"])
        # También retornar especialidades del médico para el select
        cursor.execute("""
            SELECT me.id_especialidad, e.nombre
            FROM medico_especialidad me
            JOIN especialidades e ON e.id_especialidad = me.id_especialidad
            WHERE me.id_medico = %s AND e.estado = 'activa'
        """, (id,))
        especialidades = cursor.fetchall()
        # Counts for display
        total_agendas = 0
        pendientes_cupos = 0
        if contrato:
            cursor.execute(
                "SELECT COUNT(*) AS tot FROM agenda_medico WHERE id_contrato = %s",
                (contrato["id_contrato"],)
            )
            row = cursor.fetchone()
            total_agendas = row["tot"] if row else 0
            cursor.execute(
                "SELECT COUNT(*) AS tot FROM agenda_medico WHERE id_contrato = %s AND estado='pendiente_cupos'",
                (contrato["id_contrato"],)
            )
            row = cursor.fetchone()
            pendientes_cupos = row["tot"] if row else 0
            # Rename especialidad field for consistency
            contrato["especialidad"] = contrato.pop("especialidad_nombre", None)
        return jsonify({
            "success": True,
            "contrato": contrato,
            "especialidades": especialidades,
            "total_agendas": total_agendas,
            "pendientes_cupos": pendientes_cupos
        }), 200
    except Exception as e:
        print(f"[GET CONTRATO ERROR] {e}")
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ── GET especialidades de un médico (para select en formulario) ─
@admin_bp.route('/admin/medico/<int:id>/especialidades', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def obtener_especialidades_medico_admin(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT me.id_especialidad, e.nombre AS nombre_especialidad
            FROM medico_especialidad me
            JOIN especialidades e ON e.id_especialidad = me.id_especialidad
            WHERE me.id_medico = %s AND e.estado = 'activa'
            ORDER BY e.nombre
        """, (id,))
        return jsonify({"success": True, "especialidades": cursor.fetchall()}), 200
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ── POST/PUT crear o actualizar contrato ──────────────────────
@admin_bp.route('/admin/medico/<int:id>/contrato', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def crear_contrato_medico(id):
    data            = request.get_json() or {}
    id_especialidad = data.get("id_especialidad")
    fecha_inicio_s  = data.get("fecha_inicio", "").strip()
    fecha_fin_s     = data.get("fecha_fin", "").strip()
    dias_semana     = data.get("dias_semana", [])      # list of strings
    hora_inicio     = data.get("hora_inicio", "").strip()
    hora_fin        = data.get("hora_fin", "").strip()
    observaciones   = data.get("observaciones", "").strip() or None

    # Validaciones básicas
    if not all([id_especialidad, fecha_inicio_s, fecha_fin_s, dias_semana, hora_inicio, hora_fin]):
        return jsonify({"success": False, "message": "Todos los campos son requeridos."}), 400
    if not isinstance(dias_semana, list) or not dias_semana:
        return jsonify({"success": False, "message": "Debes seleccionar al menos un día."}), 400

    try:
        from datetime import datetime
        fi = datetime.strptime(fecha_inicio_s, "%Y-%m-%d").date()
        ff = datetime.strptime(fecha_fin_s,    "%Y-%m-%d").date()
        hoy = date.today()
    except ValueError:
        return jsonify({"success": False, "message": "Formato de fecha inválido."}), 400

    if ff <= fi:
        return jsonify({"success": False, "message": "La fecha fin debe ser posterior a la fecha inicio."}), 400
    if hora_inicio >= hora_fin:
        return jsonify({"success": False, "message": "La hora inicio debe ser anterior a la hora fin."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Verificar médico y especialidad
        cursor.execute("SELECT id_medico FROM medicos WHERE id_medico=%s AND estado='activo'", (id,))
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Médico no encontrado o inactivo."}), 404
        cursor.execute(
            "SELECT 1 FROM medico_especialidad WHERE id_medico=%s AND id_especialidad=%s",
            (id, id_especialidad)
        )
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "El médico no tiene esa especialidad."}), 400

        # Cancelar contrato activo anterior
        cursor.execute(
            "UPDATE contratos_medico SET estado='cancelado' WHERE id_medico=%s AND estado='activo'",
            (id,)
        )

        # Obtener id_usuario del admin
        id_usuario_admin = request.usuario_actual.get("sub")

        # Normalizar días (quitar tildes, lowercase) para consistencia con DIAS_MAP
        _NORM_DIAS = {
            "lunes":"lunes","martes":"martes",
            "miércoles":"miercoles","miercoles":"miercoles",
            "jueves":"jueves","viernes":"viernes",
            "sábado":"sabado","sabado":"sabado","domingo":"domingo"
        }
        dias_semana = [_NORM_DIAS.get(d.lower().strip(), d.lower().strip()) for d in dias_semana]
        dias_semana = [d for d in dias_semana if d in DIAS_MAP]  # filtrar inválidos

        # Insertar nuevo contrato
        dias_json = _json_mod.dumps(dias_semana)
        cursor.execute("""
            INSERT INTO contratos_medico
                (id_medico, id_especialidad, fecha_inicio, fecha_fin,
                 dias_semana, hora_inicio, hora_fin, observaciones, id_usuario_admin)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (id, id_especialidad, fi, ff, dias_json,
               hora_inicio, hora_fin, observaciones, id_usuario_admin))
        id_contrato = cursor.lastrowid

        # Actualizar horarios_medico: borrar anteriores y recrear
        cursor.execute("DELETE FROM horarios_medico WHERE id_medico=%s", (id,))
        for dia in dias_semana:
            cursor.execute(
                "INSERT INTO horarios_medico (id_medico, dia_semana, hora_inicio, hora_fin) VALUES (%s,%s,%s,%s)",
                (id, dia, hora_inicio, hora_fin)
            )

        # Generar agendas pendientes_cupos para fechas futuras dentro del contrato
        fechas = _generar_fechas_contrato(fi, ff, dias_semana)
        agendas_creadas = 0
        for fecha in fechas:
            if fecha < hoy:
                continue   # no crear agendas pasadas
            # Verificar que no exista ya una agenda ese día para ese médico/especialidad
            cursor.execute(
                """SELECT id_agenda FROM agenda_medico
                   WHERE id_medico=%s AND id_especialidad=%s AND fecha=%s""",
                (id, id_especialidad, fecha)
            )
            if cursor.fetchone():
                continue
            # Calcular turno
            h = int(hora_inicio.split(":")[0])
            turno = "mañana" if h < 13 else "tarde"
            cursor.execute("""
                INSERT INTO agenda_medico
                    (id_medico, id_especialidad, fecha, turno,
                     hora_inicio, hora_fin, cupos_solicitados, estado, id_contrato)
                VALUES (%s,%s,%s,%s,%s,%s,0,'pendiente_cupos',%s)
            """, (id, id_especialidad, fecha, turno,
                   hora_inicio, hora_fin, id_contrato))
            agendas_creadas += 1

        conn.commit()

        # Notificar al médico sobre su nuevo contrato
        cursor.execute(
            "SELECT u.id_usuario FROM usuarios u WHERE u.id_medico=%s LIMIT 1", (id,)
        )
        row = cursor.fetchone()
        if row:
            id_usuario_medico = row["id_usuario"]
            dias_txt = ", ".join([DIAS_LABEL.get(d,d).capitalize() for d in dias_semana])
            _notificar(cursor, conn, id_usuario_medico,
                f"📋 Se te ha asignado un contrato de atención: {dias_txt} de {hora_inicio} a {hora_fin} "
                f"({fecha_inicio_s} al {fecha_fin_s}). Se generaron {agendas_creadas} fechas de agenda. "
                f"Debes ingresar los cupos para cada fecha.", "sistema")
            conn.commit()

        # Auditoría
        if id_usuario_admin:
            registrar_auditoria(cursor, id_usuario_admin,
                f"Admin creó contrato para médico ID {id}: {dias_semana} {hora_inicio}-{hora_fin} "
                f"({fecha_inicio_s} al {fecha_fin_s}). {agendas_creadas} agendas generadas.")
            conn.commit()

        return jsonify({
            "success": True,
            "id_contrato": id_contrato,
            "agendas_creadas": agendas_creadas
        }), 201

    except Exception as e:
        if conn: conn.rollback()
        print(f"[CREAR CONTRATO ERROR] {e}")
        import traceback; traceback.print_exc()
        return jsonify({"success": False, "message": "Error al crear el contrato."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ALERTA 7 DÍAS — GET /api/admin/alertas_cupos_pendientes
# Genera/actualiza notificaciones para médicos con agendas
# sin cupos en los próximos 7 días (llamar desde cron o dashboard)
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/alertas_cupos_pendientes', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def generar_alertas_cupos():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        hoy    = date.today()
        limite = hoy + timedelta(days=7)

        # Agendas en los próximos 7 días sin cupos enviados
        cursor.execute("""
            SELECT a.id_agenda, a.fecha, a.turno,
                   m.id_medico, m.nombre, m.apellido_paterno,
                   u.id_usuario,
                   e.nombre AS especialidad
            FROM agenda_medico a
            JOIN medicos m ON m.id_medico = a.id_medico
            JOIN usuarios u ON u.id_medico = m.id_medico
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.estado = 'pendiente_cupos'
              AND a.fecha BETWEEN %s AND %s
        """, (hoy, limite))
        agendas = cursor.fetchall()

        notificadas = 0
        for ag in agendas:
            fecha_str = str(ag["fecha"])
            msg = (f"⚠️ Tu agenda de {ag['especialidad']} del {fecha_str} ({ag['turno']}) "
                   f"aún no tiene cupos asignados. Ingresa los cupos antes de la fecha.")
            # Verificar que no se haya notificado hoy ya
            cursor.execute("""
                SELECT id_notificacion FROM notificaciones
                WHERE id_usuario=%s AND mensaje LIKE %s
                  AND DATE(fecha) = CURDATE()
            """, (ag["id_usuario"], f"%agenda%{fecha_str}%cupos%"))
            if not cursor.fetchone():
                _notificar(cursor, conn, ag["id_usuario"], msg, "recordatorio")
                notificadas += 1

        conn.commit()
        return jsonify({"success": True, "notificadas": notificadas}), 200
    except Exception as e:
        if conn: conn.rollback()
        print(f"[ALERTAS CUPOS ERROR] {e}")
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# HELPERS — publicar cupos
# La tabla `cupos` es la que lee el paciente al reservar su ficha. Marcar la
# agenda como 'aprobada' NO basta: hay que reflejar los cupos ahí también.
# ══════════════════════════════════════════════════════════════
def _ajustar_cupos_tabla(cursor, id_especialidad, fecha, delta):
    """Suma/resta `delta` a cupos.cantidad_maxima (crea la fila si no existe)."""
    if not delta:
        return
    cursor.execute("""
        INSERT INTO cupos (id_especialidad, fecha, cantidad_maxima, cantidad_reservada)
        VALUES (%s, %s, %s, 0)
        ON DUPLICATE KEY UPDATE
            cantidad_maxima = GREATEST(cantidad_maxima + %s, cantidad_reservada)
    """, (id_especialidad, fecha, max(delta, 0), delta))


def _confirmar_fichas_preasignadas(cursor, agenda, cupos_agenda):
    """Publica controles preasignados cuando la agenda aprobada tiene capacidad."""
    cursor.execute("""
        SELECT cantidad_maxima, cantidad_reservada
        FROM cupos
        WHERE id_especialidad = %s AND fecha = %s
        FOR UPDATE
    """, (agenda["id_especialidad"], agenda["fecha"]))
    cupo = cursor.fetchone()
    if not cupo:
        return 0

    disponibles_agenda = max(
        cupos_agenda - (agenda.get("cupos_ocupados") or 0), 0
    )
    disponibles_dia = max(
        cupo["cantidad_maxima"] - cupo["cantidad_reservada"], 0
    )
    limite = min(disponibles_agenda, disponibles_dia)
    if limite == 0:
        return 0

    cursor.execute("""
        SELECT f.id_ficha, f.id_paciente
        FROM fichas f
        JOIN estados_ficha ef ON ef.id_estado = f.id_estado
        WHERE f.id_medico = %s
          AND f.id_especialidad = %s
          AND f.fecha = %s
          AND ef.nombre = 'pre-asignada'
        ORDER BY f.fecha_preasignacion, f.id_ficha
        LIMIT %s
        FOR UPDATE
    """, (
        agenda["id_medico"], agenda["id_especialidad"], agenda["fecha"], limite
    ))
    fichas = cursor.fetchall()
    if not fichas:
        return 0

    cursor.execute(
        "SELECT id_estado FROM estados_ficha WHERE nombre = 'pendiente' LIMIT 1"
    )
    estado_pendiente = cursor.fetchone()
    if not estado_pendiente:
        raise RuntimeError("No está configurado el estado de ficha pendiente.")

    cursor.execute("""
        SELECT COALESCE(MAX(numero_turno), 0) AS max_turno
        FROM fichas
        WHERE id_especialidad = %s AND fecha = %s
    """, (agenda["id_especialidad"], agenda["fecha"]))
    siguiente_turno = cursor.fetchone()["max_turno"] or 0

    for ficha in fichas:
        siguiente_turno += 1
        cursor.execute("""
            UPDATE fichas
            SET id_agenda = %s,
                id_estado = %s,
                numero_turno = %s,
                fecha_limite_confirmacion =
                    DATE_SUB(CONCAT(fecha, ' 00:00:00'), INTERVAL 24 HOUR)
            WHERE id_ficha = %s
        """, (
            agenda["id_agenda"], estado_pendiente["id_estado"],
            siguiente_turno, ficha["id_ficha"]
        ))

        cursor.execute(
            "SELECT id_usuario FROM usuarios WHERE id_paciente = %s LIMIT 1",
            (ficha["id_paciente"],)
        )
        usuario = cursor.fetchone()
        if usuario:
            cursor.execute("""
                INSERT INTO notificaciones
                    (id_usuario, mensaje, tipo, fecha, estado)
                VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
            """, (
                usuario["id_usuario"],
                f"Tu control médico fue programado para el {agenda['fecha']}. "
                "Confirma tu ficha desde tu portal."
            ))

    asignadas = len(fichas)
    cursor.execute("""
        UPDATE agenda_medico
        SET cupos_ocupados = cupos_ocupados + %s
        WHERE id_agenda = %s
    """, (asignadas, agenda["id_agenda"]))
    cursor.execute("""
        UPDATE cupos
        SET cantidad_reservada = cantidad_reservada + %s
        WHERE id_especialidad = %s AND fecha = %s
    """, (asignadas, agenda["id_especialidad"], agenda["fecha"]))
    return asignadas


def _asignar_cupos_agenda(cursor, agenda, cupos, id_usuario_admin):
    """
    El admin fija los cupos de una agenda: la deja 'aprobada' y actualiza `cupos`.
    Si ya estaba aprobada, solo aplica la diferencia (no duplica cupos).
    Lanza ValueError si se intenta bajar por debajo de las fichas ya reservadas.
    """
    estado_ant = agenda["estado"]
    publicada  = estado_ant == "aprobada"
    previos    = (agenda.get("cupos_aprobados") or 0) if publicada else 0
    ocupados   = agenda.get("cupos_ocupados") or 0
    if publicada and cupos < ocupados:
        raise ValueError(f"No puedes bajar a {cupos} cupos: ya hay {ocupados} ficha(s) reservada(s).")

    cursor.execute("""
        UPDATE agenda_medico
        SET cupos_solicitados = %s, cupos_aprobados = %s,
            estado = 'aprobada', motivo_rechazo = NULL
        WHERE id_agenda = %s
    """, (cupos, cupos, agenda["id_agenda"]))
    _ajustar_cupos_tabla(cursor, agenda["id_especialidad"], agenda["fecha"], cupos - previos)
    cursor.execute("""
        INSERT INTO agenda_historial
            (id_agenda, cupos_anterior, cupos_nuevo, estado_anterior, estado_nuevo,
             motivo, fecha, id_usuario)
        VALUES (%s, %s, %s, %s, 'aprobada', 'Cupos asignados por el administrador', NOW(), %s)
    """, (agenda["id_agenda"], previos, cupos, estado_ant, id_usuario_admin))
    _confirmar_fichas_preasignadas(cursor, agenda, cupos)


# ══════════════════════════════════════════════════════════════
# ADMIN — ASIGNAR CUPOS DIRECTOS — PUT /api/admin/agenda/<id>/cupos_directos
# El admin asigna cupos cuando el médico no lo hizo
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/agenda/<int:id>/cupos_directos', methods=['PUT'])
@requiere_token(["admin", "superadmin"])
def asignar_cupos_directos(id):
    data  = request.get_json(silent=True) or {}
    # Se acepta "cupos" (modal del calendario) y "cupos_aprobados" (botón ➕ Cupos)
    try:
        cupos = int(data.get("cupos", data.get("cupos_aprobados")))
    except (TypeError, ValueError):
        cupos = 0
    if cupos < 1:
        return jsonify({"success": False, "message": "Debes indicar al menos 1 cupo."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        cursor.execute("""
            SELECT a.id_agenda, a.id_medico, a.id_especialidad, a.fecha, a.turno, a.estado,
                   a.cupos_aprobados, a.cupos_ocupados,
                   e.nombre AS especialidad
            FROM agenda_medico a
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.id_agenda = %s
        """, (id,))
        agenda = cursor.fetchone()
        if not agenda:
            return jsonify({"success": False, "message": "Agenda no encontrada."}), 404

        id_usuario_admin = request.usuario_actual.get("sub")
        try:
            _asignar_cupos_agenda(cursor, agenda, cupos, id_usuario_admin)
        except ValueError as ve:
            conn.rollback()
            return jsonify({"success": False, "message": str(ve)}), 400
        conn.commit()

        # Notificar al médico
        cursor.execute(
            "SELECT u.id_usuario FROM usuarios u WHERE u.id_medico=%s LIMIT 1",
            (agenda["id_medico"],)
        )
        row = cursor.fetchone()
        if row:
            fecha_str = str(agenda["fecha"])
            _notificar(cursor, conn, row["id_usuario"],
                f"📋 El administrador ha designado {cupos} cupos para tu agenda de "
                f"{agenda['especialidad']} del {fecha_str} ({agenda['turno']}). "
                f"La agenda ha sido aprobada y publicada.", "sistema")
            conn.commit()

        # Auditoría
        registrar_auditoria(cursor, id_usuario_admin,
            f"Admin asignó {cupos} cupos directos a agenda {id} del médico {agenda['id_medico']} ({str(agenda['fecha'])})")
        conn.commit()

        return jsonify({"success": True, "estado": "aprobada",
                        "message": "Cupos asignados y agenda publicada."}), 200
    except Exception as e:
        if conn: conn.rollback()
        print(f"[CUPOS DIRECTOS ERROR] {e}")
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()

# ══════════════════════════════════════════════════════════════
# USUARIOS BLOQUEADOS — GET /api/admin/bloqueados
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/bloqueados', methods=['GET'])
@requiere_token(["admin", "superadmin"])
def listar_bloqueados():
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT u.id_usuario, u.email, u.intentos_fallidos,
                   u.fecha_bloqueo, u.bloqueado_hasta,
                   r.nombre AS rol
            FROM usuarios u
            JOIN roles r ON u.id_rol = r.id_rol
            WHERE u.bloqueado = TRUE
            ORDER BY u.fecha_bloqueo DESC
        """)
        bloqueados = cursor.fetchall()
        for usuario in bloqueados:
            if usuario.get("fecha_bloqueo"):
                usuario["fecha_bloqueo"] = usuario["fecha_bloqueo"].isoformat()
            if usuario.get("bloqueado_hasta"):
                usuario["bloqueado_hasta"] = usuario["bloqueado_hasta"].isoformat()
        return jsonify({"success": True, "bloqueados": bloqueados}), 200
    except Exception as e:
        print(f"[BLOQUEADOS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener bloqueados."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


# ══════════════════════════════════════════════════════════════
# DESBLOQUEAR USUARIO — POST /api/admin/desbloquear/<id>
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/admin/desbloquear/<int:id>', methods=['POST'])
@requiere_token(["admin", "superadmin"])
def desbloquear_usuario(id):
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT u.id_usuario, u.email, u.bloqueado, r.nombre AS rol
            FROM usuarios u
            JOIN roles r ON u.id_rol = r.id_rol
            WHERE u.id_usuario = %s LIMIT 1
        """, (id,))
        user = cursor.fetchone()
        if not user:
            return jsonify({"success": False, "message": "Usuario no encontrado."}), 404
        if not user["bloqueado"]:
            return jsonify({"success": False, "message": "El usuario no está bloqueado."}), 400

        cursor.execute("""
            UPDATE usuarios
            SET bloqueado = FALSE,
                bloqueado_hasta = NULL,
                intentos_fallidos = 0,
                fecha_bloqueo = NULL
            WHERE id_usuario = %s
        """, (id,))
        id_admin = request.usuario_actual.get("sub")
        registrar_auditoria(
            cursor, id_admin,
            f"DESBLOQUEAR_USUARIO id={id} email={user['email']}"
        )
        conn.commit()
        return jsonify({
            "success": True,
            "message": f"Usuario {user['email']} desbloqueado correctamente."
        }), 200
    except Exception as e:
        print(f"[DESBLOQUEAR ERROR] {e}")
        if conn:
            conn.rollback()
        return jsonify({"success": False, "message": "Error al desbloquear."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


# ══════════════════════════════════════════════════════════════
# RECUPERAR CONTRASEÑA — Flujo con código de 6 dígitos
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/recuperar_password', methods=['POST'])
def solicitar_recuperacion():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    if not email:
        return jsonify({"success": False, "message": "El correo es obligatorio."}), 400

    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT u.id_usuario, u.email
            FROM usuarios u
            WHERE LOWER(u.email) = %s AND u.estado = 'activo'
            LIMIT 1
        """, (email,))
        user = cursor.fetchone()
        if not user:
            return jsonify({
                "success": True,
                "message": "Si el correo existe, recibirás un código de recuperación."
            }), 200

        codigo = f"{secrets.randbelow(900000) + 100000:06d}"
        token = secrets.token_urlsafe(32)
        expira = datetime.datetime.utcnow() + datetime.timedelta(minutes=5)
        cursor.execute("""
            UPDATE recuperacion_password SET usado = 1
            WHERE id_usuario = %s AND usado = 0
        """, (user["id_usuario"],))
        cursor.execute("""
            INSERT INTO recuperacion_password (id_usuario, codigo, token, expira_en)
            VALUES (%s, %s, %s, %s)
        """, (user["id_usuario"], codigo, token, expira))
        conn.commit()

        try:
            _enviar_email_codigo(user["email"], codigo)
        except Exception:
            cursor.execute("""
                UPDATE recuperacion_password SET usado = 1
                WHERE token = %s AND usado = 0
            """, (token,))
            conn.commit()
            raise
        return jsonify({
            "success": True,
            "message": "Si el correo existe, recibirás un código de recuperación."
        }), 200
    except Exception as e:
        print(f"[RECUPERAR PWD ERROR] {e}")
        return jsonify({"success": False, "message": "Error al procesar la solicitud."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


@admin_bp.route('/recuperar_password/verificar', methods=['POST'])
def verificar_codigo_recuperacion():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    codigo = (data.get("codigo") or "").strip()
    if not email or not codigo:
        return jsonify({
            "success": False,
            "message": "Email y código son obligatorios."
        }), 400

    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT rp.id, rp.token, rp.expira_en, rp.usado
            FROM recuperacion_password rp
            JOIN usuarios u ON u.id_usuario = rp.id_usuario
            WHERE LOWER(u.email) = %s
              AND rp.codigo = %s
              AND rp.usado = 0
            ORDER BY rp.creado_en DESC
            LIMIT 1
        """, (email, codigo))
        rec = cursor.fetchone()
        if not rec:
            return jsonify({
                "success": False,
                "message": "Código incorrecto o ya utilizado."
            }), 400
        if datetime.datetime.utcnow() > rec["expira_en"]:
            return jsonify({
                "success": False,
                "message": "El código ha expirado. Solicita uno nuevo."
            }), 400
        return jsonify({"success": True, "token": rec["token"]}), 200
    except Exception as e:
        print(f"[VERIFICAR CODIGO ERROR] {e}")
        return jsonify({
            "success": False,
            "message": "Error al verificar el código."
        }), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


@admin_bp.route('/recuperar_password/cambiar', methods=['POST'])
def cambiar_password_recuperacion():
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()
    nueva_pass = (data.get("nueva_password") or "").strip()
    if not token or not nueva_pass:
        return jsonify({
            "success": False,
            "message": "Token y nueva contraseña son obligatorios."
        }), 400
    if len(nueva_pass) < 8:
        return jsonify({
            "success": False,
            "message": "La contraseña debe tener al menos 8 caracteres."
        }), 400

    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT rp.id, rp.id_usuario, rp.expira_en
            FROM recuperacion_password rp
            WHERE rp.token = %s AND rp.usado = 0
            LIMIT 1
            FOR UPDATE
        """, (token,))
        rec = cursor.fetchone()
        if not rec:
            return jsonify({
                "success": False,
                "message": "Sesión de recuperación inválida. Volvé a ingresar el código."
            }), 400
        if datetime.datetime.utcnow() > rec["expira_en"]:
            return jsonify({
                "success": False,
                "message": "El código ha expirado. Solicita uno nuevo."
            }), 400

        nuevo_hash = bcrypt.hashpw(
            nueva_pass.encode("utf-8"), bcrypt.gensalt()
        ).decode("utf-8")
        cursor.execute("""
            UPDATE usuarios
            SET password = %s,
                bloqueado = FALSE,
                bloqueado_hasta = NULL,
                intentos_fallidos = 0,
                fecha_bloqueo = NULL
            WHERE id_usuario = %s
        """, (nuevo_hash, rec["id_usuario"]))
        cursor.execute("""
            UPDATE recuperacion_password SET usado = 1 WHERE id = %s
        """, (rec["id"],))
        registrar_auditoria(
            cursor, rec["id_usuario"], "CAMBIO_PASSWORD_RECUPERACION web"
        )
        conn.commit()
        return jsonify({
            "success": True,
            "message": "Contraseña actualizada. Ya podés iniciar sesión."
        }), 200
    except Exception as e:
        print(f"[CAMBIAR PWD ERROR] {e}")
        if conn:
            conn.rollback()
        return jsonify({
            "success": False,
            "message": "Error al cambiar la contraseña."
        }), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


def _enviar_email_codigo(email_destino, codigo):
    try:
        from config import GMAIL_USER, GMAIL_PASS
    except ImportError:
        raise RuntimeError("GMAIL_USER/GMAIL_PASS no están configurados.") from None
    if not GMAIL_USER or not GMAIL_PASS or GMAIL_USER == "tu_correo@gmail.com" or GMAIL_PASS.startswith("xxxx"):
        raise RuntimeError("Configura GMAIL_USER y GMAIL_PASS antes de enviar correos.")

    msg = MIMEMultipart("related")
    msg["Subject"] = "Código de recuperación de contraseña | Hospital de Clínicas"
    msg["From"] = f"Hospital de Clínicas <{GMAIL_USER}>"
    msg["To"] = email_destino
    alternativa = MIMEMultipart("alternative")
    msg.attach(alternativa)
    alternativa.attach(MIMEText(
        f"""Hospital de Clínicas

Recuperación de contraseña

Tu código de verificación es: {codigo}

Ingresalo en la página de recuperación. El código expira en 5 minutos y solo puede utilizarse una vez.
Si no solicitaste este cambio, ignorá este correo y no compartas el código.
""",
        "plain",
        "utf-8"
    ))
    logo_path = Path(__file__).resolve().parents[2] / "Frontend" / "images" / "logo.jpg"
    logo = MIMEImage(logo_path.read_bytes(), _subtype="jpeg")
    logo.add_header("Content-ID", "<hospital-logo>")
    logo.add_header("Content-Disposition", "inline", filename="hospital.jpg")
    msg.attach(logo)
    html = f"""
    <!doctype html>
    <html lang="es">
    <body style="margin:0;padding:32px 12px;background-color:#f1f5f9;
                 font-family:Arial,Helvetica,sans-serif;color:#14213d">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0">
        Tu código de recuperación expira en 5 minutos.
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
             style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;
                    overflow:hidden;border:1px solid #dbe4f0">
        <tr>
          <td style="padding:26px 30px;background-color:#10254d;
                     background-image:linear-gradient(120deg,#10254d,#1b4776)">
            <table role="presentation" cellspacing="0" cellpadding="0">
              <tr>
                <td style="padding-right:14px;vertical-align:middle">
                  <img src="cid:hospital-logo" width="58" height="58"
                       alt="Hospital de Clínicas"
                       style="display:block;width:58px;height:58px;object-fit:cover;
                              border:2px solid #5eead4;border-radius:14px">
                </td>
                <td style="vertical-align:middle">
                  <div style="color:#ffffff;font-size:18px;font-weight:bold">
                    Hospital de Clínicas
                  </div>
                  <div style="margin-top:5px;color:#99f6e4;font-size:11px;
                              letter-spacing:1.5px;text-transform:uppercase">
                    La Paz · Bolivia
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="height:5px;background-color:#2dd4bf;
                     background-image:linear-gradient(90deg,#2dd4bf,#f6ad3c)"></td>
        </tr>
        <tr>
          <td style="padding:34px 32px 30px">
            <div style="color:#138b83;font-size:11px;font-weight:bold;
                        letter-spacing:1.4px;text-transform:uppercase">
              Seguridad de tu cuenta
            </div>
            <h1 style="margin:10px 0 8px;color:#10254d;font-size:25px;line-height:1.25">
              Recuperación de contraseña
            </h1>
            <p style="margin:0;color:#52627a;font-size:15px;line-height:1.6">
              Usa este código para continuar. Por seguridad, no lo compartas con nadie.
            </p>
            <div style="margin:26px 0 20px;padding:20px 12px;text-align:center;
                        background-color:#effaf8;border:1px solid #b8eee5;border-radius:14px">
              <div style="margin-bottom:8px;color:#52627a;font-size:11px;
                          letter-spacing:1.2px;text-transform:uppercase">
                Tu código de verificación
              </div>
              <div style="color:#10254d;font-family:Arial,Helvetica,sans-serif;
                          font-size:34px;font-weight:bold;letter-spacing:10px">
                {codigo}
              </div>
            </div>
            <p style="margin:0;color:#52627a;font-size:14px;line-height:1.6">
              El código vence en <strong style="color:#10254d">5 minutos</strong>
              y solo puede utilizarse una vez.
            </p>
            <div style="margin-top:22px;padding:14px 16px;background:#fff8e8;
                        border-left:4px solid #f6ad3c;border-radius:6px;
                        color:#70531b;font-size:13px;line-height:1.55">
              Si no solicitaste este cambio, ignora este correo. Tu contraseña no cambiará.
            </div>
          </td>
        </tr>
        <tr>
          <td style="padding:18px 30px;background:#f8fafc;border-top:1px solid #e7edf5;
                     color:#7b8798;font-size:11px;line-height:1.5;text-align:center">
            Mensaje automático · Hospital de Clínicas · Sistema de Gestión
          </td>
        </tr>
      </table>
    </body>
    </html>
    """
    alternativa.attach(MIMEText(html, "html", "utf-8"))
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465) as smtp:
            smtp.login(GMAIL_USER, GMAIL_PASS)
            smtp.sendmail(GMAIL_USER, email_destino, msg.as_string())
        print(f"[EMAIL OK] Código enviado a {email_destino}")
    except Exception as e:
        print(f"[EMAIL ERROR] {e}")
        raise RuntimeError("No se pudo enviar el correo de recuperación.") from e


# ══════════════════════════════════════════════════════════════
# ACTUALIZAR PERFIL — PUT /api/perfil/actualizar
# ══════════════════════════════════════════════════════════════
@admin_bp.route('/perfil/actualizar', methods=['PUT'])
@requiere_token(["admin", "medico", "superadmin"])
def actualizar_perfil():
    data = request.get_json(silent=True) or {}
    nuevo_email = (data.get("nuevo_email") or "").strip().lower()
    password_actual = (data.get("password_actual") or "").strip()
    nueva_password = (data.get("nueva_password") or "").strip()

    if not password_actual:
        return jsonify({
            "success": False,
            "message": "Debes ingresar tu contraseña actual."
        }), 400
    if not nuevo_email and not nueva_password:
        return jsonify({
            "success": False,
            "message": "Indica al menos un dato a actualizar."
        }), 400
    if nueva_password and len(nueva_password) < 8:
        return jsonify({
            "success": False,
            "message": "La nueva contraseña debe tener al menos 8 caracteres."
        }), 400

    id_usuario = request.usuario_actual.get("sub")
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT u.id_usuario, u.email, u.password
            FROM usuarios u
            WHERE u.id_usuario = %s LIMIT 1
        """, (id_usuario,))
        user = cursor.fetchone()
        if not user:
            return jsonify({"success": False, "message": "Usuario no encontrado."}), 404

        es_valida, _ = verificar_password(password_actual, user["password"])
        if not es_valida:
            return jsonify({
                "success": False,
                "message": "La contraseña actual es incorrecta."
            }), 401

        campos = []
        valores = []
        if nuevo_email:
            cursor.execute("""
                SELECT id_usuario FROM usuarios
                WHERE LOWER(email) = %s AND id_usuario != %s LIMIT 1
            """, (nuevo_email, id_usuario))
            if cursor.fetchone():
                return jsonify({
                    "success": False,
                    "message": "Ese correo ya está en uso por otro usuario."
                }), 409
            campos.append("email = %s")
            valores.append(nuevo_email)

        if nueva_password:
            nuevo_hash = bcrypt.hashpw(
                nueva_password.encode("utf-8"), bcrypt.gensalt()
            ).decode("utf-8")
            campos.append("password = %s")
            valores.append(nuevo_hash)

        valores.append(id_usuario)
        cursor.execute(
            f"UPDATE usuarios SET {', '.join(campos)} WHERE id_usuario = %s",
            valores
        )
        registrar_auditoria(cursor, id_usuario, "ACTUALIZAR_PERFIL")
        conn.commit()
        return jsonify({
            "success": True,
            "message": "Perfil actualizado correctamente.",
            "email": nuevo_email or user["email"]
        }), 200
    except Exception as e:
        print(f"[ACTUALIZAR PERFIL ERROR] {e}")
        if conn:
            conn.rollback()
        return jsonify({
            "success": False,
            "message": "Error al actualizar el perfil."
        }), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()
