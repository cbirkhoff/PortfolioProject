from flask import Flask, render_template

app = Flask(__name__)

PROJECTS = {
    'flask-portfolio': {
        'title': 'Flask Portfolio',
        'description': 'A personal portfolio site built from scratch with Python and Flask, featuring interactive holographic cards, glassmorphism design, and 3D tilt effects.',
        'tech': ['Python', 'Flask', 'CSS', 'JavaScript'],
        'details': [
            'Animated gradient background with CSS keyframes',
            'Glassmorphism card design with backdrop-filter',
            '3D mouse-tracking tilt effect using vanilla JavaScript',
            'Holographic animated text on hover',
        ],
    },
    'dblp-analysis': {
        'title': 'DBLP Dataset Analysis',
        'description': 'Analyzed 3M+ papers and 25M+ citations from the DBLP dataset to map the evolution of Computer Science research using Graph Theory and Deep Learning.',
        'tech': ['Python', 'PyTorch Geometric', 'NetworkX', 'NLP', 'Scikit-learn'],
        'details': [
            'Built a high-dimensional NLP pipeline using TF-IDF and Truncated SVD, reducing sparse text features from 5,000 to 100 dimensions for semantic similarity.',
            'Developed a Graph Neural Network (GNN) with PyTorch Geometric, leveraging citation networks and abstract embeddings to classify papers into venues with 77% accuracy.',
            'Identified thematic outliers by training an Isolation Forest anomaly detection model, revealing niche research trends within the top 1% of the dataset.',
            'Quantified author influence by constructing a collaboration graph of 1.4M nodes and 6.8M edges, calculating PageRank and Degree Centrality with NetworkX.',
        ],
        'images': [
            {'src': '/static/images/dblp-semantic-landscape.png', 'alt': 'GNN-derived semantic landscape of research communities'},
            {'src': '/static/images/dblp-anomaly-tsne.png', 'alt': 't-SNE visualization of anomaly detection results'},
            {'src': '/static/images/dblp-topic-trends.png', 'alt': 'Research topic trends from 2001 to 2017'},
            {'src': '/static/images/dblp-confusion-matrix.png', 'alt': 'Confusion matrix between venues and GNN-discovered clusters'},
        ],
    },

    'maze-game': {
        'title': 'Maze Game (OpenGL)',
        'description': 'A procedurally generated 3D maze game with first-person navigation, real-time lighting, and dynamic level scaling, built with PyOpenGL and Pygame.',
        'tech': ['Python', 'PyOpenGL', 'Pygame', 'GLSL', 'Algorithms'],
        'details': [
            'Procedurally generated solvable 3D mazes using an Iterative Randomized Prim\'s Algorithm with dynamic level scaling.',
            'Integrated a BFS-based pathfinding system to calculate the shortest path, providing real-time visual navigation hints.',
            'Developed a first-person 3D engine with camera transformations and collision-responsive movement.',
            'Implemented advanced lighting including exponential squared fog, point light attenuation for a player "torch" effect, and multi-texture mapping.',
            'Optimized rendering with OpenGL Display Lists to pre-compile static geometry, maintaining 60 FPS as maze complexity scaled.',
        ],
    },
}

@app.route('/')
def home():
    return render_template('index.html', projects=PROJECTS)

@app.route('/project/<slug>')
def project_detail(slug):
    project = PROJECTS.get(slug)
    if not project:
        return "Project not found", 404
    return render_template('project_detail.html', project=project)


if __name__ == '__main__':
    app.run(debug=True)
