const API = "http://127.0.0.1:5000/api";

// ── Validación compartida ────────────────────────────────────
const PALABRAS_OBSCENAS = [
    "puta","puto","mierda","cojudo","idiota","imbecil","imbécil",
    "pendejo","culero","cabrón","cabron","hdp","concha","carajo",
    "joder","marica","maricón","maricon","weon","huevon","huevón",
    "coño","cono","chinga","chingada","perra","perro","bastardo",
    "mamona","mamón","mamon","zorra","zorro","estupido","estúpido"
];
function contieneObscenidad(texto) {
    const t = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return PALABRAS_OBSCENAS.some(p => {
        const norm = p.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return t.includes(norm);
    });
}
const REGEX_NOMBRE   = /^[A-Za-zÁÉÍÓÚáéíóúÜüÑñ\s]{2,}$/;
const REGEX_CI       = /^\d{6,9}$/;
const REGEX_TELEFONO = /^[67]\d{7}$/;

// ── Auth ────────────────────────────────────────────────────
function getToken() {
    return sessionStorage.getItem("token") || localStorage.getItem("token") || "";
}
function authHeaders() {
    return { "Content-Type": "application/json", "Authorization": `Bearer ${getToken()}` };
}

// ── Estado global ───────────────────────────────────────────
let pacienteActual   = null;
let especialidades   = [];
let espSeleccionada  = null;
let cupoSeleccionado = null;
let paraQuien        = null;   // 'personal' | 'familiar'
let familiarData     = null;   // datos del familiar confirmado
let fichasData       = [];

// ── Íconos ──────────────────────────────────────────────────
const ICONOS = {
    "cardiología":"❤️","neurología":"🧠","pediatría":"👶","ginecología":"👩",
    "traumatología":"🦴","medicina interna":"🩺","oftalmología":"👁️",
    "dermatología":"🫁","oncología":"🔬","default":"🏥"
};
function getIcono(nombre) {
    const k = nombre.toLowerCase();
    for (const key in ICONOS) { if (k.includes(key)) return ICONOS[key]; }
    return ICONOS.default;
}

