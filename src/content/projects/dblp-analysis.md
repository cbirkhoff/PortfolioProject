---
title: DBLP Dataset Analysis
summary: How computer science research changed from 2001 to 2017, mapped across 3M+ papers and 25M citations.
tech: [Python, PyTorch Geometric, NetworkX, scikit-learn]
startDate: 2025-01-01
order: 2
cover:
  src: ../../assets/projects/dblp-analysis/semantic-landscape.png
  alt: Semantic landscape of research communities from GNN embeddings
images:
  - src: ../../assets/projects/dblp-analysis/semantic-landscape.png
    alt: Semantic landscape of research communities from GNN embeddings
  - src: ../../assets/projects/dblp-analysis/anomaly-tsne.png
    alt: t-SNE view of anomaly detection results
  - src: ../../assets/projects/dblp-analysis/topic-trends.png
    alt: Research topic trends from 2001 to 2017
  - src: ../../assets/projects/dblp-analysis/confusion-matrix.png
    alt: Confusion matrix of venues versus GNN clusters
---

## Text features

TF-IDF and truncated SVD reduced 5,000 sparse text features to 100 dimensions.

## Venue prediction

A graph neural network trained on citations and abstract embeddings predicted publication venue with 77% accuracy.

## Niche trends

An Isolation Forest flagged niche research trends that stand apart from the main topics.

## Collaboration graph

The collaboration graph covers 1.4M authors and 6.8M edges. Authors were ranked with PageRank and degree centrality.
