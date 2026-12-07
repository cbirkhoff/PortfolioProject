const categories: Record<string, string> = {
  Python: 'lang',
  'C++': 'lang',
  SQL: 'lang',
  JavaScript: 'lang',
  GLSL: 'lang',
  Flask: 'framework',
  'PyTorch Geometric': 'framework',
  PyTorch: 'framework',
  PyOpenGL: 'framework',
  Pygame: 'framework',
  'Scikit-learn': 'framework',
  CSS: 'web',
  NetworkX: 'data',
  NLP: 'data',
  Algorithms: 'concept',
  Probability: 'concept',
  'Data Science': 'concept',
  'Machine Learning': 'concept',
  'Computer Graphics': 'concept',
  'Digital image processing': 'concept',
};

export const techCategory = (name: string) => categories[name] ?? 'default';