// ── Fecha ───────────────────────────────────────────────────
(function setFecha() {
    document.getElementById("pageDate").textContent =
        new Date().toLocaleDateString('es-BO', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
})();

// ── Cargar datos del paciente ───────────────────────────────
async function cargarPaciente() {
    try {
        const raw = sessionStorage.getItem("usuario") || localStorage.getItem("usuario");
        if (raw) {
            const u = JSON.parse(raw);
            document.getElementById("userName").textContent  = u.email || "Paciente";
            document.getElementById("userAvatar").textContent = (u.email || "P")[0].toUpperCase();
        }

        const res  = await fetch(`${API}/paciente/perfil`, { headers: authHeaders() });
        const data = await res.json();

        if (data.success && data.paciente) {
            pacienteActual = data.paciente;
            const nombre = `${data.paciente.nombre} ${data.paciente.apellido_paterno}`;
            document.getElementById("nombreBienvenida").textContent = nombre;
            document.getElementById("userName").textContent = nombre;
            document.getElementById("userAvatar").textContent = data.paciente.nombre[0].toUpperCase();
            renderPerfil(data.paciente);
        }
    } catch (e) { console.error("[PERFIL]", e); }
}

function renderPerfil(p) {
    const esAuto = !!p.cuenta_autogenerada;

    // CI siempre bloqueado. Teléfono bloqueado solo si la cuenta es autogenerada.
    const ciLock  = `<span class="campo-lock" title="No editable: es tu usuario de acceso al sistema">🔒</span>`;
    const telLock = esAuto
        ? `<span class="campo-lock" title="No editable: es tu contraseña de acceso al sistema">🔒</span>`
        : "";

    document.getElementById("perfilBody").innerHTML = `
        <form id="formPerfil" onsubmit="guardarPerfil(event)">
            <div class="field-group">
                <label class="field-label">CI ${ciLock}</label>
                <input class="field-input" type="text" value="${p.ci}" disabled
                       style="opacity:0.6;cursor:not-allowed">
            </div>

            <div class="field-group">
                <label class="field-label">Nombre</label>
                <input class="field-input" type="text" id="pfNombre" value="${p.nombre}" required>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="field-group">
                    <label class="field-label">Apellido paterno</label>
                    <input class="field-input" type="text" id="pfApellidoPaterno"
                           value="${p.apellido_paterno}" required>
                </div>
                <div class="field-group">
                    <label class="field-label">Apellido materno</label>
                    <input class="field-input" type="text" id="pfApellidoMaterno"
                           value="${p.apellido_materno}" required>
                </div>
            </div>

            <div class="field-group">
                <label class="field-label">Teléfono ${telLock}</label>
                <input class="field-input" type="text" id="pfTelefono" value="${p.telefono}"
                       ${esAuto ? 'disabled style="opacity:0.6;cursor:not-allowed"' : ''}>
            </div>

            <div class="field-group">
                <label class="field-label">Fecha de nacimiento</label>
                <input class="field-input" type="date" id="pfFechaNacimiento"
                       value="${p.fecha_nacimiento && p.fecha_nacimiento !== '1900-01-01' ? p.fecha_nacimiento : ''}">
            </div>

            <div class="field-group">
                <label class="field-label">Dirección</label>
                <input class="field-input" type="text" id="pfDireccion"
                       value="${p.direccion && p.direccion !== 'No registrada' ? p.direccion : ''}"
                       placeholder="Tu dirección...">
            </div>

            ${esAuto ? `
            <div style="background:rgba(252,211,77,0.08);border:1px solid rgba(252,211,77,0.3);
                        border-radius:10px;padding:12px 14px;margin:14px 0;font-size:0.82rem;
                        color:var(--text-muted)">
                💡 Tu cuenta fue creada automáticamente. El CI y el teléfono están bloqueados
                porque son tus credenciales de acceso. Completa tus demás datos para tener
                un perfil más completo.
            </div>

            <button type="button" class="btn-secondary" style="width:100%;margin-bottom:10px"
                    onclick="toggleFormCorreo()">
                ✉️ Agregar correo y contraseña
            </button>

            <div id="formCorreoBox" hidden style="background:var(--bg);border:1px solid var(--border);
                        border-radius:10px;padding:16px;margin-bottom:14px">
                <div class="field-group">
                    <label class="field-label">Correo electrónico</label>
                    <input class="field-input" type="email" id="nuevoCorreo" placeholder="tucorreo@gmail.com">
                </div>
                <div class="field-group">
                    <label class="field-label">Contraseña (opcional por ahora)</label>
                    <input class="field-input" type="password" id="nuevaPassword"
                           placeholder="Déjalo vacío si solo quieres guardar el correo">
                </div>
                <p class="form-msg" id="msgCorreo"></p>
                <button type="button" class="btn-primary" style="width:100%"
                        onclick="confirmarAgregarCorreo()">Continuar</button>
            </div>` : ''}

            <p class="form-msg" id="msgPerfil"></p>
            <button class="btn-primary" type="submit" style="margin-top:8px">
                💾 Guardar cambios
            </button>
        </form>

        <!-- Confirmación de reemplazo de login -->
        <div id="modalConfirmCorreo" class="modal-overlay">
            <div class="modal" style="max-width:440px">
                <div class="modal-header">
                    <div><h3 class="modal-title">¿Usar como nuevas credenciales?</h3></div>
                </div>
                <div class="modal-body">
                    <p style="font-size:0.88rem;line-height:1.6;color:var(--text)">
                        Quieres que <strong id="msgCorreoResumen"></strong> sea tu nuevo usuario
                        y contraseña de acceso. Si confirmas, <strong>ya no podrás entrar con tu
                        CI y celular</strong>, y se descargará una imagen con tus nuevas credenciales.
                    </p>
                    <div style="display:flex;gap:10px;margin-top:18px">
                        <button class="btn-secondary" style="flex:1" onclick="enviarAgregarCorreo(false)">
                            No, solo guardar correo
                        </button>
                        <button class="btn-primary" style="flex:1" onclick="enviarAgregarCorreo(true)">
                            Sí, cambiar mis credenciales
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

async function guardarPerfil(ev) {
    ev.preventDefault();
    const msg = document.getElementById("msgPerfil");
    msg.textContent = "";

    const nombre   = document.getElementById("pfNombre").value.trim();
    const apPat    = document.getElementById("pfApellidoPaterno").value.trim();
    const apMat    = document.getElementById("pfApellidoMaterno").value.trim();
    const telInput = document.getElementById("pfTelefono");

    // Validar nombres
    if (!REGEX_NOMBRE.test(nombre) || !REGEX_NOMBRE.test(apPat) || !REGEX_NOMBRE.test(apMat)) {
        msg.textContent = "Nombre y apellidos solo deben contener letras (mínimo 2 caracteres).";
        return;
    }
    if (contieneObscenidad(nombre) || contieneObscenidad(apPat) || contieneObscenidad(apMat)) {
        msg.textContent = "El nombre o apellido contiene palabras no permitidas.";
        return;
    }

    // Validar teléfono solo si el campo está habilitado
    if (!telInput.disabled) {
        const tel = telInput.value.trim();
        if (!REGEX_TELEFONO.test(tel)) {
            msg.textContent = "El teléfono debe tener exactamente 8 dígitos y comenzar en 6 o 7.";
            return;
        }
    }

    const payload = {
        nombre,
        apellido_paterno:  apPat,
        apellido_materno:  apMat,
        fecha_nacimiento:  document.getElementById("pfFechaNacimiento").value || null,
        direccion:         document.getElementById("pfDireccion").value.trim()
    };

    // Solo se envía teléfono si el campo no está bloqueado
    if (!telInput.disabled) payload.telefono = telInput.value.trim();

    try {
        const res  = await fetch(`${API}/paciente/perfil`, {
            method: "PUT", headers: authHeaders(),
            body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (data.success) {
            toast("✓ Perfil actualizado", "ok");
            cargarPaciente();
        } else {
            msg.textContent = data.message || "Error al actualizar perfil.";
        }
    } catch (e) {
        msg.textContent = "Error de conexión.";
    }
}

// ── Agregar correo a cuenta autogenerada ─────────────────────
function toggleFormCorreo() {
    const box = document.getElementById("formCorreoBox");
    box.hidden = !box.hidden;
}

function confirmarAgregarCorreo() {
    const msg   = document.getElementById("msgCorreo");
    const email = document.getElementById("nuevoCorreo").value.trim();
    msg.textContent = "";

    if (!email || !email.includes("@")) {
        msg.textContent = "Ingresa un correo válido.";
        return;
    }

    const password = document.getElementById("nuevaPassword").value.trim();

    if (!password) {
        // Sin contraseña: no se puede reemplazar login, se guarda directo como dato
        enviarAgregarCorreo(false);
        return;
    }

    // Con contraseña: preguntar si quiere que sean sus nuevas credenciales
    document.getElementById("msgCorreoResumen").textContent = email;
    document.getElementById("modalConfirmCorreo").classList.add("open");
}

async function enviarAgregarCorreo(reemplazarLogin) {
    document.getElementById("modalConfirmCorreo").classList.remove("open");

    const msg     = document.getElementById("msgCorreo");
    const email    = document.getElementById("nuevoCorreo").value.trim();
    const password = document.getElementById("nuevaPassword").value.trim();

    try {
        const res = await fetch(`${API}/paciente/agregar_correo`, {
            method: "PUT", headers: authHeaders(),
            body: JSON.stringify({
                email, password,
                reemplazar_login: reemplazarLogin
            })
        });
        const data = await res.json();

        if (data.success) {
            toast(data.message, "ok");
            if (reemplazarLogin && data.credenciales_nuevas) {
                descargarCredencialesPerfil(data.credenciales_nuevas);
            }
            cargarPaciente();
        } else {
            if (msg) msg.textContent = data.message || "Error al guardar correo.";
            else toast(data.message || "Error al guardar correo.", "error");
        }
    } catch (e) {
        toast("Error de conexión.", "error");
    }
}

function descargarCredencialesPerfil(cred) {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 420;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#2DD4BF";
    ctx.font = "bold 26px Arial";
    ctx.fillText("Hospital de Clínicas", 40, 60);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "15px Arial";
    ctx.fillText("Tus nuevas credenciales de acceso", 40, 88);

    ctx.fillStyle = "#1E293B";
    ctx.fillRect(40, 120, 560, 200);
    ctx.strokeStyle = "#FCD34D";
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 120, 560, 200);

    ctx.fillStyle = "#FCD34D";
    ctx.font = "bold 13px Arial";
    ctx.fillText("USUARIO (TU CORREO)", 64, 160);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 22px Courier New";
    ctx.fillText(cred.usuario, 64, 195);

    ctx.fillStyle = "#FCD34D";
    ctx.font = "bold 13px Arial";
    ctx.fillText("CONTRASEÑA", 64, 245);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px Courier New";
    ctx.fillText(cred.contrasena, 64, 280);

    ctx.fillStyle = "#64748B";
    ctx.font = "13px Arial";
    ctx.fillText("Usa estos datos para iniciar sesión en el Portal Paciente.", 40, 360);
    ctx.fillText("Tu CI y celular ya no servirán para acceder.", 40, 380);

    const link = document.createElement("a");
    link.download = `credenciales_${cred.usuario}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
}

// ── Navegación ──────────────────────────────────────────────
const TITULOS = {
    inicio: "Inicio", solicitar: "Solicitar Ficha",
    "mis-fichas": "Mis Fichas", familiares: "Fichas Familiares", perfil: "Mi Perfil"
};

function mostrarSeccion(id, el) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    document.getElementById(`sec-${id}`).classList.add("active");
    if (el) el.classList.add("active");
    document.getElementById("pageTitle").textContent = TITULOS[id] || id;

    const loaders = {
        inicio: cargarInicio, "mis-fichas": cargarMisFichas,
        familiares: cargarFichasFamiliares, solicitar: resetSolicitar
    };
    if (loaders[id]) loaders[id]();
}

function toggleSidebar() {
    const sb   = document.getElementById("sidebar");
    const main = document.querySelector(".main");
    if (window.innerWidth <= 768) { sb.classList.toggle("open"); }
    else { sb.classList.toggle("collapsed"); main.classList.toggle("expanded"); }
}

// ── INICIO ──────────────────────────────────────────────────
async function cargarInicio() {
    await Promise.all([cargarStats(), cargarAlertasCupos(), cargarProximasFichas()]);
}

