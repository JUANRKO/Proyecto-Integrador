"use strict";

const API = "http://127.0.0.1:5000/api";

function getToken() {
    return sessionStorage.getItem("token") || localStorage.getItem("token") || "";
}
function authHeaders() {
    return { "Content-Type": "application/json", "Authorization": "Bearer " + getToken() };
}

// ══════════════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════════════
(function init() {
    document.getElementById("pageDate").textContent =
        new Date().toLocaleDateString("es-ES", { weekday:"long", year:"numeric", month:"long", day:"numeric" });
    try {
        const raw = sessionStorage.getItem("usuario") || localStorage.getItem("usuario");
        if (!raw) { cerrarSesion(); return; }
        const u = JSON.parse(raw);
        if (u.rol !== "admin") { cerrarSesion(); return; }
        document.getElementById("userEmail").textContent  = u.email || "admin";
        document.getElementById("userAvatar").textContent = (u.email || "A")[0].toUpperCase();
        if (u.perfil_completo === false || u.perfil_completo === 0) {
            mostrarOverlayCompletarPerfil(u);
            return;
        }
    } catch(_) { cerrarSesion(); return; }
    cargarDashboard();
    dispararAlertasCuposAdmin();
})();

// ══════════════════════════════════════════════════════════════
// OVERLAY COMPLETAR PERFIL
// ══════════════════════════════════════════════════════════════
function mostrarOverlayCompletarPerfil(usuario) {
    const overlay = document.createElement("div");
    overlay.className = "profile-lock-overlay";
    overlay.id = "profileLockOverlay";
    overlay.innerHTML = `
        <div class="profile-lock-card">
            <div class="profile-lock-header">
                <span class="lock-icon">🔐</span>
                <h2>Completa tu perfil para continuar</h2>
                <p>Establece tu información personal y tu contraseña definitiva.</p>
            </div>
            <div class="profile-lock-body">
                <div class="profile-lock-steps">
                    <div class="step-item"><div class="step-num">1</div><div class="step-text"><strong>Datos personales</strong>CI, nombre, teléfono</div></div>
                    <div class="step-item"><div class="step-num">2</div><div class="step-text"><strong>Datos profesionales</strong>Matrícula, contacto</div></div>
                    <div class="step-item"><div class="step-num">3</div><div class="step-text"><strong>Nueva contraseña</strong>Mínimo 8 caracteres</div></div>
                    <div class="step-item"><div class="step-num">4</div><div class="step-text"><strong>Acceso completo</strong>Al sistema</div></div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group"><label class="field-label">CI <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockCI" placeholder="Cédula de identidad"></div>
                    <div class="field-group"><label class="field-label">Nombre <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockNombre" placeholder="Tu nombre"></div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group"><label class="field-label">Apellido Paterno <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockApPaterno" placeholder="Apellido paterno"></div>
                    <div class="field-group"><label class="field-label">Apellido Materno <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockApMaterno" placeholder="Apellido materno"></div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group"><label class="field-label">Teléfono <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockTelefono" placeholder="Ej: 72345678"></div>
                    <div class="field-group"><label class="field-label">Fecha de Nacimiento <span class="field-required">*</span></label>
                        <input class="field-input" type="date" id="lockFechaNac"></div>
                </div>
                <div class="field-group"><label class="field-label">Dirección <span class="field-required">*</span></label>
                    <input class="field-input" type="text" id="lockDireccion" placeholder="Tu dirección"></div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group"><label class="field-label">Matrícula Profesional <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockMatricula" placeholder="Ej: MP-12345"></div>
                    <div class="field-group"><label class="field-label">Email de contacto <span class="field-required">*</span></label>
                        <input class="field-input" type="email" id="lockEmailContacto" placeholder="email@contacto.com"></div>
                </div>
                <div class="field-group"><label class="field-label">Nueva Contraseña <span class="field-required">*</span></label>
                    <div class="input-eye-wrap">
                        <input class="field-input" type="password" id="lockPassword" placeholder="Mín. 8 caracteres"
                               oninput="medirSeguridad(this.value,'lockBar','lockBarLabel')">
                        <button type="button" class="btn-eye" onclick="toggleEye('lockPassword',this)">👁</button>
                    </div>
                    <div class="password-strength">
                        <div class="strength-bar" id="lockBar"><div class="strength-fill"></div></div>
                        <span class="strength-label" id="lockBarLabel">—</span>
                    </div>
                </div>
            </div>
            <div class="profile-lock-footer">
                <p class="profile-lock-msg" id="lockMsg"></p>
                <button class="btn-primary" style="width:100%;padding:12px" onclick="guardarPerfil(${usuario.id_usuario})">
                    Guardar y continuar →
                </button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
}

async function guardarPerfil(idUsuario) {
    const campos = {
        ci:                    document.getElementById("lockCI")?.value.trim(),
        nombre:                document.getElementById("lockNombre")?.value.trim(),
        apellido_paterno:      document.getElementById("lockApPaterno")?.value.trim(),
        apellido_materno:      document.getElementById("lockApMaterno")?.value.trim(),
        telefono:              document.getElementById("lockTelefono")?.value.trim(),
        fecha_nacimiento:      document.getElementById("lockFechaNac")?.value,
        matricula_profesional: document.getElementById("lockMatricula")?.value.trim(),
        direccion:             document.getElementById("lockDireccion")?.value.trim(),
        email_contacto:        document.getElementById("lockEmailContacto")?.value.trim(),
        nueva_password:        document.getElementById("lockPassword")?.value
    };
    const msg = document.getElementById("lockMsg");
    for (const [k,v] of Object.entries(campos)) {
        if (!v) { msg.textContent = `El campo "${k.replace(/_/g," ")}" es obligatorio.`; return; }
    }
    if (campos.nueva_password.length < 8) { msg.textContent = "La contraseña debe tener al menos 8 caracteres."; return; }
    try {
        const res  = await fetch(`${API}/completar_perfil/${idUsuario}`,
            { method:"POST", headers:authHeaders(), body:JSON.stringify(campos) });
        const data = await res.json();
        if (data.success) {
            const raw = sessionStorage.getItem("usuario") || localStorage.getItem("usuario");
            if (raw) {
                const u = JSON.parse(raw);
                u.perfil_completo = true;
                sessionStorage.setItem("usuario", JSON.stringify(u));
                localStorage.removeItem("usuario");
            }
            document.getElementById("profileLockOverlay")?.remove();
            mostrarToast("✓ Perfil completado. ¡Bienvenido!", "ok");
            cargarDashboard();
        } else { msg.textContent = data.message || "Error al guardar."; }
    } catch(e) { msg.textContent = "Error de conexión con el servidor."; }
}

// ══════════════════════════════════════════════════════════════
// NAVEGACIÓN
// ══════════════════════════════════════════════════════════════
const TITULOS = {
    dashboard:          "Panel de Control",
    medicos:            "Gestión de Médicos",
    solicitudes_agenda: "Solicitudes de Agenda",
    horarios_medicos:   "Horarios Médicos",
    solicitudes_esp:    "Solicitudes de Especialidad",
    pacientes:          "Gestión de Pacientes",
    fichas:             "Fichas del Día",
    especialidades:     "Especialidades",
    bloqueados:         "Bloqueados",
    auditoria:          "Auditoría"
};

function mostrarSeccion(id, el) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    document.getElementById("sec-" + id)?.classList.add("active");
    el?.classList.add("active");
    document.getElementById("pageTitle").textContent = TITULOS[id] || id;
    const loaders = {
        dashboard:          cargarDashboard,
        medicos:            cargarMedicos,
        solicitudes_agenda: cargarSolicitudesAgenda,
        horarios_medicos:   cargarHorariosMedicos,
        solicitudes_esp:    cargarSolicitudesEsp,
        pacientes:          cargarPacientes,
        fichas:             cargarFichas,
        especialidades:     cargarEspecialidades,
        bloqueados:         cargarBloqueados,
        auditoria:          cargarAuditoria
    };
    loaders[id]?.();
}

function toggleSidebar() {
    document.getElementById("sidebar").classList.toggle("collapsed");
    document.getElementById("mainContent").classList.toggle("expanded");
}
function cerrarSesion() { sessionStorage.clear(); localStorage.clear(); window.location.href = "login.html"; }

// ══════════════════════════════════════════════════════════════
// DASHBOARD
// ══════════════════════════════════════════════════════════════
async function cargarDashboard() {
    await Promise.all([cargarStats(), cargarActividadMedicos(), cargarEspecialidadesResumen(), cargarAlertas()]);
}

async function cargarStats() {
    try {
        const data = await (await fetch(`${API}/admin/stats`, { headers: authHeaders() })).json();
        if (!data.success) return;
        document.getElementById("statMedicos").textContent     = data.total_medicos      ?? "—";
        document.getElementById("statPacientes").textContent   = data.total_pacientes    ?? "—";
        document.getElementById("statFichas").textContent      = data.fichas_hoy         ?? "—";
        document.getElementById("statCupos").textContent       = data.cupos_disponibles  ?? "—";
        document.getElementById("statSolicitudes").textContent = data.solicitudes_pendientes ?? "—";
        const bb = document.getElementById("badgeBloqueados");
        const bs = document.getElementById("badgeSolicitudes");
        const bf = document.getElementById("badgeFichas");
        const ba = document.getElementById("badgeAgendas");
        if (data.bloqueados > 0)              { bb.textContent = data.bloqueados;              bb.classList.add("show"); }
        if (data.solicitudes_pendientes > 0)  { bs.textContent = data.solicitudes_pendientes;  bs.classList.add("show"); }
        if (data.fichas_hoy > 0)              { bf.textContent = data.fichas_hoy;              bf.classList.add("show"); }
    } catch(e) { console.error("[STATS]", e); }
}

async function cargarActividadMedicos() {
    const tbody = document.getElementById("bodyActividadMedicos");
    try {
        const data = await (await fetch(`${API}/admin/actividad_medicos`, { headers: authHeaders() })).json();
        if (!data.success || !data.medicos.length) {
            tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Sin actividad hoy</td></tr>`; return;
        }
        tbody.innerHTML = data.medicos.map(m => {
            const pct = m.cupo_max > 0 ? Math.round((m.fichas_hoy / m.cupo_max) * 100) : 0;
            const cls = pct >= 90 ? "high" : pct >= 60 ? "mid" : "low";
            return `<tr>
                <td><strong>${m.nombre || m.email}</strong></td>
                <td>${m.especialidad || "—"}</td>
                <td>${m.fichas_hoy ?? 0}</td>
                <td><div class="cupo-bar-wrap">
                    <div class="cupo-bar"><div class="cupo-fill ${cls}" style="width:${pct}%"></div></div>
                    <span class="cupo-text">${(m.cupo_max ?? 0) - (m.fichas_hoy ?? 0)} rest.</span>
                </div></td>
                <td>${m.sesion_hoy ? '<span class="pill pill-ok">● Activo</span>' : '<span class="pill pill-inactivo">○ Sin sesión</span>'}</td>
            </tr>`;
        }).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Error al cargar</td></tr>`; }
}

async function cargarEspecialidadesResumen() {
    const tbody = document.getElementById("bodyEspecialidadesResumen");
    try {
        const data = await (await fetch(`${API}/admin/especialidades`, { headers: authHeaders() })).json();
        if (!data.success || !data.especialidades.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Sin datos</td></tr>`; return;
        }
        tbody.innerHTML = data.especialidades.map(e => {
            const disp = (e.cantidad_maxima ?? 0) - (e.cantidad_reservada ?? 0);
            const cls  = disp <= 0 ? "pill-alerta" : disp <= 3 ? "pill-pendiente" : "pill-ok";
            return `<tr>
                <td><strong>${e.nombre}</strong></td>
                <td>${e.total_medicos ?? 0}</td>
                <td>${e.cantidad_reservada ?? 0} / ${e.cantidad_maxima ?? 0}</td>
                <td><span class="pill ${cls}">${disp <= 0 ? "Lleno" : disp + " disp."}</span></td>
            </tr>`;
        }).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Error al cargar</td></tr>`; }
}

async function cargarAlertas() {
    const bar = document.getElementById("alertasBar");
    try {
        const data = await (await fetch(`${API}/admin/alertas`, { headers: authHeaders() })).json();
        if (!data.alertas?.length) { bar.innerHTML = ""; return; }
        bar.innerHTML = data.alertas.map(a => {
            const ico = a.nivel === "rojo" ? "🔴" : a.nivel === "amarillo" ? "🟡" : "🟢";
            return `<div class="alert-item alert-${a.nivel}">${ico} ${a.mensaje}</div>`;
        }).join("");
    } catch(e) { bar.innerHTML = ""; }
}

// ══════════════════════════════════════════════════════════════
// MÉDICOS — TARJETAS Y LISTA
// ══════════════════════════════════════════════════════════════
let _vistaActual    = "tarjeta";
let _medicosCacheados = [];

function cambiarVista(tipo) {
    _vistaActual = tipo;
    document.getElementById("btnVistaTarjeta").classList.toggle("active", tipo === "tarjeta");
    document.getElementById("btnVistaLista").classList.toggle("active",   tipo === "lista");
    document.getElementById("vistaTarjetas").style.display = tipo === "tarjeta" ? "grid"  : "none";
    document.getElementById("vistaLista").style.display    = tipo === "lista"   ? "block" : "none";
}

async function cargarMedicos() {
    const idEsp = document.getElementById("filtroEspMedico")?.value || "";
    const grid  = document.getElementById("vistaTarjetas");
    const tbody = document.getElementById("bodyMedicos");
    if (grid)  grid.innerHTML  = `<div class="table-loading" style="grid-column:1/-1;padding:40px;text-align:center">Cargando...</div>`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="table-loading">Cargando...</td></tr>`;

    try {
        // Cargar especialidades para el filtro (solo primera vez)
        const sel = document.getElementById("filtroEspMedico");
        if (sel && sel.options.length <= 1) {
            const dataEsp = await (await fetch(`${API}/admin/especialidades`, { headers: authHeaders() })).json();
            if (dataEsp.success) {
                dataEsp.especialidades.forEach(e => {
                    const opt = document.createElement("option");
                    opt.value = e.id_especialidad;
                    opt.textContent = e.nombre;
                    sel.appendChild(opt);
                });
            }
        }

        const params = idEsp ? `?especialidad=${idEsp}` : "";
        const data   = await (await fetch(`${API}/admin/medicos_detalle${params}`, { headers: authHeaders() })).json();

        if (!data.success || !data.medicos.length) {
            if (grid)  grid.innerHTML  = `<div class="table-loading" style="grid-column:1/-1;padding:40px;text-align:center">No hay médicos registrados</div>`;
            if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="table-loading">No hay médicos</td></tr>`;
            return;
        }
        _medicosCacheados = data.medicos;
        renderizarMedicos(data.medicos);
    } catch(e) {
        if (grid)  grid.innerHTML  = `<div class="table-loading" style="grid-column:1/-1">Error al cargar</div>`;
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="table-loading">Error al cargar</td></tr>`;
    }
}

