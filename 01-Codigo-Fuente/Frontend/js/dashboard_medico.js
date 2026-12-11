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
let _medicoId   = null;
let _medicoData = null;

(function init() {
    document.getElementById("pageDate").textContent =
        new Date().toLocaleDateString("es-ES", { weekday:"long", year:"numeric", month:"long", day:"numeric" });

    try {
        const raw = sessionStorage.getItem("usuario") || localStorage.getItem("usuario");
        if (!raw) { cerrarSesion(); return; }
        const u = JSON.parse(raw);

        if (u.rol !== "medico") { cerrarSesion(); return; }

        _medicoId   = u.id_usuario;
        _medicoData = u;

        document.getElementById("userEmail").textContent  = u.email || "—";
        document.getElementById("userAvatar").textContent = (u.email || "M")[0].toUpperCase();

        if (u.perfil_completo === false || u.perfil_completo === 0) {
            mostrarOverlayCompletarPerfil(u);
            return;
        }

        cargarDashboard();
        dispararAlertasCupos();

    } catch(_) { cerrarSesion(); }
})();

// ══════════════════════════════════════════════════════════════
// UTILIDADES DE VALIDACIÓN
// ══════════════════════════════════════════════════════════════
function marcarError(inputId, mensaje) {
    const input = document.getElementById(inputId);
    if (!input) return;
    let span = input.parentElement.querySelector(".input-error-msg");
    if (!span) {
        span = document.createElement("span");
        span.className = "input-error-msg";
        span.style.cssText = "color:#e53e3e;font-size:0.75rem;display:block;margin-top:3px";
        input.parentElement.appendChild(span);
    }
    if (mensaje) {
        input.style.borderColor = "#e53e3e";
        input.style.boxShadow   = "0 0 0 2px rgba(229,62,62,0.2)";
        span.textContent = mensaje;
    } else {
        input.style.borderColor = "";
        input.style.boxShadow   = "";
        span.textContent = "";
    }
}

function limpiarErroresPaso(ids) {
    ids.forEach(id => marcarError(id, ""));
}

function soloLetras(str) {
    return /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]+$/.test(str);
}