async function cargarStats() {
    try {
        const res  = await fetch(`${API}/paciente/stats`, { headers: authHeaders() });
        const data = await res.json();
        document.getElementById("statFichasActivas").textContent = data.fichas_activas   ?? "—";
        document.getElementById("statAtendidas").textContent     = data.fichas_atendidas ?? "—";
        document.getElementById("statFamiliares").textContent    = data.total_familiares ?? "—";
    } catch (_) {}
}

async function cargarAlertasCupos() {
    const cont = document.getElementById("alertasCupos");
    try {
        const res  = await fetch(`${API}/especialidades_disponibles`);
        const data = await res.json();
        const esps = data.especialidades || [];

        // Buscar cupos bajos
        const alertas = [];
        for (const esp of esps) {
            const r2   = await fetch(`${API}/cupos_disponibles/${esp.id_especialidad}`);
            const d2   = await r2.json();
            const hoy  = new Date();
            const man  = new Date(); man.setDate(hoy.getDate() + 1);
            const manStr = man.toISOString().split("T")[0];

            const cupoMan = (d2.cupos || []).find(c => c.fecha === manStr);
            if (cupoMan) {
                const libres = cupoMan.cantidad_maxima - cupoMan.cantidad_reservada;
                if (libres > 0 && libres <= 3) {
                    alertas.push({ esp: esp.nombre, libres, id: esp.id_especialidad });
                }
            }
        }

        cont.innerHTML = alertas.map(a => `
            <div class="alerta-cupo ${a.libres <= 2 ? 'alerta-rojo' : 'alerta-amarillo'}">
                ⚠️ <strong>${a.esp}</strong> — Solo quedan ${a.libres} cupo${a.libres > 1 ? 's' : ''} para mañana
                <button class="alerta-btn" onclick="irASolicitar(${a.id})">Reservar →</button>
            </div>`).join("");
    } catch (_) { cont.innerHTML = ""; }
}

async function cargarProximasFichas() {
    const cont = document.getElementById("proximasFichas");
    try {
        const res  = await fetch(`${API}/paciente/mis_fichas?limite=100`, { headers: authHeaders() });
        const data = await res.json();
        const hoy = new Date();
        const fechaHoy = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
        const lista = (data.fichas || [])
            .filter(f => ["pendiente", "pre-asignada"].includes(f.estado) && f.fecha >= fechaHoy)
            .sort((a, b) => a.fecha.localeCompare(b.fecha))
            .slice(0, 3);

        cont.innerHTML = lista.length
            ? lista.map(f => renderFichaCard(f, true)).join("")
            : `<div class="empty-state">No tienes citas próximas. <button class="btn-link" onclick="mostrarSeccion('solicitar', document.querySelector('[data-section=solicitar]'))">Solicitar ficha →</button></div>`;
    } catch (_) {
        cont.innerHTML = `<div class="empty-state">No se pudo cargar.</div>`;
    }
}

// ── MIS FICHAS ──────────────────────────────────────────────
async function cargarMisFichas() {
    const cont = document.getElementById("listaMisFichas");
    cont.innerHTML = `<div class="empty-state">Cargando...</div>`;
    try {
        const res  = await fetch(`${API}/paciente/mis_fichas`, { headers: authHeaders() });
        const data = await res.json();
        fichasData = data.fichas || [];
        renderMisFichas(fichasData);
    } catch (_) {
        cont.innerHTML = `<div class="empty-state">Error al cargar fichas.</div>`;
    }
}

function renderMisFichas(lista) {
    const cont = document.getElementById("listaMisFichas");
    cont.innerHTML = lista.length
        ? `<div class="panel">${lista.map(f => renderFichaCard(f, true)).join("")}</div>`
        : `<div class="empty-state">No tienes fichas registradas.</div>`;
}

function filtrarMisFichas(estado, btn) {
    document.querySelectorAll(".filter-tab").forEach(t => t.classList.remove("active"));
    btn.classList.add("active");
    const filtradas = estado === "todas"
        ? fichasData
        : fichasData.filter(f => f.estado === estado);
    renderMisFichas(filtradas);
}

