"""
test_mail.py
Prueba rápida del envío de correo. Usa GMAIL_USER y GMAIL_PASS de config.py
(no guarda contraseñas aquí).

Uso:  python test_mail.py [correo_destino]
Si no se indica destino, se envía a la misma cuenta remitente.
"""
import sys
import smtplib
from email.mime.text import MIMEText

from config import GMAIL_USER, GMAIL_PASS

destino = sys.argv[1] if len(sys.argv) > 1 else GMAIL_USER

msg = MIMEText("Código de prueba: 123456")
msg["Subject"] = "Prueba Hospital"
msg["From"]    = GMAIL_USER
msg["To"]      = destino

with smtplib.SMTP_SSL("smtp.gmail.com", 465) as server:
    server.login(GMAIL_USER, GMAIL_PASS)
    server.sendmail(GMAIL_USER, destino, msg.as_string())
    print(f"Enviado OK desde {GMAIL_USER} a {destino}")