function emailValido(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function calcularEdad(fechaStr) {
    const hoy  = new Date();
    const nac  = new Date(fechaStr);
    let edad   = hoy.getFullYear() - nac.getFullYear();
    const mes  = hoy.getMonth() - nac.getMonth();
    if (mes < 0 || (mes === 0 && hoy.getDate() < nac.getDate())) edad--;
    return edad;
}

// ══════════════════════════════════════════════════════════════
// OVERLAY COMPLETAR PERFIL — 4 PASOS
// ══════════════════════════════════════════════════════════════
let _pasoActual = 1;
const _TOTAL_PASOS = 4;

function mostrarOverlayCompletarPerfil(usuario) {
    document.addEventListener("keydown", e => { if (e.key === "Escape") e.preventDefault(); });

    const overlay = document.createElement("div");
    overlay.className = "profile-lock-overlay";
    overlay.id = "profileLockOverlay";

    overlay.innerHTML = `
    <div class="profile-lock-card">
        <div class="profile-lock-header">
            <span class="lock-icon">🔐</span>
            <h2>Completa tu perfil para continuar</h2>
            <p>Antes de usar el sistema debes completar tu información médica y establecer tu contraseña definitiva.</p>
        </div>

        <div class="profile-steps-bar" id="stepBar">
            <div class="step-bar-item active" id="stepBarItem1">
                <div class="step-bar-num">1</div>
                <span class="step-bar-label">Personal</span>
            </div>
            <div class="step-bar-item" id="stepBarItem2">
                <div class="step-bar-num">2</div>
                <span class="step-bar-label">Profesional</span>
            </div>
            <div class="step-bar-item" id="stepBarItem3">
                <div class="step-bar-num">3</div>
                <span class="step-bar-label">Especialidad</span>
            </div>
            <div class="step-bar-item" id="stepBarItem4">
                <div class="step-bar-num">4</div>
                <span class="step-bar-label">Contraseña</span>
            </div>
        </div>

        <div class="profile-lock-body">

            <!-- PASO 1 -->
            <div class="lock-step active" id="lockStep1">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group">
                        <label class="field-label">CI <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockCI"
                               placeholder="Ej: 1234567" maxlength="10"
                               oninput="this.value=this.value.replace(/\D/g,'')">
                        <span class="field-hint">Solo números, 6 a 10 dígitos</span>
                    </div>
                    <div class="field-group">
                        <label class="field-label">Teléfono <span class="field-required">*</span></label>
                        <input class="field-input" type="tel" id="lockTel"
                               placeholder="Ej: 72345678" maxlength="8"
                               oninput="this.value=this.value.replace(/\D/g,'')">
                        <span class="field-hint">7 u 8 dígitos</span>
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group">
                        <label class="field-label">Nombre <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockNombre"
                               placeholder="Tu nombre" maxlength="50">
                    </div>
                    <div class="field-group">
                        <label class="field-label">Apellido Paterno <span class="field-required">*</span></label>
                        <input class="field-input" type="text" id="lockApPat"
                               placeholder="Apellido paterno" maxlength="50">
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                    <div class="field-group">
                        <label class="field-label">Apellido Materno</label>
                        <input class="field-input" type="text" id="lockApMat"
                               placeholder="Apellido materno" maxlength="50">
                    </div>
                    <div class="field-group">
                        <label class="field-label">Fecha de Nacimiento <span class="field-required">*</span></label>
                        <input class="field-input" type="date" id="lockFechaNac">
                        <span class="field-hint">El médico debe tener al menos 22 años</span>
                    </div>
                </div>
                <div class="field-group">
                    <label class="field-label">Dirección <span class="field-required">*</span></label>
                    <input class="field-input" type="text" id="lockDireccion"
                           placeholder="Av. Ejemplo 123, La Paz" maxlength="150">
                </div>
            </div>

            <!-- PASO 2 -->
            <div class="lock-step" id="lockStep2">
                <div class="field-group">
                    <label class="field-label">Matrícula Profesional <span class="field-required">*</span></label>
                    <input class="field-input" type="text" id="lockMatricula"
                           placeholder="Ej: MP-12345" maxlength="20">
                    <span class="field-hint">Formato: letras, números y guiones (ej. MP-12345)</span>
                </div>
                <div class="field-group">
                    <label class="field-label">Email de Contacto <span class="field-required">*</span></label>
                    <input class="field-input" type="email" id="lockEmailContacto"
                           placeholder="contacto@gmail.com">
                    <span class="field-hint">Debe ser @gmail.com</span>
                </div>
            </div>

            <!-- PASO 3 -->
            <div class="lock-step" id="lockStep3">
                <p style="font-size:0.84rem;color:var(--text-muted);margin-bottom:14px;line-height:1.6">
                    Selecciona las especialidades que ejerces. El admin revisará y aprobará tu solicitud.
                </p>
                <div class="field-group">
                    <label class="field-label">Especialidades <span class="field-required">*</span></label>
                    <div class="esp-check-list" id="espCheckList">
                        <div class="table-loading">Cargando especialidades...</div>
                    </div>
                    <span class="field-hint">Puedes seleccionar una o varias</span>
                </div>
            </div>

            <!-- PASO 4 -->
            <div class="lock-step" id="lockStep4">
                <p style="font-size:0.84rem;color:var(--text-muted);margin-bottom:16px;line-height:1.6">
                    Establece tu contraseña definitiva. Debe ser diferente a la temporal que recibiste.
                </p>
                <div class="field-group">
                    <label class="field-label">Nueva Contraseña <span class="field-required">*</span></label>
                    <div class="input-eye-wrap">
                        <input class="field-input" type="password" id="lockNewPass"
                               placeholder="Mín. 8 caracteres"
                               oninput="medirSeguridad(this.value,'lockBar','lockBarLabel');marcarError('lockNewPass','')">
                        <button type="button" class="btn-eye" onclick="toggleEye('lockNewPass',this)">👁</button>
                    </div>
                    <div class="password-strength">
                        <div class="strength-bar" id="lockBar"><div class="strength-fill"></div></div>
                        <span class="strength-label" id="lockBarLabel">—</span>
                    </div>
                    <span class="field-hint">Debe tener: mínimo 8 caracteres, una mayúscula, un número y un carácter especial</span>
                </div>
                <div class="field-group">
                    <label class="field-label">Confirmar Contraseña <span class="field-required">*</span></label>
                    <div class="input-eye-wrap">
                        <input class="field-input" type="password" id="lockConfirmPass"
                               placeholder="Repite tu contraseña"
                               oninput="marcarError('lockConfirmPass','')">
                        <button type="button" class="btn-eye" onclick="toggleEye('lockConfirmPass',this)">👁</button>
                    </div>
                </div>
            </div>

        </div>

        <div class="profile-lock-footer">
            <p class="profile-lock-msg" id="lockMsg"></p>
            <div class="lock-nav">
                <button class="btn-secondary" id="lockBtnBack" onclick="lockNavegar(-1)" style="visibility:hidden">
                    ← Anterior
                </button>
                <span style="font-size:0.78rem;color:var(--text-muted);align-self:center" id="lockPasoLabel">
                    Paso 1 de 4
                </span>
                <button class="btn-primary" id="lockBtnNext" onclick="lockNavegar(1)">
                    Siguiente →
                </button>
            </div>
        </div>
    </div>`;

    document.body.appendChild(overlay);
    cargarEspCheckList();
}

function actualizarStepper(paso) {
    for (let i = 1; i <= _TOTAL_PASOS; i++) {
        const item = document.getElementById(`stepBarItem${i}`);
        if (!item) continue;
        item.classList.remove("active", "done");
        if (i < paso)  item.classList.add("done");
        if (i === paso) item.classList.add("active");
    }
    document.getElementById("lockPasoLabel").textContent = `Paso ${paso} de ${_TOTAL_PASOS}`;
    document.getElementById("lockBtnBack").style.visibility = paso > 1 ? "visible" : "hidden";
    document.getElementById("lockBtnNext").textContent =
        paso === _TOTAL_PASOS ? "Guardar y Acceder ✓" : "Siguiente →";
}

async function cargarEspCheckList() {
    const lista = document.getElementById("espCheckList");
    if (!lista) return;
    try {
        const res  = await fetch(`${API}/especialidades_activas`, { headers: authHeaders() });
        const data = await res.json();
        if (!data.success || !data.especialidades.length) {
            lista.innerHTML = `<div class="table-loading">No hay especialidades disponibles aún.</div>`;
            return;
        }
        lista.innerHTML = data.especialidades.map(e => `
            <label class="esp-check-item" id="espItem${e.id_especialidad}">
                <input type="checkbox" value="${e.id_especialidad}"
                       onchange="toggleEspItem(${e.id_especialidad})">
                <span class="esp-check-nombre">${e.nombre}</span>
                <span class="esp-check-desc">${e.descripcion || ""}</span>
            </label>
        `).join("");
    } catch(e) {
        lista.innerHTML = `<div class="table-loading">Error al cargar especialidades.</div>`;
    }
}

function toggleEspItem(id) {
    const item = document.getElementById(`espItem${id}`);
    const cb   = item?.querySelector("input[type='checkbox']");
    if (cb?.checked) item.classList.add("selected");
    else             item.classList.remove("selected");
}

async function lockNavegar(direccion) {
    const msg = document.getElementById("lockMsg");
    msg.textContent = "";

    if (direccion === 1) {
        const valido = await validarPaso(_pasoActual);
        if (!valido) return;
    }

    const nuevoPaso = _pasoActual + direccion;
    if (nuevoPaso < 1 || nuevoPaso > _TOTAL_PASOS) return;

    document.getElementById(`lockStep${_pasoActual}`).classList.remove("active");

    if (nuevoPaso === 3) cargarEspCheckList();

    _pasoActual = nuevoPaso;
    document.getElementById(`lockStep${_pasoActual}`).classList.add("active");
    actualizarStepper(_pasoActual);

    if (direccion === 1 && _pasoActual === _TOTAL_PASOS) {
        document.getElementById("lockBtnNext").onclick = () => guardarPerfilMedico();
    } else {
        document.getElementById("lockBtnNext").onclick = () => lockNavegar(1);
    }
}

async function validarPaso(paso) {
    const msg = document.getElementById("lockMsg");
    msg.textContent = "";
    let hayError = false;

    if (paso === 1) {
        const ci       = document.getElementById("lockCI").value.trim();
        const tel      = document.getElementById("lockTel").value.trim();
        const nombre   = document.getElementById("lockNombre").value.trim();
        const apPat    = document.getElementById("lockApPat").value.trim();
        const apMat    = document.getElementById("lockApMat").value.trim();
        const fechaNac = document.getElementById("lockFechaNac").value;
        const dir      = document.getElementById("lockDireccion").value.trim();

        limpiarErroresPaso(["lockCI","lockTel","lockNombre","lockApPat","lockApMat","lockFechaNac","lockDireccion"]);

        if (!ci) { marcarError("lockCI","El CI es obligatorio."); hayError=true; }
        else if (!/^\d+$/.test(ci)) { marcarError("lockCI","El CI debe contener solo números."); hayError=true; }
        else if (ci.length<6||ci.length>10) { marcarError("lockCI","El CI debe tener entre 6 y 10 dígitos."); hayError=true; }

        if (!tel) { marcarError("lockTel","El teléfono es obligatorio."); hayError=true; }
        else if (!/^\d+$/.test(tel)) { marcarError("lockTel","El teléfono debe contener solo números."); hayError=true; }
        else if (tel.length<7||tel.length>8) { marcarError("lockTel","El teléfono debe tener 7 u 8 dígitos."); hayError=true; }

        if (!nombre) { marcarError("lockNombre","El nombre es obligatorio."); hayError=true; }
        else if (!soloLetras(nombre)) { marcarError("lockNombre","El nombre solo debe contener letras."); hayError=true; }
        else if (nombre.length<2) { marcarError("lockNombre","El nombre debe tener al menos 2 caracteres."); hayError=true; }

        if (!apPat) { marcarError("lockApPat","El apellido paterno es obligatorio."); hayError=true; }
        else if (!soloLetras(apPat)) { marcarError("lockApPat","El apellido paterno solo debe contener letras."); hayError=true; }

        if (apMat && !soloLetras(apMat)) { marcarError("lockApMat","El apellido materno solo debe contener letras."); hayError=true; }

        if (!fechaNac) { marcarError("lockFechaNac","La fecha de nacimiento es obligatoria."); hayError=true; }
        else {
            const edad = calcularEdad(fechaNac);
            if (edad<22) { marcarError("lockFechaNac","El médico debe tener al menos 22 años."); hayError=true; }
            else if (edad>100) { marcarError("lockFechaNac","Fecha de nacimiento inválida."); hayError=true; }
        }

        if (!dir) { marcarError("lockDireccion","La dirección es obligatoria."); hayError=true; }
        else if (dir.length<5) { marcarError("lockDireccion","La dirección debe tener al menos 5 caracteres."); hayError=true; }

        if (hayError) { msg.textContent="Corrige los errores marcados en rojo antes de continuar."; return false; }
        return true;
    }

    if (paso === 2) {
        const matricula = document.getElementById("lockMatricula").value.trim();
        const emailC    = document.getElementById("lockEmailContacto").value.trim();
        limpiarErroresPaso(["lockMatricula","lockEmailContacto"]);

        if (!matricula) { marcarError("lockMatricula","La matrícula profesional es obligatoria."); hayError=true; }
        else if (!/^[A-Za-z0-9\-]+$/.test(matricula)) { marcarError("lockMatricula","La matrícula solo puede contener letras, números y guiones."); hayError=true; }
        else if (matricula.length<4) { marcarError("lockMatricula","La matrícula debe tener al menos 4 caracteres."); hayError=true; }

        if (!emailC) { marcarError("lockEmailContacto","El email de contacto es obligatorio."); hayError=true; }
        else if (!emailValido(emailC)) { marcarError("lockEmailContacto","Ingresa un email con formato válido."); hayError=true; }
        else if (!emailC.toLowerCase().endsWith("@gmail.com")) { marcarError("lockEmailContacto","El email debe ser una cuenta @gmail.com."); hayError=true; }

        if (hayError) { msg.textContent="Corrige los errores marcados en rojo antes de continuar."; return false; }
        return true;
    }

    if (paso === 3) {
        const checks = document.querySelectorAll("#espCheckList input[type='checkbox']:checked");
        if (checks.length===0) { msg.textContent="Selecciona al menos una especialidad."; return false; }
        return true;
    }

    if (paso === 4) {
        const newPass     = document.getElementById("lockNewPass").value;
        const confirmPass = document.getElementById("lockConfirmPass").value;
        limpiarErroresPaso(["lockNewPass","lockConfirmPass"]);

        if (!newPass) { marcarError("lockNewPass","La contraseña es obligatoria."); hayError=true; }
        else if (newPass.length<8) { marcarError("lockNewPass","La contraseña debe tener al menos 8 caracteres."); hayError=true; }
        else if (!/[A-Z]/.test(newPass)) { marcarError("lockNewPass","Debe incluir al menos una letra mayúscula."); hayError=true; }
        else if (!/[0-9]/.test(newPass)) { marcarError("lockNewPass","Debe incluir al menos un número."); hayError=true; }
        else if (!/[^A-Za-z0-9]/.test(newPass)) { marcarError("lockNewPass","Debe incluir al menos un carácter especial."); hayError=true; }

        if (!confirmPass) { marcarError("lockConfirmPass","Confirma tu contraseña."); hayError=true; }
        else if (newPass!==confirmPass) { marcarError("lockConfirmPass","Las contraseñas no coinciden."); hayError=true; }

        if (hayError) { msg.textContent="Corrige los errores marcados en rojo antes de continuar."; return false; }
        return true;
    }

    return true;
}

async function guardarPerfilMedico() {
    const msg = document.getElementById("lockMsg");
    msg.textContent = "";
    const valido = await validarPaso(4);
    if (!valido) return;

    const checks         = document.querySelectorAll("#espCheckList input[type='checkbox']:checked");
    const especialidades = Array.from(checks).map(c => parseInt(c.value));

    const payload = {
        ci:                    document.getElementById("lockCI").value.trim(),
        nombre:                document.getElementById("lockNombre").value.trim(),
        apellido_paterno:      document.getElementById("lockApPat").value.trim(),
        apellido_materno:      document.getElementById("lockApMat").value.trim(),
        telefono:              document.getElementById("lockTel").value.trim(),
        fecha_nacimiento:      document.getElementById("lockFechaNac").value,
        direccion:             document.getElementById("lockDireccion").value.trim(),
        matricula_profesional: document.getElementById("lockMatricula").value.trim(),
        email_contacto:        document.getElementById("lockEmailContacto").value.trim(),
        nueva_password:        document.getElementById("lockNewPass").value,
        especialidades
    };

    const btn = document.getElementById("lockBtnNext");
    btn.textContent = "Guardando...";
    btn.disabled    = true;

    try {
        const res  = await fetch(`${API}/completar_perfil/${_medicoId}`, {
            method: "POST", headers: authHeaders(), body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (data.success) {
            // ── BUG FIX: actualizar email y nombre en sessionStorage ──
            const raw = sessionStorage.getItem("usuario") || localStorage.getItem("usuario");
            if (raw) {
                const u = JSON.parse(raw);
                u.perfil_completo = true;
                u.nombre          = payload.nombre;
                u.email           = payload.email_contacto;   // ← email real
                sessionStorage.setItem("usuario", JSON.stringify(u));
                localStorage.removeItem("usuario");
            }
            // Actualizar topbar de inmediato
            document.getElementById("userEmail").textContent  = payload.email_contacto;
            document.getElementById("userAvatar").textContent = payload.email_contacto[0].toUpperCase();

            document.getElementById("profileLockOverlay")?.remove();
            mostrarToast("✓ Perfil completado. ¡Bienvenido al sistema!", "ok");
            cargarDashboard();
            dispararAlertasCupos();
        } else {
            msg.textContent  = data.message || "Error al guardar. Intenta nuevamente.";
            btn.textContent  = "Guardar y Acceder ✓";
            btn.disabled     = false;
        }
    } catch(e) {
        msg.textContent = "Error de conexión con el servidor.";
        btn.textContent = "Guardar y Acceder ✓";
        btn.disabled    = false;
    }
}

// ══════════════════════════════════════════════════════════════
// NAVEGACIÓN
// ══════════════════════════════════════════════════════════════
const TITULOS = {
    dashboard:      "Panel de Control",
    agenda:         "Mi Agenda",
    fichas:         "Mis Fichas del Día",
    pacientes:      "Mis Pacientes",
    especialidades: "Mis Especialidades",
    horarios:       "Mis Horarios",
    notificaciones: "Notificaciones"
};

function mostrarSeccion(id, el) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    document.getElementById("sec-" + id)?.classList.add("active");
    el?.classList.add("active");
    document.getElementById("pageTitle").textContent = TITULOS[id] || id;

    const loaders = {
        dashboard:      cargarDashboard,
        fichas:         cargarFichas,
        pacientes:      cargarPacientes,
        agenda:         cargarAgendasContrato,
        especialidades: cargarEspecialidades,
        horarios:       cargarHorarios,
        notificaciones: cargarNotificaciones
    };
    loaders[id]?.();
}

function toggleSidebar() {
    document.getElementById("sidebar").classList.toggle("collapsed");
    document.getElementById("mainContent").classList.toggle("expanded");
}

function cerrarSesion() {
    sessionStorage.clear(); localStorage.clear();
    window.location.href = "login.html";
}

// ══════════════════════════════════════════════════════════════
// DASHBOARD
// ══════════════════════════════════════════════════════════════
async function cargarDashboard() {
    await Promise.all([
        cargarStatsMedico(),
        cargarProximos(),
        cargarEspResumen(),
        cargarNotiResumen()
    ]);
}

function escaparHtml(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[caracter]);
}

function vincularBotonesAtencion(contenedor) {
    contenedor.querySelectorAll("[data-abrir-atencion]").forEach(boton => {
        boton.addEventListener("click", () => abrirModalAtender(
            Number(boton.dataset.fichaId),
            boton.dataset.paciente || "",
            Number(boton.dataset.turno),
            Number(boton.dataset.pacienteId)
        ));
    });
}

async function cargarStatsMedico() {
    try {
        const data = await (await fetch(`${API}/medico/stats`, { headers: authHeaders() })).json();
        if (!data.success) return;
        document.getElementById("statFichas").textContent    = data.fichas_hoy     ?? "—";
        document.getElementById("statEspera").textContent    = data.en_espera      ?? "—";
        document.getElementById("statAtendidos").textContent = data.atendidos       ?? "—";
        document.getElementById("statCupos").textContent     = data.cupos_restantes ?? "—";

        const bf = document.getElementById("badgeFichas");
        if (data.en_espera > 0) { bf.textContent = data.en_espera; bf.classList.add("show"); }

        if (data.especialidades?.length) {
            document.getElementById("topbarEspecialidad").innerHTML =
                data.especialidades.map(e => `<span class="pill pill-activo">🏷️ ${e}</span>`).join(" ");
        }

        if (data.nombre) {
            document.getElementById("userName").textContent = data.nombre;
        }
    } catch(e) { console.error("[STATS MEDICO]", e); }
}

async function cargarProximos() {
    const tbody = document.getElementById("bodyProximos");
    try {
        const data = await (await fetch(`${API}/medico/fichas?estado=pendiente&limit=5`,
            { headers: authHeaders() })).json();

        if (!data.success || !data.fichas.length) {
            tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Sin pacientes pendientes hoy 🎉</td></tr>`;
            return;
        }
        tbody.innerHTML = data.fichas.map(f => `<tr>
            <td><strong>#${f.numero_turno}</strong></td>
            <td>${escaparHtml(f.paciente)}</td>
            <td>${escaparHtml(f.especialidad)}</td>
            <td><span class="pill pill-pendiente">Pendiente</span></td>
            <td>
                <button class="btn-sm btn-info" data-abrir-atencion
                        data-ficha-id="${Number(f.id_ficha)}"
                        data-paciente-id="${Number(f.id_paciente)}"
                        data-turno="${Number(f.numero_turno)}"
                        data-paciente="${escaparHtml(f.paciente)}">
                    ▶ Atender
                </button>
            </td>
        </tr>`).join("");
        vincularBotonesAtencion(tbody);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-loading">Error al cargar</td></tr>`;
    }
}

async function cargarEspResumen() {
    const div = document.getElementById("bodyEspResumen");
    try {
        const data = await (await fetch(`${API}/medico/especialidades`, { headers: authHeaders() })).json();
        if (!data.success || !data.aprobadas.length) {
            div.innerHTML = `<div class="table-loading">Sin especialidades aprobadas aún</div>`;
            return;
        }
        div.innerHTML = data.aprobadas.map(e => `
            <div class="esp-resumen-item">
                <span>🏷️</span>
                <span style="font-weight:600;font-size:0.86rem">${e.nombre}</span>
                <span class="pill pill-aprobada" style="margin-left:auto">Aprobada</span>
            </div>
        `).join("");
    } catch(e) { div.innerHTML = `<div class="table-loading">Error al cargar</div>`; }
}

async function cargarNotiResumen() {
    const ul = document.getElementById("notiResumen");
    try {
        const data = await (await fetch(`${API}/medico/notificaciones?limit=3`,
            { headers: authHeaders() })).json();
        if (!data.success || !data.notificaciones.length) {
            ul.innerHTML = `<li class="noti-item noti-empty">Sin notificaciones nuevas</li>`;
            return;
        }
        ul.innerHTML = data.notificaciones.map(n => `
            <li class="noti-item ${n.estado === 'no_leido' ? 'no-leida' : ''}">
                ${n.estado === 'no_leido' ? '<div class="noti-dot"></div>' : '<div style="width:8px"></div>'}
                <div style="flex:1">
                    <div class="noti-texto">${n.mensaje}</div>
                    <div class="noti-fecha">${n.fecha ? new Date(n.fecha).toLocaleString("es-ES") : "—"}</div>
                </div>
            </li>
        `).join("");

        const noLeidas = data.notificaciones.filter(n => n.estado === "no_leido").length;
        const bn = document.getElementById("badgeNoti");
        if (noLeidas > 0) { bn.textContent = noLeidas; bn.classList.add("show"); }
    } catch(e) {
        ul.innerHTML = `<li class="noti-item noti-empty">Error al cargar</li>`;
    }
}

// ══════════════════════════════════════════════════════════════
// FICHAS DEL DÍA
// ══════════════════════════════════════════════════════════════
async function cargarFichas() {
    const tbody      = document.getElementById("bodyFichas");
    const filtroEst  = document.getElementById("filtroEstadoFicha")?.value  || "";
    const filtroFech = document.getElementById("filtroFechaFicha")?.value   || "";
    tbody.innerHTML  = `<tr><td colspan="7" class="table-loading">Cargando...</td></tr>`;

    try {
        const params = new URLSearchParams();
        if (filtroEst)  params.append("estado", filtroEst);
        if (filtroFech) params.append("fecha",  filtroFech);

        const res  = await fetch(`${API}/medico/fichas?${params}`, { headers: authHeaders() });
        const data = await res.json();

        const selFecha = document.getElementById("filtroFechaFicha");
        if (selFecha && data.fechas_disponibles?.length) {
            const fechaActual = data.fecha_seleccionada || "";
            selFecha.innerHTML = data.fechas_disponibles.map(fd => {
                const selected = fd.fecha === fechaActual ? "selected" : "";
                let prefix = fd.es_hoy ? "📅 Hoy" : fd.es_futuro ? "🔜" : "◷";
                let suffix = "";
                if (fd.tiene_agenda && !fd.tiene_fichas) {
                    const est = fd.agenda_estado === "aprobada" ? "aprobada" : "pendiente aprobación";
                    suffix = ` (agenda ${est} — sin pacientes aún)`;
                } else if (!fd.tiene_agenda && fd.tiene_fichas) {
                    suffix = " (sin agenda registrada)";
                }
                return `<option value="${fd.fecha}" ${selected}>${prefix} ${formatFechaCorta(fd.fecha)}${suffix}</option>`;
            }).join("");
        } else if (selFecha) {
            selFecha.innerHTML = `<option value="">📅 Sin fichas ni agendas disponibles</option>`;
        }

        const header = document.getElementById("fichasFechaHeader");
        if (header && data.fecha_seleccionada) {
            const fd = data.fechas_disponibles?.find(f => f.fecha === data.fecha_seleccionada);
            header.style.display = "block";
            header.innerHTML = fd?.es_hoy
                ? `<span style="color:#10B981;font-weight:600">● Hoy</span> — ${formatFechaLarga(data.fecha_seleccionada)}`
                : fd?.es_futuro
                ? `<span style="color:#6366F1;font-weight:600">◈ Cita programada</span> — ${formatFechaLarga(data.fecha_seleccionada)}`
                : `<span style="color:#94a3b8;font-weight:600">◷ Historial</span> — ${formatFechaLarga(data.fecha_seleccionada)}`;
        }

        if (!data.success || !data.fichas.length) {
            const fd = data.fechas_disponibles?.find(f => f.fecha === data.fecha_seleccionada);
            let msg = "No hay fichas para esta fecha";
            if (fd?.tiene_agenda && !fd?.tiene_fichas) {
                msg = fd.agenda_estado === "aprobada"
                    ? "Agenda aprobada — aún no hay pacientes reservados para este día"
                    : "Agenda pendiente de aprobación — aún no hay pacientes reservados";
            }
            tbody.innerHTML = `<tr><td colspan="7" class="table-loading">${msg}</td></tr>`;
            return;
        }

        tbody.innerHTML = data.fichas.map(f => {
            const pillCls = f.estado === "pendiente"   ? "pill-pendiente"
                          : f.estado === "en_atencion" ? "pill-atencion"
                          : f.estado === "pre-asignada" ? "pill-pendiente"
                          : "pill-completada";
            const estadoLabel = f.estado === "pre-asignada"
                ? "Control pre-asignado"
                : f.estado.replace("_", " ");

            const acciones = ["pendiente", "en_atencion"].includes(f.estado)
                ? `<button class="btn-sm ${f.estado === "pendiente" ? "btn-info" : "btn-success"}"
                           data-abrir-atencion
                           data-ficha-id="${Number(f.id_ficha)}"
                           data-paciente-id="${Number(f.id_paciente)}"
                           data-turno="${Number(f.numero_turno)}"
                           data-paciente="${escaparHtml(f.paciente)}">
                       ${f.estado === "pendiente" ? "▶ Atender" : "✓ Completar"}
                   </button>`
                : `<span style="color:var(--text-muted);font-size:0.78rem">${escaparHtml(estadoLabel)}</span>`;

            const horaCell = f.hora_estimada
                ? `<span style="font-weight:700;color:#1B5E20;font-family:'Courier New',monospace">${f.hora_estimada}</span>`
                : `<span style="color:var(--text-muted);font-size:0.78rem">—</span>`;

            return `<tr>
                <td><strong>#${f.numero_turno}</strong></td>
                <td>${horaCell}</td>
                <td><strong>${escaparHtml(f.paciente)}</strong></td>
                <td>${escaparHtml(f.ci || "—")}</td>
                <td>${escaparHtml(f.especialidad)}</td>
                <td><span class="pill ${pillCls}">${escaparHtml(estadoLabel)}</span></td>
                <td>${acciones}</td>
            </tr>`;
        }).join("");
        vincularBotonesAtencion(tbody);
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="7" class="table-loading">Error al cargar</td></tr>`;
    }
}

function formatFechaCorta(fechaStr) {
    if (!fechaStr) return "—";
    const [y, m, d] = fechaStr.split("-");
    return `${d}/${m}/${y}`;
}
function formatFechaLarga(fechaStr) {
    if (!fechaStr) return "—";
    const meses = ["enero","febrero","marzo","abril","mayo","junio",
                   "julio","agosto","septiembre","octubre","noviembre","diciembre"];
    const dias  = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"];
    const d = new Date(fechaStr + "T12:00:00");
    return `${dias[d.getDay()]}, ${d.getDate()} de ${meses[d.getMonth()]} de ${d.getFullYear()}`;
}

let _fichaAtendiendo = null;
let _itemRecetaIdx = 0;

function abrirModalAtender(idFicha, nombrePaciente, turno, idPaciente) {
    _fichaAtendiendo = { idFicha, idPaciente };
    _itemRecetaIdx = 0;

    document.getElementById("atenderNombrePaciente").textContent = nombrePaciente;
    document.getElementById("atenderSubtitulo").textContent = `Turno #${turno}`;
    document.getElementById("atenderMotivo").value = "";
    document.getElementById("atenderSintomas").value = "";
    document.getElementById("atenderDiagnostico").value = "";
    document.getElementById("atenderTratamiento").value = "";
    document.getElementById("atenderObservaciones").value = "";
    document.getElementById("atenderIndicacionesReceta").value = "";
    document.getElementById("toggleReceta").checked = false;
    document.getElementById("seccionReceta").style.display = "none";
    document.getElementById("listaItemsReceta").innerHTML = "";
    document.getElementById("togglePosterior").checked = false;
    document.getElementById("seccionPosterior").style.display = "none";
    document.getElementById("atenderFechaPosterior").innerHTML =
        `<option value="">Activa la opción para cargar fechas...</option>`;
    document.getElementById("msgFechasPosteriores").textContent = "";
    document.getElementById("msgAtender").textContent = "";
    document.getElementById("modalAtender").classList.add("open");
}

function toggleSeccionReceta(mostrar) {
    document.getElementById("seccionReceta").style.display = mostrar ? "block" : "none";
}

async function toggleSeccionPosterior(mostrar) {
    document.getElementById("seccionPosterior").style.display = mostrar ? "block" : "none";
    if (mostrar) await cargarFechasPosteriores();
}

async function cargarFechasPosteriores() {
    const select = document.getElementById("atenderFechaPosterior");
    const mensaje = document.getElementById("msgFechasPosteriores");
    select.innerHTML = `<option value="">Cargando fechas...</option>`;
    mensaje.textContent = "";

    try {
        const res = await fetch(`${API}/medico/fechas-posteriores`, { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || `Error HTTP ${res.status}`);
        }

        const fechas = Array.isArray(data.fechas) ? data.fechas : [];
        if (!fechas.length) {
            select.innerHTML = `<option value="">No hay fechas disponibles</option>`;
            mensaje.textContent = data.message || "No hay horarios activos para programar un control.";
            return;
        }

        const dias = {
            lunes: "Lunes", martes: "Martes", miercoles: "Miércoles",
            jueves: "Jueves", viernes: "Viernes", sabado: "Sábado", domingo: "Domingo"
        };
        select.innerHTML = `<option value="">Selecciona una fecha...</option>` +
            fechas.map(f =>
                `<option value="${escaparHtml(f.fecha)}">${dias[f.dia_semana] || escaparHtml(f.dia_semana)} — ${formatFechaCorta(f.fecha)}</option>`
            ).join("");
    } catch (error) {
        select.innerHTML = `<option value="">No se pudieron cargar las fechas</option>`;
        mensaje.textContent = error.message || "Error de conexión al cargar las fechas.";
    }
}

function agregarItemReceta() {
    const idx = _itemRecetaIdx++;
    const div = document.createElement("div");
    div.id = `itemReceta_${idx}`;
    div.style.cssText = "border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:10px;position:relative";
    div.innerHTML = `
        <button type="button" aria-label="Quitar medicamento"
            style="position:absolute;top:8px;right:8px;background:none;border:none;cursor:pointer"
            onclick="document.getElementById('itemReceta_${idx}').remove()">✕</button>
        <div class="field-group">
            <label class="field-label">Medicamento <span class="field-required">*</span></label>
            <input class="field-input" type="text" name="medicamento" maxlength="150" placeholder="Ej: Paracetamol">
        </div>
        <div class="field-group">
            <label class="field-label">Dosis <span class="field-required">*</span></label>
            <input class="field-input" type="text" name="dosis" maxlength="100" placeholder="Ej: 500 mg">
        </div>
        <div class="field-group">
            <label class="field-label">Frecuencia <span class="field-required">*</span></label>
            <input class="field-input" type="text" name="frecuencia" maxlength="100" placeholder="Ej: Cada 8 horas">
        </div>
        <div class="field-group">
            <label class="field-label">Duración <span class="field-required">*</span></label>
            <input class="field-input" type="text" name="duracion" maxlength="100" placeholder="Ej: 7 días">
        </div>
        <div class="field-group">
            <label class="field-label">Indicación específica</label>
            <input class="field-input" type="text" name="indicacion" maxlength="255" placeholder="Ej: Tomar con alimentos">
        </div>`;
    document.getElementById("listaItemsReceta").appendChild(div);
}

async function guardarConsulta() {
    const msg = document.getElementById("msgAtender");
    msg.textContent = "";
    if (!_fichaAtendiendo) {
        msg.textContent = "No se identificó la ficha que se va a atender.";
        return;
    }

    const motivo = document.getElementById("atenderMotivo").value.trim();
    const sintomas = document.getElementById("atenderSintomas").value.trim();
    const diagnostico = document.getElementById("atenderDiagnostico").value.trim();
    const tratamiento = document.getElementById("atenderTratamiento").value.trim();
    const observaciones = document.getElementById("atenderObservaciones").value.trim();
    const requiereReceta = document.getElementById("toggleReceta").checked;
    const requierePosterior = document.getElementById("togglePosterior").checked;
    const fechaPosterior = document.getElementById("atenderFechaPosterior").value;

    if (!motivo || !sintomas || !diagnostico) {
        msg.textContent = "Completa el motivo, los síntomas y el diagnóstico.";
        return;
    }
    if (requierePosterior && !fechaPosterior) {
        msg.textContent = "Selecciona la fecha de la atención posterior.";
        return;
    }

    const itemsReceta = [];
    if (requiereReceta) {
        const bloques = document.querySelectorAll("#listaItemsReceta [id^='itemReceta_']");
        for (const bloque of bloques) {
            const item = {};
            ["medicamento", "dosis", "frecuencia", "duracion", "indicacion"].forEach(campo => {
                item[campo] = bloque.querySelector(`[name="${campo}"]`).value.trim();
            });
            if (!item.medicamento || !item.dosis || !item.frecuencia || !item.duracion) {
                msg.textContent = "Completa medicamento, dosis, frecuencia y duración en cada ítem.";
                return;
            }
            itemsReceta.push(item);
        }
        if (!itemsReceta.length) {
            msg.textContent = "Agrega al menos un medicamento a la receta.";
            return;
        }
    }

    const btn = document.getElementById("btnGuardarConsulta");
    btn.disabled = true;
    btn.textContent = "Guardando...";
    try {
        const res = await fetch(`${API}/medico/consulta`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({
                id_ficha: _fichaAtendiendo.idFicha,
                motivo_consulta: motivo,
                sintomas,
                diagnostico,
                tratamiento,
                observaciones,
                requiere_receta: requiereReceta,
                receta: {
                    indicaciones: document.getElementById("atenderIndicacionesReceta").value.trim()
                },
                items_receta: itemsReceta,
                requiere_atencion_posterior: requierePosterior,
                fecha_atencion_posterior: requierePosterior ? fechaPosterior : null
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            msg.textContent = data.message || `No se pudo guardar la consulta (HTTP ${res.status}).`;
            return;
        }

        cerrarModal("modalAtender");
        mostrarToast(
            requierePosterior
                ? "Atención guardada y control pre-asignado."
                : "Atención y diagnóstico guardados.",
            "ok"
        );
        cargarFichas();
        cargarStatsMedico();
        cargarProximos();
        cargarPacientes();
    } catch (error) {
        msg.textContent = error instanceof TypeError
            ? "No se pudo conectar con el servidor."
            : "El servidor devolvió una respuesta inválida.";
        console.error("[GUARDAR CONSULTA]", error);
    } finally {
        btn.disabled = false;
        btn.textContent = "✓ Completar atención";
    }
}

// ══════════════════════════════════════════════════════════════
// MIS PACIENTES
// ══════════════════════════════════════════════════════════════
async function cargarPacientes() {
    const tbody = document.getElementById("bodyPacientes");
    tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/medico/pacientes`, { headers: authHeaders() })).json();
        if (!data.success || !data.pacientes.length) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Sin pacientes atendidos aún</td></tr>`;
            return;
        }
        tbody.innerHTML = data.pacientes.map(p => `<tr>
            <td>${p.ci}</td>
            <td><strong>${p.nombre} ${p.apellido_paterno} ${p.apellido_materno || ""}</strong></td>
            <td>${p.telefono || "—"}</td>
            <td>${p.ultima_atencion ? new Date(p.ultima_atencion).toLocaleDateString("es-ES") : "—"}</td>
            <td>${p.total_fichas ?? 0}</td>
            <td>
                <button class="btn-sm btn-secondary"
                    onclick="verHistorialPaciente(${p.id_paciente},'${p.nombre} ${p.apellido_paterno}','${p.ci}')">
                    Ver historial
                </button>
            </td>
        </tr>`).join("");
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-loading">Error al cargar</td></tr>`;
    }
}

async function verHistorialPaciente(idPaciente, nombre, ci) {
    document.getElementById("historialNombre").textContent = "Historial: " + nombre;
    document.getElementById("historialCI").textContent     = "CI: " + ci;
    document.getElementById("modalHistorial")?.classList.add("open");
    const tbody = document.getElementById("bodyHistorial");
    const consultasBody = document.getElementById("bodyConsultasClinicas");
    tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Cargando...</td></tr>`;
    consultasBody.innerHTML = `<p class="table-loading">Cargando consultas...</p>`;
    try {
        const [historialRes, consultasRes] = await Promise.all([
            fetch(`${API}/medico/paciente/${idPaciente}/historial`, { headers: authHeaders() }),
            fetch(`${API}/medico/paciente/${idPaciente}/consultas`, { headers: authHeaders() })
        ]);
        const [data, consultasData] = await Promise.all([
            historialRes.json(),
            consultasRes.json()
        ]);

        if (!data.success || !data.historial.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Sin fichas registradas</td></tr>`;
        } else {
            tbody.innerHTML = data.historial.map(h => `<tr>
                <td>${escaparHtml(h.fecha)}</td>
                <td>${escaparHtml(h.especialidad)}</td>
                <td>#${escaparHtml(h.numero_turno)}</td>
                <td><span class="pill ${h.estado === "completada" ? "pill-completada" : "pill-pendiente"}">${escaparHtml(h.estado)}</span></td>
            </tr>`).join("");
        }

        if (!consultasRes.ok || !consultasData.success) {
            consultasBody.innerHTML = `<p class="table-loading">No se pudo cargar el historial clínico.</p>`;
        } else if (!consultasData.consultas.length) {
            consultasBody.innerHTML = `<p class="table-loading">Este paciente aún no tiene consultas registradas.</p>`;
        } else {
            consultasBody.innerHTML = consultasData.consultas.map(c => `
                <article style="border:1px solid var(--border);border-radius:10px;padding:14px;margin-bottom:12px">
                    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
                        <strong>${escaparHtml(c.especialidad)}</strong>
                        <span style="color:var(--text-muted);font-size:.8rem">${escaparHtml(new Date(c.fecha_consulta).toLocaleString("es-ES"))}</span>
                    </div>
                    <p><strong>Motivo:</strong> ${escaparHtml(c.motivo_consulta)}</p>
                    <p><strong>Síntomas:</strong> ${escaparHtml(c.sintomas)}</p>
                    <p><strong>Diagnóstico:</strong> ${escaparHtml(c.diagnostico)}</p>
                    ${c.tratamiento ? `<p><strong>Tratamiento:</strong> ${escaparHtml(c.tratamiento)}</p>` : ""}
                    ${c.observaciones ? `<p><strong>Observaciones:</strong> ${escaparHtml(c.observaciones)}</p>` : ""}
                    ${c.receta_items?.length ? `
                        <div style="margin-top:10px">
                            <strong>Receta</strong>
                            ${c.receta_indicaciones ? `<p>${escaparHtml(c.receta_indicaciones)}</p>` : ""}
                            <ul>${c.receta_items.map(item => `
                                <li>${escaparHtml(item.medicamento)} — ${escaparHtml(item.dosis)},
                                    ${escaparHtml(item.frecuencia)}, ${escaparHtml(item.duracion)}
                                    ${item.indicacion ? `(${escaparHtml(item.indicacion)})` : ""}
                                </li>`).join("")}
                            </ul>
                        </div>` : ""}
                </article>
            `).join("");
        }
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Error al cargar</td></tr>`;
        consultasBody.innerHTML = `<p class="table-loading">Error al cargar el historial clínico.</p>`;
    }
}

// ══════════════════════════════════════════════════════════════
// MIS ESPECIALIDADES
// ══════════════════════════════════════════════════════════════
async function cargarEspecialidades() {
    const divAprobadas = document.getElementById("bodyEspAprobadas");
    const tbodySol     = document.getElementById("bodySolicitudesEsp");

    divAprobadas.innerHTML = `<div class="table-loading">Cargando...</div>`;
    tbodySol.innerHTML     = `<tr><td colspan="3" class="table-loading">Cargando...</td></tr>`;

    try {
        const data = await (await fetch(`${API}/medico/especialidades`, { headers: authHeaders() })).json();

        if (!data.aprobadas?.length) {
            divAprobadas.innerHTML = `<div class="table-loading">Sin especialidades aprobadas aún</div>`;
        } else {
            divAprobadas.innerHTML = data.aprobadas.map(e => `
                <div class="esp-card">
                    <span class="esp-card-icon">🏷️</span>
                    <div class="esp-card-info">
                        <span class="esp-card-nombre">${e.nombre}</span>
                        <span class="esp-card-desc">${e.descripcion || ""}</span>
                    </div>
                    <span class="pill pill-aprobada">Aprobada</span>
                </div>
            `).join("");
        }

        if (!data.solicitudes?.length) {
            tbodySol.innerHTML = `<tr><td colspan="3" class="table-loading">Sin solicitudes enviadas</td></tr>`;
        } else {
            tbodySol.innerHTML = data.solicitudes.map(s => {
                const cls = s.estado === "aprobada" ? "pill-aprobada"
                          : s.estado === "rechazada" ? "pill-rechazada"
                          : "pill-pendiente";
                return `<tr>
                    <td><strong>${s.especialidad}</strong></td>
                    <td>${s.fecha ? new Date(s.fecha).toLocaleDateString("es-ES") : "—"}</td>
                    <td><span class="pill ${cls}">${s.estado}</span></td>
                </tr>`;
            }).join("");
        }

        const pendientes = data.solicitudes?.filter(s => s.estado === "pendiente").length || 0;
        const be = document.getElementById("badgeEsp");
        if (pendientes > 0) { be.textContent = pendientes; be.classList.add("show"); }

    } catch(e) {
        divAprobadas.innerHTML = `<div class="table-loading">Error al cargar</div>`;
        tbodySol.innerHTML     = `<tr><td colspan="3" class="table-loading">Error al cargar</td></tr>`;
    }
}

// ── BUG FIX: sin recursión ──
async function abrirModalSolicitar() {
    document.getElementById("modalSolicitarEsp")?.classList.add("open");
    const sel = document.getElementById("selectEspSolicitar");
    sel.innerHTML = `<option value="">Cargando...</option>`;
    try {
        const data = await (await fetch(`${API}/especialidades_activas`, { headers: authHeaders() })).json();
        if (!data.success || !data.especialidades.length) {
            sel.innerHTML = `<option value="">No hay especialidades disponibles</option>`;
            return;
        }
        sel.innerHTML = `<option value="">Selecciona una especialidad...</option>` +
            data.especialidades.map(e =>
                `<option value="${e.id_especialidad}">${e.nombre}</option>`
            ).join("");
    } catch(e) {
        sel.innerHTML = `<option value="">Error al cargar</option>`;
    }
}

function abrirModal(id) {
    if (id === "modalSolicitarEsp") { abrirModalSolicitar(); return; }
    document.getElementById(id)?.classList.add("open");
}

async function solicitarEspecialidad() {
    const sel = document.getElementById("selectEspSolicitar");
    const msg = document.getElementById("msgSolicitarEsp");
    msg.textContent = "";

    if (!sel.value) { msg.textContent = "Selecciona una especialidad."; return; }

    try {
        const data = await (await fetch(`${API}/medico/solicitar_especialidad`, {
            method: "POST", headers: authHeaders(),
            body: JSON.stringify({ id_especialidad: parseInt(sel.value) })
        })).json();

        if (data.success) {
            cerrarModal("modalSolicitarEsp");
            mostrarToast("✓ Solicitud enviada. El admin la revisará pronto.", "ok");
            cargarEspecialidades();
        } else {
            msg.textContent = data.message || "Error al enviar solicitud.";
        }
    } catch(e) { msg.textContent = "Error de conexión."; }
}

// ══════════════════════════════════════════════════════════════
// MIS HORARIOS
// ══════════════════════════════════════════════════════════════
const DIAS_ORDEN = ["lunes","martes","miercoles","jueves","viernes","sabado","domingo"];
const DIAS_LABEL = { lunes:"Lunes", martes:"Martes", miercoles:"Miércoles",
                     jueves:"Jueves", viernes:"Viernes", sabado:"Sábado", domingo:"Domingo" };
let _horariosCache = [];

async function cargarHorarios() {
    const tbody = document.getElementById("bodyHorarios");
    tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Cargando...</td></tr>`;
    try {
        const data = await (await fetch(`${API}/medico/horarios`, { headers: authHeaders() })).json();
        if (!data.success || !data.horarios.length) {
            _horariosCache = [];
            tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Sin horarios asignados — comunícate con el administrador</td></tr>`;
            return;
        }
        _horariosCache = data.horarios;
        const ordenados = data.horarios.sort((a,b) =>
            DIAS_ORDEN.indexOf(a.dia_semana) - DIAS_ORDEN.indexOf(b.dia_semana)
        );
        tbody.innerHTML = ordenados.map(h => {
            const ini = h.hora_inicio?.slice(0,5) || "—";
            const fin = h.hora_fin?.slice(0,5)    || "—";
            const dur = calcularDuracion(h.hora_inicio, h.hora_fin);
            return `<tr>
                <td><strong>${DIAS_LABEL[h.dia_semana] || h.dia_semana}</strong></td>
                <td>${ini}</td>
                <td>${fin}</td>
                <td>${dur}</td>
            </tr>`;
        }).join("");
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Error al cargar</td></tr>`;
    }
}

function calcularDuracion(ini, fin) {
    if (!ini || !fin) return "—";
    const [ih, im] = ini.split(":").map(Number);
    const [fh, fm] = fin.split(":").map(Number);
    const mins = (fh * 60 + fm) - (ih * 60 + im);
    if (mins <= 0) return "—";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m > 0 ? m+"min" : ""}` : `${m}min`;
}

// ══════════════════════════════════════════════════════════════
// NOTIFICACIONES
// ══════════════════════════════════════════════════════════════
async function cargarNotificaciones() {
    const ul = document.getElementById("bodyNotificaciones");
    ul.innerHTML = `<li class="noti-item noti-empty">Cargando...</li>`;
    try {
        const data = await (await fetch(`${API}/medico/notificaciones`, { headers: authHeaders() })).json();
        if (!data.success || !data.notificaciones.length) {
            ul.innerHTML = `<li class="noti-item noti-empty">Sin notificaciones</li>`;
            return;
        }
        ul.innerHTML = data.notificaciones.map(n => `
            <li class="noti-item ${n.estado === 'no_leido' ? 'no-leida' : ''}"
                onclick="marcarLeida(${n.id_notificacion})">
                ${n.estado === 'no_leido' ? '<div class="noti-dot"></div>' : '<div style="width:8px"></div>'}
                <div style="flex:1">
                    <div class="noti-texto">${n.mensaje}</div>
                    <div class="noti-fecha">${n.fecha ? new Date(n.fecha).toLocaleString("es-ES") : "—"}</div>
                </div>
            </li>
        `).join("");
    } catch(e) {
        ul.innerHTML = `<li class="noti-item noti-empty">Error al cargar</li>`;
    }
}

async function marcarLeida(id) {
    try {
        await fetch(`${API}/medico/notificacion/${id}/leer`, { method: "PUT", headers: authHeaders() });
        cargarNotificaciones();
        cargarNotiResumen();
    } catch(e) {}
}

async function marcarTodasLeidas() {
    try {
        const data = await (await fetch(`${API}/medico/notificaciones/leer_todas`,
            { method: "PUT", headers: authHeaders() })).json();
        if (data.success) {
            mostrarToast("Todas las notificaciones marcadas como leídas", "ok");
            cargarNotificaciones();
            document.getElementById("badgeNoti").classList.remove("show");
        }
    } catch(e) { mostrarToast("Error de conexión", "error"); }
}

// ══════════════════════════════════════════════════════════════
// UTILIDADES GENERALES
// ══════════════════════════════════════════════════════════════
function cerrarModal(id) { document.getElementById(id)?.classList.remove("open"); }

function confirmar(titulo, msg, callback) {
    document.getElementById("confirmTitle").textContent = titulo;
    document.getElementById("confirmMsg").textContent   = msg;
    document.getElementById("confirmBtn").onclick = () => { cerrarModal("modalConfirm"); callback(); };
    document.getElementById("modalConfirm").classList.add("open");
}

function mostrarToast(msg, tipo = "ok") {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.className   = `toast toast-${tipo} show`;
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
    bar.className        = `strength-fill${score ? " level-"+score : ""}`;
    label.textContent    = score ? niveles[score] : "—";
    label.className      = `strength-label ${clsL[score]}`;
}

document.addEventListener("click", e => {
    if (e.target.classList.contains("modal-overlay")) {
        e.target.classList.remove("open");
    }
});

// ══════════════════════════════════════════════════════════════
// MI AGENDA — VISTA CALENDARIO 3 SEMANAS
// ══════════════════════════════════════════════════════════════
let _agendaIdActual     = null;
let _agendaContratoInfo = null;

async function cargarAgendasContrato() {
    const filtro = document.getElementById("filtroEstadoAgenda")?.value || "";

    try {
        const params = filtro ? `?estado=${filtro}` : "";
        const res    = await fetch(`${API}/medico/agendas_contrato${params}`, { headers: authHeaders() });
        const data   = await res.json();

        // Banner alertas
        const banner = document.getElementById("bannerCuposPendientes");
        if (data.alertas && data.alertas.length > 0) {
            banner.style.display = "flex";
            const plural = data.alertas.length > 1 ? "agendas" : "agenda";
            document.getElementById("bannerCuposDetalle").textContent =
                `Tienes ${data.alertas.length} ${plural} a menos de 7 días sin cupos definidos. ` +
                `Fechas: ${data.alertas.map(a => a.fecha).join(", ")}`;
        } else if (banner) {
            banner.style.display = "none";
        }

        // Info contrato
        const contratoBox = document.getElementById("contratoInfoMedico");
        const contratoTxt = document.getElementById("contratoInfoTexto");
        if (data.contrato && contratoBox) {
            const c = data.contrato;
            _agendaContratoInfo = c;
            const dias = (c.dias_semana || []).map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(", ");
            contratoTxt.textContent =
                `Contrato activo · ${dias} · ${c.hora_inicio?.slice(0,5)} – ${c.hora_fin?.slice(0,5)} · Vigente hasta ${c.fecha_fin || "indefinido"}`;
            contratoBox.style.display = "flex";
        } else if (contratoBox) {
            contratoBox.style.display = "none";
        }

        // Badge
        const ba = document.getElementById("badgeAgenda");
        const nPendCupos = (data.agendas || []).filter(a => a.estado === "pendiente_cupos").length;
        if (ba && nPendCupos > 0) { ba.textContent = nPendCupos; ba.classList.add("show"); }

        renderVistaSemanasMedico(data);

    } catch(e) {
        console.error(e);
        const cal = document.getElementById("calMedicoWrap");
        if (cal) cal.innerHTML = `<div class="table-loading">Error al cargar agendas</div>`;
    }
}

function renderVistaSemanasMedico(data) {
    let wrap = document.getElementById("calMedicoWrap");
    if (!wrap) {
        const panel = document.querySelector("#sec-agenda .panel");
        if (panel) {
            panel.outerHTML = `<div id="calMedicoWrap" class="cal-medico-wrap"></div>`;
            wrap = document.getElementById("calMedicoWrap");
        } else { return; }
    }

    const agendas      = data.agendas  || [];
    const contrato     = data.contrato || null;
    const diasContrato = contrato ? (contrato.dias_semana || []) : [];

    const DIA_IDX = {
        lunes:1, martes:2, miercoles:3, jueves:4,
        viernes:5, sabado:6, domingo:0
    };
    const IDX_LABEL_FULL = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];

    // Próximo lunes
    const hoy = new Date();
    hoy.setHours(0,0,0,0);
    const diaSemanaHoy    = hoy.getDay();
    const diasHastaLunes  = diaSemanaHoy === 0 ? 1 : (8 - diaSemanaHoy) % 7 || 7;
    const proximoLunes    = new Date(hoy);
    proximoLunes.setDate(hoy.getDate() + diasHastaLunes);

    // Indexar agendas por fecha
    const agxFecha = {};
    for (const ag of agendas) agxFecha[ag.fecha] = ag;

    const fmtD = d => `${d.getDate().toString().padStart(2,"0")}/${(d.getMonth()+1).toString().padStart(2,"0")}`;

    let html = "";

    for (let semana = 0; semana < 3; semana++) {
        const inicioSemana = new Date(proximoLunes);
        inicioSemana.setDate(proximoLunes.getDate() + semana * 7);
        const finSemana = new Date(inicioSemana);
        finSemana.setDate(inicioSemana.getDate() + 6);

        html += `
        <div class="cal-semana-header">
            Semana ${semana+1} &nbsp;·&nbsp; ${fmtD(inicioSemana)} – ${fmtD(finSemana)}/${finSemana.getFullYear()}
        </div>
        <div class="cal-semana-grid">`;

        for (let d = 0; d < 7; d++) {
            const fecha   = new Date(inicioSemana);
            fecha.setDate(inicioSemana.getDate() + d);
            const idxJS    = fecha.getDay();
            const fechaISO = fecha.toISOString().slice(0,10);
            const diaLabel = IDX_LABEL_FULL[idxJS];
            const diaNum   = fecha.getDate().toString().padStart(2,"0");
            const mesNum   = (fecha.getMonth()+1).toString().padStart(2,"0");

            const esDiaContrato = diasContrato.some(dc => DIA_IDX[dc] === idxJS);
            const agenda        = agxFecha[fechaISO];

            if (!esDiaContrato) {
                html += `
                <div class="cal-dia-col cal-dia-libre">
                    <div class="cal-dia-header">
                        <span class="cal-dia-nombre">${diaLabel}</span>
                        <span class="cal-dia-fecha">${diaNum}/${mesNum}</span>
                    </div>
                    <div class="cal-dia-body">
                        <span class="cal-no-atencion">Sin atención</span>
                    </div>
                </div>`;
                continue;
            }

            if (!agenda) {
                html += `
                <div class="cal-dia-col cal-dia-pendiente-asign">
                    <div class="cal-dia-header">
                        <span class="cal-dia-nombre">${diaLabel}</span>
                        <span class="cal-dia-fecha">${diaNum}/${mesNum}</span>
                    </div>
                    <div class="cal-dia-body">
                        <span class="cal-slot-label">Sin agenda</span>
                        <span class="cal-slot-sub">Admin aún no ha generado agenda</span>
                    </div>
                </div>`;
                continue;
            }

            const esAprobada  = agenda.estado === "aprobada";
            const esPendCupos = agenda.estado === "pendiente_cupos";
            const esPendiente = agenda.estado === "pendiente";

            const colCls = esAprobada  ? "cal-dia-aprobada"
                         : esPendCupos ? "cal-dia-pend-cupos"
                         : "cal-dia-pendiente";

            const estadoLabel = esAprobada  ? "✅ Aprobada"
                              : esPendCupos ? "⏳ Pendiente cupos"
                              : esPendiente ? "🕐 Enviada al admin"
                              : agenda.estado;

            const cuposInfo = esAprobada
                ? `${agenda.cupos_aprobados - (agenda.cupos_ocupados||0)} libre / ${agenda.cupos_aprobados} cupos`
                : esPendCupos
                ? `<em>Sin cupos definidos</em>`
                : `${agenda.cupos_solicitados} cupos solicitados`;

            const horario = `${(agenda.hora_inicio||"").slice(0,5)} – ${(agenda.hora_fin||"").slice(0,5)}`;

            let accionBtn = "";
            if (esPendCupos) {
                accionBtn = `<button class="cal-btn-cupos" onclick="abrirModalCupos(${agenda.id_agenda},'${agenda.fecha}')">
                    📝 Ingresar cupos</button>`;
            } else if (agenda.estado === "rechazada" && agenda.motivo_rechazo) {
                accionBtn = `<button class="cal-btn-motivo" onclick="verMotivo('${agenda.motivo_rechazo.replace(/'/g,"\\'")}')">
                    Ver motivo</button>`;
            }

            html += `
            <div class="cal-dia-col ${colCls}">
                <div class="cal-dia-header">
                    <span class="cal-dia-nombre">${diaLabel}</span>
                    <span class="cal-dia-fecha">${diaNum}/${mesNum}</span>
                </div>
                <div class="cal-dia-body">
                    <span class="cal-horario">${horario}</span>
                    <span class="cal-especialidad">${agenda.especialidad || "—"}</span>
                    <span class="cal-estado-pill">${estadoLabel}</span>
                    <span class="cal-cupos-info">${cuposInfo}</span>
                    ${accionBtn}
                </div>
            </div>`;
        }

        html += `</div>`;
    }

    wrap.innerHTML = html;
}

async function cargarAgendas() { return cargarAgendasContrato(); }

function abrirModalCupos(idAgenda, fecha) {
    _agendaIdActual = idAgenda;
    document.getElementById("cuposModalFecha").textContent = `Fecha: ${fecha}`;
    if (_agendaContratoInfo) {
        document.getElementById("cuposModalHorario").textContent =
            `${_agendaContratoInfo.hora_inicio?.slice(0,5)} – ${_agendaContratoInfo.hora_fin?.slice(0,5)}`;
    }
    document.getElementById("cuposInput").value      = "";
    document.getElementById("msgCupos").textContent  = "";
    document.getElementById("modalIngresarCupos").classList.add("open");
}

async function enviarCupos() {
    const cupos = parseInt(document.getElementById("cuposInput").value);
    const msgEl = document.getElementById("msgCupos");
    if (!_agendaIdActual) return;
    if (!cupos || cupos < 1) { msgEl.textContent = "⚠️ Ingresa un número de cupos válido."; return; }

    document.getElementById("btnEnviarCupos").disabled = true;
    msgEl.textContent = "⏳ Enviando...";
    try {
        const res  = await fetch(`${API}/medico/agenda/${_agendaIdActual}/cupos`, {
            method: "PUT",
            headers: authHeaders(),
            body: JSON.stringify({ cupos_solicitados: cupos })
        });
        const data = await res.json();
        if (!data.success) { msgEl.textContent = "❌ " + (data.message || "Error"); return; }
        mostrarToast("✅ Cupos enviados al administrador para aprobación", "ok");
        cerrarModal("modalIngresarCupos");
        cargarAgendasContrato();
        _agendaIdActual = null;
    } catch(e) {
        msgEl.textContent = "❌ Error de conexión.";
    } finally {
        document.getElementById("btnEnviarCupos").disabled = false;
    }
}

function verMotivo(motivo) {
    document.getElementById("textoMotivo").textContent = motivo;
    document.getElementById("modalMotivo").classList.add("open");
}

// ══════════════════════════════════════════════════════════════
// ALERTAS CUPOS PENDIENTES
// ══════════════════════════════════════════════════════════════
async function dispararAlertasCupos() {
    try {
        await fetch(`${API}/admin/alertas_cupos_pendientes`, {
            method: "POST",
            headers: authHeaders()
        });
        if (typeof cargarNotificaciones === "function") {
            setTimeout(cargarNotificaciones, 500);
        }
    } catch(e) { /* silent */ }
}