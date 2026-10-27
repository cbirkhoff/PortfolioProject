---
title: 3D Maze Game
summary: A first-person 3D maze game that builds a new solvable maze each level.
tech: [Python, PyOpenGL, pygame, GLSL]
startDate: 2025-01-01
order: 1
cover:
  src: ../../assets/projects/maze-game/fog.png
  alt: Fog limiting how far the player can see
images:
  - src: ../../assets/projects/maze-game/coin.png
    alt: Coins placed through the maze, lit by a shader
  - src: ../../assets/projects/maze-game/end-message.png
    alt: Message shown when the player reaches the exit
  - src: ../../assets/projects/maze-game/end-sphere.png
    alt: Glowing sphere marking the maze exit
  - src: ../../assets/projects/maze-game/fog.png
    alt: Fog limiting how far the player can see
  - src: ../../assets/projects/maze-game/mini-map.png
    alt: Mini-map showing the player's position in red and the maze layout
  - src: ../../assets/projects/maze-game/shortest-path.png
    alt: Shortest-path hint guiding the player to the exit
---

## Maze generation

Each level starts with a new maze built with randomized Prim's algorithm, so every maze has a path from start to exit.

## Shortest-path hint

A breadth-first search finds the shortest route to the exit, and the game uses it to show the player a hint.

## Lighting and visuals

The player carries a torch, modeled as a point light with attenuation. Exponential-squared fog limits how far the player can see, and multi-texturing gives the walls and floor more detail.

## Coins and mini-map

Coins are placed through the maze, and a mini-map shows the player's position and the maze layout.

## Performance

The game held 60 frames per second as mazes grew. Static geometry is precompiled once with OpenGL display lists instead of being rebuilt every frame.