function renderizarMedicos(medicos) {
    const grid  = document.getElementById("vistaTarjetas");
    const tbody = document.getElementById("bodyMedicos");

    // TARJETAS
    if (grid) {
        grid.innerHTML = medicos.map(m => {
            const nombre   = m.nombre ? `Dr. ${m.nombre} ${m.apellido_paterno}` : m.email;
            const inicial  = (m.nombre || m.email)[0].toUpperCase();
            const activo   = m.estado === "activo";
            const sesion   = m.sesion_hoy
                ? `<span class="pill pill-activo" style="font-size:0.65rem">● En línea</span>`
                : `<span class="pill pill-inactivo" style="font-size:0.65rem">○ Sin sesión</span>`;
            const agendaHoy = m.estado_agenda_hoy === "aprobada"
                ? `<span class="pill pill-aprobada">✅ ${m.turno_hoy || "—"}</span>`
                : m.estado_agenda_hoy === "pendiente"
                ? `<span class="pill pill-pendiente">⏳ Pendiente</span>`
                : `<span class="pill pill-inactivo">Sin agenda</span>`;

            return `<div class="medico-card" onclick="verDetalleMedico(${m.id_medico})">
                <div class="medico-card-header">
                    <div class="medico-card-avatar">${inicial}</div>
                    <div style="flex:1;min-width:0">
                        <span class="medico-card-nombre">${nombre}</span>
                        <span class="medico-card-esp">${m.especialidades || "Sin especialidad"}</span>
                    </div>
                    ${sesion}
                </div>
                <div class="medico-card-body">
                    <div class="medico-card-stat">
                        <span class="medico-card-stat-label">📋 Fichas hoy</span>
                        <span class="medico-card-stat-val">${m.fichas_hoy ?? 0}</span>
                    </div>
                    <div class="medico-card-stat">
                        <span class="medico-card-stat-label">✅ Completadas</span>
                        <span class="medico-card-stat-val">${m.completadas_hoy ?? 0}</span>
                    </div>
                    <div class="medico-card-stat">
                        <span class="medico-card-stat-label">⏳ Pendientes</span>
                        <span class="medico-card-stat-val">${m.pendientes_hoy ?? 0}</span>
                    </div>
                    <div class="medico-card-stat">
                        <span class="medico-card-stat-label">📅 Agenda hoy</span>
                        <span class="medico-card-stat-val">${agendaHoy}</span>
                    </div>
                    <div class="medico-card-stat">
                        <span class="medico-card-stat-label">🏥 Estado</span>
                        <span class="medico-card-stat-val">
                            ${activo ? '<span class="pill pill-activo">Activo</span>'
                                     : '<span class="pill pill-inactivo">Inactivo</span>'}
                        </span>
                    </div>
                </div>
                <div class="medico-card-footer" onclick="event.stopPropagation()">
                    <button class="btn-sm btn-secondary" style="flex:1"
                        onclick="verDetalleMedico(${m.id_medico})">🔍 Ver detalle</button>
                    <button class="btn-sm ${activo ? 'btn-danger' : 'btn-success'}"
                        onclick="toggleEstadoMedico(${m.id_usuario},'${m.estado}')">
                        ${activo ? "Desactivar" : "Activar"}</button>
                </div>
            </div>`;
        }).join("");
    }

    // LISTA
    if (tbody) {
        tbody.innerHTML = medicos.map(m => {
            const nombre    = m.nombre ? `${m.nombre} ${m.apellido_paterno}` : "—";
            const agendaHoy = m.estado_agenda_hoy === "aprobada"
                ? `<span class="pill pill-aprobada">✅ ${m.turno_hoy}</span>`
                : m.estado_agenda_hoy === "pendiente"
                ? `<span class="pill pill-pendiente">⏳</span>`
                : `<span class="pill pill-inactivo">—</span>`;
            return `<tr>
                <td><strong>${nombre}</strong></td>
                <td>${m.email}</td>
                <td>${m.especialidades || "—"}</td>
                <td>${m.fichas_hoy ?? 0}</td>
                <td>${agendaHoy}</td>
                <td>${m.estado === "activo"
                    ? '<span class="pill pill-activo">Activo</span>'
                    : '<span class="pill pill-inactivo">Inactivo</span>'}</td>
                <td style="display:flex;gap:4px">
                    <button class="btn-sm btn-secondary" onclick="verDetalleMedico(${m.id_medico})">🔍</button>
                    <button class="btn-sm ${m.estado==='activo'?'btn-danger':'btn-success'}"
                        onclick="toggleEstadoMedico(${m.id_usuario},'${m.estado}')">
                        ${m.estado === 'activo' ? 'Desactivar' : 'Activar'}</button>
                </td>
            </tr>`;
        }).join("");
    }
}

function filtrarTarjetas() {
    const q = document.getElementById("searchMedico")?.value.toLowerCase() || "";
    if (!q) { renderizarMedicos(_medicosCacheados); return; }
    renderizarMedicos(_medicosCacheados.filter(m =>
        `${m.nombre} ${m.apellido_paterno} ${m.email} ${m.especialidades}`.toLowerCase().includes(q)
    ));
}

