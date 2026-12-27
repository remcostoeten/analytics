export const palettes = [
  { id: "ember", name: "Ember" },
  { id: "graphite", name: "Graphite" },
  { id: "moss", name: "Moss" },
  { id: "tide", name: "Tide" },
  { id: "rose", name: "Rose" },
  { id: "dune", name: "Dune" },
] as const satisfies readonly { id: string; name: string }[];

export type PaletteID = (typeof palettes)[number]["id"];

export const defaultPalette: PaletteID = "ember";