function renderFichaCard(f, conAcciones) {
    const pendiente  = f.estado === "pendiente";
    const preasignada = f.estado === "pre-asignada";
    const puedeCancelar = pendiente && puedeOperar(f.fecha, 24);
    const puedeCambiar  = pendiente && puedeOperar(f.fecha, 48) && (f.cambios_fecha || 0) < 1;
    const necesitaConfirmar = pendiente && !f.confirmada;
    const venceConfirmacion = f.fecha_limite_confirmacion
        ? new Date(f.fecha_limite_confirmacion) > new Date()
        : true;

    const badgeConfirmacion = preasignada
        ? `<span class="estado-badge" style="background:#EDE9FE;color:#5B21B6">Control indicado por tu médico; pendiente de programación</span>`
        : pendiente
        ? (f.confirmada
            ? `<span class="estado-badge" style="background:#D1FAE5;color:#065F46">✓ Asistencia confirmada</span>`
            : venceConfirmacion
                ? `<span class="estado-badge" style="background:#FEF3C7;color:#92400E">⏳ Falta confirmar</span>`
                : `<span class="estado-badge" style="background:#FEE2E2;color:#991B1B">⚠ Plazo vencido</span>`)
        : "";

    return `
    <div class="ficha-card">
        <div class="ficha-icon">${getIcono(f.especialidad || "")}</div>
        <div class="ficha-info">
            <div class="ficha-esp">${f.especialidad || "—"}</div>
            <div class="ficha-meta">
                📅 ${formatFecha(f.fecha)} &nbsp;·&nbsp;
                🔢 Turno N° ${f.numero_turno} &nbsp;·&nbsp;
                👨‍⚕️ ${f.medico || "Por asignar"}
            </div>
            ${badgeConfirmacion ? `<div style="margin-top:6px">${badgeConfirmacion}</div>` : ""}
        </div>
        <div class="ficha-actions">
            <span class="estado-badge estado-${f.estado}">${preasignada ? "Control pre-asignado" : f.estado}</span>
            ${f.estado === "completada" ? `<button class="btn-info-sm" onclick="verDetalleConsulta(${f.id_ficha}, '${(f.especialidad||'').replace(/'/g,"\\'")}', '${f.fecha}')">📋 Ver consulta</button>` : ""}
            ${conAcciones && necesitaConfirmar && venceConfirmacion ? `<button class="btn-success-sm" onclick="confirmarAsistencia(${f.id_ficha})">✓ Confirmar asistencia</button>` : ""}
            ${conAcciones && puedeCambiar ? `<button class="btn-warning-sm" onclick="abrirCambiarFecha(${f.id_ficha}, '${f.id_especialidad}', '${f.fecha}', '${f.especialidad}')">Cambiar fecha</button>` : ""}
            ${conAcciones && puedeCancelar ? `<button class="btn-danger-sm" onclick="cancelarFicha(${f.id_ficha})">Cancelar</button>` : ""}
        </div>
    </div>`;
}

// ── CONFIRMAR ASISTENCIA ────────────────────────────────────
async function confirmarAsistencia(idFicha) {
    try {
        const res  = await fetch(`${API}/paciente/confirmar_ficha/${idFicha}`, {
            method: "PUT", headers: authHeaders()
        });
        const data = await res.json();
        if (data.success) {
            mostrarToast ? mostrarToast("✓ Asistencia confirmada", "ok") : alert("✓ Asistencia confirmada");
            cargarMisFichas();
            cargarProximasFichas();
        } else {
            mostrarToast ? mostrarToast(data.message || "Error al confirmar", "error") : alert(data.message || "Error al confirmar");
        }
    } catch (e) {
        mostrarToast ? mostrarToast("Error de conexión", "error") : alert("Error de conexión");
    }
}

// Verifica si faltan más de N horas para la fecha
function puedeOperar(fechaStr, horasMin) {
    const fecha = new Date(fechaStr + "T00:00:00");
    const diff  = (fecha - new Date()) / (1000 * 60 * 60);
    return diff > horasMin;
}

// ── CANCELAR FICHA ──────────────────────────────────────────
async function cancelarFicha(idFicha) {
    if (!confirm("¿Seguro que deseas cancelar esta ficha? El cupo se liberará.")) return;
    try {
        const res  = await fetch(`${API}/paciente/cancelar_ficha/${idFicha}`, {
            method: "PUT", headers: authHeaders()
        });
        const data = await res.json();
        if (data.success) { toast("Ficha cancelada ✓", "warning"); cargarMisFichas(); }
        else { toast(data.message || "Error al cancelar", "error"); }
    } catch (_) { toast("Error de conexión", "error"); }
}

// ── CAMBIAR FECHA ───────────────────────────────────────────
let fichaParaCambiar = null;

async function abrirCambiarFecha(idFicha, idEsp, fechaActual, nombreEsp) {
    fichaParaCambiar = { idFicha, idEsp, fechaActual };
    document.getElementById("infoFichaCambiar").textContent =
        `${nombreEsp} — fecha actual: ${formatFecha(fechaActual)}`;
    document.getElementById("msgCambiarFecha").textContent = "";

    const grid = document.getElementById("fechasCambio");
    grid.innerHTML = `<div style="color:var(--text-muted);font-size:0.85rem">Cargando fechas...</div>`;

    document.getElementById("modalCambiarFecha").classList.add("open");

    try {
        const res  = await fetch(`${API}/cupos_disponibles/${idEsp}`);
        const data = await res.json();
        const cupos = (data.cupos || []).filter(c => c.fecha !== fechaActual && c.cupos_libres > 0);

        grid.innerHTML = cupos.length
            ? cupos.map(c => {
                const f     = new Date(c.fecha + "T00:00:00");
                const libres = c.cantidad_maxima - c.cantidad_reservada;
                const claseC = libres <= 2 ? "cupos-poco" : "cupos-ok";
                return `
                <div class="fecha-card" onclick="seleccionarFechaCambio(${JSON.stringify(c).replace(/"/g,"&quot;")}, this)">
                    <div class="fecha-dia">${f.getDate()}</div>
                    <div class="fecha-mes">${f.toLocaleDateString('es-BO',{month:'short',weekday:'short'})}</div>
                    <span class="fecha-cupos ${claseC}">${libres} cupo${libres>1?'s':''}</span>
                </div>`;
            }).join("")
            : `<div style="color:var(--text-muted);font-size:0.85rem">No hay otras fechas disponibles.</div>`;
    } catch (_) {
        grid.innerHTML = `<div style="color:var(--text-muted)">Error al cargar.</div>`;
    }
}

let nuevoCupo = null;

function seleccionarFechaCambio(cupo, el) {
    document.querySelectorAll("#fechasCambio .fecha-card").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
    nuevoCupo = cupo;

    // Botón confirmar
    const msg = document.getElementById("msgCambiarFecha");
    msg.className = "";
    msg.innerHTML = `<div style="margin-top:14px;display:flex;justify-content:flex-end;gap:10px">
        <button class="btn-secondary" onclick="cerrarModal('modalCambiarFecha')">Cancelar</button>
        <button class="btn-primary" onclick="confirmarCambioFecha()">Confirmar cambio</button>
    </div>`;
}

async function confirmarCambioFecha() {
    if (!nuevoCupo || !fichaParaCambiar) return;
    try {
        const res  = await fetch(`${API}/paciente/cambiar_fecha/${fichaParaCambiar.idFicha}`, {
            method: "PUT", headers: authHeaders(),
            body: JSON.stringify({ id_cupo_nuevo: nuevoCupo.id_cupo, fecha_nueva: nuevoCupo.fecha })
        });
        const data = await res.json();
        if (data.success) {
            cerrarModal("modalCambiarFecha");
            toast("Fecha cambiada exitosamente ✓", "ok");
            cargarMisFichas();
        } else {
            toast(data.message || "Error al cambiar fecha", "error");
        }
    } catch (_) { toast("Error de conexión", "error"); }
}

// ── FICHAS FAMILIARES ───────────────────────────────────────
async function cargarFichasFamiliares() {
    const cont = document.getElementById("listaFichasFamiliares");
    cont.innerHTML = `<div class="empty-state">Cargando...</div>`;
    try {
        const res  = await fetch(`${API}/paciente/fichas_familiares`, { headers: authHeaders() });
        const data = await res.json();
        const lista = data.fichas || [];

        cont.innerHTML = lista.length
            ? lista.map(f => `
                <div class="ficha-card">
                    <div class="ficha-icon">👨‍👩‍👧</div>
                    <div class="ficha-info">
                        <div class="ficha-esp">${f.paciente_nombre} — ${f.especialidad}</div>
                        <div class="ficha-meta">
                            📅 ${formatFecha(f.fecha)} &nbsp;·&nbsp;
                            🔢 Turno N° ${f.numero_turno} &nbsp;·&nbsp;
                            👤 ${f.parentesco || "Familiar"}
                        </div>
                    </div>
                    <span class="estado-badge estado-${f.estado}">${f.estado}</span>
                </div>`).join("")
            : `<div class="empty-state">No hay fichas de familiares registradas.</div>`;
    } catch (_) {
        cont.innerHTML = `<div class="empty-state">Error al cargar.</div>`;
    }
}

// ── SOLICITAR FICHA ─────────────────────────────────────────
function resetSolicitar() {
    paraQuien       = null;
    familiarData    = null;
    espSeleccionada = null;
    cupoSeleccionado= null;
    showPaso("paso0");

    // Bloquear visualmente la tarjeta "Para un familiar" en cuentas autogeneradas
    const cardFamiliar = document.querySelector('.quien-card[onclick*="familiar"]');
    if (cardFamiliar) {
        if (pacienteActual?.cuenta_autogenerada) {
            cardFamiliar.classList.add("quien-card-bloqueada");
            cardFamiliar.title = "Disponible solo para cuentas registradas con correo";
            if (!cardFamiliar.querySelector(".quien-lock-badge")) {
                cardFamiliar.insertAdjacentHTML("beforeend",
                    `<span class="quien-lock-badge">🔒 Requiere cuenta con correo</span>`);
            }
        } else {
            cardFamiliar.classList.remove("quien-card-bloqueada");
            cardFamiliar.title = "";
            cardFamiliar.querySelector(".quien-lock-badge")?.remove();
        }
    }
}

function showPaso(id) {
    ["paso0","paso0b","paso1Paciente","paso2Paciente"].forEach(p => {
        const el = document.getElementById(p);
        if (el) el.hidden = (p !== id);
    });
}

function elegirParaQuien(opcion) {
    if (opcion === "familiar" && pacienteActual?.cuenta_autogenerada) {
        toast("🔒 Tu cuenta fue creada automáticamente y solo puede reservar para ti mismo. Regístrate con tu correo para reservar fichas de familiares.", "error");
        return;
    }
    paraQuien = opcion;
    if (opcion === "personal") {
        familiarData = null;
        showPaso("paso1Paciente");
        cargarEspecialidades();
    } else {
        showPaso("paso0b");
        document.getElementById("familiar_ci").value = "";
        document.getElementById("familiar_resultado").hidden = true;
        document.getElementById("familiar_form").hidden = true;
    }
}

function volverPaso0() { resetSolicitar(); }

// ── Buscar familiar por CI ──────────────────────────────────
async function buscarFamiliar() {
    const ci  = document.getElementById("familiar_ci").value.trim();
    const res = document.getElementById("familiar_resultado");
    const form= document.getElementById("familiar_form");

    if (!ci) return;

    res.hidden = true;
    form.hidden = true;

    try {
        const r    = await fetch(`${API}/buscar_paciente_ci?ci=${ci}`, { headers: authHeaders() });
        const data = await r.json();

        if (data.success && data.paciente) {
            const p = data.paciente;
            res.hidden = false;
            res.innerHTML = `
                <div class="familiar-encontrado">
                    ✓ Paciente encontrado: <strong>${p.nombre} ${p.apellido_paterno} ${p.apellido_materno}</strong>
                    <br>CI: ${p.ci} · Tel: ${p.telefono}
                    <br><br>
                    <label class="field-label">Parentesco</label>
                    <select class="field-input" id="familiar_parentesco_encontrado" style="margin-top:6px">
                        <option value="" disabled selected>Seleccionar</option>
                        <option>Hijo/a</option><option>Esposo/a</option>
                        <option>Padre</option><option>Madre</option>
                        <option>Hermano/a</option><option>Otro</option>
                    </select>
                    <button class="btn-primary" style="margin-top:12px" onclick="usarFamiliarEncontrado(${JSON.stringify(p).replace(/"/g,'&quot;')})">
                        Usar estos datos →
                    </button>
                </div>`;
        } else {
            // No existe → mostrar formulario
            res.hidden = false;
            res.innerHTML = `<p style="font-size:0.83rem;color:var(--text-muted);margin-bottom:12px">
                CI no encontrado. Completa los datos del familiar:</p>`;
            form.hidden = false;
        }
    } catch (_) {
        res.hidden = false;
        res.innerHTML = `<p style="color:#DC2626;font-size:0.83rem">Error de conexión.</p>`;
    }
}

function usarFamiliarEncontrado(p) {
    const parentesco = document.getElementById("familiar_parentesco_encontrado")?.value;
    if (!parentesco) { alert("Selecciona el parentesco."); return; }
    familiarData = { ...p, parentesco, es_nuevo: false };
    showPaso("paso1Paciente");
    cargarEspecialidades();
}

function confirmarFamiliar() {
    const ci         = document.getElementById("familiar_ci").value.trim();
    const nombre     = document.getElementById("fam_nombre").value.trim();
    const ap_paterno = document.getElementById("fam_ap_paterno").value.trim();
    const ap_materno = document.getElementById("fam_ap_materno").value.trim();
    const telefono   = document.getElementById("fam_telefono").value.trim();
    const fecha_nac  = document.getElementById("fam_fecha_nac").value;
    const parentesco = document.getElementById("fam_parentesco").value;
    const msg        = document.getElementById("msgFamiliar");

    msg.textContent = "";
    msg.className = "form-msg";

    if (!ci || !nombre || !ap_paterno || !ap_materno || !telefono || !fecha_nac || !parentesco) {
        msg.textContent = "Completa todos los campos.";
        msg.className = "form-msg error";
        return;
    }

    // CI: 6 a 9 dígitos
    if (!REGEX_CI.test(ci)) {
        msg.textContent = "El CI debe tener entre 6 y 9 dígitos numéricos.";
        msg.className = "form-msg error";
        return;
    }

    // Teléfono: 8 dígitos, empieza en 6 o 7
    if (!REGEX_TELEFONO.test(telefono)) {
        msg.textContent = "El teléfono debe tener exactamente 8 dígitos y comenzar en 6 o 7.";
        msg.className = "form-msg error";
        return;
    }

    // Nombres: solo letras
    if (!REGEX_NOMBRE.test(nombre) || !REGEX_NOMBRE.test(ap_paterno) || !REGEX_NOMBRE.test(ap_materno)) {
        msg.textContent = "Nombre y apellidos solo deben contener letras (mínimo 2 caracteres).";
        msg.className = "form-msg error";
        return;
    }

    // Filtro de palabras obscenas
    if (contieneObscenidad(nombre) || contieneObscenidad(ap_paterno) || contieneObscenidad(ap_materno)) {
        msg.textContent = "El nombre o apellido contiene palabras no permitidas.";
        msg.className = "form-msg error";
        return;
    }

    familiarData = { ci, nombre, apellido_paterno: ap_paterno, apellido_materno: ap_materno,
                     telefono, fecha_nacimiento: fecha_nac, parentesco, es_nuevo: true };
    showPaso("paso1Paciente");
    cargarEspecialidades();
}

// ── Cargar especialidades ───────────────────────────────────
async function cargarEspecialidades() {
    const grid = document.getElementById("espGrid2");
    grid.innerHTML = "";
    try {
        const res  = await fetch(`${API}/especialidades_disponibles`);
        const data = await res.json();
        especialidades = data.especialidades || [];
        renderEsp(especialidades);
    } catch (_) {
        grid.innerHTML = `<p style="color:var(--text-muted)">Error al cargar especialidades.</p>`;
    }
}

function renderEsp(lista) {
    const grid = document.getElementById("espGrid2");
    grid.innerHTML = lista.map((e, i) => `
        <div class="esp-card" style="animation-delay:${i*0.05}s"
             onclick="seleccionarEsp(${e.id_especialidad}, '${esc(e.nombre)}', '${esc(e.descripcion)}')">
            <span class="esp-card-icon">${getIcono(e.nombre)}</span>
            <div class="esp-card-name">${e.nombre}</div>
            <div class="esp-card-desc">${e.descripcion}</div>
        </div>`).join("");
}

function filtrarEsp2(txt) {
    const f = txt.toLowerCase();
    renderEsp(especialidades.filter(e => e.nombre.toLowerCase().includes(f) || e.descripcion.toLowerCase().includes(f)));
}

async function seleccionarEsp(id, nombre, desc) {
    espSeleccionada = { id, nombre, desc };
    document.getElementById("tituloEsp2").innerHTML = `Fechas — <span class="accent">${nombre}</span>`;
    showPaso("paso2Paciente");
    document.getElementById("cupoDetalle2").hidden = true;
    await cargarFechas(id);
}

function volverPaso1Paciente() {
    showPaso("paso1Paciente");
    espSeleccionada  = null;
    cupoSeleccionado = null;
}

async function cargarFechas(idEsp) {
    const grid = document.getElementById("fechasGrid2");
    grid.innerHTML = `<div style="color:var(--text-muted);font-size:0.85rem">Cargando fechas...</div>`;
    try {
        const res  = await fetch(`${API}/cupos_disponibles/${idEsp}`);
        const data = await res.json();
        renderFechas(data.cupos || []);
    } catch (_) {
        grid.innerHTML = `<div style="color:var(--text-muted)">Error al cargar fechas.</div>`;
    }
}

function renderFechas(cupos) {
    const grid = document.getElementById("fechasGrid2");
    if (!cupos.length) {
        grid.innerHTML = `<div style="color:var(--text-muted);font-size:0.85rem">No hay fechas disponibles.</div>`;
        return;
    }
    grid.innerHTML = cupos.map((c, i) => {
        const f      = new Date(c.fecha + "T00:00:00");
        const libres = c.cantidad_maxima - c.cantidad_reservada;
        const agotada= libres <= 0;
        const claseC = agotada ? "cupos-nada" : libres <= 3 ? "cupos-poco" : "cupos-ok";
        return `
        <div class="fecha-card ${agotada ? "fecha-agotada" : ""}" style="animation-delay:${i*0.05}s"
             onclick="${agotada ? "" : `seleccionarFechaPaciente(event, ${JSON.stringify(c).replace(/"/g,"&quot;")})`}">
            <div class="fecha-dia">${f.getDate()}</div>
            <div class="fecha-mes">${f.toLocaleDateString('es-BO',{month:'short',weekday:'short'})}</div>
            <span class="fecha-cupos ${claseC}">${agotada ? "Agotado" : `${libres} cupo${libres>1?"s":""}`}</span>
        </div>`;
    }).join("");
}

