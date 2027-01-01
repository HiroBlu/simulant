/** What a floor is made of, which decides how steps, landings and slides on it sound. */
export const SURFACES = ["Stone", "Metal", "Glass", "Plastic", "Grass", "Sand", "Snow", "Water"] as const;
export type Surface = (typeof SURFACES)[number];