async function verDetalleMedico(idMedico) {
    abrirModal("modalDetalleMedico");
    document.getElementById("detalleMedicoNombre").textContent  = "Cargando...";
    document.getElementById("detalleMedicoEsp").textContent     = "—";
    document.getElementById("detalleMedicoInfo").innerHTML      = "";
    document.getElementById("detalleMedicoStats").innerHTML     = "";
    document.getElementById("detalleMedicoAgendas").innerHTML   = "<tr><td colspan='6' class='table-loading'>Cargando...</td></tr>";
    document.getElementById("detalleMedicoAuditoria").innerHTML = "<tr><td colspan='2' class='table-loading'>Cargando...</td></tr>";
    document.getElementById("contratoActualInfo").innerHTML     = "<div class='table-loading' style='padding:20px;text-align:center'>Cargando contrato...</div>";
    // reset tabs to first tab
    document.querySelectorAll(".detalle-tab").forEach((t,i)=>t.classList.toggle("active",i===0));
    document.querySelectorAll(".detalle-tab-panel").forEach((p,i)=>{ p.classList.toggle("active",i===0); p.style.display=i===0?"block":"none"; });
    // store current medico id for contract functions
    window._detalleIdMedico = idMedico;
    ocultarFormContrato();

    try {
        const data = await (await fetch(`${API}/admin/medico/${idMedico}/detalle`, { headers: authHeaders() })).json();
        if (!data.success) { mostrarToast(data.message || "Error", "error"); return; }

        const m  = data.medico;
        const sh = data.stats_hoy;

        document.getElementById("detalleMedicoNombre").textContent =
            `Dr. ${m.nombre} ${m.apellido_paterno} ${m.apellido_materno || ""}`;
        document.getElementById("detalleMedicoEsp").textContent =
            m.especialidades || "Sin especialidades asignadas";

        document.getElementById("detalleMedicoInfo").innerHTML = `
            <div class="detalle-info-item"><span class="detalle-info-label">Matrícula</span>
                <span class="detalle-info-val">${m.matricula_profesional || "—"}</span></div>
            <div class="detalle-info-item"><span class="detalle-info-label">Teléfono</span>
                <span class="detalle-info-val">${m.telefono || "—"}</span></div>
            <div class="detalle-info-item"><span class="detalle-info-label">Email</span>
                <span class="detalle-info-val">${m.email}</span></div>
            <div class="detalle-info-item"><span class="detalle-info-label">Último acceso</span>
                <span class="detalle-info-val">${m.ultimo_acceso
                    ? new Date(m.ultimo_acceso).toLocaleString("es-ES") : "—"}</span></div>
            <div class="detalle-info-item"><span class="detalle-info-label">Estado</span>
                <span class="detalle-info-val">${m.estado === "activo"
                    ? '<span class="pill pill-activo">Activo</span>'
                    : '<span class="pill pill-inactivo">Inactivo</span>'}</span></div>`;

        document.getElementById("detalleMedicoStats").innerHTML = `
            <div class="detalle-stat-item">
                <span class="detalle-stat-num">${sh.total ?? 0}</span>
                <span class="detalle-stat-label">Fichas hoy</span></div>
            <div class="detalle-stat-item">
                <span class="detalle-stat-num" style="color:var(--success)">${sh.completadas ?? 0}</span>
                <span class="detalle-stat-label">Completadas</span></div>
            <div class="detalle-stat-item">
                <span class="detalle-stat-num" style="color:var(--info)">${sh.en_atencion ?? 0}</span>
                <span class="detalle-stat-label">En atención</span></div>
            <div class="detalle-stat-item">
                <span class="detalle-stat-num" style="color:var(--warning)">${sh.pendientes ?? 0}</span>
                <span class="detalle-stat-label">Pendientes</span></div>`;

        const agDiv = document.getElementById("detalleMedicoAgendas");
        agDiv.innerHTML = !data.agendas.length
            ? `<tr><td colspan="6" class="table-loading">Sin agendas registradas</td></tr>`
            : data.agendas.map(ag => {
                const pillCls = ag.estado === "aprobada"        ? "pill-aprobada"
                              : ag.estado === "rechazada"       ? "pill-rechazada"
                              : ag.estado === "vencida"         ? "pill-inactivo"
                              : ag.estado === "pendiente_cupos" ? "pill-pendiente"
                              : "pill-pendiente";
                const estadoLabel = ag.estado === "pendiente_cupos" ? "Pendiente cupos"
                              : ag.estado.charAt(0).toUpperCase() + ag.estado.slice(1);
                const accion = ag.estado === "pendiente_cupos"
                    ? `<button class="btn-xs btn-primary" onclick="asignarCuposDirectos(${ag.id_agenda},${idMedico})" title="Asignar cupos directamente">➕ Cupos</button>`
                    : (ag.estado === "pendiente"
                        ? `<button class="btn-xs btn-secondary" onclick="verDetalleAgenda && verDetalleAgenda(${ag.id_agenda})" title="Ver">👁️</button>`
                        : "—");
                return `<tr>
                    <td>${ag.fecha}</td>
                    <td>${ag.turno || "—"}</td>
                    <td style="font-size:0.78rem">${ag.especialidad || "—"}</td>
                    <td>${ag.cupos_aprobados ?? ag.cupos_solicitados ?? "—"}</td>
                    <td><span class="pill ${pillCls}" style="font-size:0.68rem">${estadoLabel}</span></td>
                    <td>${accion}</td>
                </tr>`;
              }).join("");

        const auDiv = document.getElementById("detalleMedicoAuditoria");
        auDiv.innerHTML = !data.auditoria.length
            ? `<tr><td colspan="2" class="table-loading">Sin actividad registrada</td></tr>`
            : data.auditoria.map(log => `
                <tr>
                    <td style="font-size:0.78rem;white-space:nowrap">${log.fecha
                        ? new Date(log.fecha).toLocaleString("es-ES") : "—"}</td>
                    <td style="font-size:0.82rem">${log.accion}</td>
                </tr>`).join("");

        // Load contract tab
        cargarContratoMedico(idMedico);

        const btnToggle = document.getElementById("btnToggleEstadoMedico");
        const med = _medicosCacheados.find(x => x.id_medico === idMedico);
        if (btnToggle && med) {
            const activo = m.estado === "activo";
            btnToggle.textContent = activo ? "Desactivar médico" : "Activar médico";
            btnToggle.className   = `btn-sm ${activo ? "btn-danger" : "btn-success"}`;
            btnToggle.onclick     = () => { cerrarModal("modalDetalleMedico"); toggleEstadoMedico(med.id_usuario, m.estado); };
        }
    } catch(e) { mostrarToast("Error al cargar detalle", "error"); }
}

async function toggleEstadoMedico(id, estadoActual) {
    const nuevo = estadoActual === "activo" ? "inactivo" : "activo";
    confirmar(`¿${nuevo === "activo" ? "Activar" : "Desactivar"} este médico?`, `El médico quedará ${nuevo}.`, async () => {
        try {
            const data = await (await fetch(`${API}/medico/${id}/estado`,
                { method: "PUT", headers: authHeaders(), body: JSON.stringify({ estado: nuevo }) })).json();
            if (data.success) { mostrarToast(`Estado actualizado a ${nuevo}`, "ok"); cargarMedicos(); }
            else mostrarToast(data.message || "Error", "error");
        } catch(e) { mostrarToast("Error de conexión", "error"); }
    });
}

// ============================================================
//  TABS DETALLE MÉDICO
// ============================================================
function cambiarTabDetalle(nombre, btn) {
    document.querySelectorAll(".detalle-tab").forEach(t => t.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".detalle-tab-panel").forEach(p => {
        p.classList.remove("active");
        p.style.display = "none";
    });
    const panel = document.getElementById(`tabPanel${nombre.charAt(0).toUpperCase()+nombre.slice(1)}`);
    if (panel) { panel.classList.add("active"); panel.style.display = "block"; }
}

