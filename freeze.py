from flask_frozen import Freezer
from app import app, PROJECTS

app.config['FREEZER_BASE_URL'] = 'https://cbirkhoff.github.io/PortfolioProject'
app.config['FREEZER_DESTINATION'] = 'docs'
app.config['FREEZER_RELATIVE_URLS'] = False

freezer = Freezer(app)


@freezer.register_generator
def project_detail():
    for slug in PROJECTS:
        yield {'slug': slug}


if __name__ == '__main__':
    freezer.freeze()
    print('Site frozen to docs/')
