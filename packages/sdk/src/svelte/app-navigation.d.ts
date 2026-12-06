declare module "$app/navigation" {
  type Navigation = { to: { route: { id: string | null } } | null };

  export function afterNavigate(callback: (navigation: Navigation) => void): void;
}