// ============================================================
//  CONTRATO MÉDICO — ADMIN
// ============================================================
async function cargarContratoMedico(idMedico) {
    const wrap = document.getElementById("contratoActualInfo");
    if (!wrap) return;
    try {
        const res  = await fetch(`${API}/admin/medico/${idMedico}/contrato`, { headers: authHeaders() });
        const data = await res.json();

        if (!data.success || !data.contrato) {
            wrap.innerHTML = `
                <div class="contrato-sin-contrato">
                    <span class="icon">📋</span>
                    <p>Este médico no tiene un contrato activo.</p>
                    <p style="font-size:0.78rem;margin-top:4px">Use el botón de abajo para crear uno.</p>
                </div>`;
            return;
        }

        const c = data.contrato;
        const diasHtml = (c.dias_semana || []).map(d =>
            `<span class="contrato-dia-tag">${d.charAt(0).toUpperCase()+d.slice(1)}</span>`
        ).join("");

        wrap.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
                <span style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted)">📋 Contrato Activo</span>
                <span class="pill ${c.estado==='activo'?'pill-aprobada':'pill-inactivo'}" style="font-size:0.68rem">${c.estado}</span>
            </div>
            <div class="contrato-card">
                <div class="contrato-field">
                    <span class="contrato-field-label">Especialidad</span>
                    <span class="contrato-field-value">${c.especialidad || "—"}</span>
                </div>
                <div class="contrato-field">
                    <span class="contrato-field-label">Horario</span>
                    <span class="contrato-field-value">${c.hora_inicio?.slice(0,5) || "—"} – ${c.hora_fin?.slice(0,5) || "—"}</span>
                </div>
                <div class="contrato-field">
                    <span class="contrato-field-label">Vigencia</span>
                    <span class="contrato-field-value">${c.fecha_inicio} al ${c.fecha_fin}</span>
                </div>
                <div class="contrato-field" style="grid-column:1/-1">
                    <span class="contrato-field-label">Días de atención</span>
                    <div class="contrato-dias-tags">${diasHtml}</div>
                </div>
                ${c.observaciones ? `<div class="contrato-field" style="grid-column:1/-1">
                    <span class="contrato-field-label">Observaciones</span>
                    <span class="contrato-field-value" style="font-weight:400;font-size:0.82rem">${c.observaciones}</span>
                </div>` : ""}
            </div>
            <div class="contrato-agendas-count">
                Agendas generadas: <strong>${data.total_agendas ?? 0}</strong>
                &nbsp;·&nbsp; Pendientes de cupos: <strong>${data.pendientes_cupos ?? 0}</strong>
            </div>`;

        // Pre-fill form with current contract data
        _contratoActual = c;
    } catch(e) {
        wrap.innerHTML = `<div class="table-loading" style="padding:16px;text-align:center">Error al cargar contrato</div>`;
    }
}

let _contratoActual = null;

function mostrarFormContrato() {
    const idMedico = window._detalleIdMedico;
    if (!idMedico) return;

    document.getElementById("contratoActualWrap").style.display = "none";
    document.getElementById("contratoFormWrap").style.display   = "block";

    // Load specialties for this doctor
    cargarEspContratoMedico(idMedico);

    // Pre-fill if existing contract
    if (_contratoActual) {
        document.getElementById("contratoFechaInicio").value = _contratoActual.fecha_inicio || "";
        document.getElementById("contratoFechaFin").value    = _contratoActual.fecha_fin    || "";
        document.getElementById("contratoHoraInicio").value  = _contratoActual.hora_inicio?.slice(0,5) || "";
        document.getElementById("contratoHoraFin").value     = _contratoActual.hora_fin?.slice(0,5)    || "";
        document.getElementById("contratoObs").value         = _contratoActual.observaciones || "";
        // Check dias
        const dias = _contratoActual.dias_semana || [];
        document.querySelectorAll("#contratoDias input[type=checkbox]").forEach(cb => {
            cb.checked = dias.includes(cb.value);
        });
    } else {
        // Defaults
        const hoy = new Date().toISOString().split("T")[0];
        document.getElementById("contratoFechaInicio").value = hoy;
        document.getElementById("contratoFechaFin").value    = "";
        document.getElementById("contratoHoraInicio").value  = "08:00";
        document.getElementById("contratoHoraFin").value     = "12:00";
        document.getElementById("contratoObs").value         = "";
        document.querySelectorAll("#contratoDias input[type=checkbox]").forEach(cb => cb.checked = false);
    }
    document.getElementById("msgContrato").textContent = "";
}

function ocultarFormContrato() {
    const fw = document.getElementById("contratoFormWrap");
    const aw = document.getElementById("contratoActualWrap");
    if (fw) fw.style.display = "none";
    if (aw) aw.style.display = "block";
}

async function cargarEspContratoMedico(idMedico) {
    const sel = document.getElementById("contratoEsp");
    if (!sel) return;
    sel.innerHTML = '<option value="">Cargando especialidades...</option>';
    try {
        const res  = await fetch(`${API}/admin/medico/${idMedico}/especialidades`, { headers: authHeaders() });
        const data = await res.json();
        const esps = data.especialidades || [];
        sel.innerHTML = '<option value="">Seleccionar especialidad...</option>' +
            esps.map(e => `<option value="${e.id_especialidad}"
                ${_contratoActual?.id_especialidad === e.id_especialidad ? "selected" : ""}>
                ${e.nombre_especialidad}</option>`).join("");
    } catch {
        sel.innerHTML = '<option value="">Error al cargar</option>';
    }
}

async function guardarContrato() {
    const idMedico = window._detalleIdMedico;
    if (!idMedico) return;

    const idEsp      = document.getElementById("contratoEsp").value;
    const fechaInicio = document.getElementById("contratoFechaInicio").value;
    const fechaFin   = document.getElementById("contratoFechaFin").value;
    const horaInicio = document.getElementById("contratoHoraInicio").value;
    const horaFin    = document.getElementById("contratoHoraFin").value;
    const obs        = document.getElementById("contratoObs").value.trim();
    const msgEl      = document.getElementById("msgContrato");

    const dias = Array.from(
        document.querySelectorAll("#contratoDias input[type=checkbox]:checked")
    ).map(cb => cb.value);

    // Validaciones
    if (!idEsp)        { msgEl.textContent = "⚠️ Selecciona una especialidad."; return; }
    if (!fechaInicio)  { msgEl.textContent = "⚠️ Ingresa la fecha de inicio.";  return; }
    if (!fechaFin)     { msgEl.textContent = "⚠️ Ingresa la fecha de fin.";     return; }
    if (fechaFin <= fechaInicio) { msgEl.textContent = "⚠️ La fecha fin debe ser mayor que la de inicio."; return; }
    if (!horaInicio)   { msgEl.textContent = "⚠️ Ingresa la hora de inicio.";   return; }
    if (!horaFin)      { msgEl.textContent = "⚠️ Ingresa la hora de fin.";      return; }
    if (horaFin <= horaInicio)  { msgEl.textContent = "⚠️ La hora fin debe ser mayor que la de inicio.";  return; }
    if (!dias.length)  { msgEl.textContent = "⚠️ Selecciona al menos un día.";  return; }

    msgEl.textContent = "⏳ Guardando contrato...";

    try {
        const res  = await fetch(`${API}/admin/medico/${idMedico}/contrato`, {
            method: "POST",
            headers: { ...authHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({
                id_especialidad: parseInt(idEsp),
                fecha_inicio:    fechaInicio,
                fecha_fin:       fechaFin,
                hora_inicio:     horaInicio,
                hora_fin:        horaFin,
                dias_semana:     dias,
                observaciones:   obs
            })
        });
        const data = await res.json();

        if (!data.success) {
            msgEl.textContent = "❌ " + (data.message || "Error al guardar");
            return;
        }

        mostrarToast(
            `✅ Contrato guardado — ${data.agendas_generadas ?? 0} agendas generadas`,
            "success"
        );
        ocultarFormContrato();
        cargarContratoMedico(idMedico);
        _contratoActual = null;
    } catch(e) {
        msgEl.textContent = "❌ Error de conexión. Intenta de nuevo.";
    }
}

async function asignarCuposDirectos(idAgenda, idMedico) {
    const cupos = prompt("¿Cuántos cupos asigna el administrador para esta agenda?", "5");
    if (!cupos || isNaN(cupos) || parseInt(cupos) < 1) return;

    try {
        const res  = await fetch(`${API}/admin/agenda/${idAgenda}/cupos_directos`, {
            method: "PUT",
            headers: { ...authHeaders(), "Content-Type": "application/json" },
            body: JSON.stringify({ cupos_aprobados: parseInt(cupos) })
        });
        const data = await res.json();
        if (!data.success) { mostrarToast(data.message || "Error", "error"); return; }
        mostrarToast("✅ Cupos asignados directamente. Agenda aprobada.", "success");
        verDetalleMedico(idMedico);   // reload modal
    } catch(e) {
        mostrarToast("Error de conexión", "error");
    }
}


async function crearMedico() {
    const email    = document.getElementById("medicoEmail").value.trim();
    const password = document.getElementById("medicoPassword").value.trim();
    const msg      = document.getElementById("msgCrearMedico");
    msg.textContent = "";
    if (!email || !password) { msg.textContent = "Completa todos los campos."; return; }
    if (!email.endsWith("@gmail.com")) { msg.textContent = "El correo debe ser @gmail.com"; return; }
    if (password.length < 8) { msg.textContent = "Mínimo 8 caracteres."; return; }
    try {
        const data = await (await fetch(`${API}/crear_medico`,
            { method: "POST", headers: authHeaders(), body: JSON.stringify({ email, password }) })).json();
        if (data.success) {
            cerrarModal("modalCrearMedico");
            mostrarToast("✓ Médico creado correctamente", "ok");
            document.getElementById("medicoEmail").value    = "";
            document.getElementById("medicoPassword").value = "";
            cargarMedicos();
        } else { msg.textContent = data.message || "Error al crear médico."; }
    } catch(e) { msg.textContent = "Error de conexión."; }
}

// ══════════════════════════════════════════════════════════════
// SOLICITUDES DE AGENDA
// ══════════════════════════════════════════════════════════════
async function cargarSolicitudesAgenda() {
    const tbody = document.getElementById("bodySolicitudesAgenda");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="8" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/agendas`, { headers: authHeaders() })).json();
        if (!data.success || !data.agendas.length) {
            tbody.innerHTML = `<tr><td colspan="8" class="table-loading">No hay solicitudes pendientes ✅</td></tr>`;
            return;
        }
        const ba = document.getElementById("badgeAgendas");
        if (ba) { ba.textContent = data.agendas.length; ba.classList.add("show"); }

        tbody.innerHTML = data.agendas.map(ag => {
            const alertaCls = ag.nivel_alerta === "rojo"     ? "agenda-alerta-rojo"
                            : ag.nivel_alerta === "amarillo" ? "agenda-alerta-amarillo"
                            : "agenda-alerta-verde";
            const alertaIco = ag.nivel_alerta === "rojo" ? "🔴" : ag.nivel_alerta === "amarillo" ? "🟡" : "🟢";
            const turnoIco  = ag.turno === "mañana" ? "🌅" : "🌆";
            return `<tr class="${alertaCls}">
                <td>${alertaIco}</td>
                <td><strong>${ag.medico}</strong></td>
                <td>${ag.especialidad}</td>
                <td>${ag.fecha} ${turnoIco} ${ag.turno}</td>
                <td>${ag.hora_inicio?.slice(0,5)} - ${ag.hora_fin?.slice(0,5)}</td>
                <td><strong>${ag.cupos_solicitados}</strong><br>
                    <span style="font-size:0.72rem;color:var(--text-muted)">⏱ ${ag.tiempo_promedio ?? "—"} min/pac.</span></td>
                <td><span class="pill ${ag.estado === 'pendiente' ? 'pill-pendiente' : 'pill-inactivo'}">${ag.estado}</span></td>
                <td style="display:flex;gap:4px;flex-wrap:wrap">
                    <button class="btn-sm btn-success" onclick="responderAgenda(${ag.id_agenda},'aprobar')">✅ Aprobar</button>
                    <button class="btn-sm btn-danger"  onclick="abrirRechazoAgenda(${ag.id_agenda})">❌ Rechazar</button>
                </td>
            </tr>`;
        }).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="8" class="table-loading">Error al cargar</td></tr>`; }
}

async function responderAgenda(id, accion, motivo = "") {
    try {
        const data = await (await fetch(`${API}/admin/agenda/${id}`,
            { method: "PUT", headers: authHeaders(), body: JSON.stringify({ accion, motivo }) })).json();
        if (data.success) {
            mostrarToast(data.message, "ok");
            cargarSolicitudesAgenda();
            cargarStats();
        } else { mostrarToast(data.message || "Error", "error"); }
    } catch(e) { mostrarToast("Error de conexión", "error"); }
}

function abrirRechazoAgenda(id) {
    const motivo = prompt("Motivo del rechazo (requerido para notificar al médico):");
    if (!motivo || !motivo.trim()) { mostrarToast("Debes ingresar un motivo.", "warning"); return; }
    responderAgenda(id, "rechazar", motivo.trim());
}

// ══════════════════════════════════════════════════════════════
// SOLICITUDES DE ESPECIALIDAD
// ══════════════════════════════════════════════════════════════
async function cargarSolicitudesEsp() {
    const tbody     = document.getElementById("bodySolEsp");
    const filtroEst = document.getElementById("filtroEstadoSol")?.value || "";
    tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/solicitudes_especialidad`, { headers: authHeaders() })).json();
        if (!data.success) { tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Error al cargar</td></tr>`; return; }
        let lista = data.solicitudes;
        if (filtroEst) lista = lista.filter(s => s.estado === filtroEst);
        if (!lista.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-loading">No hay solicitudes${filtroEst ? " " + filtroEst + "s" : ""}</td></tr>`; return;
        }
        tbody.innerHTML = lista.map(s => {
            const pillCls = s.estado === "pendiente" ? "pill-pendiente" : s.estado === "aprobada" ? "pill-ok" : "pill-inactivo";
            const acciones = s.estado === "pendiente"
                ? `<button class="btn-sm btn-success" onclick="responderSolicitudEsp(${s.id},'aprobada')">✓ Aprobar</button>
                   <button class="btn-sm btn-danger"  onclick="responderSolicitudEsp(${s.id},'rechazada')" style="margin-left:4px">✕ Rechazar</button>`
                : "—";
            return `<tr>
                <td><strong>${s.medico || "—"}</strong></td>
                <td>${s.email}</td>
                <td>🏷️ ${s.especialidad}</td>
                <td>${s.fecha ? new Date(s.fecha).toLocaleString("es-ES") : "—"}</td>
                <td><span class="pill ${pillCls}">${s.estado}</span></td>
                <td>${acciones}</td>
            </tr>`;
        }).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Error al cargar</td></tr>`; }
}

async function responderSolicitudEsp(id, estado) {
    confirmar(`¿${estado === "aprobada" ? "Aprobar" : "Rechazar"} esta solicitud?`,
        estado === "aprobada" ? "Se asignará la especialidad al médico." : "Se rechazará la solicitud.",
        async () => {
            try {
                const data = await (await fetch(`${API}/admin/solicitud_especialidad/${id}`,
                    { method: "PUT", headers: authHeaders(), body: JSON.stringify({ estado }) })).json();
                if (data.success) { mostrarToast(data.message, "ok"); cargarSolicitudesEsp(); cargarStats(); }
                else mostrarToast(data.message || "Error", "error");
            } catch(e) { mostrarToast("Error de conexión", "error"); }
        });
}

// ══════════════════════════════════════════════════════════════
// PACIENTES
// ══════════════════════════════════════════════════════════════
async function cargarPacientes() {
    const tbody = document.getElementById("bodyPacientes");
    tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/pacientes`, { headers: authHeaders() })).json();
        if (!data.success || !data.pacientes.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-loading">No hay pacientes</td></tr>`; return;
        }
        tbody.innerHTML = data.pacientes.map(p => `<tr>
            <td>${p.ci}</td>
            <td><strong>${p.nombre} ${p.apellido_paterno} ${p.apellido_materno}</strong></td>
            <td>${p.telefono}</td>
            <td>${p.fecha_nacimiento ? p.fecha_nacimiento.split("T")[0] : "—"}</td>
            <td>${p.total_fichas ?? 0}</td>
            <td><button class="btn-sm btn-secondary"
                onclick="verHistorial(${p.id_paciente},'${p.nombre} ${p.apellido_paterno}','${p.ci}')">
                Ver historial</button></td>
        </tr>`).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Error al cargar</td></tr>`; }
}

async function verHistorial(idPaciente, nombre, ci) {
    document.getElementById("historialNombre").textContent = "Historial: " + nombre;
    document.getElementById("historialCI").textContent     = "CI: " + ci;
    abrirModal("modalHistorialPaciente");
    const tbody = document.getElementById("bodyHistorial");
    tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/paciente/${idPaciente}/historial`, { headers: authHeaders() })).json();
        if (!data.success || !data.historial.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Sin fichas</td></tr>`; return;
        }
        tbody.innerHTML = data.historial.map(h => `<tr>
            <td>${h.fecha}</td><td>${h.especialidad}</td><td>${h.medico || "—"}</td>
            <td><span class="pill ${h.estado === "completada" ? "pill-ok" : "pill-pendiente"}">${h.estado}</span></td>
        </tr>`).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Error</td></tr>`; }
}

