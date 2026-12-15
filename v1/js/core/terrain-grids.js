// Height grids stored in data/terrain.bin.gz (built by tools/build_terrain.mjs from GSI DEM tiles).
export const GRIDS = [
  { west: 137.325, north: 34.875, step: 0.0002, nx: 501, ny: 426, z: 14 }, // city: ~20 m
  { west: 137.0, north: 35.15, step: 0.0025, nx: 321, ny: 281, z: 11 },    // surroundings: ~250 m
];
