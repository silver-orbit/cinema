export const DIMENSIONS = ['2D', '3D'] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const EXPERIENCES = ['STANDARD', 'IMAX', '4DX', 'SCREENX'] as const;
export type Experience = (typeof EXPERIENCES)[number];