// ══════════════════════════════════════════════════════════════
// FICHAS
// ══════════════════════════════════════════════════════════════
async function cargarFichas() {
    const tbody     = document.getElementById("bodyFichas");
    const espFiltro = document.getElementById("filtroEspecialidad")?.value || "";
    const estFiltro = document.getElementById("filtroEstado")?.value       || "";
    tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Cargando...</td></tr>`;
    try {
        const params = new URLSearchParams({ fecha: new Date().toISOString().split("T")[0] });
        if (espFiltro) params.append("especialidad", espFiltro);
        if (estFiltro) params.append("estado", estFiltro);
        const data = await (await fetch(`${API}/admin/fichas?${params}`, { headers: authHeaders() })).json();
        const sel  = document.getElementById("filtroEspecialidad");
        if (sel && sel.options.length <= 1 && data.especialidades) {
            data.especialidades.forEach(e => {
                const opt = document.createElement("option");
                opt.value = e.id_especialidad; opt.textContent = e.nombre; sel.appendChild(opt);
            });
        }
        if (!data.success || !data.fichas.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-loading">No hay fichas para hoy</td></tr>`; return;
        }
        tbody.innerHTML = data.fichas.map(f => `<tr>
            <td><strong>#${f.numero_turno}</strong></td>
            <td>${f.paciente}</td><td>${f.especialidad}</td><td>${f.medico || "—"}</td>
            <td><span class="pill ${f.estado === "completada" ? "pill-ok" : f.estado === "cancelada" ? "pill-inactivo" : "pill-pendiente"}">${f.estado}</span></td>
            <td>${f.estado === "pendiente" ? `<button class="btn-sm btn-danger" onclick="cancelarFicha(${f.id_ficha})">Cancelar</button>` : "—"}</td>
        </tr>`).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Error al cargar</td></tr>`; }
}

async function cancelarFicha(id) {
    confirmar("¿Cancelar esta ficha?", "Esta acción no se puede deshacer.", async () => {
        try {
            const data = await (await fetch(`${API}/admin/ficha/${id}/cancelar`, { method: "PUT", headers: authHeaders() })).json();
            if (data.success) { mostrarToast("Ficha cancelada", "ok"); cargarFichas(); }
            else mostrarToast(data.message || "Error", "error");
        } catch(e) { mostrarToast("Error de conexión", "error"); }
    });
}

// ══════════════════════════════════════════════════════════════
// ESPECIALIDADES
// ══════════════════════════════════════════════════════════════
async function cargarEspecialidades() {
    const tbody = document.getElementById("bodyEspecialidades");
    tbody.innerHTML = `<tr><td colspan="8" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/especialidades`, { headers: authHeaders() })).json();
        if (!data.success || !data.especialidades.length) {
            tbody.innerHTML = `<tr><td colspan="8" class="table-loading">No hay especialidades — crea la primera con "+ Nueva Especialidad"</td></tr>`; return;
        }
        tbody.innerHTML = data.especialidades.map(e => {
            const disp    = (e.cantidad_maxima ?? 0) - (e.cantidad_reservada ?? 0);
            const cupoCls = disp <= 0 ? "pill-alerta" : disp <= 3 ? "pill-pendiente" : "pill-ok";
            const activa  = !e.estado || e.estado === "activa";
            const estPill = activa ? `<span class="pill pill-activo">Activa</span>` : `<span class="pill pill-inactivo">Inactiva</span>`;
            const btnEstado = activa
                ? `<button class="btn-sm btn-danger" onclick="cambiarEstadoEspecialidad(${e.id_especialidad},'inactiva','${e.nombre.replace(/'/g,"\\'")}')">⏸ Desactivar</button>`
                : `<button class="btn-sm btn-success" onclick="cambiarEstadoEspecialidad(${e.id_especialidad},'activa','${e.nombre.replace(/'/g,"\\'")}')">▶ Activar</button>`;
            return `<tr style="${!activa ? 'opacity:0.6' : ''}">
                <td><strong>${e.nombre}</strong></td>
                <td style="max-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${e.descripcion || ''}">${e.descripcion || "—"}</td>
                <td>${e.total_medicos ?? 0}</td>
                <td><div style="display:flex;align-items:center;gap:6px">
                    <strong>${e.cupo_referencial ?? "—"}</strong>
                    <button class="btn-sm btn-secondary" style="padding:3px 7px"
                        onclick="abrirModalCupo(${e.id_especialidad},'${e.nombre.replace(/'/g,"\\'")}',${e.cupo_referencial ?? 0})">✏️</button>
                </div></td>
                <td>${e.cantidad_reservada ?? 0}</td>
                <td><span class="pill ${cupoCls}">${disp <= 0 ? "Lleno" : disp}</span></td>
                <td>${estPill}</td>
                <td style="display:flex;gap:4px;flex-wrap:wrap">
                    <button class="btn-sm btn-secondary" onclick="editarEspecialidad(${e.id_especialidad},'${e.nombre.replace(/'/g,"\\'")}','${(e.descripcion||'').replace(/'/g,"\\'")}')">✏️ Editar</button>
                    ${btnEstado}
                    <button class="btn-sm btn-danger" onclick="eliminarEspecialidad(${e.id_especialidad},'${e.nombre.replace(/'/g,"\\'")}')">🗑</button>
                </td>
            </tr>`;
        }).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="8" class="table-loading">Error al cargar</td></tr>`; }
}

function abrirModalEspecialidad() {
    document.getElementById("espId").value = "";
    document.getElementById("espNombre").value = "";
    document.getElementById("espDescripcion").value = "";
    document.getElementById("msgEspecialidad").textContent = "";
    document.getElementById("tituloModalEsp").textContent  = "Nueva Especialidad";
    document.getElementById("btnGuardarEsp").textContent   = "Crear Especialidad";
    abrirModal("modalEspecialidad");
}

function editarEspecialidad(id, nombre, descripcion) {
    document.getElementById("espId").value = id;
    document.getElementById("espNombre").value = nombre;
    document.getElementById("espDescripcion").value = descripcion;
    document.getElementById("msgEspecialidad").textContent = "";
    document.getElementById("tituloModalEsp").textContent  = "Editar Especialidad";
    document.getElementById("btnGuardarEsp").textContent   = "Guardar Cambios";
    abrirModal("modalEspecialidad");
}

async function guardarEspecialidad() {
    const id          = document.getElementById("espId").value.trim();
    const nombre      = document.getElementById("espNombre").value.trim();
    const descripcion = document.getElementById("espDescripcion").value.trim();
    const msg         = document.getElementById("msgEspecialidad");
    msg.textContent   = "";
    if (!nombre)      { msg.textContent = "El nombre es obligatorio.";      return; }
    if (!descripcion) { msg.textContent = "La descripción es obligatoria."; return; }
    const url    = id ? `${API}/admin/especialidad/${id}` : `${API}/admin/especialidad`;
    const method = id ? "PUT" : "POST";
    try {
        const data = await (await fetch(url, { method, headers: authHeaders(), body: JSON.stringify({ nombre, descripcion }) })).json();
        if (data.success) { cerrarModal("modalEspecialidad"); mostrarToast(data.message, "ok"); cargarEspecialidades(); cargarEspecialidadesResumen(); }
        else msg.textContent = data.message || "Error al guardar.";
    } catch(e) { msg.textContent = "Error de conexión."; }
}

async function cambiarEstadoEspecialidad(id, nuevoEstado, nombre) {
    const accion = nuevoEstado === "activa" ? "Activar" : "Desactivar";
    confirmar(`¿${accion} "${nombre}"?`,
        nuevoEstado === "inactiva" ? "Los médicos no podrán solicitarla." : "Volverá a estar disponible.",
        async () => {
            try {
                const data = await (await fetch(`${API}/admin/especialidad/${id}/estado`,
                    { method: "PUT", headers: authHeaders(), body: JSON.stringify({ estado: nuevoEstado }) })).json();
                if (data.success) { mostrarToast(data.message, "ok"); cargarEspecialidades(); cargarEspecialidadesResumen(); }
                else mostrarToast(data.message || "Error", "error");
            } catch(e) { mostrarToast("Error de conexión", "error"); }
        });
}

async function eliminarEspecialidad(id, nombre) {
    confirmar(`¿Eliminar "${nombre}"?`, "Solo si no tiene médicos ni fichas. Si tiene historial, desactívala.",
        async () => {
            try {
                const data = await (await fetch(`${API}/admin/especialidad/${id}`, { method: "DELETE", headers: authHeaders() })).json();
                if (data.success) { mostrarToast(data.message, "ok"); cargarEspecialidades(); cargarEspecialidadesResumen(); }
                else mostrarToast(data.message, "warning");
            } catch(e) { mostrarToast("Error de conexión", "error"); }
        });
}

// CUPOS
function abrirModalCupo(id, nombre, cupoActual) {
    document.getElementById("cupoEspId").value           = id;
    document.getElementById("cupoEspNombre").textContent = nombre;
    document.getElementById("cupoValor").value           = cupoActual || "";
    document.getElementById("msgCupo").textContent       = "";
    abrirModal("modalCupo");
}

async function guardarCupo() {
    const id   = document.getElementById("cupoEspId").value;
    const cupo = parseInt(document.getElementById("cupoValor").value);
    const msg  = document.getElementById("msgCupo");
    msg.textContent = "";
    if (!cupo || cupo < 1)  { msg.textContent = "El cupo debe ser al menos 1.";     return; }
    if (cupo > 200)          { msg.textContent = "El cupo máximo permitido es 200."; return; }
    try {
        const data = await (await fetch(`${API}/admin/especialidad/${id}/cupo`,
            { method: "PUT", headers: authHeaders(), body: JSON.stringify({ cupo_diario: cupo }) })).json();
        if (data.success) { cerrarModal("modalCupo"); mostrarToast(data.message, "ok"); cargarEspecialidades(); cargarEspecialidadesResumen(); }
        else msg.textContent = data.message || "Error al guardar.";
    } catch(e) { msg.textContent = "Error de conexión."; }
}

async function generarCuposHoy() {
    const btn = document.getElementById("btnGenerarCupos");
    if (btn) { btn.textContent = "⏳ Generando..."; btn.disabled = true; }
    try {
        const data = await (await fetch(`${API}/admin/generar_cupos`, { method: "POST", headers: authHeaders() })).json();
        mostrarToast(data.message || "Cupos generados", data.success ? "ok" : "error");
        if (data.success) { cargarEspecialidades(); cargarEspecialidadesResumen(); }
    } catch(e) { mostrarToast("Error de conexión", "error"); }
    finally { if (btn) { btn.textContent = "🔄 Generar cupos de hoy"; btn.disabled = false; } }
}

// ══════════════════════════════════════════════════════════════
// BLOQUEADOS
// ══════════════════════════════════════════════════════════════
async function cargarBloqueados() {
    const tbody = document.getElementById("tablaBloqueados");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Cargando...</td></tr>`;
    try {
        const res = await fetch(`${API}/admin/bloqueados`, { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || `Error HTTP ${res.status}`);
        }
        const bloqueados = Array.isArray(data.bloqueados) ? data.bloqueados : [];
        const badge = document.getElementById("badgeBloqueados");
        if (!bloqueados.length) {
            tbody.innerHTML = `<tr><td colspan="5" class="table-loading">No hay usuarios bloqueados.</td></tr>`;
            if (badge) badge.textContent = "";
            return;
        }

        if (badge) badge.textContent = bloqueados.length;
        const escapar = valor => String(valor ?? "").replace(/[&<>"']/g, caracter => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[caracter]);
        const roles = {
            medico: "Médico",
            admin: "Admin",
            paciente: "Paciente",
            superadmin: "Superadmin"
        };
        tbody.innerHTML = bloqueados.map(usuario => {
            const esTemporal = Boolean(usuario.bloqueado_hasta);
            const rol = roles[usuario.rol] || usuario.rol || "—";
            const fechaBloqueo = usuario.fecha_bloqueo
                ? new Date(usuario.fecha_bloqueo).toLocaleString("es-PY")
                : "—";
            const desbloqueo = esTemporal
                ? `<span class="pill pill-pendiente">Auto: ${escapar(new Date(usuario.bloqueado_hasta).toLocaleString("es-PY"))}</span>`
                : `<span class="pill pill-alerta">Manual</span>`;
            const accion = esTemporal
                ? `<span style="color:var(--text-muted);font-size:0.8rem">Auto en breve</span>`
                : `<button type="button" class="btn-sm btn-primary" data-desbloquear
                           data-id="${Number(usuario.id_usuario)}"
                           data-email="${escapar(usuario.email)}">🔓 Desbloquear</button>`;
            return `<tr>
                <td>${escapar(usuario.email || "—")}</td>
                <td><span class="pill pill-inactivo">${escapar(rol)}</span></td>
                <td>${escapar(usuario.intentos_fallidos ?? 0)}</td>
                <td>${escapar(fechaBloqueo)}<br>${desbloqueo}</td>
                <td>${accion}</td>
            </tr>`;
        }).join("");

        tbody.querySelectorAll("[data-desbloquear]").forEach(button => {
            button.addEventListener("click", () => {
                desbloquearUsuario(Number(button.dataset.id), button.dataset.email || "");
            });
        });
    } catch (e) {
        console.error("[Bloqueados]", e);
        tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Error al cargar bloqueados.</td></tr>`;
    }
}

async function desbloquearUsuario(id, email) {
    if (!Number.isInteger(id) || id <= 0) return;
    if (!confirm(`¿Desbloquear al usuario ${email}?`)) return;
    try {
        const res = await fetch(`${API}/admin/desbloquear/${id}`, {
            method: "POST",
            headers: authHeaders()
        });
        const data = await res.json();
        mostrarToast(
            data.message || (data.success ? "Usuario desbloqueado." : "Error al desbloquear."),
            data.success ? "ok" : "error"
        );
        if (data.success) await cargarBloqueados();
    } catch (e) {
        console.error("[Desbloquear usuario]", e);
        mostrarToast("Error al desbloquear.", "error");
    }
}

// ══════════════════════════════════════════════════════════════
// AUDITORÍA
// ══════════════════════════════════════════════════════════════
async function cargarAuditoria() {
    const tbody = document.getElementById("bodyAuditoria");
    tbody.innerHTML = `<tr><td colspan="3" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/admin/auditoria?limit=100`, { headers: authHeaders() })).json();
        if (!data.success || !data.logs.length) {
            tbody.innerHTML = `<tr><td colspan="3" class="table-loading">Sin registros</td></tr>`; return;
        }
        tbody.innerHTML = data.logs.map(l => `<tr>
            <td>${l.email || "—"}</td><td>${l.accion}</td>
            <td>${l.fecha ? new Date(l.fecha).toLocaleString("es-ES") : "—"}</td>
        </tr>`).join("");
    } catch(e) { tbody.innerHTML = `<tr><td colspan="3" class="table-loading">Error al cargar</td></tr>`; }
}

// ══════════════════════════════════════════════════════════════
// UTILIDADES
// ══════════════════════════════════════════════════════════════
function abrirModal(id)  { document.getElementById(id)?.classList.add("open"); }
function cerrarModal(id) { document.getElementById(id)?.classList.remove("open"); }

function confirmar(titulo, msg, callback) {
    document.getElementById("confirmTitle").textContent = titulo;
    document.getElementById("confirmMsg").textContent   = msg;
    document.getElementById("confirmBtn").onclick = () => { cerrarModal("modalConfirm"); callback(); };
    abrirModal("modalConfirm");
}

function mostrarToast(msg, tipo = "ok") {
    const t = document.getElementById("toast");
    t.textContent = msg; t.className = `toast toast-${tipo} show`;
    setTimeout(() => t.classList.remove("show"), 3500);
}

function filtrarTabla(input, tablaId) {
    const q = input.value.toLowerCase();
    document.querySelectorAll(`#${tablaId} tbody tr`).forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? "" : "none";
    });
}