async function seleccionarFechaPaciente(event, cupo) {
    cupoSeleccionado = cupo;
    document.querySelectorAll("#fechasGrid2 .fecha-card").forEach(c => c.classList.remove("selected"));
    event.currentTarget.classList.add("selected");

    let medico = "Por asignar";
    try {
        const r    = await fetch(`${API}/medico_especialidad/${cupo.id_especialidad}`);
        const data = await r.json();
        if (data.medico) medico = `Dr. ${data.medico.nombre} ${data.medico.apellido_paterno}`;
    } catch (_) {}

    const libres = cupo.cantidad_maxima - cupo.cantidad_reservada;
    const turno  = cupo.cantidad_reservada + 1;
    const fecha  = new Date(cupo.fecha + "T00:00:00")
        .toLocaleDateString('es-BO', { weekday:'long', year:'numeric', month:'long', day:'numeric' });

    document.getElementById("detalleFecha2").textContent   = fecha;
    document.getElementById("detalleEsp2").textContent     = espSeleccionada.nombre;
    document.getElementById("detalleMedico2").textContent  = medico;
    document.getElementById("detalleCupos2").textContent   = `${libres} disponible${libres>1?"s":""}`;
    document.getElementById("detalleTurno2").textContent   = `N° ${turno}`;

    const quienBadge = document.getElementById("paciente-para-quien");
    quienBadge.textContent = paraQuien === "personal"
        ? `👤 Para ti — ${pacienteActual?.nombre || "tú"}`
        : `👨‍👩‍👧 Para: ${familiarData?.nombre} ${familiarData?.apellido_paterno || ""} (${familiarData?.parentesco})`;

    cupoSeleccionado._medico = medico;
    cupoSeleccionado._turno  = turno;
    cupoSeleccionado._fecha  = fecha;
    document.getElementById("cupoDetalle2").hidden = false;
    document.getElementById("cupoDetalle2").scrollIntoView({ behavior:"smooth", block:"nearest" });
}

