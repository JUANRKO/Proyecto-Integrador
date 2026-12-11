-- ════════════════════════════════════════════════════════════════
-- HOSPITAL CLÍNICA 10 — Esquema completo y limpio
-- Todas las columnas están integradas en su CREATE TABLE
-- (sin ALTER sueltos ni migraciones aparte).
-- Requiere MySQL 5.7+ / MariaDB 10.2+ (columna JSON).
-- ════════════════════════════════════════════════════════════════

CREATE DATABASE IF NOT EXISTS hospital_clinica10
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE hospital_clinica10;

-- ══════════════════════════════════════
-- 1. ROLES
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS roles (
    id_rol      INT AUTO_INCREMENT PRIMARY KEY,
    nombre      VARCHAR(50)  NOT NULL UNIQUE,
    descripcion VARCHAR(150) NOT NULL
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 2. PACIENTES
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS pacientes (
    id_paciente      INT AUTO_INCREMENT PRIMARY KEY,
    ci               VARCHAR(20)   NOT NULL UNIQUE,
    nombre           VARCHAR(100)  NOT NULL,
    apellido_paterno VARCHAR(100)  NOT NULL,
    apellido_materno VARCHAR(100)  NOT NULL,
    telefono         VARCHAR(20)   NOT NULL,
    fecha_nacimiento DATE          NOT NULL,
    sexo             ENUM('M','F') NOT NULL DEFAULT 'M',
    direccion        VARCHAR(150)  NOT NULL,
    fecha_registro   DATETIME      DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 3. MÉDICOS
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS medicos (
    id_medico             INT AUTO_INCREMENT PRIMARY KEY,
    ci                    VARCHAR(20)  NOT NULL UNIQUE,
    nombre                VARCHAR(100) NOT NULL,
    apellido_paterno      VARCHAR(100) NOT NULL,
    apellido_materno      VARCHAR(100) NOT NULL,
    telefono              VARCHAR(20)  NOT NULL,
    email                 VARCHAR(100) NOT NULL,
    matricula_profesional VARCHAR(50)  NOT NULL UNIQUE,
    direccion             VARCHAR(150) NOT NULL,
    estado                ENUM('activo','inactivo') DEFAULT 'activo',
    fecha_registro        DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 4. USUARIOS
--    email               → NULL permitido (cuentas autogeneradas)
--    ci                  → login alternativo sin email
--    cuenta_autogenerada → creada al reservar sin registro previo
--    bloqueado_hasta     → auto-desbloqueo de pacientes
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS usuarios (
    id_usuario          INT AUTO_INCREMENT PRIMARY KEY,
    email               VARCHAR(100) NULL UNIQUE,
    ci                  VARCHAR(20)  NULL UNIQUE
                            COMMENT 'Login alternativo para cuentas autogeneradas sin email',
    password            VARCHAR(255) NOT NULL,
    id_rol              INT          NOT NULL,
    id_paciente         INT          NULL,
    id_medico           INT          NULL,
    estado              ENUM('activo','inactivo') DEFAULT 'activo',
    perfil_completo     BOOLEAN      NOT NULL DEFAULT FALSE,
    cuenta_autogenerada BOOLEAN      NOT NULL DEFAULT FALSE
                            COMMENT 'TRUE = cuenta creada automáticamente al reservar sin registro previo',
    intentos_fallidos   INT          NOT NULL DEFAULT 0,
    bloqueado           BOOLEAN      NOT NULL DEFAULT FALSE,
    bloqueado_hasta     DATETIME     NULL DEFAULT NULL,
    fecha_bloqueo       DATETIME     NULL,
    ultimo_acceso       DATETIME     NULL,
    fecha_registro      DATETIME     DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_rol)      REFERENCES roles(id_rol),
    FOREIGN KEY (id_paciente) REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_medico)   REFERENCES medicos(id_medico)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 5. ESPECIALIDADES
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS especialidades (
    id_especialidad  INT AUTO_INCREMENT PRIMARY KEY,
    nombre           VARCHAR(100) NOT NULL UNIQUE,
    descripcion      VARCHAR(150) NOT NULL,
    estado           ENUM('activa','inactiva') DEFAULT 'activa',
    cupo_referencial INT DEFAULT 0
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 6. MÉDICO ↔ ESPECIALIDAD
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS medico_especialidad (
    id_medico       INT NOT NULL,
    id_especialidad INT NOT NULL,
    cupo_diario     INT DEFAULT 10,
    PRIMARY KEY (id_medico, id_especialidad),
    FOREIGN KEY (id_medico)       REFERENCES medicos(id_medico),
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 7. HORARIOS MÉDICO  (activo = ocultar un día sin eliminar)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS horarios_medico (
    id_horario  INT AUTO_INCREMENT PRIMARY KEY,
    id_medico   INT NOT NULL,
    dia_semana  ENUM('lunes','martes','miercoles','jueves','viernes','sabado','domingo') NOT NULL,
    hora_inicio TIME    NOT NULL,
    hora_fin    TIME    NOT NULL,
    activo      BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (id_medico) REFERENCES medicos(id_medico)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 8. ESTADOS DE FICHA
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS estados_ficha (
    id_estado INT AUTO_INCREMENT PRIMARY KEY,
    nombre    VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 9. CONTRATOS MÉDICO
--    (antes en migracion_contratos.sql)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS contratos_medico (
    id_contrato      INT AUTO_INCREMENT PRIMARY KEY,
    id_medico        INT  NOT NULL,
    id_especialidad  INT  NOT NULL,
    fecha_inicio     DATE NOT NULL,
    fecha_fin        DATE NOT NULL,
    dias_semana      JSON NOT NULL COMMENT '["lunes","miercoles","viernes"]',
    hora_inicio      TIME NOT NULL,
    hora_fin         TIME NOT NULL,
    estado           ENUM('activo','vencido','cancelado') DEFAULT 'activo',
    observaciones    TEXT NULL,
    fecha_registro   DATETIME DEFAULT CURRENT_TIMESTAMP,
    id_usuario_admin INT NULL COMMENT 'Quién creó el contrato',
    FOREIGN KEY (id_medico)        REFERENCES medicos(id_medico),
    FOREIGN KEY (id_especialidad)  REFERENCES especialidades(id_especialidad),
    FOREIGN KEY (id_usuario_admin) REFERENCES usuarios(id_usuario),
    INDEX idx_contrato_medico (id_medico, estado)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 10. AGENDA MÉDICO
--     estado incluye 'pendiente_cupos' (agenda creada por contrato,
--     aún sin cupos asignados) e id_contrato (contrato de origen)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS agenda_medico (
    id_agenda         INT AUTO_INCREMENT PRIMARY KEY,
    id_medico         INT  NOT NULL,
    id_especialidad   INT  NOT NULL,
    fecha             DATE NOT NULL,
    turno             ENUM('mañana','tarde') NOT NULL,
    hora_inicio       TIME NOT NULL,
    hora_fin          TIME NOT NULL,
    cupos_solicitados INT  NOT NULL,
    cupos_aprobados   INT  NULL,
    cupos_ocupados    INT  NOT NULL DEFAULT 0,
    estado            ENUM('pendiente_cupos','pendiente','aprobada','rechazada','vencida','revision')
                          NOT NULL DEFAULT 'pendiente_cupos',
    motivo_rechazo    TEXT NULL,
    id_agenda_origen  INT  NULL,
    id_contrato       INT  NULL,
    fecha_solicitud   DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_agenda (id_medico, id_especialidad, fecha, turno),
    INDEX idx_agenda_contrato (id_contrato),
    INDEX idx_agenda_estado   (estado, fecha),
    FOREIGN KEY (id_medico)        REFERENCES medicos(id_medico),
    FOREIGN KEY (id_especialidad)  REFERENCES especialidades(id_especialidad),
    FOREIGN KEY (id_agenda_origen) REFERENCES agenda_medico(id_agenda),
    CONSTRAINT fk_agenda_contrato  FOREIGN KEY (id_contrato) REFERENCES contratos_medico(id_contrato)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 11. CUPOS  (lo que lee el paciente al reservar)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS cupos (
    id_cupo            INT AUTO_INCREMENT PRIMARY KEY,
    id_especialidad    INT  NOT NULL,
    id_medico          INT  NULL,
    id_agenda          INT  NULL,
    fecha              DATE NOT NULL,
    cantidad_maxima    INT  NOT NULL,
    cantidad_reservada INT  NOT NULL DEFAULT 0,
    UNIQUE KEY uq_cupo_especialidad_fecha (id_especialidad, fecha),
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad),
    FOREIGN KEY (id_medico)       REFERENCES medicos(id_medico),
    FOREIGN KEY (id_agenda)       REFERENCES agenda_medico(id_agenda)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 12. FICHAS
--     id_consulta_origen: su FK se agrega al final (tabla circular)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS fichas (
    id_ficha                  INT AUTO_INCREMENT PRIMARY KEY,
    codigo_ficha              VARCHAR(20) NOT NULL UNIQUE,
    id_paciente               INT  NOT NULL,
    id_especialidad           INT  NOT NULL,
    id_medico                 INT  NULL,
    id_agenda                 INT  NULL,
    fecha                     DATE NOT NULL,
    numero_turno              INT  NOT NULL,
    id_estado                 INT  NOT NULL,
    cambios_fecha             INT  NOT NULL DEFAULT 0,
    es_familiar               BOOLEAN NOT NULL DEFAULT FALSE,
    id_titular                INT  NULL,
    confirmada                BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_confirmacion        DATETIME NULL,
    fecha_registro            DATETIME DEFAULT CURRENT_TIMESTAMP,
    fecha_preasignacion       DATETIME NULL
                                  COMMENT 'Día 0 para cálculo de notificaciones',
    notificaciones_enviadas   INT  NOT NULL DEFAULT 0
                                  COMMENT 'Notificaciones enviadas al médico por esta ficha',
    id_consulta_origen        INT  NULL
                                  COMMENT 'Consulta desde la cual se generó esta ficha pre-asignada',
    fecha_limite_confirmacion DATETIME NULL
                                  COMMENT 'Límite para confirmar asistencia (24h antes de la cita)',
    INDEX idx_ficha_paciente (id_paciente),
    INDEX idx_ficha_fecha_esp (fecha, id_especialidad),
    FOREIGN KEY (id_paciente)     REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad),
    FOREIGN KEY (id_medico)       REFERENCES medicos(id_medico),
    FOREIGN KEY (id_estado)       REFERENCES estados_ficha(id_estado),
    FOREIGN KEY (id_agenda)       REFERENCES agenda_medico(id_agenda),
    FOREIGN KEY (id_titular)      REFERENCES pacientes(id_paciente)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 13. CONSULTAS
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS consultas (
    id_consulta     INT AUTO_INCREMENT PRIMARY KEY,
    id_ficha        INT  NOT NULL,
    id_paciente     INT  NOT NULL,
    id_medico       INT  NOT NULL,
    motivo_consulta TEXT NOT NULL,
    sintomas        TEXT NOT NULL,
    diagnostico     TEXT NOT NULL,
    tratamiento     TEXT NULL,
    observaciones   TEXT NULL,
    fecha_consulta  DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_ficha)    REFERENCES fichas(id_ficha),
    FOREIGN KEY (id_paciente) REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_medico)   REFERENCES medicos(id_medico)
) ENGINE=InnoDB;

-- FK circular fichas → consultas (solo se crea si aún no existe,
-- así el script puede ejecutarse más de una vez)
SET @fk_existe := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE constraint_schema = DATABASE()
      AND table_name = 'fichas'
      AND constraint_name = 'fk_ficha_consulta_origen'
);
SET @sql := IF(@fk_existe = 0,
    'ALTER TABLE fichas ADD CONSTRAINT fk_ficha_consulta_origen FOREIGN KEY (id_consulta_origen) REFERENCES consultas(id_consulta)',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ══════════════════════════════════════
-- 14. HISTORIAL PACIENTE
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS pacientes_historial (
    id_historial   INT AUTO_INCREMENT PRIMARY KEY,
    id_paciente    INT          NOT NULL,
    id_ficha       INT          NOT NULL,
    descripcion    VARCHAR(255) NOT NULL,
    id_consulta    INT          NULL,
    fecha_registro DATETIME     DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_paciente) REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_ficha)    REFERENCES fichas(id_ficha),
    FOREIGN KEY (id_consulta) REFERENCES consultas(id_consulta)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 15. RECETAS
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS recetas (
    id_receta     INT AUTO_INCREMENT PRIMARY KEY,
    id_consulta   INT  NOT NULL UNIQUE,
    id_paciente   INT  NOT NULL,
    id_medico     INT  NOT NULL,
    indicaciones  TEXT NULL,
    fecha_emision DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_consulta) REFERENCES consultas(id_consulta),
    FOREIGN KEY (id_paciente) REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_medico)   REFERENCES medicos(id_medico)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 16. RECETA ITEMS
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS receta_items (
    id_item     INT AUTO_INCREMENT PRIMARY KEY,
    id_receta   INT          NOT NULL,
    medicamento VARCHAR(150) NOT NULL,
    dosis       VARCHAR(100) NOT NULL,
    frecuencia  VARCHAR(100) NOT NULL,
    duracion    VARCHAR(100) NOT NULL,
    indicacion  VARCHAR(255) NULL,
    FOREIGN KEY (id_receta) REFERENCES recetas(id_receta)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 17. PACIENTE FAMILIAR
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS paciente_familiar (
    id                   INT AUTO_INCREMENT PRIMARY KEY,
    id_paciente_titular  INT NOT NULL,
    id_paciente_familiar INT NOT NULL,
    parentesco           VARCHAR(50) NULL,
    fecha_registro       DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_paciente_titular)  REFERENCES pacientes(id_paciente),
    FOREIGN KEY (id_paciente_familiar) REFERENCES pacientes(id_paciente)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 18. SOLICITUDES ESPECIALIDAD
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS solicitudes_especialidad (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    id_medico       INT NOT NULL,
    id_especialidad INT NOT NULL,
    estado          ENUM('pendiente','aprobada','rechazada') DEFAULT 'pendiente',
    fecha           DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_medico)       REFERENCES medicos(id_medico),
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 19. HISTORIAL CAMBIOS AGENDA
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS agenda_historial (
    id_historial    INT AUTO_INCREMENT PRIMARY KEY,
    id_agenda       INT         NOT NULL,
    cupos_anterior  INT         NOT NULL,
    cupos_nuevo     INT         NOT NULL,
    estado_anterior VARCHAR(20) NOT NULL,
    estado_nuevo    VARCHAR(20) NOT NULL,
    motivo          TEXT        NULL,
    fecha           DATETIME    DEFAULT CURRENT_TIMESTAMP,
    id_usuario      INT         NULL,
    FOREIGN KEY (id_agenda)  REFERENCES agenda_medico(id_agenda),
    FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 20. NOTIFICACIONES
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS notificaciones (
    id_notificacion INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario      INT NOT NULL,
    mensaje         VARCHAR(255) NOT NULL,
    tipo            ENUM('recordatorio','confirmacion','rechazo','revision','sistema') DEFAULT 'sistema',
    fecha           DATETIME DEFAULT CURRENT_TIMESTAMP,
    estado          ENUM('leido','no_leido') DEFAULT 'no_leido',
    FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 21. AUDITORÍA
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS auditoria (
    id_log     INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario INT NULL,
    accion     VARCHAR(255) NOT NULL,
    fecha      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 22. ALERTAS
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS alertas (
    id_alerta       INT AUTO_INCREMENT PRIMARY KEY,
    id_especialidad INT NOT NULL,
    nivel           ENUM('verde','amarillo','rojo') NOT NULL,
    mensaje         VARCHAR(255) NOT NULL,
    fecha           DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 23. SOLICITUDES RECUPERACIÓN (reset manual por admin)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS solicitudes_recuperacion (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario INT NULL,
    estado     ENUM('pendiente','aprobado','rechazado') DEFAULT 'pendiente',
    fecha      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 24. RECUPERACIÓN DE CONTRASEÑA (código OTP de 6 dígitos + token)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS recuperacion_password (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    id_usuario INT          NOT NULL,
    codigo     CHAR(6)      NOT NULL,
    token      VARCHAR(100) NULL,
    expira_en  DATETIME     NOT NULL,
    usado      TINYINT(1)   NOT NULL DEFAULT 0,
    creado_en  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_recuperacion_token (token),
    INDEX idx_recuperacion_usuario_usado (id_usuario, usado),
    INDEX idx_recuperacion_creado (creado_en),
    CONSTRAINT fk_recuperacion_usuario
        FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 25. PREDICCIONES  (reservada: módulo de predicción aún sin implementar)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS predicciones (
    id_prediccion    INT AUTO_INCREMENT PRIMARY KEY,
    id_especialidad  INT  NOT NULL,
    fecha            DATE NOT NULL,
    demanda_estimada INT  NOT NULL,
    nivel_riesgo     ENUM('bajo','medio','alto') NOT NULL,
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 26. NOTIFICACIONES PRE-ASIGNADA  (reservada para el scheduler)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS notificaciones_preasignada (
    id                  INT AUTO_INCREMENT PRIMARY KEY,
    id_ficha            INT NOT NULL,
    id_medico           INT NOT NULL,
    numero_notificacion INT NOT NULL COMMENT '1=primera, 2=segunda, 3=tercera+admin',
    fecha_envio         DATETIME DEFAULT CURRENT_TIMESTAMP,
    admin_notificado    BOOLEAN  DEFAULT FALSE COMMENT 'TRUE si se alertó al admin en esta notificación',
    FOREIGN KEY (id_ficha)  REFERENCES fichas(id_ficha),
    FOREIGN KEY (id_medico) REFERENCES medicos(id_medico)
) ENGINE=InnoDB;

-- ══════════════════════════════════════
-- 27. HISTORIAL AGENDA STATS  (dataset para el modelo de predicción)
-- ══════════════════════════════════════
CREATE TABLE IF NOT EXISTS agenda_historial_stats (
    id_stat              INT AUTO_INCREMENT PRIMARY KEY,
    id_agenda            INT  NOT NULL UNIQUE,
    id_medico            INT  NOT NULL,
    id_especialidad      INT  NOT NULL,
    fecha                DATE NOT NULL,
    dia_semana           ENUM('lunes','martes','miercoles','jueves','viernes','sabado','domingo') NOT NULL,
    turno                ENUM('mañana','tarde') NOT NULL,
    hora_inicio          TIME NOT NULL,
    hora_fin             TIME NOT NULL,
    cupos_solicitados    INT  NOT NULL,
    cupos_aprobados      INT  NULL,
    cupos_ocupados       INT  NOT NULL DEFAULT 0,
    pacientes_atendidos  INT  NOT NULL DEFAULT 0,
    pacientes_no_asistio INT  NOT NULL DEFAULT 0,
    pacientes_pendientes INT  NOT NULL DEFAULT 0
                             COMMENT 'Fichas sin marcar (ni completada ni no_se_presento)',
    tiempo_promedio_min  INT  NULL,
    fecha_calculo        DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_agenda)       REFERENCES agenda_medico(id_agenda),
    FOREIGN KEY (id_medico)       REFERENCES medicos(id_medico),
    FOREIGN KEY (id_especialidad) REFERENCES especialidades(id_especialidad)
) ENGINE=InnoDB;

-- ════════════════════════════════════════════════════════════════
-- DATOS INICIALES
-- ════════════════════════════════════════════════════════════════
INSERT IGNORE INTO estados_ficha (nombre) VALUES
    ('pendiente'),
    ('en_atencion'),
    ('completada'),
    ('cancelada'),
    ('pre-asignada'),
    ('vencida'),
    ('no_se_presento');

INSERT IGNORE INTO roles (nombre, descripcion) VALUES
    ('superadmin', 'Administrador supremo del sistema'),
    ('admin',      'Administrador del hospital'),
    ('medico',     'Médico del hospital'),
    ('paciente',   'Paciente del hospital');

-- Superadmin con contraseña ya hasheada (bcrypt), no en texto plano.
-- Cámbiala tras el primer ingreso.
INSERT IGNORE INTO usuarios (
    email, ci, password, id_rol,
    estado, perfil_completo, cuenta_autogenerada,
    intentos_fallidos, bloqueado, fecha_registro
) VALUES (
    'tumiribarrionuevoj@gmail.com',
    NULL,
    '$2b$12$gAD3RyqNLsYzBuzhImD/WOBEddlU7iRyfNJEL/CtEUlrlGUU9TcEq',
    (SELECT id_rol FROM roles WHERE nombre = 'superadmin' LIMIT 1),
    'activo', TRUE, FALSE,
    0, FALSE, NOW()
);

-- ════════════════════════════════════════════════════════════════
-- REPARACIÓN OPCIONAL (solo para una BD que ya tenía agendas
-- 'aprobadas' sin cupos). En una instalación nueva no hace nada.
-- ════════════════════════════════════════════════════════════════
INSERT INTO cupos (id_especialidad, fecha, cantidad_maxima, cantidad_reservada)
SELECT a.id_especialidad, a.fecha,
       SUM(a.cupos_aprobados), SUM(a.cupos_ocupados)
FROM agenda_medico a
WHERE a.estado = 'aprobada' AND a.fecha >= CURDATE()
GROUP BY a.id_especialidad, a.fecha
ON DUPLICATE KEY UPDATE cantidad_maxima = VALUES(cantidad_maxima);