function toggleEye(inputId, btn) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    inp.type = inp.type === "password" ? "text" : "password";
    btn.textContent = inp.type === "password" ? "👁" : "🙈";
}

function medirSeguridad(val, barId, labelId) {
    const bar   = document.getElementById(barId)?.querySelector(".strength-fill");
    const label = document.getElementById(labelId);
    if (!bar || !label) return;
    let score = 0;
    if (val.length >= 8)           score++;
    if (/[A-Z]/.test(val))         score++;
    if (/[0-9]/.test(val))         score++;
    if (/[^A-Za-z0-9]/.test(val))  score++;
    const niveles = ["","Débil","Media","Fuerte","Muy fuerte"];
    const clsL    = ["","l1","l2","l3","l4"];
    bar.className     = `strength-fill${score ? " level-" + score : ""}`;
    label.textContent = score ? niveles[score] : "—";
    label.className   = `strength-label ${clsL[score]}`;
}

document.addEventListener("click", e => {
    if (e.target.classList.contains("modal-overlay")) e.target.classList.remove("open");
});


// ══════════════════════════════════════════════════════════════
// HORARIOS MÉDICOS (Admin)
// ══════════════════════════════════════════════════════════════
const DIAS_SEMANA_ADMIN  = ["lunes","martes","miercoles","jueves","viernes","sabado","domingo"];
const DIAS_LABEL_ADMIN   = {
    lunes:"Lunes", martes:"Martes", miercoles:"Miércoles",
    jueves:"Jueves", viernes:"Viernes", sabado:"Sábado", domingo:"Domingo"
};
// Cache global médicos con horarios
let _horariosAdminCache = [];

async function cargarHorariosMedicos() {
    document.getElementById("horariosWeekGrid").innerHTML =
        '<div class="table-loading" style="grid-column:1/-1;padding:40px;text-align:center">Cargando horarios...</div>';
    try {
        const data = await (await fetch(`${API}/admin/horarios_medicos`, { headers: authHeaders() })).json();
        if (!data.success) { mostrarToast("Error al cargar horarios", "error"); return; }
        _horariosAdminCache = data.medicos || [];
        poblarFiltroMedico(_horariosAdminCache);
        renderVistaSemanaMedicos(_horariosAdminCache);
        mostrarMedicosSinHorario(_horariosAdminCache);
    } catch(e) {
        document.getElementById("horariosWeekGrid").innerHTML =
            '<div class="table-loading" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--danger)">Error de conexión.</div>';
    }
}

function poblarFiltroMedico(medicos) {
    const sel = document.getElementById("filtroMedicoHorario");
    const val = sel.value;
    sel.innerHTML = '<option value="">Todos los médicos</option>' +
        medicos.map(m =>
            `<option value="${m.id_medico}">${m.nombre} ${m.apellido_paterno}</option>`
        ).join("");
    if (val) sel.value = val;
}

function filtrarHorariosPorMedico() {
    const idStr = document.getElementById("filtroMedicoHorario").value;
    const lista = idStr
        ? _horariosAdminCache.filter(m => String(m.id_medico) === idStr)
        : _horariosAdminCache;
    renderVistaSemanaMedicos(lista);
    mostrarMedicosSinHorario(lista);
}