// ── Confirmar reserva con cuenta ───────────────────────────
async function confirmarReservaCuenta() {
    if (!cupoSeleccionado || !espSeleccionada) return;

    try {
        const body = {
            id_especialidad: espSeleccionada.id,
            id_cupo:         cupoSeleccionado.id_cupo,
            fecha:           cupoSeleccionado.fecha,
            para_quien:      paraQuien
        };

        if (paraQuien === "familiar") {
            body.familiar = familiarData;
        }

        const res  = await fetch(`${API}/paciente/reservar_ficha`, {
            method: "POST", headers: authHeaders(), body: JSON.stringify(body)
        });
        const data = await res.json();

        if (data.success) {
            const turno      = data.numero_turno || cupoSeleccionado._turno;
            const horaEst    = data.hora_estimada || null;
            const promedio   = data.tiempo_promedio || null;
            // Nombre real del paciente (de pacienteActual cargado al inicio)
            const nombrePaciente = pacienteActual
                ? `${pacienteActual.nombre} ${pacienteActual.apellido_paterno} ${pacienteActual.apellido_materno || ""}`.trim()
                : "Paciente";
            const paraLabel  = paraQuien === "personal"
                ? nombrePaciente
                : `${familiarData?.nombre} ${familiarData?.apellido_paterno || ""} (${familiarData?.parentesco})`;
            // Usar código real guardado en BD
            const numFicha   = data.codigo_ficha || `HC-${cupoSeleccionado.fecha.replace(/-/g,'')}-${turno}`;

            const horaHTML = horaEst
                ? `<div class="ficha-hora-badge">
                       <span class="ficha-hora-icon">🕐</span>
                       <div class="ficha-hora-texts">
                           <div class="ficha-hora-label">Hora estimada de atención</div>
                           <div class="ficha-hora-valor">${horaEst} hs</div>
                           ${promedio ? `<div class="ficha-hora-prom">~${promedio} min por turno</div>` : ""}
                       </div>
                   </div>`
                : `<div class="ficha-hora-badge ficha-hora-sin">
                       <span class="ficha-hora-icon">⏳</span>
                       <div class="ficha-hora-texts">
                           <div class="ficha-hora-label">Hora estimada</div>
                           <div class="ficha-hora-valor">Por confirmar</div>
                           <div class="ficha-hora-prom">El médico aún no publicó su agenda</div>
                       </div>
                   </div>`;

            document.getElementById("exitoTitle").textContent = "¡Ficha reservada!";
            document.getElementById("exitoDesc").textContent  = "Tu reserva fue confirmada exitosamente.";
            document.getElementById("exitoDetalle").innerHTML = `
                <div class="ficha-card-exito">
                    <div class="ficha-header-exito">
                        <div class="ficha-hospital-info">
                            <div class="ficha-hospital-name">Hospital de Clínicas</div>
                            <div class="ficha-hospital-sub">Sistema de Gestión de Especialidades Médicas</div>
                        </div>
                        <div class="ficha-num-box">
                            <div class="ficha-num-label">Número de Ficha</div>
                            <div class="ficha-num-valor">${numFicha}</div>
                        </div>
                    </div>
                    <div class="ficha-seccion">
                        <div class="ficha-seccion-titulo">👤 Datos del Paciente</div>
                        <div class="ficha-dato-nombre">${paraLabel}</div>
                    </div>
                    <div class="ficha-seccion">
                        <div class="ficha-seccion-titulo">📅 Datos de la Cita Médica</div>
                        <div class="ficha-cita-grid">
                            <div class="ficha-cita-item">
                                <div class="ficha-cita-label">Especialidad</div>
                                <div class="ficha-cita-valor">${espSeleccionada.nombre}</div>
                            </div>
                            <div class="ficha-cita-item">
                                <div class="ficha-cita-label">Médico Asignado</div>
                                <div class="ficha-cita-valor">${cupoSeleccionado._medico}</div>
                            </div>
                            <div class="ficha-cita-item">
                                <div class="ficha-cita-label">Fecha de Atención</div>
                                <div class="ficha-cita-valor">${cupoSeleccionado._fecha}</div>
                            </div>
                            <div class="ficha-cita-item">
                                <div class="ficha-cita-label">Turno Asignado</div>
                                <div class="ficha-cita-valor">Turno #${turno}</div>
                            </div>
                        </div>
                    </div>
                    ${horaHTML}
                    <div class="ficha-instrucciones">
                        <div class="ficha-instr-titulo">📋 Instrucciones Importantes:</div>
                        <ul class="ficha-instr-lista">
                            <li>Llegue 15 minutos antes de su turno asignado</li>
                            <li>Traiga su cédula de identidad original</li>
                            <li>Traiga estudios previos si los tiene</li>
                            <li>Muestre esta ficha o el código QR en recepción</li>
                        </ul>
                    </div>
                </div>`;
            document.getElementById("modalExito").classList.add("open");
        } else {
            toast(data.message || "Error al reservar", "error");
        }
    } catch (_) { toast("Error de conexión", "error"); }
}

