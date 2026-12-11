import os
import mysql.connector

# ── JWT ── clave única para todo el proyecto
JWT_SECRET_KEY  = "hospital_clinica_secret_2024"
JWT_EXPIRES_MIN = 60

def get_connection():
    try:
        conn = mysql.connector.connect(
            host="localhost",
            user="root",
            password="Juan.rko09xd",
            database="hospital_clinica10"
        )
        return conn
    except Exception as e:
        print("Error de conexión:", e)
        return None

# ── Correo (Gmail) para enviar el código de recuperación de contraseña ──
# GMAIL_USER = cuenta desde la que se ENVÍA el correo.
# GMAIL_PASS = contraseña de aplicación de Google (16 letras), NO tu contraseña normal.
#              Créala en: https://myaccount.google.com/apppasswords
# Puedes escribirlas aquí o definirlas como variables de entorno GMAIL_USER / GMAIL_PASS.
GMAIL_USER = os.environ.get("GMAIL_USER", "barriosjuan9865@gmail.com")
GMAIL_PASS = os.environ.get("GMAIL_PASS", "cjiisrfhehcuhsga")