function renderVistaSemanaMedicos(medicos) {
    const grid = document.getElementById("horariosWeekGrid");

    if (!medicos.length) {
        grid.innerHTML = '<div class="table-loading" style="grid-column:1/-1;padding:40px;text-align:center">Sin médicos activos.</div>';
        return;
    }

    // Build map: dia -> list of slots
    const horariosPorDia = {};
    DIAS_SEMANA_ADMIN.forEach(d => { horariosPorDia[d] = []; });

    medicos.forEach(m => {
        const nombre = `Dr. ${m.nombre} ${m.apellido_paterno}`;
        const esp = m.especialidades || "Sin especialidad";
        (m.horarios || []).forEach(h => {
            horariosPorDia[h.dia_semana]?.push({
                ...h,
                nombre,
                esp:             h.esp_nombre || esp,
                id_especialidad: h.id_especialidad || 0,
                id_medico:       m.id_medico,
                agendas:         m.agendas || []
            });
        });
    });

    // Calcular el próximo lunes (semana futura)
    const hoy = new Date();
    const DIA_IDX = {lunes:0,martes:1,miercoles:2,jueves:3,viernes:4,sabado:5,domingo:6};
    const fmtFecha = d => `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}`;
    const toISO    = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; // fecha LOCAL

    // Próximo lunes (si hoy es lunes, empieza el lunes de la semana siguiente)
    const diaSemanaHoy = hoy.getDay(); // 0=dom,1=lun...
    const diasHastaLunes = diaSemanaHoy === 0 ? 1 : (8 - diaSemanaHoy) % 7 || 7;
    const proximoLunes = new Date(hoy);
    proximoLunes.setDate(hoy.getDate() + diasHastaLunes);

    // Generar 3 semanas de HTML
    const NUM_SEMANAS = 3;
    let html = "";

    for (let semana = 0; semana < NUM_SEMANAS; semana++) {
        const lunesSemana = new Date(proximoLunes);
        lunesSemana.setDate(proximoLunes.getDate() + semana * 7);

        // Encabezado de semana
        const lunesLabel   = fmtFecha(lunesSemana);
        const domingoSem   = new Date(lunesSemana); domingoSem.setDate(lunesSemana.getDate() + 6);
        const domingoLabel = fmtFecha(domingoSem);
        html += `<div class="semana-header">Semana ${semana + 1} &nbsp;·&nbsp; ${lunesLabel} – ${domingoLabel}</div>`;

        // 7 columnas: lunes a domingo
        html += `<div class="semana-grid">`;

        DIAS_SEMANA_ADMIN.forEach(dia => {
            const slots   = horariosPorDia[dia];
            const fechaDia = new Date(lunesSemana);
            fechaDia.setDate(lunesSemana.getDate() + DIA_IDX[dia]);
            const fechaStr = fmtFecha(fechaDia);
            const esFecha  = fechaDia.toDateString() === hoy.toDateString();

            const slotHtml = slots.length
                ? slots.map(s => {
                    const isoDia    = toISO(fechaDia);
                    const turnoSlot = parseInt(s.hora_inicio, 10) < 13 ? "mañana" : "tarde";
                    const ag = (s.agendas || []).find(a => a.fecha === isoDia && a.turno === turnoSlot);
                    const publicada = !!ag && ag.estado === "aprobada";
                    let badge;
                    if (publicada) {
                        badge = `<span class="horario-badge-publicado">✅ Publicado · ${ag.cupos_aprobados} cupos</span>`;
                    } else if (ag && ag.estado === "pendiente") {
                        badge = `<span class="horario-badge-sin-agenda">⏳ Por aprobar · ${ag.cupos_solicitados} cupos</span>`;
                    } else if (ag && ag.estado === "revision") {
                        badge = `<span class="horario-badge-sin-agenda">🔁 En revisión</span>`;
                    } else {
                        badge = `<span class="horario-badge-sin-agenda">📋 Sin publicar</span>`;
                    }
                    const cardCls = publicada ? "horario-slot horario-slot-ok" : "horario-slot horario-slot-pendiente";
                    return `
                    <div class="${cardCls}" data-id="${s.id_horario}">
                        <div class="slot-top-row">
                            <span class="horario-slot-medico">${s.nombre}</span>
                            ${badge}
                        </div>
                        <div class="horario-slot-esp">🏷 ${s.esp}</div>
                        <div class="horario-slot-time">🕐 ${s.hora_inicio} – ${s.hora_fin}</div>
                        <div class="horario-slot-actions">
                            <button class="btn-xs btn-asignar" title="Asignar cupos"
                                onclick="abrirModalCuposAdmin(${s.id_medico}, '${toISO(fechaDia)}', '${s.hora_inicio}', '${s.hora_fin}', ${s.id_especialidad || 0}, '${s.esp}', '${s.nombre}')">
                                📋 Cupos
                            </button>
                            <button class="btn-xs btn-icon" title="Editar horario"
                                onclick="editarHorarioAdmin(${s.id_horario}, ${s.id_medico}, '${dia}', '${s.hora_inicio}', '${s.hora_fin}')">
                                ✏️
                            </button>
                            <button class="btn-xs btn-icon btn-icon-danger" title="Eliminar horario"
                                onclick="eliminarHorarioAdmin(${s.id_horario}, '${s.nombre}', '${dia}')">
                                🗑️
                            </button>
                        </div>
                    </div>`;
                }).join("")
                : `<div class="horario-slot-vacio">Sin horario</div>`;

            html += `
            <div class="horario-col${esFecha ? ' horario-col-hoy' : ''}">
                <div class="horario-col-header${esFecha ? ' horario-col-header-hoy' : ''}">
                    <span class="horario-col-dia">${DIAS_LABEL_ADMIN[dia]}</span>
                    <span class="horario-col-fecha">${fechaStr}</span>
                </div>
                <div class="horario-col-body">${slotHtml}</div>
            </div>`;
        });

        html += `</div>`; // end semana-grid
    }

    grid.innerHTML = html;
}

function mostrarMedicosSinHorario(medicos) {
    const sinHorario = medicos.filter(m => !m.horarios || m.horarios.length === 0);
    const wrap  = document.getElementById("medicosSinHorario");
    const lista = document.getElementById("listaSinHorario");
    if (!sinHorario.length) { wrap.style.display = "none"; return; }
    wrap.style.display = "block";
    lista.innerHTML = sinHorario.map(m =>
        `<span class="medico-sin-horario-chip" onclick="abrirModalAsignarHorario(${m.id_medico})">
            ${m.nombre} ${m.apellido_paterno}
            <span style="font-size:0.65rem;margin-left:4px;opacity:.7">+ Asignar</span>
        </span>`
    ).join("");
}

// ── Modal asignar horario ──────────────────────────────────
function abrirModalAsignarHorario(idMedico = null) {
    // Reset form
    document.getElementById("horarioAdminId").value      = "";
    document.getElementById("horarioAdminMedicoId").value = "";
    document.getElementById("horarioAdminDia").value     = "";
    document.getElementById("horarioAdminInicio").value  = "";
    document.getElementById("horarioAdminFin").value     = "";
    document.getElementById("msgHorarioAdmin").textContent = "";
    document.getElementById("tituloModalHorarioAdmin").textContent = "Asignar Horario";
    document.getElementById("campoMedicoHorario").style.display = "block";
    document.getElementById("horarioAdminDia").disabled = false;

    // Populate medico select
    const sel = document.getElementById("horarioAdminMedicoSelect");
    sel.innerHTML = '<option value="">Seleccionar médico...</option>' +
        _horariosAdminCache.map(m =>
            `<option value="${m.id_medico}">${m.nombre} ${m.apellido_paterno}</option>`
        ).join("");
    if (idMedico) sel.value = idMedico;

    abrirModal("modalAsignarHorario");
}

function editarHorarioAdmin(idHorario, idMedico, dia, inicio, fin) {
    document.getElementById("horarioAdminId").value       = idHorario;
    document.getElementById("horarioAdminMedicoId").value = idMedico;
    document.getElementById("horarioAdminDia").value      = dia;
    document.getElementById("horarioAdminInicio").value   = inicio;
    document.getElementById("horarioAdminFin").value      = fin;
    document.getElementById("msgHorarioAdmin").textContent = "";
    document.getElementById("tituloModalHorarioAdmin").textContent = `Editar Horario — ${DIAS_LABEL_ADMIN[dia]}`;
    document.getElementById("campoMedicoHorario").style.display = "none";
    document.getElementById("horarioAdminDia").disabled = true;
    abrirModal("modalAsignarHorario");
}

async function guardarHorarioAdmin() {
    const id      = document.getElementById("horarioAdminId").value;
    const medicoId = id
        ? document.getElementById("horarioAdminMedicoId").value
        : document.getElementById("horarioAdminMedicoSelect").value;
    const dia     = document.getElementById("horarioAdminDia").value;
    const inicio  = document.getElementById("horarioAdminInicio").value;
    const fin     = document.getElementById("horarioAdminFin").value;
    const msg     = document.getElementById("msgHorarioAdmin");
    msg.textContent = "";

    if (!medicoId) { msg.textContent = "Selecciona un médico."; return; }
    if (!dia)      { msg.textContent = "Selecciona un día."; return; }
    if (!inicio)   { msg.textContent = "Indica la hora de inicio."; return; }
    if (!fin)      { msg.textContent = "Indica la hora de fin."; return; }
    if (inicio >= fin) { msg.textContent = "La hora de inicio debe ser anterior a la de fin."; return; }

    // Check min 30 min
    const [h1,m1] = inicio.split(":").map(Number);
    const [h2,m2] = fin.split(":").map(Number);
    if ((h2*60+m2) - (h1*60+m1) < 30) { msg.textContent = "El horario debe ser de al menos 30 minutos."; return; }

    const btn = document.getElementById("btnGuardarHorarioAdmin");
    btn.disabled = true;
    try {
        let url, method, body;
        if (id) {
            url    = `${API}/admin/horario/${id}`;
            method = "PUT";
            body   = JSON.stringify({ hora_inicio: inicio, hora_fin: fin });
        } else {
            url    = `${API}/admin/medico/${medicoId}/horario`;
            method = "POST";
            body   = JSON.stringify({ dia_semana: dia, hora_inicio: inicio, hora_fin: fin });
        }
        const data = await (await fetch(url, { method, headers: authHeaders(), body })).json();
        if (data.success) {
            cerrarModal("modalAsignarHorario");
            mostrarToast("✓ Horario guardado", "ok");
            await cargarHorariosMedicos();
        } else {
            msg.textContent = data.message || "Error al guardar.";
        }
    } catch(e) {
        msg.textContent = "Error de conexión.";
    } finally {
        btn.disabled = false;
    }
}

async function eliminarHorarioAdmin(idHorario, nombreMedico, dia) {
    confirmar(
        `¿Eliminar horario del ${DIAS_LABEL_ADMIN[dia] || dia}?`,
        `Se eliminará el horario de ${nombreMedico} para ese día.`,
        async () => {
            try {
                const data = await (await fetch(`${API}/admin/horario/${idHorario}`,
                    { method: "DELETE", headers: authHeaders() })).json();
                if (data.success) {
                    mostrarToast("Horario eliminado", "ok");
                    await cargarHorariosMedicos();
                } else {
                    mostrarToast(data.message || "Error", "error");
                }
            } catch(e) { mostrarToast("Error de conexión", "error"); }
        }
    );
}

// ── Modal crear agenda desde horario ──────────────────────────
let _agendaAdminHorarios = []; // horarios del médico seleccionado para agenda