function cerrarExito() {
    document.getElementById("modalExito").classList.remove("open");
    resetSolicitar();
    mostrarSeccion("mis-fichas", document.querySelector("[data-section=mis-fichas]"));
}

// ── Ir directo a solicitar especialidad específica ──────────
function irASolicitar(idEsp) {
    mostrarSeccion("solicitar", document.querySelector("[data-section=solicitar]"));
    setTimeout(() => {
        elegirParaQuien("personal");
        // Pre-seleccionar especialidad
        const esp = especialidades.find(e => e.id_especialidad === idEsp);
        if (esp) seleccionarEsp(esp.id_especialidad, esp.nombre, esp.descripcion);
    }, 300);
}

// ── Modales ─────────────────────────────────────────────────
function cerrarModal(id) { document.getElementById(id).classList.remove("open"); }

// ── Toast ────────────────────────────────────────────────────
function toast(msg, tipo = "ok") {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.className = `toast toast-${tipo} show`;
    setTimeout(() => { t.className = "toast"; }, 3000);
}

// ── Cerrar sesión ────────────────────────────────────────────
function cerrarSesion() {
    sessionStorage.clear();
    localStorage.removeItem("token");
    localStorage.removeItem("usuario");
    window.location.href = "/Frontend/pages/login.html";
}

// ── Helpers ──────────────────────────────────────────────────
function formatFecha(str) {
    if (!str) return "—";
    const d = new Date(str + (str.includes("T") ? "" : "T00:00:00"));
    return isNaN(d) ? str : d.toLocaleDateString('es-BO', { year:'numeric', month:'long', day:'numeric' });
}
function esc(str) { return (str || "").replace(/'/g,"\\'").replace(/"/g,'\\"'); }

// ── INIT ────────────────────────────────────────────────────
cargarPaciente();
cargarInicio();

// ══════════════════════════════════════════════════════════════
// DETALLE DE CONSULTA
// ══════════════════════════════════════════════════════════════

// Datos de la consulta actualmente cargada (para imprimir)
let _detalleConsultaActual = null;

async function verDetalleConsulta(idFicha, especialidad, fecha) {
    const body     = document.getElementById("dcBody");
    const subtitle = document.getElementById("dcSubtitle");

    subtitle.textContent = `${especialidad} · ${formatFecha(fecha)}`;
    body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted)">⏳ Cargando consulta...</div>`;
    document.getElementById("modalDetalleConsulta").classList.add("open");

    try {
        const res  = await fetch(`${API}/paciente/detalle_consulta/${idFicha}`, { headers: authHeaders() });
        const data = await res.json();

        if (!data.success) {
            body.innerHTML = `<p style="color:#DC2626;text-align:center;padding:30px">${data.message || "No se pudo cargar la consulta."}</p>`;
            return;
        }

        _detalleConsultaActual = data;
        body.innerHTML = renderDetalleConsulta(data);

    } catch (e) {
        body.innerHTML = `<p style="color:#DC2626;text-align:center;padding:30px">Error de conexión.</p>`;
    }
}

function renderDetalleConsulta(data) {
    const { ficha, consulta, receta, items_receta } = data;

    // ── Sección: datos de la cita ──
    const secCita = `
        <div class="dc-seccion">
            <div class="dc-seccion-titulo">🏥 Datos de la Cita</div>
            <div class="dc-grid">
                <div class="dc-campo"><span class="dc-label">Especialidad</span><span class="dc-valor">${ficha.especialidad || "—"}</span></div>
                <div class="dc-campo"><span class="dc-label">Médico</span><span class="dc-valor">${ficha.medico || "—"}</span></div>
                <div class="dc-campo"><span class="dc-label">Fecha de atención</span><span class="dc-valor">${formatFecha(ficha.fecha)}</span></div>
                <div class="dc-campo"><span class="dc-label">Turno</span><span class="dc-valor">N° ${ficha.numero_turno}</span></div>
                <div class="dc-campo"><span class="dc-label">Código de ficha</span><span class="dc-valor" style="font-family:monospace">${ficha.codigo_ficha || "—"}</span></div>
                <div class="dc-campo"><span class="dc-label">Fecha de consulta</span><span class="dc-valor">${consulta.fecha_consulta ? new Date(consulta.fecha_consulta).toLocaleString('es-BO') : "—"}</span></div>
            </div>
        </div>`;

    // ── Sección: diagnóstico y tratamiento ──
    const secDiag = `
        <div class="dc-seccion">
            <div class="dc-seccion-titulo">🩺 Diagnóstico y Tratamiento</div>
            ${consulta.motivo_consulta ? `
            <div class="dc-campo-full">
                <span class="dc-label">Motivo de consulta</span>
                <p class="dc-texto">${consulta.motivo_consulta}</p>
            </div>` : ""}
            ${consulta.sintomas ? `
            <div class="dc-campo-full">
                <span class="dc-label">Síntomas referidos</span>
                <p class="dc-texto">${consulta.sintomas}</p>
            </div>` : ""}
            <div class="dc-campo-full">
                <span class="dc-label">Diagnóstico</span>
                <p class="dc-texto dc-destacado">${consulta.diagnostico || "—"}</p>
            </div>
            ${consulta.tratamiento ? `
            <div class="dc-campo-full">
                <span class="dc-label">Tratamiento indicado</span>
                <p class="dc-texto">${consulta.tratamiento}</p>
            </div>` : ""}
            ${consulta.observaciones ? `
            <div class="dc-campo-full">
                <span class="dc-label">Observaciones del médico</span>
                <p class="dc-texto">${consulta.observaciones}</p>
            </div>` : ""}
        </div>`;

    // ── Sección: receta ──
    let secReceta = "";
    if (receta && items_receta && items_receta.length > 0) {
        const filasMed = items_receta.map((item, i) => `
            <tr>
                <td style="padding:10px 12px;font-weight:600;color:var(--text)">${i + 1}. ${item.medicamento}</td>
                <td style="padding:10px 12px;color:var(--text-muted)">${item.dosis}</td>
                <td style="padding:10px 12px;color:var(--text-muted)">${item.frecuencia}</td>
                <td style="padding:10px 12px;color:var(--text-muted)">${item.duracion}</td>
                <td style="padding:10px 12px;color:var(--text-muted);font-style:italic">${item.indicacion || "—"}</td>
            </tr>`).join("");

        secReceta = `
            <div class="dc-seccion">
                <div class="dc-seccion-titulo">💊 Receta Médica</div>
                ${receta.indicaciones ? `
                <div class="dc-campo-full" style="margin-bottom:12px">
                    <span class="dc-label">Indicaciones generales</span>
                    <p class="dc-texto">${receta.indicaciones}</p>
                </div>` : ""}
                <div style="overflow-x:auto;border-radius:8px;border:1px solid var(--border)">
                    <table style="width:100%;border-collapse:collapse;font-size:0.85rem">
                        <thead>
                            <tr style="background:var(--bg-secondary,rgba(255,255,255,0.04))">
                                <th style="padding:10px 12px;text-align:left;color:var(--text-muted);font-weight:600">Medicamento</th>
                                <th style="padding:10px 12px;text-align:left;color:var(--text-muted);font-weight:600">Dosis</th>
                                <th style="padding:10px 12px;text-align:left;color:var(--text-muted);font-weight:600">Frecuencia</th>
                                <th style="padding:10px 12px;text-align:left;color:var(--text-muted);font-weight:600">Duración</th>
                                <th style="padding:10px 12px;text-align:left;color:var(--text-muted);font-weight:600">Indicación especial</th>
                            </tr>
                        </thead>
                        <tbody>${filasMed}</tbody>
                    </table>
                </div>
            </div>`;
    } else {
        secReceta = `
            <div class="dc-seccion">
                <div class="dc-seccion-titulo">💊 Receta Médica</div>
                <p style="color:var(--text-muted);font-size:0.88rem;padding:8px 0">Esta consulta no incluyó receta médica.</p>
            </div>`;
    }

    return secCita + secDiag + secReceta;
}

