from flask import Flask, render_template, send_from_directory
import yaml
from pathlib import Path

app = Flask(__name__)

def load_yaml(filename):
    path = Path(__file__).parent / 'data' / filename
    with open(path, encoding='utf-8') as f:
        return yaml.safe_load(f)

ABOUT = load_yaml('about.yaml')
PROJECTS = load_yaml('projects.yaml')
TECH_CATEGORIES = load_yaml('tech_categories.yaml')

@app.route('/')
def home():
    return render_template('index.html', projects=PROJECTS, tech_categories=TECH_CATEGORIES, about=ABOUT)

@app.route('/about/')
def about():
    return render_template('about.html', about=ABOUT, tech_categories=TECH_CATEGORIES)

@app.route('/project/<slug>/')
def project_detail(slug):
    project = PROJECTS.get(slug)
    if not project:
        return render_template('404.html'), 404
    return render_template('project_detail.html', project=project, tech_categories=TECH_CATEGORIES)

@app.route('/resume')
def resume():
    return send_from_directory('static', 'RESUME_cbirkhoff.pdf', as_attachment=True)


@app.errorhandler(404)
def page_not_found(e):
    return render_template('404.html'), 404

if __name__ == '__main__':
    app.run(debug=True)