// ══════════════════════════════════════════════════════════════
// Abre el modal de cupos directo desde la vista semana calendario
// La fecha, especialidad, horario ya vienen fijos del slot
// ══════════════════════════════════════════════════════════════
async function abrirModalCuposAdmin(idMedico, fechaISO, inicio, fin, idEspecialidad, espNombre, nombreMedico) {
    document.getElementById("agendaAdminMedicoId").value = idMedico;
    document.getElementById("agendaAdminFecha").value    = fechaISO;
    document.getElementById("agendaAdminInicio").value   = inicio;
    document.getElementById("agendaAdminFin").value      = fin;
    document.getElementById("agendaAdminCupos").value    = "";
    document.getElementById("msgCrearAgendaAdmin").textContent = "";

    // Auto-turno
    const h = parseInt(inicio.split(":")[0], 10);
    document.getElementById("agendaAdminTurno").value = h < 13 ? "mañana" : "tarde";

    // Fecha mostrada como DD/MM/YYYY
    const [yy, mm, dd] = fechaISO.split("-");
    const fechaLabel = `${dd}/${mm}/${yy}`;

    // Título del modal
    document.getElementById("subtituloCrearAgendaAdmin").textContent =
        `Dr. ${nombreMedico} — ${fechaLabel} · ${inicio}–${fin}`;

    // Poner la especialidad fija si viene del contrato
    const sel = document.getElementById("agendaAdminEspecialidad");
    if (idEspecialidad) {
        // Cargar opciones y seleccionar la correcta
        await cargarEspecialidadesMedico(idMedico);
        // Si la opcion existe, seleccionarla; si no, agregar
        let found = false;
        for (const opt of sel.options) {
            if (Number(opt.value) === Number(idEspecialidad)) {
                sel.value = idEspecialidad;
                found = true;
                break;
            }
        }
        if (!found) {
            const opt = document.createElement("option");
            opt.value = idEspecialidad;
            opt.textContent = espNombre;
            sel.appendChild(opt);
            sel.value = idEspecialidad;
        }
        sel.disabled = true;   // no editable, ya fijo por contrato
    } else {
        await cargarEspecialidadesMedico(idMedico);
        sel.disabled = false;
    }

    // Campo fecha: mostrar como texto, no editable
    const fechaInput = document.getElementById("agendaAdminFecha");
    fechaInput.type     = "text";
    fechaInput.value    = fechaLabel;
    fechaInput.readOnly = true;
    fechaInput.style.background = "#f0f0f0";
    fechaInput.style.color      = "#555";

    document.getElementById("hintFechaAgendaAdmin").textContent =
        "Fecha fijada automáticamente desde el calendario.";

    // Cambiar título y botón para modo calendario
    const tit = document.getElementById("tituloCrearAgendaAdmin");
    const btn = document.getElementById("btnCrearAgendaAdmin");
    if (tit) tit.textContent = "Asignar Cupos";
    if (btn) btn.textContent = "Asignar Cupos";

    abrirModal("modalCrearAgendaAdmin");
}

async function abrirModalCrearAgendaAdmin(idMedico, dia, inicio, fin) {
    // Versión manual (sin fecha fija) — para uso futuro
    document.getElementById("agendaAdminMedicoId").value = idMedico;
    document.getElementById("agendaAdminDia").value      = dia;
    document.getElementById("agendaAdminFecha").value    = "";
    document.getElementById("agendaAdminInicio").value   = inicio;
    document.getElementById("agendaAdminFin").value      = fin;
    document.getElementById("agendaAdminTurno").value    = "";
    document.getElementById("agendaAdminCupos").value    = "";
    document.getElementById("msgCrearAgendaAdmin").textContent = "";

    // Restaurar fecha como date input
    const fechaInput = document.getElementById("agendaAdminFecha");
    fechaInput.type     = "date";
    fechaInput.readOnly = false;
    fechaInput.style.background = "";
    fechaInput.style.color      = "";

    document.getElementById("hintFechaAgendaAdmin").textContent =
        `Solo se habilitarán los ${DIAS_LABEL_ADMIN[dia] || dia}s`;

    const h = parseInt(inicio.split(":")[0], 10);
    document.getElementById("agendaAdminTurno").value = h < 13 ? "mañana" : "tarde";

    const hoy = new Date();
    const mapDia = { lunes:1, martes:2, miercoles:3, jueves:4, viernes:5, sabado:6, domingo:0 };
    const diaNum = mapDia[dia];
    let next = new Date(hoy);
    next.setDate(next.getDate() + 1);
    while (next.getDay() !== diaNum) next.setDate(next.getDate() + 1);
    const minDate = next.toISOString().slice(0,10);
    const maxDate = new Date(hoy.getTime() + 60*86400000).toISOString().slice(0,10);
    fechaInput.min   = minDate;
    fechaInput.max   = maxDate;
    fechaInput.value = minDate;
    onFechaAgendaAdminChange();

    const medico = _horariosAdminCache.find(m => m.id_medico === idMedico);
    const nombreMedico = medico ? `${medico.nombre} ${medico.apellido_paterno}` : `Médico ${idMedico}`;
    document.getElementById("subtituloCrearAgendaAdmin").textContent =
        `Dr. ${nombreMedico} — ${DIAS_LABEL_ADMIN[dia]} ${inicio}–${fin}`;

    const sel = document.getElementById("agendaAdminEspecialidad");
    sel.disabled = false;
    await cargarEspecialidadesMedico(idMedico);
    // Restaurar título y botón para modo manual
    const tit2 = document.getElementById("tituloCrearAgendaAdmin");
    const btn2 = document.getElementById("btnCrearAgendaAdmin");
    if (tit2) tit2.textContent = "Crear Agenda";
    if (btn2) btn2.textContent = "Crear Agenda";
    abrirModal("modalCrearAgendaAdmin");
}

async function cargarEspecialidadesMedico(idMedico) {
    const sel = document.getElementById("agendaAdminEspecialidad");
    sel.innerHTML = '<option value="">Cargando...</option>';
    try {
        const data = await (await fetch(`${API}/admin/medico/${idMedico}/detalle`,
            { headers: authHeaders() })).json();
        if (!data.success) { sel.innerHTML = '<option value="">Error</option>'; return; }
        // Parse specialties from medico.especialidades string (comma-separated)
        // Better: fetch direct from cache
        const med = _horariosAdminCache.find(m => m.id_medico === idMedico);
        // Fetch actual especialidades with IDs
        const eData = await (await fetch(`${API}/admin/especialidades`, { headers: authHeaders() })).json();
        if (!eData.success) { sel.innerHTML = '<option value="">Error</option>'; return; }
        const espNombres = (data.medico?.especialidades || "").split(", ").map(s => s.trim()).filter(Boolean);
        const opts = eData.especialidades.filter(e => espNombres.includes(e.nombre));
        sel.innerHTML = '<option value="">Seleccionar especialidad...</option>' +
            opts.map(e => `<option value="${e.id_especialidad}">${e.nombre}</option>`).join("");
    } catch(e) {
        sel.innerHTML = '<option value="">Error de conexión</option>';
    }
}

function onFechaAgendaAdminChange() {
    const fechaStr = document.getElementById("agendaAdminFecha").value;
    const dia      = document.getElementById("agendaAdminDia").value;
    const msg      = document.getElementById("msgCrearAgendaAdmin");
    if (!fechaStr) return;
    const mapDia = { lunes:1, martes:2, miercoles:3, jueves:4, viernes:5, sabado:6, domingo:0 };
    const [y,m,d] = fechaStr.split("-").map(Number);
    const fecha   = new Date(y, m-1, d);
    if (fecha.getDay() !== mapDia[dia]) {
        msg.textContent = `⚠️ La fecha seleccionada no es ${DIAS_LABEL_ADMIN[dia] || dia}. Elige otra fecha.`;
        document.getElementById("agendaAdminFecha").value = "";
    } else {
        msg.textContent = "";
    }
}

async function guardarAgendaAdmin() {
    const idMedico      = Number(document.getElementById("agendaAdminMedicoId").value);
    const idEsp         = Number(document.getElementById("agendaAdminEspecialidad").value);
    const fechaRaw      = document.getElementById("agendaAdminFecha").value;
    const turno         = document.getElementById("agendaAdminTurno").value;
    const horaInicio    = document.getElementById("agendaAdminInicio").value;
    const horaFin       = document.getElementById("agendaAdminFin").value;
    const cupos         = Number(document.getElementById("agendaAdminCupos").value);
    const msg           = document.getElementById("msgCrearAgendaAdmin");
    msg.textContent     = "";

    // Normalizar fecha: puede venir como DD/MM/YYYY (modo calendario) o YYYY-MM-DD (modo manual)
    let fecha = fechaRaw;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(fechaRaw)) {
        const [dd, mm, yyyy] = fechaRaw.split("/");
        fecha = `${yyyy}-${mm}-${dd}`;
    }

    if (!fecha)   { msg.textContent = "Selecciona una fecha."; return; }
    if (!idEsp)   { msg.textContent = "Selecciona la especialidad."; return; }
    if (!cupos || cupos < 1) { msg.textContent = "Indica un número de cupos válido."; return; }

    try {
        // Primero verificar si ya existe una agenda pendiente_cupos para ese slot
        const checkRes = await fetch(
            `${API}/admin/agenda_existente?id_medico=${idMedico}&id_especialidad=${idEsp}&fecha=${fecha}&turno=${turno}`,
            { headers: authHeaders() }
        ).then(r => r.json()).catch(() => ({ success: false }));

        if (checkRes.success && checkRes.agenda) {
            // Ya existe una agenda (pendiente_cupos u otra), usar cupos_directos
            const idAgenda = checkRes.agenda.id_agenda;
            const dataUpd = await (await fetch(`${API}/admin/agenda/${idAgenda}/cupos_directos`, {
                method: "PUT",
                headers: authHeaders(),
                body: JSON.stringify({ cupos: cupos })
            })).json();
            if (dataUpd.success) {
                cerrarModal("modalCrearAgendaAdmin");
                mostrarToast("✓ Cupos asignados y agenda publicada", "ok");
                cargarHorariosMedicos();
            } else {
                msg.textContent = dataUpd.message || "Error al asignar cupos.";
            }
        } else {
            // No existe agenda previa, crear nueva
            const data = await (await fetch(`${API}/admin/agenda_medico`, {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({
                    id_medico:       idMedico,
                    id_especialidad: idEsp,
                    fecha, turno,
                    hora_inicio:     horaInicio,
                    hora_fin:        horaFin,
                    cupos_aprobados: cupos
                })
            })).json();
            if (data.success) {
                cerrarModal("modalCrearAgendaAdmin");
                mostrarToast("✓ Agenda creada y publicada", "ok");
                cargarHorariosMedicos();
            } else {
                msg.textContent = data.message || "Error al crear agenda.";
            }
        }
    } catch(e) {
        msg.textContent = "Error de conexión.";
    }
}

// ══════════════════════════════════════════════════════════════
//  ALERTAS CUPOS — se dispara al iniciar sesión del admin
// ══════════════════════════════════════════════════════════════
async function dispararAlertasCuposAdmin() {
    try {
        await fetch(`${API}/admin/alertas_cupos_pendientes`, {
            method: "POST",
            headers: authHeaders()
        });
        if (typeof cargarAlertas === "function") setTimeout(cargarAlertas, 600);
    } catch(e) { /* silent */ }
}