// ── Imprimir / guardar como PDF ──────────────────────────────
function imprimirConsulta() {
    if (!_detalleConsultaActual) return;
    const { ficha, consulta, receta, items_receta, paciente } = _detalleConsultaActual;

    const nombrePaciente = pacienteActual
        ? `${pacienteActual.nombre} ${pacienteActual.apellido_paterno} ${pacienteActual.apellido_materno || ""}`.trim()
        : "—";

    const filasReceta = (items_receta && items_receta.length > 0)
        ? items_receta.map((item, i) => `
            <tr>
                <td>${i + 1}. ${item.medicamento}</td>
                <td>${item.dosis}</td>
                <td>${item.frecuencia}</td>
                <td>${item.duracion}</td>
                <td>${item.indicacion || "—"}</td>
            </tr>`).join("")
        : `<tr><td colspan="5" style="text-align:center;color:#666">Sin receta médica</td></tr>`;

    const htmlImpresion = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Consulta Médica — ${ficha.codigo_ficha || ""}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: Arial, sans-serif; font-size: 13px; color: #1a1a1a; padding: 30px; }
  .header { display:flex; justify-content:space-between; align-items:flex-start;
            border-bottom: 2px solid #1a73e8; padding-bottom: 14px; margin-bottom: 20px; }
  .hospital-name { font-size: 18px; font-weight: bold; color: #1a73e8; }
  .hospital-sub { font-size: 11px; color: #555; margin-top: 3px; }
  .codigo-ficha { text-align:right; font-family:monospace; font-size:13px;
                  background:#f0f4ff; padding:8px 14px; border-radius:6px; border:1px solid #c7d6ff; }
  .seccion { margin-bottom: 20px; }
  .seccion-titulo { font-size: 13px; font-weight: bold; color: #1a73e8;
                    text-transform: uppercase; letter-spacing: 0.5px;
                    border-bottom: 1px solid #e0e0e0; padding-bottom: 6px; margin-bottom: 12px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; }
  .campo label { font-size: 10px; font-weight: bold; color: #888; text-transform: uppercase; display:block; margin-bottom:2px; }
  .campo p { font-size: 13px; color: #1a1a1a; }
  .campo-full { margin-bottom: 10px; }
  .campo-full label { font-size: 10px; font-weight: bold; color: #888; text-transform: uppercase; display:block; margin-bottom:4px; }
  .campo-full p { font-size: 13px; line-height: 1.5; background:#f9f9f9; padding:8px 10px; border-radius:4px; }
  .destacado { font-size: 14px !important; font-weight: bold; background:#e8f0fe !important; color:#1a73e8 !important; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th { background:#f0f4ff; padding:8px 10px; text-align:left; color:#555; font-weight:bold; border:1px solid #ddd; }
  td { padding:8px 10px; border:1px solid #ddd; }
  .footer { margin-top: 30px; border-top: 1px solid #e0e0e0; padding-top: 12px;
            font-size: 11px; color: #888; text-align:center; }
  @media print { body { padding: 15px; } }
</style>
</head>
<body>
<div class="header">
    <div>
        <div class="hospital-name">🏥 Hospital de Clínicas</div>
        <div class="hospital-sub">Sistema de Gestión de Especialidades Médicas</div>
        <div class="hospital-sub" style="margin-top:6px">Paciente: <strong>${nombrePaciente}</strong></div>
    </div>
    <div class="codigo-ficha">
        Ficha: <strong>${ficha.codigo_ficha || "—"}</strong><br>
        <span style="font-size:10px;color:#888">Turno N° ${ficha.numero_turno}</span>
    </div>
</div>

<div class="seccion">
    <div class="seccion-titulo">📅 Datos de la Cita</div>
    <div class="grid-2">
        <div class="campo"><label>Especialidad</label><p>${ficha.especialidad || "—"}</p></div>
        <div class="campo"><label>Médico</label><p>${ficha.medico || "—"}</p></div>
        <div class="campo"><label>Fecha de atención</label><p>${formatFecha(ficha.fecha)}</p></div>
        <div class="campo"><label>Fecha de consulta</label><p>${consulta.fecha_consulta ? new Date(consulta.fecha_consulta).toLocaleString('es-BO') : "—"}</p></div>
    </div>
</div>

<div class="seccion">
    <div class="seccion-titulo">🩺 Diagnóstico y Tratamiento</div>
    ${consulta.motivo_consulta ? `<div class="campo-full"><label>Motivo de consulta</label><p>${consulta.motivo_consulta}</p></div>` : ""}
    ${consulta.sintomas        ? `<div class="campo-full"><label>Síntomas</label><p>${consulta.sintomas}</p></div>` : ""}
    <div class="campo-full"><label>Diagnóstico</label><p class="destacado">${consulta.diagnostico || "—"}</p></div>
    ${consulta.tratamiento     ? `<div class="campo-full"><label>Tratamiento indicado</label><p>${consulta.tratamiento}</p></div>` : ""}
    ${consulta.observaciones   ? `<div class="campo-full"><label>Observaciones del médico</label><p>${consulta.observaciones}</p></div>` : ""}
</div>

<div class="seccion">
    <div class="seccion-titulo">💊 Receta Médica</div>
    ${receta && receta.indicaciones ? `<div class="campo-full" style="margin-bottom:10px"><label>Indicaciones generales</label><p>${receta.indicaciones}</p></div>` : ""}
    <table>
        <thead><tr><th>Medicamento</th><th>Dosis</th><th>Frecuencia</th><th>Duración</th><th>Indicación especial</th></tr></thead>
        <tbody>${filasReceta}</tbody>
    </table>
</div>

<div class="footer">
    Documento generado el ${new Date().toLocaleString('es-BO')} · Hospital de Clínicas — Solo para uso informativo del paciente.
</div>
</body>
</html>`;

    const ventana = window.open("", "_blank", "width=860,height=700");
    ventana.document.write(htmlImpresion);
    ventana.document.close();
    ventana.focus();
    setTimeout(() => ventana.print(), 600);
}
