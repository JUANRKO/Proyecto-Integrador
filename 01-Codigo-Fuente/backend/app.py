from flask import Flask
from flask_cors import CORS
from routes.auth import auth
from routes.superadmin import superadmin_bp
from routes.admin import admin_bp
from routes.fichas_routes import fichas
from routes.paciente_routes import paciente_bp
from routes.medico_routes import medico_bp

app = Flask(__name__)
CORS(app)

app.register_blueprint(auth,          url_prefix='/api')
app.register_blueprint(fichas,        url_prefix='/api')
app.register_blueprint(superadmin_bp, url_prefix='/api')
app.register_blueprint(admin_bp,      url_prefix='/api')
app.register_blueprint(paciente_bp,   url_prefix='/api')
app.register_blueprint(medico_bp,     url_prefix='/api')


@app.route('/')
def home():
    return "API Hospital de Clínicas 🚀"


if __name__ == '__main__':
    print("Servidor iniciado en http://127.0.0.1:5000")
    app.run(debug=True)
