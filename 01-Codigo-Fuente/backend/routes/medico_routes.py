from flask import Blueprint, request, jsonify
from config import get_connection
from utils import requiere_token, registrar_auditoria
import datetime
import json as _json
import secrets

medico_bp = Blueprint('medico', __name__)


def _id_medico_desde_token(cursor):
    """Obtiene el id_medico a partir del id_usuario del token."""
    id_usuario = request.usuario_actual.get("sub")
    cursor.execute(
        "SELECT id_medico FROM usuarios WHERE id_usuario = %s LIMIT 1", (id_usuario,)
    )
    row = cursor.fetchone()
    if not row or not row["id_medico"]:
        return None
    return row["id_medico"]
# ══════════════════════════════════════════════════════════════
# 1. STATS MÉDICO — GET /api/medico/stats
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/stats', methods=['GET'])
@requiere_token(["medico"])
def stats_medico():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Nombre del médico
        cursor.execute(
            "SELECT nombre, apellido_paterno FROM medicos WHERE id_medico = %s LIMIT 1",
            (id_medico,)
        )
        med = cursor.fetchone()
        nombre = f"{med['nombre']} {med['apellido_paterno']}" if med else ""

        # Fichas de hoy
        cursor.execute("""
            SELECT COUNT(*) AS t FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_medico = %s AND DATE(f.fecha_registro) = CURDATE()
        """, (id_medico,))
        fichas_hoy = cursor.fetchone()["t"]

        # En espera (pendientes)
        cursor.execute("""
            SELECT COUNT(*) AS t FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_medico = %s AND ef.nombre = 'pendiente'
            AND DATE(f.fecha_registro) = CURDATE()
        """, (id_medico,))
        en_espera = cursor.fetchone()["t"]

        # Atendidos (completadas hoy)
        cursor.execute("""
            SELECT COUNT(*) AS t FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_medico = %s AND ef.nombre = 'completada'
            AND DATE(f.fecha_registro) = CURDATE()
        """, (id_medico,))
        atendidos = cursor.fetchone()["t"]

        # Cupos restantes
        cursor.execute("""
            SELECT COALESCE(SUM(c.cantidad_maxima - c.cantidad_reservada), 0) AS t
            FROM cupos c
            JOIN medico_especialidad me ON me.id_especialidad = c.id_especialidad
            WHERE me.id_medico = %s AND c.fecha = CURDATE()
        """, (id_medico,))
        cupos_restantes = cursor.fetchone()["t"]

        # Especialidades aprobadas
        cursor.execute("""
            SELECT e.nombre FROM especialidades e
            JOIN medico_especialidad me ON me.id_especialidad = e.id_especialidad
            WHERE me.id_medico = %s AND e.estado = 'activa'
            ORDER BY e.nombre
        """, (id_medico,))
        especialidades = [row["nombre"] for row in cursor.fetchall()]

        return jsonify({
            "success":         True,
            "nombre":          nombre,
            "fichas_hoy":      fichas_hoy,
            "en_espera":       en_espera,
            "atendidos":       atendidos,
            "cupos_restantes": cupos_restantes,
            "especialidades":  especialidades
        }), 200

    except Exception as e:
        print(f"[MEDICO STATS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener estadísticas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 2. FICHAS DEL DÍA — GET /api/medico/fichas
#    ?fecha=YYYY-MM-DD  (opcional, default: hoy)
#    ?estado=pendiente  (opcional)
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/fichas', methods=['GET'])
@requiere_token(["medico"])
def fichas_medico():
    estado_filtro = request.args.get("estado") or None
    fecha_filtro  = request.args.get("fecha")  or None
    limit         = request.args.get("limit", 200, type=int)

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT
                fecha,
                MAX(tiene_fichas)  AS tiene_fichas,
                MAX(tiene_agenda)  AS tiene_agenda,
                MAX(agenda_estado) AS agenda_estado
            FROM (
                SELECT ag.fecha,
                       0          AS tiene_fichas,
                       1          AS tiene_agenda,
                       ag.estado  AS agenda_estado
                FROM agenda_medico ag
                WHERE ag.id_medico = %s
                  AND ag.estado NOT IN ('rechazada', 'vencida')
                UNION ALL
                SELECT f.fecha,
                       1     AS tiene_fichas,
                       0     AS tiene_agenda,
                       NULL  AS agenda_estado
                FROM fichas f
                WHERE f.id_medico = %s
            ) combinado
            GROUP BY fecha
            ORDER BY fecha ASC
            LIMIT 90
        """, (id_medico, id_medico))
        fechas_raw = cursor.fetchall()

        hoy = datetime.date.today()
        futuras  = []
        pasadas  = []
        for row in fechas_raw:
            f_str  = str(row["fecha"])
            f_date = row["fecha"] if isinstance(row["fecha"], datetime.date) else datetime.date.fromisoformat(f_str)
            entry  = {
                "fecha":         f_str,
                "tiene_fichas":  bool(row["tiene_fichas"]),
                "tiene_agenda":  bool(row["tiene_agenda"]),
                "agenda_estado": row.get("agenda_estado") or "",
                "es_hoy":        f_date == hoy,
                "es_futuro":     f_date > hoy,
            }
            if f_date >= hoy:
                futuras.append(entry)
            else:
                pasadas.append(entry)

        pasadas.sort(key=lambda x: x["fecha"], reverse=True)
        fechas_disponibles = futuras + pasadas

        if not fecha_filtro:
            hoy_str   = str(hoy)
            hoy_entry = next((f for f in fechas_disponibles if f["es_hoy"]), None)
            if hoy_entry:
                fecha_filtro = hoy_str
            else:
                futura = next((f["fecha"] for f in fechas_disponibles if f["es_futuro"]), None)
                if futura:
                    fecha_filtro = futura
                elif fechas_disponibles:
                    fecha_filtro = fechas_disponibles[0]["fecha"]
                else:
                    fecha_filtro = hoy_str

        query = """
            SELECT f.id_ficha, f.id_paciente, f.codigo_ficha, f.numero_turno, f.fecha,
                   CONCAT(p.nombre,' ',p.apellido_paterno) AS paciente,
                   p.ci,
                   e.nombre  AS especialidad,
                   ef.nombre AS estado,
                   f.fecha_registro,
                   (SELECT TIME_FORMAT(
                       ADDTIME(
                           ag.hora_inicio,
                           SEC_TO_TIME(
                               FLOOR(
                                   TIME_TO_SEC(TIMEDIFF(ag.hora_fin, ag.hora_inicio))
                                   / ag.cupos_solicitados
                               ) * (f.numero_turno - 1)
                           )
                       ), '%H:%i')
                    FROM agenda_medico ag
                    WHERE ag.id_medico = f.id_medico
                      AND ag.id_especialidad = f.id_especialidad
                      AND ag.fecha = f.fecha
                      AND ag.estado = 'aprobada'
                    LIMIT 1
                   ) AS hora_estimada
            FROM fichas f
            JOIN pacientes      p  ON p.id_paciente    = f.id_paciente
            JOIN especialidades e  ON e.id_especialidad = f.id_especialidad
            JOIN estados_ficha  ef ON ef.id_estado      = f.id_estado
            WHERE f.id_medico = %s
              AND f.fecha = %s
        """
        params = [id_medico, fecha_filtro]

        if estado_filtro:
            query += " AND ef.nombre = %s"
            params.append(estado_filtro)

        query += " ORDER BY f.numero_turno ASC LIMIT %s"
        params.append(limit)

        cursor.execute(query, params)
        fichas = cursor.fetchall()
        for f in fichas:
            if f.get("fecha"):          f["fecha"]          = str(f["fecha"])
            if f.get("fecha_registro"): f["fecha_registro"] = f["fecha_registro"].isoformat()

        return jsonify({
            "success":            True,
            "fichas":             fichas,
            "fecha_seleccionada": fecha_filtro,
            "fechas_disponibles": fechas_disponibles
        }), 200

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"success": False, "message": str(e)}), 500

    finally:
        if cursor: cursor.close()
        if conn:   conn.close()

# ══════════════════════════════════════════════════════════════
# 3. CAMBIAR ESTADO FICHA — PUT /api/medico/ficha/<id>/estado
# pendiente → en_atencion → completada
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/ficha/<int:id>/estado', methods=['PUT'])
@requiere_token(["medico"])
def cambiar_estado_ficha(id):
    data         = request.get_json(silent=True) or {}
    nuevo_estado = (data.get("estado") or "").strip()

    ESTADOS_VALIDOS     = ("en_atencion", "completada")
    TRANSICIONES_VALIDAS = {
        "pendiente":   "en_atencion",
        "en_atencion": "completada"
    }

    if nuevo_estado not in ESTADOS_VALIDOS:
        return jsonify({"success": False, "message": "Estado inválido."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Verificar que la ficha pertenece a este médico
        cursor.execute("""
            SELECT f.id_ficha, ef.nombre AS estado_actual
            FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_ficha = %s AND f.id_medico = %s LIMIT 1
        """, (id, id_medico))
        ficha = cursor.fetchone()

        if not ficha:
            return jsonify({"success": False, "message": "Ficha no encontrada o no te pertenece."}), 404

        # Verificar transición válida
        esperado = TRANSICIONES_VALIDAS.get(ficha["estado_actual"])
        if esperado != nuevo_estado:
            return jsonify({"success": False,
                            "message": f"No puedes pasar de '{ficha['estado_actual']}' a '{nuevo_estado}'."}), 400

        # Obtener id del nuevo estado
        cursor.execute(
            "SELECT id_estado FROM estados_ficha WHERE nombre = %s LIMIT 1", (nuevo_estado,)
        )
        est = cursor.fetchone()
        if not est:
            return jsonify({"success": False, "message": f"Estado '{nuevo_estado}' no existe."}), 400

        cursor.execute(
            "UPDATE fichas SET id_estado = %s WHERE id_ficha = %s",
            (est["id_estado"], id)
        )
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"FICHA_ESTADO id={id} nuevo={nuevo_estado}")
        conn.commit()

        return jsonify({"success": True, "message": f"Ficha actualizada a '{nuevo_estado}'."}), 200

    except Exception as e:
        print(f"[CAMBIAR ESTADO FICHA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al cambiar estado."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 4. MIS PACIENTES — GET /api/medico/pacientes
# Pacientes que este médico ha atendido
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/pacientes', methods=['GET'])
@requiere_token(["medico"])
def mis_pacientes():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT DISTINCT
                p.id_paciente,
                p.ci,
                p.nombre,
                p.apellido_paterno,
                p.apellido_materno,
                p.telefono,
                COUNT(f.id_ficha)        AS total_fichas,
                MAX(f.fecha_registro)    AS ultima_atencion
            FROM fichas f
            JOIN pacientes p ON p.id_paciente = f.id_paciente
            WHERE f.id_medico = %s
            GROUP BY p.id_paciente
            ORDER BY ultima_atencion DESC
        """, (id_medico,))
        pacientes = cursor.fetchall()
        for p in pacientes:
            if p.get("ultima_atencion"):
                p["ultima_atencion"] = p["ultima_atencion"].isoformat()

        return jsonify({"success": True, "pacientes": pacientes}), 200

    except Exception as e:
        print(f"[MIS PACIENTES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener pacientes."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 5. HISTORIAL PACIENTE — GET /api/medico/paciente/<id>/historial
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/paciente/<int:id>/historial', methods=['GET'])
@requiere_token(["medico"])
def historial_paciente(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT f.id_ficha, f.fecha, f.numero_turno,
                   e.nombre  AS especialidad,
                   ef.nombre AS estado,
                   f.fecha_registro
            FROM fichas f
            JOIN especialidades e  ON e.id_especialidad = f.id_especialidad
            JOIN estados_ficha  ef ON ef.id_estado      = f.id_estado
            WHERE f.id_paciente = %s AND f.id_medico = %s
            ORDER BY f.fecha DESC, f.numero_turno ASC
        """, (id, id_medico))
        historial = cursor.fetchall()
        for h in historial:
            if h.get("fecha"):          h["fecha"]          = str(h["fecha"])
            if h.get("fecha_registro"): h["fecha_registro"] = h["fecha_registro"].isoformat()

        return jsonify({"success": True, "historial": historial}), 200

    except Exception as e:
        print(f"[HISTORIAL PACIENTE ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener historial."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 6. MIS ESPECIALIDADES — GET /api/medico/especialidades
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/especialidades', methods=['GET'])
@requiere_token(["medico"])
def mis_especialidades():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Aprobadas
        cursor.execute("""
            SELECT e.id_especialidad, e.nombre, e.descripcion
            FROM especialidades e
            JOIN medico_especialidad me ON me.id_especialidad = e.id_especialidad
            WHERE me.id_medico = %s AND e.estado = 'activa'
            ORDER BY e.nombre
        """, (id_medico,))
        aprobadas = cursor.fetchall()

        # Solicitudes
        cursor.execute("""
            SELECT se.id, e.nombre AS especialidad, se.estado, se.fecha
            FROM solicitudes_especialidad se
            JOIN especialidades e ON e.id_especialidad = se.id_especialidad
            WHERE se.id_medico = %s
            ORDER BY FIELD(se.estado,'pendiente','aprobada','rechazada'), se.fecha DESC
        """, (id_medico,))
        solicitudes = cursor.fetchall()
        for s in solicitudes:
            if s.get("fecha"): s["fecha"] = s["fecha"].isoformat()

        return jsonify({
            "success":     True,
            "aprobadas":   aprobadas,
            "solicitudes": solicitudes
        }), 200

    except Exception as e:
        print(f"[MIS ESPECIALIDADES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener especialidades."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 7. SOLICITAR ESPECIALIDAD — POST /api/medico/solicitar_especialidad
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/solicitar_especialidad', methods=['POST'])
@requiere_token(["medico"])
def solicitar_especialidad():
    data = request.get_json(silent=True) or {}
    id_especialidad = data.get("id_especialidad")
    if not id_especialidad:
        return jsonify({"success": False, "message": "Especialidad requerida."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Verificar que la especialidad existe y está activa
        cursor.execute(
            "SELECT nombre FROM especialidades WHERE id_especialidad = %s AND estado = 'activa' LIMIT 1",
            (id_especialidad,)
        )
        esp = cursor.fetchone()
        if not esp:
            return jsonify({"success": False, "message": "Especialidad no disponible."}), 404

        # Verificar que no tenga ya esa especialidad asignada
        cursor.execute("""
            SELECT id_medico FROM medico_especialidad
            WHERE id_medico = %s AND id_especialidad = %s LIMIT 1
        """, (id_medico, id_especialidad))
        if cursor.fetchone():
            return jsonify({"success": False,
                            "message": f"Ya tienes la especialidad '{esp['nombre']}' asignada."}), 409

        # Verificar que no tenga solicitud pendiente para esa especialidad
        cursor.execute("""
            SELECT id FROM solicitudes_especialidad
            WHERE id_medico = %s AND id_especialidad = %s AND estado = 'pendiente' LIMIT 1
        """, (id_medico, id_especialidad))
        if cursor.fetchone():
            return jsonify({"success": False,
                            "message": f"Ya tienes una solicitud pendiente para '{esp['nombre']}'."}), 409

        cursor.execute("""
            INSERT INTO solicitudes_especialidad (id_medico, id_especialidad, estado, fecha)
            VALUES (%s, %s, 'pendiente', NOW())
        """, (id_medico, id_especialidad))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"SOLICITAR_ESP id_esp={id_especialidad}")
        conn.commit()

        return jsonify({"success": True,
                        "message": f"Solicitud para '{esp['nombre']}' enviada correctamente."}), 201

    except Exception as e:
        print(f"[SOLICITAR ESP ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al enviar solicitud."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 8. ESPECIALIDADES ACTIVAS — GET /api/especialidades_activas
# Usada por el formulario completar perfil Y por el modal solicitar
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/especialidades_activas', methods=['GET'])
@requiere_token(["medico", "admin", "superadmin"])
def especialidades_activas():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("""
            SELECT id_especialidad, nombre, descripcion
            FROM especialidades
            WHERE estado = 'activa'
            ORDER BY nombre
        """)
        return jsonify({"success": True, "especialidades": cursor.fetchall()}), 200
    except Exception as e:
        print(f"[ESPECIALIDADES ACTIVAS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener especialidades."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 9. MIS HORARIOS — GET /api/medico/horarios
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/horarios', methods=['GET'])
@requiere_token(["medico"])
def mis_horarios():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT id_horario, dia_semana,
                   hora_inicio, hora_fin
            FROM horarios_medico
            WHERE id_medico = %s
            ORDER BY FIELD(dia_semana,'lunes','martes','miercoles','jueves','viernes','sabado','domingo')
        """, (id_medico,))
        horarios = cursor.fetchall()
        for h in horarios:
            if h.get("hora_inicio"): h["hora_inicio"] = str(h["hora_inicio"])
            if h.get("hora_fin"):    h["hora_fin"]    = str(h["hora_fin"])

        return jsonify({"success": True, "horarios": horarios}), 200

    except Exception as e:
        print(f"[MIS HORARIOS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener horarios."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 10. AGREGAR HORARIO — POST /api/medico/horario
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/horario', methods=['POST'])
@requiere_token(["medico"])
def agregar_horario():
    data = request.get_json(silent=True) or {}
    dia  = (data.get("dia_semana")  or "").strip()
    ini  = (data.get("hora_inicio") or "").strip()
    fin  = (data.get("hora_fin")    or "").strip()

    DIAS_VALIDOS = ["lunes","martes","miercoles","jueves","viernes","sabado","domingo"]
    if dia not in DIAS_VALIDOS:
        return jsonify({"success": False, "message": "Día inválido."}), 400
    if not ini or not fin:
        return jsonify({"success": False, "message": "Hora inicio y fin son obligatorias."}), 400
    if ini >= fin:
        return jsonify({"success": False, "message": "La hora fin debe ser mayor a la hora inicio."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # No puede tener dos horarios el mismo día
        cursor.execute("""
            SELECT id_horario FROM horarios_medico
            WHERE id_medico = %s AND dia_semana = %s LIMIT 1
        """, (id_medico, dia))
        if cursor.fetchone():
            return jsonify({"success": False,
                            "message": f"Ya tienes un horario registrado para el {dia}. Edítalo en su lugar."}), 409

        cursor.execute("""
            INSERT INTO horarios_medico (id_medico, dia_semana, hora_inicio, hora_fin)
            VALUES (%s, %s, %s, %s)
        """, (id_medico, dia, ini, fin))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"AGREGAR_HORARIO dia={dia}")
        conn.commit()
        return jsonify({"success": True, "message": "Horario agregado correctamente."}), 201

    except Exception as e:
        print(f"[AGREGAR HORARIO ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al agregar horario."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 11. EDITAR HORARIO — PUT /api/medico/horario/<id>
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/horario/<int:id>', methods=['PUT'])
@requiere_token(["medico"])
def editar_horario(id):
    data = request.get_json(silent=True) or {}
    dia  = (data.get("dia_semana")  or "").strip()
    ini  = (data.get("hora_inicio") or "").strip()
    fin  = (data.get("hora_fin")    or "").strip()

    if not dia or not ini or not fin:
        return jsonify({"success": False, "message": "Todos los campos son obligatorios."}), 400
    if ini >= fin:
        return jsonify({"success": False, "message": "La hora fin debe ser mayor a la hora inicio."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Verificar que el horario pertenece a este médico
        cursor.execute(
            "SELECT id_horario FROM horarios_medico WHERE id_horario = %s AND id_medico = %s LIMIT 1",
            (id, id_medico)
        )
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Horario no encontrado."}), 404

        cursor.execute("""
            UPDATE horarios_medico
            SET dia_semana = %s, hora_inicio = %s, hora_fin = %s
            WHERE id_horario = %s
        """, (dia, ini, fin, id))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"EDITAR_HORARIO id={id} dia={dia}")
        conn.commit()
        return jsonify({"success": True, "message": "Horario actualizado correctamente."}), 200

    except Exception as e:
        print(f"[EDITAR HORARIO ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al editar horario."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 12. ELIMINAR HORARIO — DELETE /api/medico/horario/<id>
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/horario/<int:id>', methods=['DELETE'])
@requiere_token(["medico"])
def eliminar_horario(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute(
            "SELECT id_horario FROM horarios_medico WHERE id_horario = %s AND id_medico = %s LIMIT 1",
            (id, id_medico)
        )
        if not cursor.fetchone():
            return jsonify({"success": False, "message": "Horario no encontrado."}), 404

        cursor.execute("DELETE FROM horarios_medico WHERE id_horario = %s", (id,))
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"ELIMINAR_HORARIO id={id}")
        conn.commit()
        return jsonify({"success": True, "message": "Horario eliminado."}), 200

    except Exception as e:
        print(f"[ELIMINAR HORARIO ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al eliminar horario."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 13. NOTIFICACIONES — GET /api/medico/notificaciones
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/notificaciones', methods=['GET'])
@requiere_token(["medico"])
def mis_notificaciones():
    limit = request.args.get("limit", 50, type=int)
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_usuario = request.usuario_actual.get("sub")
        cursor.execute("""
            SELECT id_notificacion, mensaje, fecha, estado
            FROM notificaciones
            WHERE id_usuario = %s
            ORDER BY fecha DESC
            LIMIT %s
        """, (id_usuario, limit))
        notis = cursor.fetchall()
        for n in notis:
            if n.get("fecha"): n["fecha"] = n["fecha"].isoformat()

        return jsonify({"success": True, "notificaciones": notis}), 200

    except Exception as e:
        print(f"[NOTIFICACIONES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener notificaciones."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 14. MARCAR NOTIFICACIÓN LEÍDA — PUT /api/medico/notificacion/<id>/leer
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/notificacion/<int:id>/leer', methods=['PUT'])
@requiere_token(["medico"])
def marcar_leida(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_usuario = request.usuario_actual.get("sub")
        cursor.execute("""
            UPDATE notificaciones SET estado = 'leido'
            WHERE id_notificacion = %s AND id_usuario = %s
        """, (id, id_usuario))
        conn.commit()
        return jsonify({"success": True}), 200

    except Exception as e:
        return jsonify({"success": False, "message": "Error al actualizar."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# 15. MARCAR TODAS LEÍDAS — PUT /api/medico/notificaciones/leer_todas
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/notificaciones/leer_todas', methods=['PUT'])
@requiere_token(["medico"])
def leer_todas():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_usuario = request.usuario_actual.get("sub")
        cursor.execute("""
            UPDATE notificaciones SET estado = 'leido'
            WHERE id_usuario = %s AND estado = 'no_leido'
        """, (id_usuario,))
        conn.commit()
        return jsonify({"success": True, "message": "Todas las notificaciones marcadas como leídas."}), 200

    except Exception as e:
        return jsonify({"success": False, "message": "Error al actualizar."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — CREAR — POST /api/medico/agenda
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agenda', methods=['POST'])
@requiere_token(["medico"])
def crear_agenda():
    data = request.get_json(silent=True) or {}

    id_especialidad   = data.get("id_especialidad")
    fecha             = (data.get("fecha")        or "").strip()
    turno             = (data.get("turno")         or "").strip()
    hora_inicio       = (data.get("hora_inicio")   or "").strip()
    hora_fin          = (data.get("hora_fin")       or "").strip()
    cupos_solicitados = data.get("cupos_solicitados")

    # Validaciones
    if not all([id_especialidad, fecha, turno, hora_inicio, hora_fin, cupos_solicitados]):
        return jsonify({"success": False, "message": "Todos los campos son obligatorios."}), 400
    if turno not in ("mañana", "tarde"):
        return jsonify({"success": False, "message": "Turno inválido."}), 400
    if hora_inicio >= hora_fin:
        return jsonify({"success": False, "message": "La hora fin debe ser mayor a la hora inicio."}), 400
    if not isinstance(cupos_solicitados, int) or cupos_solicitados < 1:
        return jsonify({"success": False, "message": "Los cupos deben ser al menos 1."}), 400

    # Validar fecha — no puede ser pasada ni más de 7 días
    try:
        fecha_dt = datetime.date.fromisoformat(fecha)
        hoy      = datetime.date.today()
        if fecha_dt <= hoy:
            return jsonify({"success": False,
                            "message": "La fecha debe ser posterior a hoy."}), 400
        if (fecha_dt - hoy).days > 7:
            return jsonify({"success": False,
                            "message": "Solo puedes publicar agenda con máximo 7 días de anticipación."}), 400
    except ValueError:
        return jsonify({"success": False, "message": "Fecha inválida."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Verificar que tiene esa especialidad aprobada
        cursor.execute("""
            SELECT id_medico FROM medico_especialidad
            WHERE id_medico = %s AND id_especialidad = %s LIMIT 1
        """, (id_medico, id_especialidad))
        if not cursor.fetchone():
            return jsonify({"success": False,
                            "message": "No tienes esa especialidad aprobada."}), 403

        # Verificar que no existe agenda para ese día/turno/especialidad
        cursor.execute("""
            SELECT id_agenda FROM agenda_medico
            WHERE id_medico = %s AND id_especialidad = %s
              AND fecha = %s AND turno = %s
              AND estado NOT IN ('rechazada','vencida')
            LIMIT 1
        """, (id_medico, id_especialidad, fecha, turno))
        if cursor.fetchone():
            return jsonify({"success": False,
                            "message": f"Ya tienes una agenda para ese día y turno."}), 409

        # Calcular tiempo promedio
        h_ini  = datetime.datetime.strptime(hora_inicio, "%H:%M")
        h_fin  = datetime.datetime.strptime(hora_fin,    "%H:%M")
        minutos = int((h_fin - h_ini).seconds / 60)
        tiempo_promedio = round(minutos / cupos_solicitados)

        cursor.execute("""
            INSERT INTO agenda_medico
                (id_medico, id_especialidad, fecha, turno,
                 hora_inicio, hora_fin, cupos_solicitados, estado, fecha_solicitud)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'pendiente', NOW())
        """, (id_medico, id_especialidad, fecha, turno,
              hora_inicio, hora_fin, cupos_solicitados))

        id_agenda = cursor.lastrowid

        # Notificar a TODOS los admins (un registro por cada admin)
        cursor.execute("""
            SELECT u.id_usuario FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            WHERE r.nombre = 'admin' AND u.estado = 'activo'
        """)
        admins = cursor.fetchall()
        cursor.execute("""
            SELECT m.nombre, m.apellido_paterno FROM medicos m WHERE m.id_medico = %s
        """, (id_medico,))
        med = cursor.fetchone()
        cursor.execute("SELECT nombre FROM especialidades WHERE id_especialidad = %s", (id_especialidad,))
        esp_row = cursor.fetchone()
        msg_noti = f"Nueva solicitud de agenda: Dr. {med['nombre']} {med['apellido_paterno']} — {esp_row['nombre']} {turno} {fecha} — {cupos_solicitados} cupos"
        for admin in admins:
            cursor.execute("""
                INSERT INTO notificaciones (id_usuario, mensaje, tipo, fecha, estado)
                VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
            """, (admin['id_usuario'], msg_noti))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"CREAR_AGENDA id={id_agenda} fecha={fecha} turno={turno}")
        conn.commit()

        return jsonify({
            "success":        True,
            "message":        "Agenda enviada al admin para aprobación.",
            "id_agenda":      id_agenda,
            "tiempo_promedio": tiempo_promedio
        }), 201

    except Exception as e:
        print(f"[CREAR AGENDA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al crear agenda."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — LISTAR — GET /api/medico/agendas
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agendas', methods=['GET'])
@requiere_token(["medico"])
def listar_agendas():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Vencer agendas con fecha pasada automáticamente
        cursor.execute("""
            UPDATE agenda_medico
            SET estado = 'vencida'
            WHERE id_medico = %s
              AND fecha < CURDATE()
              AND estado = 'aprobada'
        """, (id_medico,))
        conn.commit()

        cursor.execute("""
            SELECT a.id_agenda, a.fecha, a.turno,
                   a.hora_inicio, a.hora_fin,
                   a.cupos_solicitados, a.cupos_aprobados,
                   a.cupos_ocupados, a.estado,
                   a.motivo_rechazo,
                   e.nombre AS especialidad,
                   e.id_especialidad,
                   ROUND(
                       TIME_TO_SEC(TIMEDIFF(a.hora_fin, a.hora_inicio)) / 60
                       / a.cupos_solicitados
                   ) AS tiempo_promedio
            FROM agenda_medico a
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.id_medico = %s
            ORDER BY a.fecha DESC, a.turno ASC
        """, (id_medico,))
        agendas = cursor.fetchall()
        for ag in agendas:
            if ag.get("fecha"):       ag["fecha"]       = str(ag["fecha"])
            if ag.get("hora_inicio"): ag["hora_inicio"] = str(ag["hora_inicio"])
            if ag.get("hora_fin"):    ag["hora_fin"]    = str(ag["hora_fin"])

        return jsonify({"success": True, "agendas": agendas}), 200

    except Exception as e:
        print(f"[LISTAR AGENDAS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener agendas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — REPUBLICAR — POST /api/medico/agenda/<id>/republicar
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agenda/<int:id>/republicar', methods=['POST'])
@requiere_token(["medico"])
def republicar_agenda(id):
    data = request.get_json(silent=True) or {}

    nueva_fecha       = (data.get("fecha")            or "").strip()
    cupos_solicitados = data.get("cupos_solicitados")

    if not nueva_fecha:
        return jsonify({"success": False, "message": "La nueva fecha es obligatoria."}), 400

    try:
        fecha_dt = datetime.date.fromisoformat(nueva_fecha)
        hoy      = datetime.date.today()
        if fecha_dt <= hoy:
            return jsonify({"success": False,
                            "message": "La fecha debe ser posterior a hoy."}), 400
        if (fecha_dt - hoy).days > 7:
            return jsonify({"success": False,
                            "message": "Máximo 7 días de anticipación."}), 400
    except ValueError:
        return jsonify({"success": False, "message": "Fecha inválida."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Obtener agenda original
        cursor.execute("""
            SELECT * FROM agenda_medico
            WHERE id_agenda = %s AND id_medico = %s LIMIT 1
        """, (id, id_medico))
        agenda = cursor.fetchone()
        if not agenda:
            return jsonify({"success": False, "message": "Agenda no encontrada."}), 404

        cupos_anteriores  = agenda["cupos_aprobados"] or agenda["cupos_solicitados"]
        cupos_nuevos      = cupos_solicitados if cupos_solicitados else cupos_anteriores
        mismos_cupos      = (cupos_nuevos == cupos_anteriores)
        reduce_cupos      = (cupos_nuevos < cupos_anteriores)

        # Verificar si ya existe agenda para esa fecha/turno
        cursor.execute("""
            SELECT id_agenda FROM agenda_medico
            WHERE id_medico = %s AND id_especialidad = %s
              AND fecha = %s AND turno = %s
              AND estado NOT IN ('rechazada','vencida')
              AND id_agenda != %s
            LIMIT 1
        """, (id_medico, agenda["id_especialidad"], nueva_fecha,
              agenda["turno"], id))
        if cursor.fetchone():
            return jsonify({"success": False,
                            "message": "Ya tienes una agenda para ese día y turno."}), 409

        # Estado inicial según si cambia cupos o no
        nuevo_estado = "pendiente" if (not mismos_cupos) else "pendiente"
        # Siempre pendiente — admin debe aprobar

        # Insertar nueva agenda con referencia a la original
        cursor.execute("""
            INSERT INTO agenda_medico
                (id_medico, id_especialidad, fecha, turno,
                 hora_inicio, hora_fin, cupos_solicitados,
                 estado, id_agenda_origen, fecha_solicitud)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'pendiente', %s, NOW())
        """, (id_medico, agenda["id_especialidad"], nueva_fecha,
              agenda["turno"], agenda["hora_inicio"], agenda["hora_fin"],
              cupos_nuevos, id))

        nueva_id = cursor.lastrowid

        # Guardar en historial
        cursor.execute("""
            INSERT INTO agenda_historial
                (id_agenda, cupos_anterior, cupos_nuevo,
                 estado_anterior, estado_nuevo, motivo, fecha, id_usuario)
            VALUES (%s, %s, %s, %s, 'pendiente', 'Republicación', NOW(), %s)
        """, (nueva_id, cupos_anteriores, cupos_nuevos,
              agenda["estado"], request.usuario_actual.get("sub")))

        # Notificar admin — con nivel de urgencia según reducción
        if reduce_cupos:
            nivel  = "🟡 ALERTA"
            extra  = f"Redujo cupos de {cupos_anteriores} → {cupos_nuevos}. Requiere aprobación."
        else:
            nivel  = "📋 INFO"
            extra  = f"Mismos cupos ({cupos_nuevos}). Requiere aprobación."

        cursor.execute("""
            INSERT INTO notificaciones (id_usuario, mensaje, tipo, fecha, estado)
            SELECT u.id_usuario,
                   CONCAT(%s,' Republicación de agenda: Dr. ',
                          m.nombre,' ',m.apellido_paterno,
                          ' — ',e.nombre,' ',a.turno,' ',
                          %s,' — ',%s),
                   'sistema', NOW(), 'no_leido'
            FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            JOIN medicos m ON m.id_medico = %s
            JOIN especialidades e ON e.id_especialidad = %s
            JOIN agenda_medico a ON a.id_agenda = %s
            WHERE r.nombre = 'admin'
        """, (nivel, nueva_fecha, extra,
              id_medico, agenda["id_especialidad"], nueva_id))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"REPUBLICAR_AGENDA origen={id} nueva={nueva_id} fecha={nueva_fecha}")
        conn.commit()

        return jsonify({
            "success":     True,
            "message":     "Agenda republicada. Esperando aprobación del admin.",
            "id_agenda":   nueva_id,
            "mismos_cupos": mismos_cupos
        }), 201

    except Exception as e:
        print(f"[REPUBLICAR AGENDA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al republicar agenda."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDA — ELIMINAR — DELETE /api/medico/agenda/<id>
# Solo si está pendiente y sin fichas
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agenda/<int:id>', methods=['DELETE'])
@requiere_token(["medico"])
def eliminar_agenda(id):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT id_agenda, estado, cupos_ocupados
            FROM agenda_medico
            WHERE id_agenda = %s AND id_medico = %s LIMIT 1
        """, (id, id_medico))
        agenda = cursor.fetchone()
        if not agenda:
            return jsonify({"success": False, "message": "Agenda no encontrada."}), 404

        if agenda["estado"] not in ("pendiente", "rechazada", "vencida"):
            return jsonify({"success": False,
                            "message": "Solo puedes eliminar agendas pendientes, rechazadas o vencidas."}), 400

        if agenda["cupos_ocupados"] > 0:
            return jsonify({"success": False,
                            "message": "No puedes eliminar una agenda con pacientes asignados."}), 400

        cursor.execute("DELETE FROM agenda_medico WHERE id_agenda = %s", (id,))
        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"ELIMINAR_AGENDA id={id}")
        conn.commit()

        return jsonify({"success": True, "message": "Agenda eliminada correctamente."}), 200

    except Exception as e:
        print(f"[ELIMINAR AGENDA ERROR] {e}")
        if conn:
            try: conn.rollback()
            except: pass
        return jsonify({"success": False, "message": "Error al eliminar agenda."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AGENDAS DISPONIBLES PARA PACIENTES — GET /api/agendas_disponibles
# Ruta pública — no requiere token
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/agendas_disponibles', methods=['GET'])
def agendas_disponibles():
    """
    Devuelve agendas aprobadas con cupos disponibles.
    Filtros opcionales: especialidad, fecha, turno
    """
    id_especialidad = request.args.get("especialidad") or None
    fecha_filtro    = request.args.get("fecha")        or None
    turno_filtro    = request.args.get("turno")        or None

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
                a.cupos_aprobados,
                a.cupos_ocupados,
                (a.cupos_aprobados - a.cupos_ocupados) AS cupos_disponibles,
                ROUND(
                    TIME_TO_SEC(TIMEDIFF(a.hora_fin, a.hora_inicio)) / 60
                    / a.cupos_aprobados
                ) AS tiempo_promedio,
                m.id_medico,
                CONCAT('Dr. ', m.nombre, ' ', m.apellido_paterno) AS medico_nombre,
                e.id_especialidad,
                e.nombre AS especialidad
            FROM agenda_medico a
            JOIN medicos       m ON m.id_medico       = a.id_medico
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.estado = 'aprobada'
              AND a.fecha >= CURDATE()
              AND (a.cupos_aprobados - a.cupos_ocupados) > 0
        """
        params = []

        if id_especialidad:
            query += " AND e.id_especialidad = %s"
            params.append(id_especialidad)

        if fecha_filtro:
            query += " AND a.fecha = %s"
            params.append(fecha_filtro)

        if turno_filtro:
            query += " AND a.turno = %s"
            params.append(turno_filtro)

        query += " ORDER BY a.fecha ASC, a.turno ASC, m.nombre ASC"

        cursor.execute(query, params)
        agendas = cursor.fetchall()

        for ag in agendas:
            if ag.get("fecha"):       ag["fecha"]       = str(ag["fecha"])
            if ag.get("hora_inicio"): ag["hora_inicio"] = str(ag["hora_inicio"])
            if ag.get("hora_fin"):    ag["hora_fin"]    = str(ag["hora_fin"])

            # Calcular hora estimada de cada ficha disponible
            h_ini = ag["hora_inicio"][:5] if ag["hora_inicio"] else "00:00"
            h, m  = map(int, h_ini.split(":"))
            tp    = ag["tiempo_promedio"] or 20
            ocupados = ag["cupos_ocupados"] or 0

            fichas_disponibles = []
            for num in range(1, ag["cupos_aprobados"] + 1):
                mins_totales = h * 60 + m + (num - 1) * tp
                hora_est = f"{mins_totales // 60:02d}:{mins_totales % 60:02d}"
                if num > ocupados:  # solo fichas no ocupadas
                    fichas_disponibles.append({
                        "numero": num,
                        "hora_estimada": hora_est
                    })

            ag["fichas_disponibles"] = fichas_disponibles

        return jsonify({
            "success": True,
            "agendas": agendas,
            "total":   len(agendas)
        }), 200

    except Exception as e:
        print(f"[AGENDAS DISPONIBLES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener agendas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICO — VER CONTRATO ACTIVO — GET /api/medico/contrato
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/contrato', methods=['GET'])
@requiere_token(["medico"])
def ver_contrato():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        import json as _json
        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404
        cursor.execute("""
            SELECT c.id_contrato, c.fecha_inicio, c.fecha_fin,
                   c.dias_semana,
                   TIME_FORMAT(c.hora_inicio,'%H:%i') AS hora_inicio,
                   TIME_FORMAT(c.hora_fin,'%H:%i')    AS hora_fin,
                   c.estado, c.observaciones,
                   e.nombre AS especialidad
            FROM contratos_medico c
            JOIN especialidades e ON e.id_especialidad = c.id_especialidad
            WHERE c.id_medico = %s AND c.estado = 'activo'
            ORDER BY c.fecha_registro DESC LIMIT 1
        """, (id_medico,))
        contrato = cursor.fetchone()
        if contrato:
            if contrato.get("fecha_inicio"): contrato["fecha_inicio"] = str(contrato["fecha_inicio"])
            if contrato.get("fecha_fin"):    contrato["fecha_fin"]    = str(contrato["fecha_fin"])
            if isinstance(contrato.get("dias_semana"), str):
                contrato["dias_semana"] = _json.loads(contrato["dias_semana"])
        return jsonify({"success": True, "contrato": contrato}), 200
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICO — LISTAR AGENDAS (incluye pendiente_cupos) — GET
# Reemplaza la anterior para incluir el nuevo estado
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agendas_contrato', methods=['GET'])
@requiere_token(["medico"])
def listar_agendas_contrato():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        from datetime import date as _date

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Vencer agendas aprobadas con fecha pasada
        cursor.execute("""
            UPDATE agenda_medico SET estado = 'vencida'
            WHERE id_medico = %s AND fecha < CURDATE()
              AND estado IN ('aprobada','pendiente_cupos','pendiente')
        """, (id_medico,))
        conn.commit()

        cursor.execute("""
            SELECT a.id_agenda, a.fecha, a.turno,
                   TIME_FORMAT(a.hora_inicio,'%H:%i') AS hora_inicio,
                   TIME_FORMAT(a.hora_fin,'%H:%i')    AS hora_fin,
                   a.cupos_solicitados, a.cupos_aprobados,
                   a.cupos_ocupados, a.estado,
                   a.motivo_rechazo, a.id_contrato,
                   e.nombre AS especialidad, e.id_especialidad,
                   DATEDIFF(a.fecha, CURDATE()) AS dias_hasta
            FROM agenda_medico a
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.id_medico = %s
              AND a.fecha >= CURDATE()
            ORDER BY a.fecha ASC, a.turno ASC
        """, (id_medico,))
        agendas = cursor.fetchall()
        for ag in agendas:
            if ag.get("fecha"): ag["fecha"] = str(ag["fecha"])

        # Alertas: agendas pendiente_cupos en los próximos 7 días
        alertas = [ag for ag in agendas
                   if ag["estado"] == "pendiente_cupos" and ag["dias_hasta"] is not None and ag["dias_hasta"] <= 7]

        # Incluir contrato activo para mostrar info en el frontend
        cursor.execute("""
            SELECT c.id_contrato, c.fecha_fin, c.estado AS estado_contrato,
                   TIME_FORMAT(c.hora_inicio,'%H:%i') AS hora_inicio,
                   TIME_FORMAT(c.hora_fin,'%H:%i')    AS hora_fin,
                   c.dias_semana
            FROM contratos_medico c
            WHERE c.id_medico = %s AND c.estado = 'activo'
              AND (c.fecha_fin IS NULL OR c.fecha_fin >= CURDATE())
            ORDER BY c.fecha_registro DESC LIMIT 1
        """, (id_medico,))
        contrato_row = cursor.fetchone()
        # Si no hay contrato activo vigente, buscar cualquier contrato activo (sin filtro de fecha_fin)
        if not contrato_row:
            cursor.execute("""
                SELECT c.id_contrato, c.fecha_fin, c.estado AS estado_contrato,
                       TIME_FORMAT(c.hora_inicio,'%H:%i') AS hora_inicio,
                       TIME_FORMAT(c.hora_fin,'%H:%i')    AS hora_fin,
                       c.dias_semana
                FROM contratos_medico c
                WHERE c.id_medico = %s AND c.estado = 'activo'
                ORDER BY c.fecha_registro DESC LIMIT 1
            """, (id_medico,))
            contrato_row = cursor.fetchone()
        if contrato_row:
            if contrato_row.get("fecha_fin"): contrato_row["fecha_fin"] = str(contrato_row["fecha_fin"])
            if isinstance(contrato_row.get("dias_semana"), str):
                contrato_row["dias_semana"] = _json.loads(contrato_row["dias_semana"])
            # Normalizar días (compatibilidad con contratos guardados con tildes)
            _NORM = {"miércoles":"miercoles","sábado":"sabado"}
            contrato_row["dias_semana"] = [
                _NORM.get(d.lower(), d.lower()) for d in (contrato_row.get("dias_semana") or [])
            ]
        print(f"[AGENDAS CONTRATO] id_medico={id_medico} contrato={'SI' if contrato_row else 'NO'} agendas={len(agendas)}")

        # Filtrar por estado si se pasó query param
        from flask import request as _req
        estado_filtro = _req.args.get("estado", "")
        if estado_filtro:
            agendas = [ag for ag in agendas if ag["estado"] == estado_filtro]

        return jsonify({
            "success": True,
            "agendas": agendas,
            "alertas": alertas,
            "contrato": contrato_row
        }), 200
    except Exception as e:
        print(f"[AGENDAS CONTRATO ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener agendas."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# MÉDICO — ENVIAR CUPOS — PUT /api/medico/agenda/<id>/cupos
# El médico solo puede poner cupos en agendas pendiente_cupos
# ══════════════════════════════════════════════════════════════
@medico_bp.route('/medico/agenda/<int:id>/cupos', methods=['PUT'])
@requiere_token(["medico"])
def solicitar_cupos(id):
    data   = request.get_json(silent=True) or {}
    # El frontend envía "cupos_solicitados"; también se acepta "cupos"
    try:
        cupos = int(data.get("cupos_solicitados", data.get("cupos")))
    except (TypeError, ValueError):
        cupos = 0
    if cupos < 1:
        return jsonify({"success": False, "message": "Debes indicar al menos 1 cupo."}), 400

    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)

        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        # Verificar que la agenda pertenece al médico y está en estado correcto
        cursor.execute("""
            SELECT a.id_agenda, a.fecha, a.estado, a.turno,
                   e.nombre AS especialidad
            FROM agenda_medico a
            JOIN especialidades e ON e.id_especialidad = a.id_especialidad
            WHERE a.id_agenda=%s AND a.id_medico=%s
        """, (id, id_medico))
        agenda = cursor.fetchone()
        if not agenda:
            return jsonify({"success": False, "message": "Agenda no encontrada."}), 404
        if agenda["estado"] not in ("pendiente_cupos",):
            return jsonify({"success": False,
                            "message": f"Esta agenda está en estado '{agenda['estado']}' y no se puede modificar."}), 400

        # Actualizar cupos y pasar a pendiente (esperando aprobación del admin)
        cursor.execute("""
            UPDATE agenda_medico
            SET cupos_solicitados=%s, estado='pendiente'
            WHERE id_agenda=%s
        """, (cupos, id))
        conn.commit()

        # Notificar al admin (buscar usuarios admin)
        cursor.execute("""
            SELECT u.id_usuario FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            WHERE r.nombre IN ('admin','superadmin') AND u.estado='activo'
        """)
        admins = cursor.fetchall()
        fecha_str = str(agenda["fecha"])
        msg_admin = (f"📋 El Dr. médico ID {id_medico} ha enviado solicitud de cupos "
                     f"para su agenda de {agenda['especialidad']} del {fecha_str} ({agenda['turno']}). "
                     f"Cupos solicitados: {cupos}.")
        for adm in admins:
            cursor.execute(
                "INSERT INTO notificaciones (id_usuario, mensaje, tipo) VALUES (%s,%s,'sistema')",
                (adm["id_usuario"], msg_admin)
            )

        # Auditoría
        id_usuario = request.usuario_actual.get("sub")
        if id_usuario:
            registrar_auditoria(cursor, id_usuario,
                f"Médico envió solicitud de {cupos} cupos para agenda {id} ({fecha_str})")

        conn.commit()
        return jsonify({"success": True, "message": "Solicitud de cupos enviada al administrador."}), 200

    except Exception as e:
        if conn: conn.rollback()
        print(f"[SOLICITAR CUPOS ERROR] {e}")
        return jsonify({"success": False, "message": "Error al enviar cupos."}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ADMIN — ASIGNAR CUPOS DIRECTOS A AGENDA SIN SOLICITUD
# PUT /api/admin/agenda/<id>/cupos_directos
# ══════════════════════════════════════════════════════════════


@medico_bp.route('/medico/fechas-posteriores', methods=['GET'])
@requiere_token(["medico"])
def fechas_posteriores():
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT DISTINCT dia_semana
            FROM horarios_medico
            WHERE id_medico = %s AND activo = 1
        """, (id_medico,))
        dias_activos = {row["dia_semana"] for row in cursor.fetchall()}
        if not dias_activos:
            return jsonify({
                "success": True,
                "fechas": [],
                "message": "No hay horarios activos para programar un control."
            }), 200

        nombres_dias = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")
        hoy = datetime.date.today()
        fechas = []
        for dias_a_sumar in range(1, 31):
            fecha = hoy + datetime.timedelta(days=dias_a_sumar)
            dia_semana = nombres_dias[fecha.weekday()]
            if dia_semana in dias_activos:
                fechas.append({"fecha": fecha.isoformat(), "dia_semana": dia_semana})

        return jsonify({"success": True, "fechas": fechas}), 200
    except Exception as e:
        print(f"[FECHAS POSTERIORES ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener fechas de control."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


@medico_bp.route('/medico/consulta', methods=['POST'])
@requiere_token(["medico"])
def guardar_consulta():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"success": False, "message": "El contenido de la consulta no es válido."}), 400

    id_ficha = data.get("id_ficha")
    if isinstance(id_ficha, bool) or not (
        isinstance(id_ficha, int) or (isinstance(id_ficha, str) and id_ficha.isdigit())
    ):
        return jsonify({"success": False, "message": "La ficha seleccionada no es válida."}), 400
    id_ficha = int(id_ficha)
    if id_ficha <= 0:
        return jsonify({"success": False, "message": "La ficha seleccionada no es válida."}), 400

    campos_texto = ("motivo_consulta", "sintomas", "diagnostico", "tratamiento", "observaciones")
    valores_texto = {}
    for campo in campos_texto:
        valor = data.get(campo, "")
        if valor is None:
            valor = ""
        if not isinstance(valor, str):
            return jsonify({"success": False, "message": f"El campo {campo} no es válido."}), 400
        valores_texto[campo] = valor.strip()

    motivo = valores_texto["motivo_consulta"]
    sintomas = valores_texto["sintomas"]
    diagnostico = valores_texto["diagnostico"]
    tratamiento = valores_texto["tratamiento"]
    observaciones = valores_texto["observaciones"]
    if not motivo or not sintomas or not diagnostico:
        return jsonify({
            "success": False,
            "message": "El motivo, los síntomas y el diagnóstico son obligatorios."
        }), 400
    if any(len(value) > 4000 for value in (motivo, sintomas, diagnostico, tratamiento, observaciones)):
        return jsonify({"success": False, "message": "Uno de los campos supera el máximo permitido."}), 400

    requiere_receta = data.get("requiere_receta", False)
    requiere_posterior = data.get("requiere_atencion_posterior", False)
    if not isinstance(requiere_receta, bool) or not isinstance(requiere_posterior, bool):
        return jsonify({"success": False, "message": "Las opciones de receta y control no son válidas."}), 400

    receta = data.get("receta", {})
    if receta is None:
        receta = {}
    if not isinstance(receta, dict):
        return jsonify({"success": False, "message": "Los datos de la receta no son válidos."}), 400
    indicaciones_receta = receta.get("indicaciones") or ""
    if not isinstance(indicaciones_receta, str):
        return jsonify({"success": False, "message": "Las indicaciones de la receta no son válidas."}), 400
    indicaciones_receta = indicaciones_receta.strip()
    if len(indicaciones_receta) > 4000:
        return jsonify({"success": False, "message": "Las indicaciones de la receta son demasiado largas."}), 400

    items_receta = data.get("items_receta", [])
    if not isinstance(items_receta, list):
        return jsonify({"success": False, "message": "Los medicamentos de la receta no son válidos."}), 400
    if len(items_receta) > 50:
        return jsonify({"success": False, "message": "La receta no puede contener más de 50 medicamentos."}), 400
    items_limpios = []
    if requiere_receta:
        if not items_receta:
            return jsonify({"success": False, "message": "Agrega al menos un medicamento a la receta."}), 400
        limites = {"medicamento": 150, "dosis": 100, "frecuencia": 100, "duracion": 100, "indicacion": 255}
        for item in items_receta:
            if not isinstance(item, dict):
                return jsonify({"success": False, "message": "Un medicamento de la receta no es válido."}), 400
            limpio = {}
            for campo in limites:
                valor = item.get(campo) or ""
                if not isinstance(valor, str):
                    return jsonify({"success": False, "message": "Un campo del medicamento no es válido."}), 400
                limpio[campo] = valor.strip()
            if any(not limpio[campo] for campo in ("medicamento", "dosis", "frecuencia", "duracion")):
                return jsonify({
                    "success": False,
                    "message": "Cada medicamento requiere nombre, dosis, frecuencia y duración."
                }), 400
            if any(len(limpio[campo]) > limite for campo, limite in limites.items()):
                return jsonify({"success": False, "message": "Un campo del medicamento supera el máximo permitido."}), 400
            items_limpios.append(limpio)

    fecha_posterior = None
    if requiere_posterior:
        try:
            fecha_valor = data.get("fecha_atencion_posterior", "")
            if not isinstance(fecha_valor, str):
                raise ValueError("Invalid date")
            fecha_posterior = datetime.date.fromisoformat(fecha_valor)
        except (TypeError, ValueError):
            return jsonify({"success": False, "message": "Selecciona una fecha válida para el control."}), 400
        hoy = datetime.date.today()
        if not hoy < fecha_posterior <= hoy + datetime.timedelta(days=30):
            return jsonify({"success": False, "message": "La fecha de control debe estar dentro de los próximos 30 días."}), 400

    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT f.id_ficha, f.id_paciente, f.id_especialidad, ef.nombre AS estado
            FROM fichas f
            JOIN estados_ficha ef ON ef.id_estado = f.id_estado
            WHERE f.id_ficha = %s AND f.id_medico = %s
            LIMIT 1 FOR UPDATE
        """, (id_ficha, id_medico))
        ficha = cursor.fetchone()
        if not ficha:
            return jsonify({"success": False, "message": "Ficha no encontrada o no te pertenece."}), 404
        if ficha["estado"] not in ("pendiente", "en_atencion"):
            return jsonify({"success": False, "message": "Esta ficha ya no puede completarse."}), 409

        cursor.execute("SELECT id_consulta FROM consultas WHERE id_ficha = %s LIMIT 1", (id_ficha,))
        if cursor.fetchone():
            return jsonify({"success": False, "message": "Esta ficha ya tiene una consulta registrada."}), 409

        if requiere_posterior:
            nombres_dias = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")
            dia_posterior = nombres_dias[fecha_posterior.weekday()]
            cursor.execute("""
                SELECT id_horario FROM horarios_medico
                WHERE id_medico = %s AND dia_semana = %s AND activo = 1
                LIMIT 1
            """, (id_medico, dia_posterior))
            if not cursor.fetchone():
                return jsonify({"success": False, "message": "No tienes un horario activo para la fecha seleccionada."}), 400

        cursor.execute("""
            INSERT INTO consultas
                (id_ficha, id_paciente, id_medico, motivo_consulta,
                 sintomas, diagnostico, tratamiento, observaciones)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """, (id_ficha, ficha["id_paciente"], id_medico, motivo, sintomas, diagnostico,
              tratamiento or None, observaciones or None))
        id_consulta = cursor.lastrowid

        if requiere_receta:
            cursor.execute("""
                INSERT INTO recetas (id_consulta, id_paciente, id_medico, indicaciones)
                VALUES (%s, %s, %s, %s)
            """, (id_consulta, ficha["id_paciente"], id_medico, indicaciones_receta or None))
            id_receta = cursor.lastrowid
            for item in items_limpios:
                cursor.execute("""
                    INSERT INTO receta_items
                        (id_receta, medicamento, dosis, frecuencia, duracion, indicacion)
                    VALUES (%s, %s, %s, %s, %s, %s)
                """, (id_receta, item["medicamento"], item["dosis"], item["frecuencia"],
                      item["duracion"], item["indicacion"] or None))

        cursor.execute("""
            INSERT INTO pacientes_historial (id_paciente, id_ficha, descripcion, id_consulta)
            VALUES (%s, %s, %s, %s)
        """, (ficha["id_paciente"], id_ficha, f"Consulta: {diagnostico[:220]}", id_consulta))

        cursor.execute("SELECT id_estado FROM estados_ficha WHERE nombre = 'completada' LIMIT 1")
        estado_completada = cursor.fetchone()
        if not estado_completada:
            raise RuntimeError("No está configurado el estado de ficha completada.")
        cursor.execute("UPDATE fichas SET id_estado = %s WHERE id_ficha = %s",
                       (estado_completada["id_estado"], id_ficha))

        id_ficha_posterior = None
        if requiere_posterior:
            cursor.execute("SELECT id_estado FROM estados_ficha WHERE nombre = 'pre-asignada' LIMIT 1")
            estado_preasignada = cursor.fetchone()
            if not estado_preasignada:
                raise RuntimeError("No está configurado el estado de ficha pre-asignada.")

            cursor.execute("""
                SELECT COUNT(*) AS total FROM fichas
                WHERE id_medico = %s AND id_especialidad = %s AND fecha = %s
            """, (id_medico, ficha["id_especialidad"], fecha_posterior))
            siguiente_turno = (cursor.fetchone()["total"] or 0) + 1

            caracteres = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
            codigo_ficha = "HC-" + fecha_posterior.strftime("%Y%m%d") + "-" + "".join(
                secrets.choice(caracteres) for _ in range(6)
            )
            cursor.execute("""
                INSERT INTO fichas
                    (codigo_ficha, id_paciente, id_especialidad, id_medico, fecha,
                     numero_turno, id_estado, fecha_preasignacion, id_consulta_origen)
                VALUES (%s, %s, %s, %s, %s, %s, %s, NOW(), %s)
            """, (codigo_ficha, ficha["id_paciente"], ficha["id_especialidad"], id_medico,
                  fecha_posterior, siguiente_turno, estado_preasignada["id_estado"], id_consulta))
            id_ficha_posterior = cursor.lastrowid

            cursor.execute("SELECT id_usuario FROM usuarios WHERE id_paciente = %s LIMIT 1",
                           (ficha["id_paciente"],))
            usuario_paciente = cursor.fetchone()
            if usuario_paciente:
                cursor.execute("""
                    INSERT INTO notificaciones (id_usuario, mensaje, tipo, fecha, estado)
                    VALUES (%s, %s, 'sistema', NOW(), 'no_leido')
                """, (usuario_paciente["id_usuario"],
                      f"Tu médico indicó un control para el {fecha_posterior}. La ficha está pre-asignada."))

        registrar_auditoria(cursor, request.usuario_actual.get("sub"),
                             f"GUARDAR_CONSULTA id_ficha={id_ficha} id_consulta={id_consulta}")
        conn.commit()
        return jsonify({
            "success": True,
            "message": "Consulta guardada correctamente.",
            "id_consulta": id_consulta,
            "id_ficha_posterior": id_ficha_posterior
        }), 201
    except Exception as e:
        print(f"[GUARDAR CONSULTA ERROR] {e}")
        if conn:
            conn.rollback()
        return jsonify({"success": False, "message": "Error al guardar la consulta."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()


@medico_bp.route('/medico/paciente/<int:id>/consultas', methods=['GET'])
@requiere_token(["medico"])
def consultas_paciente(id):
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        id_medico = _id_medico_desde_token(cursor)
        if not id_medico:
            return jsonify({"success": False, "message": "Perfil médico no encontrado."}), 404

        cursor.execute("""
            SELECT p.id_paciente, CONCAT(p.nombre, ' ', p.apellido_paterno, ' ', p.apellido_materno) AS nombre_completo,
                   p.ci
            FROM pacientes p
            WHERE p.id_paciente = %s
              AND EXISTS (
                  SELECT 1 FROM fichas f
                  WHERE f.id_paciente = p.id_paciente AND f.id_medico = %s
              )
            LIMIT 1
        """, (id, id_medico))
        paciente = cursor.fetchone()
        if not paciente:
            return jsonify({"success": False, "message": "No hay historial clínico de este paciente para tu perfil."}), 404

        cursor.execute("""
            SELECT c.id_consulta, c.motivo_consulta, c.sintomas, c.diagnostico,
                   c.tratamiento, c.observaciones, c.fecha_consulta,
                   e.nombre AS especialidad, r.indicaciones AS receta_indicaciones,
                   r.id_receta
            FROM consultas c
            JOIN fichas f ON f.id_ficha = c.id_ficha
            JOIN especialidades e ON e.id_especialidad = f.id_especialidad
            LEFT JOIN recetas r ON r.id_consulta = c.id_consulta
            WHERE c.id_paciente = %s AND c.id_medico = %s
            ORDER BY c.fecha_consulta DESC
        """, (id, id_medico))
        consultas = cursor.fetchall()
        for consulta in consultas:
            if consulta.get("fecha_consulta"):
                consulta["fecha_consulta"] = consulta["fecha_consulta"].isoformat()
            if consulta.get("id_receta"):
                cursor.execute("""
                    SELECT medicamento, dosis, frecuencia, duracion, indicacion
                    FROM receta_items WHERE id_receta = %s ORDER BY id_item
                """, (consulta["id_receta"],))
                consulta["receta_items"] = cursor.fetchall()
            else:
                consulta["receta_items"] = []

        return jsonify({"success": True, "paciente": paciente, "consultas": consultas}), 200
    except Exception as e:
        print(f"[CONSULTAS PACIENTE ERROR] {e}")
        return jsonify({"success": False, "message": "Error al obtener consultas."}), 500
    finally:
        if cursor: cursor.close()
        if conn: conn.close()