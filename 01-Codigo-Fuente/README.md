# 🏥 Sistema Web Inteligente para la Gestión de Especialidades y Fichas Médicas — Hospital de Clínicas

Aplicación web integral desarrollada bajo arquitectura cliente-servidor de tres capas para automatizar y optimizar la gestión de especialidades médicas, contratos, agendas por turno, reserva de fichas en línea y atención clínica en consulta externa del **Hospital de Clínicas (La Paz – Bolivia)**.

El sistema incorpora control de acceso basado en roles (RBAC), tareas automatizadas en segundo plano y una estructura de datos preparada para la integración de modelos de predicción de demanda mediante redes neuronales artificiales y un chatbot de asistencia al paciente.

---

## 📋 Tabla de Contenidos

1. [Características Principales](#-características-principales)
2. [Arquitectura y Stack Tecnológico](#-arquitectura-y-stack-tecnológico)
3. [Estructura del Proyecto](#-estructura-del-proyecto)
4. [Requisitos Previos](#-requisitos-previos)
5. [Instalación y Configuración Local](#-instalación-y-configuración-local)
6. [Roles del Sistema](#-roles-del-sistema)
7. [Estado del Desarrollo](#-estado-del-desarrollo)
8. [Autor](#-autor)

---

## ✨ Características Principales

* **Gestión de Contratos, Horarios y Agendas Médicas:** Registro de contratos médicos por vigencia y especialidad, configuración de horarios semanales, solicitud/aprobación de cupos por turno (`mañana` / `tarde`) y bitácora completa de modificaciones.
* **Reserva de Fichas con y sin Registro Previo:** Consulta pública de cupos disponibles en tiempo real, reserva directa para pacientes registrados o visitantes (con autogeneración de cuenta vinculada al CI), reprogramación, cancelación y gestión de fichas para familiares dependientes.
* **Atención Clínica e Historial Médico:** Registro de consultas en consultorio (anamnesis, síntomas, diagnóstico y tratamiento), generación automática del historial clínico y emisión de recetas médicas detalladas por medicamento.
* **Seguridad y Recuperación de Cuentas:** Autenticación sin estado mediante **JSON Web Tokens (JWT)**, cifrado de contraseñas con **bcrypt**, bloqueo temporal ante intentos fallidos consecutivos, auditoría de eventos y restablecimiento de contraseña mediante código OTP de 6 dígitos enviado por correo electrónico.
* **Automatización de Procesos (`APScheduler`):** Ejecución periódica en segundo plano para liberar fichas no confirmadas 24 horas antes de la cita, marcar como vencidas las agendas no atendidas, consolidar estadísticas históricas y emitir notificaciones escalonadas de fichas pre-asignadas.

---

## 🛠️ Arquitectura y Stack Tecnológico

| Capa / Componente | Tecnologías Utilizadas | Descripción |
| :--- | :--- | :--- |
| **Frontend** | HTML5, CSS3, JavaScript (Vanilla) | Interfaz web responsiva sin dependencias externas, con vistas públicas y paneles diferenciados por rol. |
| **Backend (API REST)** | Python 3, Flask 3.0.3, Flask-CORS 4.0.1 | API REST modular organizada mediante *Blueprints* por dominio funcional. |
| **Seguridad** | PyJWT 2.9.0, bcrypt 4.2.0 | Generación/validación de tokens de sesión y hashing seguro de credenciales. |
| **Automatización** | APScheduler 3.11.0, requests 2.32.3 | Programador de tareas en segundo plano para reglas de negocio temporales. |
| **Base de Datos** | MySQL 8.0+ / MariaDB 10.2+ (`mysql-connector-python 8.4.0`) | Esquema relacional normalizado de **27 tablas** bajo motor transaccional `InnoDB` (`utf8mb4`). |
| **Metodología** | ICONIX | Análisis y diseño orientado a objetos conducido por casos de uso. |

---

## 📂 Estructura del Proyecto

```text
Hospital-Web/
├── backend/
│   ├── routes/
│   │   ├── admin.py             # Endpoints de gestión hospitalaria, médicos, contratos y cupos
│   │   ├── auth.py              # Inicio de sesión, registro, JWT y recuperación OTP
│   │   ├── fichas_routes.py     # Consulta de disponibilidad, reservas y gestión de fichas
│   │   ├── medico_routes.py     # Horarios, solicitudes de agenda, consultas y recetas
│   │   ├── paciente_routes.py   # Perfil de paciente, historial, familiares y confirmaciones
│   │   └── superadmin.py        # Administración global de cuentas y solicitudes
│   ├── app.py                   # Punto de entrada de la aplicación Flask y registro de rutas
│   ├── config.py                # Parámetros de conexión a MySQL, JWT y servidor SMTP
│   ├── scheduler.py             # Tareas programadas (APScheduler)
│   ├── utils.py                 # Funciones auxiliares, decoradores de rol y validaciones
│   └── requirements.txt         # Dependencias de Python
│
├── Database/
│   └── hospital.sql             # Script DDL/DML completo (27 tablas, índices y datos iniciales)
│
├── Frontend/
│   ├── css/                     # Hojas de estilo modulares por vista y panel
│   ├── images/                  # Recursos gráficos institucionales
│   ├── js/                      # Lógica de consumo de API REST y manipulación del DOM
│   ├── pages/                   # Vistas de login, recuperación, fichas y 4 dashboards por rol
│   └── index.html               # Página principal pública del sistema
│
└── README.md                    # Documentación técnica del repositorio
```

---

## ⚙️ Requisitos Previos

* **Python 3.10** o superior instalado en el sistema.
* **Servidor MySQL 5.7+ / 8.0+** o **MariaDB 10.2+** activo localmente o en red.
* Navegador web moderno (Google Chrome, Mozilla Firefox, Microsoft Edge).

---

## 🚀 Instalación y Configuración Local

### 1. Clonar el repositorio

```bash
git clone https://github.com/JUANRKO/Hospital-Web.git
cd Hospital-Web
```

### 2. Importar la base de datos

Ejecuta el script `Database/hospital.sql` en tu gestor de MySQL (MySQL Workbench, phpMyAdmin o consola) para crear la base de datos `hospital_clinica10` junto con sus **27 tablas** y catálogos iniciales (`roles` y `estados_ficha`):

```bash
mysql -u root -p < Database/hospital.sql
```

> **Nota de seguridad:** Antes de ejecutar en producción, actualiza la contraseña del usuario inicial `superadmin` en `hospital.sql` utilizando un hash generado con `bcrypt`.

### 3. Configurar el entorno virtual e instalar dependencias

Desde la raíz del proyecto, abre una terminal (PowerShell o Bash):

```bash
cd backend
python -m venv .venv
```

Activa el entorno virtual:

* **En Windows (PowerShell):**
  ```powershell
  .\.venv\Scripts\Activate.ps1
  ```
* **En Linux / macOS:**
  ```bash
  source .venv/bin/activate
  ```

Instala las librerías requeridas:

```bash
pip install -r requirements.txt
```

### 4. Configurar credenciales y ejecutar el servidor

Verifica las credenciales de conexión a MySQL, la clave secreta JWT y la configuración SMTP en `backend/config.py`, luego inicia el servidor Flask:

```bash
python app.py
```

El servidor API quedará disponible por defecto en `http://127.0.0.1:5000`. Para visualizar el cliente web, abre `Frontend/index.html` mediante un servidor local (por ejemplo, la extensión *Live Server* de Visual Studio Code).

---

## 👥 Roles del Sistema

1. **Superadministrador (`superadmin`):** Gestiona las cuentas de administradores del hospital, atiende solicitudes manuales de recuperación y supervisa la auditoría general del sistema.
2. **Administrador (`admin`):** Administra especialidades médicas, registra médicos y contratos laborales, aprueba o rechaza agendas por turno, habilita cupos diarios y visualiza alertas de saturación.
3. **Médico (`medico`):** Configura su disponibilidad horaria semanal, solicita agendas de atención, gestiona su lista de pacientes del día, registra consultas clínicas y emite recetas médicas.
4. **Paciente / Visitante (`paciente`):** Consulta especialidades y fichas disponibles sin necesidad de registro previo, reserva turnos propios o para familiares, confirma asistencia y revisa su historial médico y recetas.

---

## 📊 Estado del Desarrollo

* ✅ **Módulo Web Transaccional y API REST:** Implementado (gestión de usuarios, roles, contratos, horarios, agendas, cupos, reservas, consultas y recetas).
* ✅ **Base de Datos Relacional:** Implementada (27 tablas normalizadas en MySQL, incluyendo `agenda_historial_stats` para analítica).
* ✅ **Seguridad y Automatización:** Implementado (JWT, `bcrypt`, OTP por correo y tareas programadas con `APScheduler`).
* ⏳ **Modelo de Predicción de Demanda (Redes Neuronales):** En fase de planificación y preparación de datos históricos.
* ⏳ **Chatbot de Asistencia al Paciente:** Planificado para integración con los endpoints de consulta de disponibilidad.

---

## 👨‍💻 Autor

**Juan Carlos Tumiri Barrionuevo**  
Carrera de Ingeniería de Sistemas — Universidad Privada Franz Tamayo (UNIFRANZ)  
El Alto – La Paz, Bolivia · 2026